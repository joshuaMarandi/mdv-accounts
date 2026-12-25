-- Documents v2: document discount and VAT setting, quotation Accept / Reject without sign-in,
-- revisions, the invoice made on acceptance, signatures, payments flowing into invoices and project
-- funds, and fund requests that take money from another project with the director's (CEO's) approval.
-- Runs on its own: paste the whole file into the Supabase SQL Editor and Run, or `npm run test:db`.
-- It makes its own test users and data inside one transaction and rolls it all back at the end,
-- so nothing is saved. A failed check stops with 'FAILED: <what>'.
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

do $f$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
begin
  perform pg_temp.as_admin();
  update public.companies set vat_enabled = true, vat_rate = 18 where id = co;
  insert into auth.users (id, email, raw_user_meta_data) values
    ('d6000000-0000-4000-8000-000000000001', 'ceo6@mdv.test', jsonb_build_object('full_name', 'Chiku CEO', 'company_id', co)),
    ('e6000000-0000-4000-8000-000000000002', 'fm6@mdv.test', jsonb_build_object('full_name', 'Fumo Finance', 'company_id', co)),
    ('e6000000-0000-4000-8000-000000000003', 'acc6@mdv.test', jsonb_build_object('full_name', 'Amani Accountant', 'company_id', co));
  insert into public.user_roles (user_id, role_id) values
    ('d6000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001'),
    ('e6000000-0000-4000-8000-000000000002', 'b0000000-0000-4000-8000-000000000002'),
    ('e6000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003');
  update public.profiles set signature_image = 'data:image/png;base64,iVBORw0KGgo=', job_title = 'Accountant' where id = 'e6000000-0000-4000-8000-000000000003';
end $f$;

do $t$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
  ceo uuid := 'd6000000-0000-4000-8000-000000000001';
  fm uuid := 'e6000000-0000-4000-8000-000000000002';
  acc uuid := 'e6000000-0000-4000-8000-000000000003';
  general uuid := 'c0000000-0000-4000-8000-000000000001';
  fms uuid := 'c0000000-0000-4000-8000-000000000002';
  dereva uuid := 'c0000000-0000-4000-8000-000000000003';
  ukaguzi uuid := 'c0000000-0000-4000-8000-000000000004';
  cust uuid; qt uuid; qt2 uuid; inv uuid; wo uuid; pay uuid; fr uuid; fr2 uuid;
  tok text; tok2 text; num text;
  r jsonb;
  v text;
  n integer;
  before_fms numeric; before_dereva numeric; before_ukaguzi numeric;
