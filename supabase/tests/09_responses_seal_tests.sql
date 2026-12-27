-- Customer responses (Accept, Reject, Received) emailed to the responsible people, the company seal, the
-- company name, and the activity feed that never shows a user their own action. Rolled back.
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
-- Expect the statement to fail with this SQLSTATE.
create or replace function pg_temp.fails(p_sql text, p_state text) returns boolean language plpgsql as $$
begin
  execute p_sql;
  return false;
exception when others then
  return sqlstate = p_state;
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
    ('d9000000-0000-4000-8000-000000000001', 'dir9@mdv.test', jsonb_build_object('full_name', 'Dina Director', 'company_id', co)),
    ('e9000000-0000-4000-8000-000000000003', 'acc9@mdv.test', jsonb_build_object('full_name', 'Ali Accountant', 'company_id', co)),
    ('f9000000-0000-4000-8000-000000000004', 'fin9@mdv.test', jsonb_build_object('full_name', 'Fatma Finance', 'company_id', co));
  insert into public.user_roles (user_id, role_id) values
    ('d9000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001'),
    ('e9000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003'),
    ('f9000000-0000-4000-8000-000000000004', 'b0000000-0000-4000-8000-000000000002');
end $f$;

do $t$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
  dir uuid := 'd9000000-0000-4000-8000-000000000001';
  acc uuid := 'e9000000-0000-4000-8000-000000000003';
  fin uuid := 'f9000000-0000-4000-8000-000000000004';
  cust uuid; k1 uuid; qt uuid; inv uuid; w uuid;
  tok text; r jsonb; cur bigint;
