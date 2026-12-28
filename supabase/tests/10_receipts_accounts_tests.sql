-- Receipts and payment accounts: the default account, accounts that cannot be removed once used,
-- the receipt's lines (what each invoice still owed after the payment) and its public link.
-- Runs on its own (SQL Editor or `npm run test:db`); everything is rolled back.
begin;

create or replace function pg_temp.check(p_name text, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'FAILED: %', p_name; end if;
end $$;
create or replace function pg_temp.as_user(p_user uuid) returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', p_user::text, true);
  perform set_config('role', 'authenticated', true);
end $$;
create or replace function pg_temp.as_anon() returns void language plpgsql as $$
begin
  perform set_config('request.jwt.claim.sub', '', true);
  perform set_config('role', 'anon', true);
end $$;
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
create or replace function pg_temp.raises(p_sql text, p_hint text) returns boolean language plpgsql as $$
declare v_hint text;
begin
  execute p_sql;
  return false;
exception when others then
  get stacked diagnostics v_hint = pg_exception_hint;
  if v_hint is distinct from p_hint then raise notice 'expected %, got % (%)', p_hint, v_hint, sqlerrm; end if;
  return v_hint is not distinct from p_hint;
end $$;

do $f$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
begin
  perform pg_temp.as_admin();
  insert into auth.users (id, email, raw_user_meta_data) values
    ('d1000000-0000-4000-8000-000000000010', 'dir10@mdv.test', jsonb_build_object('full_name', 'Dora Director', 'company_id', co)),
    ('e1000000-0000-4000-8000-000000000010', 'acc10@mdv.test', jsonb_build_object('full_name', 'Amani Accountant', 'company_id', co));
  insert into public.user_roles (user_id, role_id) values
    ('d1000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000001'),
    ('e1000000-0000-4000-8000-000000000010', 'b0000000-0000-4000-8000-000000000003');
end $f$;

do $t$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
  dir uuid := 'd1000000-0000-4000-8000-000000000010';
  crdb uuid; mpesa uuid; spare uuid; cust uuid; inv uuid; pay1 uuid; pay2 uuid;
  total numeric; tok text; inv_tok text; r jsonb; l jsonb;
begin
  perform pg_temp.as_user(dir);
  update public.companies set po_box = '705' where id = co;
  perform pg_temp.check('the company keeps its P.O. Box', (select po_box = '705' from public.companies where id = co));

  -- Payment accounts: one default at a time.
  crdb := public.save_payment_account(null, jsonb_build_object('name', 'CRDB Bank', 'kind', 'bank', 'account_name', 'MDV Vehicle Fleet Co. Ltd', 'number', '0150-123', 'is_default', true));
  mpesa := public.save_payment_account(null, jsonb_build_object('name', 'M-Pesa', 'kind', 'mobile_money', 'number', '5551234'));
  spare := public.save_payment_account(null, jsonb_build_object('name', 'Petty cash', 'kind', 'cash'));
  perform pg_temp.check('the account holder name is kept', (select account_name = 'MDV Vehicle Fleet Co. Ltd' from public.money_accounts where id = crdb));
  perform public.save_payment_account(mpesa, jsonb_build_object('name', 'M-Pesa', 'kind', 'mobile_money', 'number', '5551234', 'is_default', true));
  perform pg_temp.check('a new default replaces the old one', (select count(*) = 1 from public.money_accounts where company_id = co and is_default and deleted_at is null)
    and (select is_default from public.money_accounts where id = mpesa));
  perform public.save_payment_account(mpesa, jsonb_build_object('name', 'M-Pesa', 'kind', 'mobile_money', 'active', false));
  perform pg_temp.check('an inactive account is not the default', not (select is_default from public.money_accounts where id = mpesa));
  perform public.save_payment_account(crdb, jsonb_build_object('name', 'CRDB Bank', 'kind', 'bank', 'is_default', true));
  perform pg_temp.check('a bad type is refused', pg_temp.raises(format('select public.save_payment_account(null, %L::jsonb)', '{"name":"X","kind":"gold"}'), 'bad_kind'));

  -- An invoice, paid in two parts.
  cust := (select id from public.customers where company_id = co and deleted_at is null limit 1);
  if cust is null then
    insert into public.customers (company_id, name) values (co, 'Receipt Test Ltd') returning id into cust;
  end if;
  inv := public.save_document(null, jsonb_build_object('type', 'invoice', 'customer_id', cust, 'currency', 'TZS'),
    jsonb_build_array(jsonb_build_object('description', 'Drivers for one month', 'quantity', 2, 'unit', 'Drivers', 'unit_price', 500000)));
  perform public.issue_document(inv);
  total := (select d.total from public.documents d where d.id = inv);

  pay1 := public.record_payment(jsonb_build_object('customer_id', cust, 'currency', 'TZS', 'amount', 400000, 'method', 'bank', 'reference', 'TT-10', 'payment_date', current_date - 1),
    jsonb_build_array(jsonb_build_object('invoice_id', inv, 'amount', 400000)), true);
  perform pg_temp.check('a payment without an account goes into the default account', (select account_id = crdb from public.payments where id = pay1));
  perform pg_temp.check('a confirmed payment has a receipt link', (select length(public_token) >= 32 from public.payments where id = pay1));

  pay2 := public.record_payment(jsonb_build_object('customer_id', cust, 'currency', 'TZS', 'amount', total - 400000, 'method', 'mpesa', 'account_id', spare),
    jsonb_build_array(jsonb_build_object('invoice_id', inv, 'amount', total - 400000)), true);
  perform pg_temp.check('the chosen account is kept', (select account_id = spare from public.payments where id = pay2));

  -- The lines: what was still owed after each payment (not today's balance).
  l := public.receipt_lines(pay1) -> 0;
  perform pg_temp.check('the first receipt shows what was still owed after it', (l ->> 'amount')::numeric = 400000 and (l ->> 'outstanding')::numeric = total - 400000);
  perform pg_temp.check('the receipt line carries the invoice number', l ->> 'number' is not null);
  l := public.receipt_lines(pay2) -> 0;
  perform pg_temp.check('the last receipt shows nothing owed', (l ->> 'outstanding')::numeric = 0);

  -- The link cannot be set by hand.
  tok := (select public_token from public.payments where id = pay1);
  perform pg_temp.as_admin();
  update public.payments set public_token = 'x' where id = pay1;
  perform pg_temp.check('the receipt link is made by the system only', (select public_token = tok from public.payments where id = pay1));

  -- The public receipt, without signing in.
  inv_tok := (select public_token from public.documents where id = inv);
  perform pg_temp.as_anon();
  r := public.public_receipt(tok);
  perform pg_temp.check('the public receipt opens from its link', r -> 'payment' ->> 'receipt_number' is not null and jsonb_array_length(r -> 'lines') = 1);
  perform pg_temp.check('the public receipt carries the invoice link', r -> 'lines' -> 0 ->> 'public_token' = inv_tok);
  perform pg_temp.check('a wrong link opens nothing', public.public_receipt(repeat('a', 64)) is null);
  perform pg_temp.check('a short link opens nothing', public.public_receipt('abc') is null);

  -- A used account cannot be removed, only made inactive; an unused one can.
  perform pg_temp.as_user(dir);
  perform pg_temp.check('an account with payments cannot be removed', pg_temp.raises(format('select public.remove_payment_account(%L)', crdb), 'account_in_use'));
  perform public.remove_payment_account(mpesa);
  perform pg_temp.as_admin();
  perform pg_temp.check('an unused account is removed', (select deleted_at is not null from public.money_accounts where id = mpesa));
  perform pg_temp.as_user('e1000000-0000-4000-8000-000000000010');
  perform pg_temp.check('only an admin changes payment accounts', pg_temp.raises(format('select public.save_payment_account(null, %L::jsonb)', '{"name":"X"}'), 'permission_denied'));
end $t$;

select 'RECEIPTS AND ACCOUNTS TESTS PASSED' as result;

rollback;
select '10_receipts_accounts_tests.sql: all checks passed. Nothing was saved.' as result;