begin
  perform pg_temp.as_user(acc);
  insert into public.customers (company_id, name, email) values (co, 'Arusha Logistics', 'ap@arusha.test') returning id into cust;

  -- A new quotation is announced to the office mailbox, without the PDF and without a CC copy.
  qt := public.save_document(null, jsonb_build_object('type', 'quotation', 'customer_id', cust, 'project_id', fms, 'discount_pct', 5),
    jsonb_build_array(jsonb_build_object('description', 'Drivers for one month', 'quantity', 4, 'unit', 'Drivers', 'unit_price', 250000),
                      jsonb_build_object('description', 'Reflective vests', 'quantity', 10, 'unit', 'Pcs', 'unit_price', 15000)));
  perform pg_temp.check('a new quotation emails the office', exists (select 1 from public.message_outbox where document_id = qt and template = 'quotation_created'
    and recipient = 'info@mdvfleet.co.tz' and (data ->> 'attach')::boolean = false and (data ->> 'no_cc')::boolean));
  -- Total 1,150,000; discount 5% 57,500; after 1,092,500; VAT 18% 196,650; grand total 1,289,150.
  perform pg_temp.check('the total card: total, discount, after discount, VAT, grand total',
    (select subtotal = 1150000 and discount_total = 57500 and subtotal - discount_total = 1092500 and vat_total = 196650 and total = 1289150 from public.documents where id = qt));
  perform pg_temp.check('units of your own (Drivers, Pcs) are kept on the line', (select count(*) = 2 from public.document_lines where document_id = qt and unit in ('Drivers', 'Pcs')));

  -- Sending: number, Accept / Reject token, signed by the sender.
  r := public.issue_document(qt);
  tok := r ->> 'action_token';
  num := r ->> 'number';
  perform pg_temp.check('a sent quotation has an unguessable Accept / Reject token', length(tok) = 64 and r ->> 'revision' = '1');
  perform pg_temp.check('the sender signs the quotation', (select signed_by = acc and signed_at is not null from public.documents where id = qt));
  -- The signature on every document is the director's, from the company settings (v3).
  perform pg_temp.as_user(ceo);
  perform public.set_director_signature('Chiku CEO', 'data:image/png;base64,iVBORw0KGgo=');
  perform pg_temp.as_user(acc);
  perform pg_temp.check('the public view carries the director''s signature', (public.public_document((select public_token from public.documents where id = qt)) -> 'signer' ->> 'signature') like 'data:image/png%');

  -- The customer, with no sign-in.
  perform pg_temp.as_anon();
  perform pg_temp.check('the customer sees the quotation from the link', (public.quotation_by_action(tok) ->> 'number') = num);
  perform pg_temp.check('a made-up token finds nothing', public.quotation_by_action(repeat('a', 64)) is null);
  perform pg_temp.check('rejecting needs a reason', pg_temp.raises(format('select public.respond_to_quotation(%L, false, %L)', tok, '  '), 'reason_required'));
  r := public.respond_to_quotation(tok, false, 'Price too high for 4 drivers', 'J. Mushi');
  perform pg_temp.check('the rejection is recorded with its reason', r ->> 'status' = 'declined');
  perform pg_temp.check('the link cannot be used again', pg_temp.raises(format('select public.respond_to_quotation(%L, true)', tok), 'already_answered'));
  perform pg_temp.as_user(acc);
  perform pg_temp.check('the quotation shows the rejection and its reason', (select status = 'declined' and response_reason = 'Price too high for 4 drivers' and responded_at is not null from public.documents where id = qt));
  perform pg_temp.check('the history has the customer''s rejection', exists (select 1 from public.document_events where document_id = qt and event = 'declined'
    and detail ->> 'by' = 'customer' and detail ->> 'reason' = 'Price too high for 4 drivers' and detail ->> 'name' = 'J. Mushi'));
  perform pg_temp.check('the owner is told by email', exists (select 1 from public.message_outbox where document_id = qt and template = 'quotation_rejected' and recipient = 'acc6@mdv.test'));

  -- Sent again: the same quotation, the same number, Rev 2; the first revision and its reason kept.
  n := public.revise_quotation(qt);
  perform pg_temp.check('revising makes revision 2 as a draft with the same number', n = 2 and (select status = 'draft' and number = num and revision = 2 and action_token is null from public.documents where id = qt));
  perform pg_temp.check('the first revision is kept with the rejection reason', exists (select 1 from public.document_revisions where document_id = qt and revision = 1
    and response_reason = 'Price too high for 4 drivers' and total = 1289150 and jsonb_array_length(snapshot -> 'lines') = 2));
  perform public.save_document(qt, jsonb_build_object('type', 'quotation', 'customer_id', cust, 'project_id', fms, 'discount_pct', 10),
    jsonb_build_array(jsonb_build_object('description', 'Drivers for one month', 'quantity', 4, 'unit', 'Drivers', 'unit_price', 250000)));
  r := public.issue_document(qt);
  tok2 := r ->> 'action_token';
  perform pg_temp.check('sent again it keeps its number as Rev 2 with a new token', r ->> 'number' = num and r ->> 'revision' = '2' and tok2 <> tok);
  perform pg_temp.check('no second quotation was made', (select count(*) from public.documents where number = num and type = 'quotation') = 1);
  perform pg_temp.as_anon();
  perform pg_temp.check('the old link is dead', public.quotation_by_action(tok) is null);

  -- Accepted: the invoice is made as a draft, with the quotation's discount and VAT.
  r := public.respond_to_quotation(tok2, true, null, 'J. Mushi');
  inv := (r ->> 'invoice_id')::uuid;
  perform pg_temp.as_user(acc);
  perform pg_temp.check('accepting makes the invoice as a draft', (select type = 'invoice' and status = 'draft' and source_document_id = qt and created_by = acc
    and discount_pct = 10 and vat_rate = 18 and subtotal = 1000000 and total = 1062000 from public.documents where id = inv));
  perform pg_temp.check('the quotation is accepted', (select status = 'accepted' from public.documents where id = qt));
  perform pg_temp.check('accepting twice is refused', pg_temp.raises(format('select public.respond_to_quotation(%L, true)', tok2), 'already_answered'));

  -- Accepted by staff: one draft invoice, never two.
  qt2 := public.save_document(null, jsonb_build_object('type', 'quotation', 'customer_id', cust), jsonb_build_array(jsonb_build_object('description', 'Inspection', 'quantity', 2, 'unit', 'inspection', 'unit_price', 50000)));
  perform public.issue_document(qt2);
  perform public.mark_document(qt2, 'accepted');
  perform pg_temp.check('only a rejected quotation can be revised', pg_temp.raises(format('select public.revise_quotation(%L)', qt2), 'illegal_transition'));
  perform pg_temp.check('marking a quotation accepted makes one draft invoice', (select count(*) = 1 from public.documents where source_document_id = qt2 and type = 'invoice' and status = 'draft'));

  -- The draft invoice can be changed; once sent it is Pending (sent) and locked.
  perform public.save_document(inv, jsonb_build_object('type', 'invoice', 'customer_id', cust, 'project_id', fms, 'discount_pct', 10),
    jsonb_build_array(jsonb_build_object('description', 'Drivers for one month', 'quantity', 4, 'unit', 'Drivers', 'unit_price', 250000),
                      jsonb_build_object('description', 'Fuel advance', 'quantity', 1, 'unit', 'item', 'unit_price', 100000)));
  perform pg_temp.check('a draft invoice is edited and keeps the quotation''s VAT', (select subtotal = 1100000 and total = 1168200 from public.documents where id = inv));
  perform public.issue_document(inv);
  perform pg_temp.check('a sent invoice is locked', pg_temp.raises(format('select public.save_document(%L, %L::jsonb, %L::jsonb)', inv, jsonb_build_object('type', 'invoice', 'customer_id', cust), '[{"description":"x"}]'), 'document_locked'));

  -- Payments move the invoice and the project's funds on their own.
  select received into before_fms from public.project_funds(current_date, current_date) where project_id = fms;
  pay := public.record_payment(jsonb_build_object('customer_id', cust, 'amount', 500000, 'method', 'bank', 'reference', 'TT-1'), jsonb_build_array(jsonb_build_object('invoice_id', inv, 'amount', 500000)), true);
  perform pg_temp.check('a part payment makes the invoice partly paid', (select status = 'partly_paid' and paid_total = 500000 and balance = 668200 from public.documents where id = inv));
  perform pg_temp.check('the payment counts for the invoice''s project', (select project_id = fms from public.payments where id = pay)
    and (select received = before_fms + 500000 from public.project_funds(current_date, current_date) where project_id = fms));
  perform public.record_payment(jsonb_build_object('customer_id', cust, 'amount', 668200, 'method', 'mpesa', 'reference', 'MP-2'), jsonb_build_array(jsonb_build_object('invoice_id', inv, 'amount', 668200)), true);
  perform pg_temp.check('the rest makes it fully paid', (select status = 'paid' and balance = 0 from public.documents where id = inv));

  -- Sales by product share the document discount and VAT.
  perform pg_temp.check('sales by product use the document discount', exists (select 1 from public.sales_report(current_date, current_date, 'product')
    where label = 'Fuel advance' and net = 90000 and vat = 16200));

  -- A write-off carries no VAT on top.
  perform pg_temp.as_user(fm);
  qt2 := public.save_document(null, jsonb_build_object('type', 'invoice', 'customer_id', cust), jsonb_build_array(jsonb_build_object('description', 'Bad debt test', 'quantity', 1, 'unit_price', 100000)));
  perform public.issue_document(qt2);
  wo := public.write_off_invoice(qt2, 118000, 'Customer closed');
  perform pg_temp.check('a write-off is the amount owed, with no VAT on top', (select vat_rate = 0 and total = 118000 from public.documents where id = wo)
    and (select status = 'paid' and balance = 0 from public.documents where id = qt2));

  -- Fund requests across projects.
  perform pg_temp.as_user(acc);
  perform public.record_payment(jsonb_build_object('customer_id', cust, 'project_id', dereva, 'amount', 3000000, 'method', 'cash'), null, true);
  select available into before_ukaguzi from public.project_balances() where project_id = ukaguzi;
  select available into before_dereva from public.project_balances() where project_id = dereva;
  perform pg_temp.check('project balances are listed', before_dereva >= 3000000);
  perform pg_temp.check('a request bigger than the project holds needs a source project',
    pg_temp.raises(format('insert into public.fund_requests (company_id, project_id, purpose, amount) values (%L, %L, %L, %s)', co, ukaguzi, 'Inspection rig', before_ukaguzi + 1000000), 'source_required'));
  perform pg_temp.check('the source cannot be the same project',
    pg_temp.raises(format('insert into public.fund_requests (company_id, project_id, source_project_id, purpose, amount) values (%L, %L, %L, %L, %s)', co, ukaguzi, ukaguzi, 'Inspection rig', before_ukaguzi + 1000000), 'bad_source'));
  perform pg_temp.check('the source must hold enough',
    pg_temp.raises(format('insert into public.fund_requests (company_id, project_id, source_project_id, purpose, amount) values (%L, %L, %L, %L, %s)', co, ukaguzi, dereva, 'Inspection rig', greatest(before_ukaguzi, 0) + before_dereva + 1), 'source_short'));
  insert into public.fund_requests (company_id, project_id, source_project_id, purpose, amount) values (co, ukaguzi, dereva, 'Inspection rig', greatest(before_ukaguzi, 0) + 1000000) returning id into fr;
  perform pg_temp.check('it goes to the CEO', (select status = 'awaiting_ceo' and needs_ceo from public.fund_requests where id = fr));
  perform pg_temp.as_user(fm);
  perform pg_temp.check('the finance manager cannot approve it', pg_temp.raises(format('select public.decide_fund_request(%L, true)', fr), 'permission_denied'));
  perform pg_temp.check('nobody adds or changes a project transfer by hand',
    not has_table_privilege('authenticated', 'public.project_transfers', 'insert') and not has_table_privilege('authenticated', 'public.project_transfers', 'update'));
  perform pg_temp.as_user(ceo);
  v := public.decide_fund_request(fr, true);
  perform pg_temp.check('the CEO approves it', v = 'approved' and (select approved_by = ceo and transfer_id is not null from public.fund_requests where id = fr));
  perform pg_temp.check('the shortfall moved from the source project', (select from_project_id = dereva and to_project_id = ukaguzi and amount = 1000000 + greatest(-before_ukaguzi, 0)
    from public.project_transfers where fund_request_id = fr));
  perform pg_temp.check('the balances moved', (select available = before_dereva - 1000000 - greatest(-before_ukaguzi, 0) from public.project_balances() where project_id = dereva)
    and (select available = greatest(before_ukaguzi, 0) + 1000000 from public.project_balances() where project_id = ukaguzi));
  perform pg_temp.check('project funds show the transfers', (select transferred_in > 0 from public.project_funds(current_date, current_date) where project_id = ukaguzi)
    and (select transferred_out > 0 from public.project_funds(current_date, current_date) where project_id = dereva));

  -- Rejected by the CEO: nothing moves.
  perform pg_temp.as_user(acc);
  select available into before_dereva from public.project_balances() where project_id = dereva;
  select available into before_ukaguzi from public.project_balances() where project_id = ukaguzi;
  insert into public.fund_requests (company_id, project_id, source_project_id, purpose, amount) values (co, ukaguzi, dereva, 'Second rig', before_ukaguzi + 500000) returning id into fr2;
  perform pg_temp.as_user(ceo);
  perform pg_temp.check('rejecting needs a reason', pg_temp.raises(format('select public.decide_fund_request(%L, false, %L)', fr2, ''), 'reason_required'));
  v := public.decide_fund_request(fr2, false, 'Not this quarter');
  perform pg_temp.check('a rejected request moves nothing', v = 'rejected' and not exists (select 1 from public.project_transfers where fund_request_id = fr2)
    and (select available = before_dereva from public.project_balances() where project_id = dereva));

  -- A request the project can cover goes the usual way (finance manager first).
  perform pg_temp.as_user(acc);
  insert into public.fund_requests (company_id, project_id, source_project_id, purpose, amount) values (co, dereva, ukaguzi, 'Fuel', 1000) returning id into fr2;
  perform pg_temp.check('a covered request goes to the finance manager and needs no source', (select status = 'submitted' and not needs_ceo and source_project_id is null from public.fund_requests where id = fr2));
  perform pg_temp.as_admin();
end $t$;

select 'DOCUMENTS V2 TESTS PASSED' as result;

rollback;
select '06_documents_v2_tests.sql: all checks passed. Nothing was saved.' as result;
