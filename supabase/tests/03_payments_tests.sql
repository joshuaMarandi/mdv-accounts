-- Phase 3: payments, allocation, advances, credit notes, write-offs, balances, statements.
-- Runs on its own: paste the whole file into the Supabase SQL Editor and Run, or `npm run test:db`.
-- It makes its own test users and data inside one transaction and rolls it all back at the end,
-- so nothing is saved. Run it on a database with no real documents yet: the checks expect the
-- first numbers (INV-<year>-0001, RC-<year>-0001 ...). A failed check stops with 'FAILED: <what>'.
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
create or replace function pg_temp.as_admin() returns void language plpgsql as $$
begin
  perform set_config('role', 'postgres', true);
  perform set_config('request.jwt.claim.sub', '', true);
end $$;
-- Expect an error whose hint is p_hint.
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

-- The test users this file acts as (only inside this transaction).
do $f$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
begin
  perform pg_temp.as_admin();
  -- These checks use prices without VAT: VAT is switched off in the settings for this file.
  update public.companies set vat_enabled = false where id = co;
  insert into auth.users (id, email, raw_user_meta_data) values
    ('d0000000-0000-4000-8000-000000000001', 'director@mdv.test', jsonb_build_object('full_name', 'Dora Director', 'company_id', co)),
    ('e0000000-0000-4000-8000-000000000002', 'fm2@mdv.test', jsonb_build_object('full_name', 'Faraji Finance', 'company_id', co)),
    ('e0000000-0000-4000-8000-000000000003', 'acc2@mdv.test', jsonb_build_object('full_name', 'Asha Accountant', 'company_id', co)),
    ('e0000000-0000-4000-8000-000000000004', 'sales2@mdv.test', jsonb_build_object('full_name', 'Sefu Sales', 'company_id', co));
  insert into public.user_roles (user_id, role_id) values
    ('d0000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001'),
    ('e0000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002'),
    ('e0000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003'),
    ('e0000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000004');
end $f$;

do $t$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
  fm uuid := 'e0000000-0000-4000-8000-000000000002';
  acc uuid := 'e0000000-0000-4000-8000-000000000003';
  cust uuid;
  usd uuid;
  a uuid; b uuid; c uuid; d uuid;
  p1 uuid; p2 uuid; p3 uuid; p4 uuid;
  cn uuid; wo uuid;
  acct uuid;
  r jsonb;
  y text := to_char(current_date, 'YYYY');
  bal record;
  last_bal numeric;