begin
  perform pg_temp.check('the company name is MDV Vehicle Fleet Company Limited', (select legal_name = 'MDV Vehicle Fleet Company Limited' from public.companies where id = co));

  -- The seal, kept in the settings.
  perform pg_temp.as_user(acc);
  perform pg_temp.check('only someone who may change the company sets the seal', pg_temp.raises('select public.set_company_seal(''data:image/png;base64,AAAA'')', 'permission_denied'));
  perform pg_temp.as_user(dir);
  perform public.set_director_signature('Dina Director', 'data:image/png;base64,iVBORw0KGgo=');
  perform public.set_company_seal('data:image/png;base64,c2VhbA==');
  perform pg_temp.check('the seal is saved next to the signature', (select seal_image like 'data:image/png%' and signature_image is not null from public.company_director where company_id = co));
  perform pg_temp.check('a seal must be an image', pg_temp.raises('select public.set_company_seal(''nope'')', 'bad_seal'));

  -- Who else is told: a user, and a role (finance manager).
  w := public.add_response_watcher(null, 'b0000000-0000-4000-8000-000000000002');
  perform pg_temp.check('the same role is added once', public.add_response_watcher(null, 'b0000000-0000-4000-8000-000000000002') = w);
  perform pg_temp.check('a user or a role, not both', pg_temp.raises(format('select public.add_response_watcher(%L, %L)', dir, 'b0000000-0000-4000-8000-000000000002'), 'choose_one'));
  perform public.add_response_watcher(dir, null);
  perform pg_temp.as_user(acc);
  perform pg_temp.check('an accountant cannot change who is told', pg_temp.raises(format('select public.add_response_watcher(%L, null)', acc), 'permission_denied'));

  -- A quotation by the accountant, accepted from the link: the accountant, the director and finance are told.
  insert into public.customers (company_id, kind, name, email) values (co, 'company', 'Arusha Movers Ltd', 'office@arusha.test') returning id into cust;
  insert into public.customer_contacts (company_id, customer_id, name, email, receives_email, documents) values (co, cust, 'William Laizer', 'william@arusha.test', true, array['quotation', 'invoice']) returning id into k1;
  select (public.activity_since(null) ->> 'last')::bigint into cur;
  qt := public.save_document(null, jsonb_build_object('type', 'quotation', 'customer_id', cust, 'subject', 'Fleet tracking'),
    jsonb_build_array(jsonb_build_object('description', 'Tracker', 'quantity', 2, 'unit', 'Pcs', 'unit_price', 150000)));
  perform public.issue_document(qt);
  tok := public.quotation_recipient(qt, 'william@arusha.test', 'William Laizer', k1);
  perform pg_temp.as_anon();
  perform public.respond_to_quotation(tok, true);
  perform pg_temp.as_admin();
  perform pg_temp.check('the responsible people are emailed about the acceptance', (select count(distinct recipient) from public.message_outbox
    where document_id = qt and template = 'quotation_accepted' and recipient in ('acc9@mdv.test', 'dir9@mdv.test', 'fin9@mdv.test')) = 3);
  perform pg_temp.check('the email names the customer', exists (select 1 from public.message_outbox where document_id = qt and template = 'quotation_accepted'
    and body_text like '%William Laizer (Arusha Movers Ltd)%'));

  -- The pop-up: everyone sees the customer's acceptance.
  perform pg_temp.as_user(acc);
  r := public.activity_since(cur);
  perform pg_temp.check('others see the customer''s acceptance with the customer''s name', exists (select 1 from jsonb_array_elements(r -> 'items') x
    where x ->> 'message' like 'Arusha Movers Ltd accepted quotation%'));

  -- The invoice made from it: sent, then "Received" from the link, once.
  inv := (select id from public.documents where source_document_id = qt and type = 'invoice');
  perform pg_temp.check('a draft invoice has no Received link', pg_temp.raises(format('select public.invoice_recipient(%L, %L)', inv, 'william@arusha.test'), 'not_open'));
  perform public.issue_document(inv);
  tok := public.invoice_recipient(inv, 'william@arusha.test', 'William Laizer', k1);
  perform pg_temp.check('the invoice link is the same for the same address', public.invoice_recipient(inv, 'william@arusha.test', 'William Laizer', k1) = tok);
  perform pg_temp.as_anon();
  r := public.invoice_by_receipt_token(tok);
  perform pg_temp.check('the link shows the invoice to its recipient', r ->> 'recipient' = 'William Laizer' and r ->> 'received_at' is null);
  perform pg_temp.check('a quotation link does not open an invoice', public.quotation_by_action(tok) is null);
  perform public.confirm_invoice_receipt(tok);
  perform pg_temp.check('a second click is told it was already confirmed', pg_temp.raises(format('select public.confirm_invoice_receipt(%L)', tok), 'already_received'));
  perform pg_temp.as_admin();
  perform pg_temp.check('receipt is recorded by name', (select received_by = 'William Laizer' and received_at is not null from public.documents where id = inv));
  perform pg_temp.check('the history says who confirmed receipt', exists (select 1 from public.document_events where document_id = inv and event = 'received' and detail ->> 'name' = 'William Laizer'));
  perform pg_temp.check('the responsible people are emailed about the receipt', (select count(*) from public.message_outbox where document_id = inv and template = 'invoice_received') = 3);

  -- Rejection: the reason goes in the email.
  perform pg_temp.as_user(acc);
  qt := public.save_document(null, jsonb_build_object('type', 'quotation', 'customer_id', cust),
    jsonb_build_array(jsonb_build_object('description', 'Inspection', 'quantity', 1, 'unit', 'Pcs', 'unit_price', 80000)));
  perform public.issue_document(qt);
  tok := public.quotation_recipient(qt, 'william@arusha.test', 'William Laizer', k1);
  perform pg_temp.as_anon();
  perform public.respond_to_quotation(tok, false, 'Too expensive');
  perform pg_temp.as_admin();
  perform pg_temp.check('the rejection email carries the reason', (select count(*) from public.message_outbox where document_id = qt and template = 'quotation_rejected' and body_text like '%Reason: Too expensive') = 3);

  -- Own actions are not shown back: the accountant marks one accepted; the director sees it, the accountant does not.
  perform pg_temp.as_user(acc);
  select (public.activity_since(null) ->> 'last')::bigint into cur;
  qt := public.save_document(null, jsonb_build_object('type', 'quotation', 'customer_id', cust),
    jsonb_build_array(jsonb_build_object('description', 'Training', 'quantity', 1, 'unit', 'Drivers', 'unit_price', 50000)));
  perform public.issue_document(qt);
  perform public.mark_document(qt, 'accepted');
  perform pg_temp.check('the user who acted is not shown their own action', jsonb_array_length(public.activity_since(cur) -> 'items') = 0);
  perform pg_temp.as_user(dir);
  perform pg_temp.check('others see it with the name', exists (select 1 from jsonb_array_elements(public.activity_since(cur) -> 'items') x where x ->> 'message' like 'Ali Accountant marked quotation % as accepted'));

  -- The public view of an invoice carries the seal; a quotation's does not.
  perform pg_temp.as_admin();
  select public_token into tok from public.documents where id = inv;
  perform pg_temp.as_anon();
  perform pg_temp.check('an invoice shows the seal with the signature', (public.public_document(tok) -> 'signer' ->> 'seal') like 'data:image/png%');
  perform pg_temp.as_admin();
  select public_token into tok from public.documents where id = qt;
  perform pg_temp.as_anon();
  perform pg_temp.check('a quotation has no seal', (public.public_document(tok) -> 'signer' ->> 'seal') is null);
  perform pg_temp.as_admin();
end $t$;

select 'RESPONSES AND SEAL TESTS PASSED' as result;

rollback;
select '09_responses_seal_tests.sql: all checks passed. Nothing was saved.' as result;
