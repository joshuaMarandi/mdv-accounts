-- Phase 2: customers, products, quotations, invoices, delivery notes, credit notes.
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

do $t$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
  fm uuid := 'e0000000-0000-4000-8000-000000000002';
  acc uuid := 'e0000000-0000-4000-8000-000000000003';
  sales uuid := 'e0000000-0000-4000-8000-000000000004';
  fms uuid := 'c0000000-0000-4000-8000-000000000002';
  cust uuid;
  prod uuid;
  qt uuid;
  inv uuid;
  inv2 uuid;
  dn uuid;
  cn uuid;
  sq uuid;
  r jsonb;
  y text := to_char(current_date, 'YYYY');
  n integer;
begin
  insert into auth.users (id, email, raw_user_meta_data) values
    (fm, 'fm2@mdv.test', jsonb_build_object('full_name', 'Faraji Finance', 'company_id', co)),
    (acc, 'acc2@mdv.test', jsonb_build_object('full_name', 'Asha Accountant', 'company_id', co)),
    (sales, 'sales2@mdv.test', jsonb_build_object('full_name', 'Sefu Sales', 'company_id', co));
  insert into public.user_roles (user_id, role_id) values
    (fm, 'b0000000-0000-4000-8000-000000000002'), (acc, 'b0000000-0000-4000-8000-000000000003'), (sales, 'b0000000-0000-4000-8000-000000000004');

  -- Customer and product, by the accountant.
  perform pg_temp.as_user(acc);
  insert into public.customers (company_id, name, email, terms_days) values (co, 'Kahama Mining Ltd', 'ap@kahama.test', 14) returning id into cust;
  insert into public.customer_contacts (company_id, customer_id, name, email) values (co, cust, 'Accounts', 'accounts@kahama.test');
  insert into public.products (company_id, project_id, code, name, unit, unit_price) values (co, fms, 'FMS-BUS-M', 'FMS Business, one month', 'month', 300000) returning id into prod;

  -- A quotation: 12 months at 300,000 and a training day, 10% off the document, VAT 18% (the setting).
  -- Total 4,100,000; discount 410,000; after discount 3,690,000; VAT 664,200; grand total 4,354,200.
  qt := public.save_document(null, jsonb_build_object('type', 'quotation', 'customer_id', cust, 'project_id', fms, 'subject', 'FMS for 12 months', 'internal_note', 'secret', 'discount_pct', 10),
    jsonb_build_array(
      jsonb_build_object('product_id', prod, 'description', 'FMS Business', 'quantity', 12, 'unit', 'month', 'unit_price', 300000),
      jsonb_build_object('description', 'Training day', 'quantity', 1, 'unit', 'day', 'unit_price', 500000)));
  perform pg_temp.check('quotation totals: total, discount, after discount, VAT, grand total',
    (select subtotal = 4100000 and discount_pct = 10 and discount_total = 410000 and subtotal - discount_total = 3690000 and vat_rate = 18 and vat_total = 664200 and total = 4354200
      and status = 'draft' and number is null from public.documents where id = qt));
  perform pg_temp.check('a line amount is quantity x price', (select line_total = 3600000 from public.document_lines where document_id = qt and description = 'FMS Business'));

  -- VAT switched off in the settings: the VAT line is 0.
  perform pg_temp.as_admin();
  update public.companies set vat_enabled = false where id = co;
  perform pg_temp.as_user(acc);
  sq := public.save_document(null, jsonb_build_object('type', 'quotation', 'customer_id', cust),
    jsonb_build_array(jsonb_build_object('description', 'Item', 'quantity', 1, 'unit_price', 118000)));
  perform pg_temp.check('with VAT off the VAT is 0', (select subtotal = 118000 and vat_rate = 0 and vat_total = 0 and total = 118000 from public.documents where id = sq));
  perform pg_temp.as_admin();
  update public.companies set vat_enabled = true where id = co;
  perform pg_temp.as_user(acc);
  perform public.save_document(sq, jsonb_build_object('type', 'quotation', 'customer_id', cust), jsonb_build_array(jsonb_build_object('description', 'Item', 'quantity', 1, 'unit_price', 118000)));
  perform pg_temp.check('with VAT on again a saved draft takes the rate', (select vat_rate = 18 and vat_total = 21240 and total = 139240 from public.documents where id = sq));

  -- Sending gives the number, the validity and the public link.
  r := public.issue_document(qt);
  perform pg_temp.check('the quotation is numbered when sent', r ->> 'number' = 'QT-' || y || '-0001' and r ->> 'status' = 'sent');
  perform pg_temp.check('validity (7 days) and link are set', (select valid_until = issue_date + 7 and length(public_token) = 64 and sent_at is not null from public.documents where id = qt));
  r := public.issue_document(sq);
  perform pg_temp.check('the next quotation takes the next number', r ->> 'number' = 'QT-' || y || '-0002');

  -- Locked once sent.
  perform pg_temp.check('lines of a sent quotation cannot change', pg_temp.raises(format('update public.document_lines set quantity = 1 where document_id = %L', qt), 'document_locked')
    or (select count(*) from public.document_lines where document_id = qt and quantity = 1 and description = 'FMS Business') = 0);
  perform pg_temp.check('the text of a sent quotation cannot change', pg_temp.raises(format('update public.documents set subject = %L where id = %L', 'changed', qt), 'document_locked'));
  perform pg_temp.check('status changes only through the actions', pg_temp.raises(format('update public.documents set status = %L where id = %L', 'accepted', qt), 'use_rpc'));
  perform pg_temp.check('a sent document cannot be deleted', pg_temp.raises(format('select public.soft_delete(%L, %L)', 'documents', qt), 'not_draft'));
  perform pg_temp.check('save_document refuses a sent document', pg_temp.raises(format('select public.save_document(%L, %L::jsonb, %L::jsonb)', qt, jsonb_build_object('type', 'quotation', 'customer_id', cust), '[{"description":"x"}]'), 'document_locked'));

  -- Quotation to invoice, part then the rest.
  inv := public.convert_document(qt, 'invoice', array[(select id from public.document_lines where document_id = qt and description = 'Training day')]);
  perform pg_temp.check('the quotation is accepted when invoiced', (select status = 'accepted' from public.documents where id = qt));
  perform pg_temp.check('the invoice links to its quotation, has only the chosen line and keeps its discount and VAT',
    (select source_document_id = qt and discount_pct = 10 and vat_rate = 18 and total = 531000 from public.documents where id = inv));
  inv2 := public.convert_document(qt, 'invoice');
  perform pg_temp.check('the second invoice takes only what is not yet invoiced', (select total = 3823200 from public.documents where id = inv2) and (select count(*) from public.document_lines where document_id = inv2) = 1);
  perform pg_temp.check('nothing is left to invoice', pg_temp.raises(format('select public.convert_document(%L, %L)', qt, 'invoice'), 'nothing_left'));

  r := public.issue_document(inv);
  perform pg_temp.check('the invoice is numbered and due after the customer''s terms', r ->> 'number' = 'INV-' || y || '-0001'
    and (select due_date = issue_date + 14 from public.documents where id = inv));

  -- Delivery note from the invoice.
  dn := public.convert_document(inv, 'delivery_note');
  perform pg_temp.check('a delivery note needs the receiver', pg_temp.raises(format('select public.mark_document(%L, %L, %L::jsonb)', dn, 'delivered', '{}'), 'receiver_required'));
  perform public.mark_document(dn, 'delivered', jsonb_build_object('received_by', 'J. Mollel, stores'));
  perform pg_temp.check('the delivery note is delivered, numbered and records the receiver', (select status = 'delivered' and number = 'DN-' || y || '-0001' and delivered_to = 'J. Mollel, stores' from public.documents where id = dn));

  -- Credit note: the accountant drafts, only an approver approves.
  cn := public.convert_document(inv, 'credit_note');
  perform pg_temp.check('the accountant cannot approve a credit note', pg_temp.raises(format('select public.issue_document(%L)', cn), 'permission_denied'));
  perform pg_temp.as_user(fm);
  r := public.issue_document(cn);
  perform pg_temp.check('the finance manager approves it and it is numbered', r ->> 'status' = 'approved' and r ->> 'number' = 'CN-' || y || '-0001');

  -- Void: approvers only, with a reason.
  r := public.issue_document(inv2);
  perform pg_temp.as_user(acc);
  perform pg_temp.check('the accountant cannot void', pg_temp.raises(format('select public.void_document(%L, %L)', inv2, 'wrong price'), 'permission_denied'));
  perform pg_temp.as_user(fm);
  perform pg_temp.check('voiding needs a reason', pg_temp.raises(format('select public.void_document(%L, %L)', inv2, ' '), 'reason_required'));
  perform public.void_document(inv2, 'Wrong price');
  perform pg_temp.check('a voided invoice keeps its number', (select status = 'void' and number = 'INV-' || y || '-0002' and void_reason = 'Wrong price' from public.documents where id = inv2));

  -- History
  perform pg_temp.check('the history records what happened', (select count(*) from public.document_events where document_id = qt and event in ('created', 'sent', 'accepted', 'converted')) >= 4);

  -- Sales officer: own records only; may not make invoices.
  perform pg_temp.as_user(sales);
  perform pg_temp.check('a sales officer does not see others'' quotations', not exists (select 1 from public.documents where id = qt));
  perform pg_temp.check('a sales officer may not make an invoice', pg_temp.raises(format('select public.save_document(null, %L::jsonb, %L::jsonb)', jsonb_build_object('type', 'invoice', 'customer_id', cust), '[{"description":"x","unit_price":1}]'), 'permission_denied'));
  perform pg_temp.check('a sales officer does not see others'' customers', not exists (select 1 from public.customers where id = cust));
  perform pg_temp.as_user(acc);
  select count(*) into n from public.documents where type = 'quotation';
  perform pg_temp.check('the accountant sees all quotations', n >= 2);

  -- Draft delete
  sq := public.save_document(null, jsonb_build_object('type', 'invoice', 'customer_id', cust), '[{"description":"Draft line","unit_price":1000}]'::jsonb);
  perform public.soft_delete('documents', sq);
  perform pg_temp.check('a draft can be deleted', not exists (select 1 from public.documents where id = sq));

  -- Public link
  perform pg_temp.as_admin();
  select to_jsonb(public_token) into r from public.documents where id = inv;
  perform set_config('role', 'anon', true);
  r := public.public_document(r #>> '{}');
  perform pg_temp.check('the public link shows the invoice without its internal note', r -> 'document' ->> 'number' = 'INV-' || y || '-0001' and not (r -> 'document' ? 'internal_note') and jsonb_array_length(r -> 'lines') = 1);
  perform pg_temp.check('a wrong token shows nothing', public.public_document(repeat('a', 64)) is null);
  perform pg_temp.as_admin();
  perform pg_temp.check('opening the link is recorded as viewed', (select viewed_at is not null from public.documents where id = inv) and exists (select 1 from public.document_events where document_id = inv and event = 'viewed'));
end $t$;

select 'SALES TESTS PASSED' as result;

rollback;
select '02_sales_tests.sql: all checks passed. Nothing was saved.' as result;