begin
  perform pg_temp.as_user(acc);
  insert into public.customers (company_id, name, terms_days) values (co, 'Geita Logistics', 30) returning id into cust;
  insert into public.customers (company_id, name, currency) values (co, 'Dollar Client', 'USD') returning id into usd;
  insert into public.money_accounts (company_id, name, kind, bank_name, number) values (co, 'CRDB main', 'bank', 'CRDB', '0150xxxx') returning id into acct;

  a := public.save_document(null, jsonb_build_object('type', 'invoice', 'customer_id', cust, 'issue_date', current_date - 40, 'due_date', current_date - 10), '[{"description":"A","unit_price":100000,"vat_rate":0}]'::jsonb);
  b := public.save_document(null, jsonb_build_object('type', 'invoice', 'customer_id', cust, 'issue_date', current_date - 5), '[{"description":"B","unit_price":50000,"vat_rate":0}]'::jsonb);
  perform public.issue_document(a);
  perform public.issue_document(b);

  -- 120,000 confirmed: the oldest invoice is paid first, the rest goes to the next.
  p1 := public.record_payment(jsonb_build_object('customer_id', cust, 'amount', 120000, 'method', 'mpesa', 'reference', 'QX12AB', 'account_id', acct), null, true);
  perform pg_temp.check('the payment is confirmed with a numbered receipt', (select status = 'confirmed' and receipt_number = 'RC-' || y || '-0001' from public.payments where id = p1));
  perform pg_temp.check('the oldest invoice is paid', (select status = 'paid' and balance = 0 and paid_total = 100000 from public.documents where id = a));
  perform pg_temp.check('the rest goes to the next invoice', (select status = 'partly_paid' and balance = 30000 from public.documents where id = b));
  perform pg_temp.check('nothing of the payment is left', (select unallocated = 0 from public.payments where id = p1));

  -- A pending payment does not count until confirmed.
  p2 := public.record_payment(jsonb_build_object('customer_id', cust, 'amount', 30000, 'method', 'bank'), jsonb_build_array(jsonb_build_object('invoice_id', b, 'amount', 30000)), false);
  perform pg_temp.check('a pending payment leaves the balance as it is', (select status = 'partly_paid' and balance = 30000 from public.documents where id = b));
  r := public.confirm_payment(p2);
  perform pg_temp.check('confirmed, it pays the invoice', (select status = 'paid' and balance = 0 from public.documents where id = b) and r ->> 'receipt_number' = 'RC-' || y || '-0002');
  perform pg_temp.check('a confirmed payment is not confirmed twice', pg_temp.raises(format('select public.confirm_payment(%L)', p2), 'illegal_transition'));
  perform pg_temp.check('status changes only through the actions', pg_temp.raises(format('update public.payments set status = %L where id = %L', 'rejected', p2), 'use_rpc'));

  -- Overpayment becomes credit, used on the next invoice when it is sent.
  p3 := public.record_payment(jsonb_build_object('customer_id', cust, 'amount', 25000, 'method', 'cash'), null, true);
  perform pg_temp.check('money with nothing to pay stays as credit', (select unallocated = 25000 from public.payments where id = p3));
  c := public.save_document(null, jsonb_build_object('type', 'invoice', 'customer_id', cust), '[{"description":"C","unit_price":40000,"vat_rate":0}]'::jsonb);
  perform public.issue_document(c);
  perform pg_temp.check('the credit is used on the new invoice', (select status = 'partly_paid' and balance = 15000 from public.documents where id = c) and (select unallocated = 0 from public.payments where id = p3));

  -- Limits
  p4 := public.record_payment(jsonb_build_object('customer_id', cust, 'amount', 5000, 'method', 'cash'), jsonb_build_array(jsonb_build_object('invoice_id', c, 'amount', 1)), false);
  perform pg_temp.check('never more than the payment has left', pg_temp.raises(format('select public.allocate_payment(%L, %L::jsonb)', p4, jsonb_build_array(jsonb_build_object('invoice_id', c, 'amount', 99999))), 'over_allocated'));
  r := null;
  perform pg_temp.check('a payment pays invoices in its own currency', pg_temp.raises(format('select public.record_payment(%L::jsonb, %L::jsonb, false)',
    jsonb_build_object('customer_id', usd, 'amount', 10, 'currency', 'USD', 'fx_rate', 2500, 'method', 'bank'), jsonb_build_array(jsonb_build_object('invoice_id', c, 'amount', 10))), 'allocation_mismatch'));
  -- Rejecting a pending payment takes its allocations off.
  perform pg_temp.check('rejecting needs a reason', pg_temp.raises(format('select public.reject_payment(%L, %L)', p4, ''), 'reason_required'));
  perform public.reject_payment(p4, 'Not in the bank statement');
  perform pg_temp.check('a rejected payment pays nothing', (select status = 'rejected' and allocated_total = 0 from public.payments where id = p4) and (select balance = 15000 from public.documents where id = c));

  -- Credit note: approved, applied to its invoice at once.
  cn := public.convert_document(c, 'credit_note');
  perform public.save_document(cn, jsonb_build_object('type', 'credit_note', 'customer_id', cust, 'credit_reason', 'discount'), '[{"description":"Loyalty discount","unit_price":15000,"vat_rate":0}]'::jsonb);
  perform pg_temp.as_user(fm);
  perform public.issue_document(cn);
  perform pg_temp.check('the approved credit note settles its invoice', (select status = 'paid' and balance = 0 and credited_total = 15000 from public.documents where id = c));
  perform pg_temp.check('the credit note is applied', (select status = 'applied' from public.documents where id = cn));
  perform pg_temp.check('a paid invoice cannot be voided', pg_temp.raises(format('select public.void_document(%L, %L)', c, 'test'), 'has_payments'));

  -- Write-off: approvers only.
  perform pg_temp.as_user(acc);
  d := public.save_document(null, jsonb_build_object('type', 'invoice', 'customer_id', cust), '[{"description":"D","unit_price":10000,"vat_rate":0}]'::jsonb);
  perform public.issue_document(d);
  perform pg_temp.check('the accountant cannot write off', pg_temp.raises(format('select public.write_off_invoice(%L, 4000, %L)', d, 'bad debt'), 'permission_denied'));
  perform pg_temp.as_user(fm);
  wo := public.write_off_invoice(d, 4000, 'Disputed extra hours');
  perform pg_temp.check('the write-off is a credit note applied to the invoice', (select balance = 6000 and status = 'partly_paid' from public.documents where id = d)
    and (select credit_reason = 'write_off' and status = 'applied' from public.documents where id = wo));

  -- Balances, aging, statement
  perform pg_temp.as_user(acc);
  select * into bal from public.customer_balances() where customer_id = cust;
  perform pg_temp.check('the customer owes 6,000, nothing overdue, no credit', bal.outstanding = 6000 and bal.overdue = 0 and bal.credit = 0 and bal.open_invoices = 1 and bal.b_current = 6000);
  select balance into last_bal from public.customer_statement(cust, current_date - 60, current_date) order by entry_date desc, balance limit 1;
  perform pg_temp.check('the statement ends at what the customer owes', (select balance from public.customer_statement(cust, current_date - 60, current_date) offset (select count(*) - 1 from public.customer_statement(cust, current_date - 60, current_date)) limit 1) = 6000);
  perform pg_temp.check('the statement opens at 0 before the first invoice', (select balance from public.customer_statement(cust, current_date - 60, current_date) where kind = 'opening') = 0);

  -- Removing an allocation brings the balance back.
  perform public.remove_allocation((select id from public.allocations where payment_id = p1 and invoice_id = b and deleted_at is null));
  perform pg_temp.check('the invoice owes again what was taken off', (select status = 'partly_paid' and balance = 20000 from public.documents where id = b) and (select unallocated = 20000 from public.payments where id = p1));
  perform pg_temp.as_admin();
end $t$;

select 'PAYMENTS TESTS PASSED' as result;

rollback;
select '03_payments_tests.sql: all checks passed. Nothing was saved.' as result;
