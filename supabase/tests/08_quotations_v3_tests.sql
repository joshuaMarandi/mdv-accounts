-- Quotations v3: the director's signature, 7-day validity, contacts with their own email settings,
-- one Accept / Reject link per recipient (answers recorded by name), every opening recorded, and an
-- accepted quotation never sent again. Runs on its own (SQL Editor or `npm run test:db`); rolled back.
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
    ('d8000000-0000-4000-8000-000000000001', 'dir8@mdv.test', jsonb_build_object('full_name', 'Dina Director', 'company_id', co)),
    ('e8000000-0000-4000-8000-000000000003', 'acc8@mdv.test', jsonb_build_object('full_name', 'Ali Accountant', 'company_id', co));
  insert into public.user_roles (user_id, role_id) values
    ('d8000000-0000-4000-8000-000000000001', 'b0000000-0000-4000-8000-000000000001'),
    ('e8000000-0000-4000-8000-000000000003', 'b0000000-0000-4000-8000-000000000003');
end $f$;

do $t$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
  dir uuid := 'd8000000-0000-4000-8000-000000000001';
  acc uuid := 'e8000000-0000-4000-8000-000000000003';
  fms uuid := 'c0000000-0000-4000-8000-000000000002';
  cust uuid; person uuid; k1 uuid; k2 uuid; k3 uuid; qt uuid; qt2 uuid;
  pub text; tok_main text; tok1 text; tok2 text;
  list jsonb; r jsonb;
begin
  -- The director's signature, kept in the settings.
  perform pg_temp.as_user(acc);
  perform pg_temp.check('only someone who may change the company sets the signature',
    pg_temp.raises('select public.set_director_signature(''X'', ''data:image/png;base64,AAAA'')', 'permission_denied'));
  perform pg_temp.as_user(dir);
  perform public.set_director_signature('Dina Director', 'data:image/png;base64,iVBORw0KGgo=');
  perform pg_temp.check('the director''s signature is saved', (select signature_image like 'data:image/png%' and name = 'Dina Director' from public.company_director where company_id = co));
  perform pg_temp.check('a signature must be an image', pg_temp.raises('select public.set_director_signature(''X'', ''not an image'')', 'bad_signature'));

  -- A company with three contacts and their own settings; a personal customer with none.
  perform pg_temp.as_user(acc);
  insert into public.customers (company_id, kind, name, email) values (co, 'company', 'Moshi Haulage Ltd', 'office@moshi.test') returning id into cust;
  insert into public.customers (company_id, kind, name, email) values (co, 'person', 'Neema Said', 'neema@person.test') returning id into person;
  insert into public.customer_contacts (company_id, customer_id, name, email, receives_email, documents) values (co, cust, 'Juma Mollel', 'juma@moshi.test', true, array['quotation', 'invoice']) returning id into k1;
  insert into public.customer_contacts (company_id, customer_id, name, email, receives_email, documents) values (co, cust, 'Rehema Kweka', 'rehema@moshi.test', true, array['invoice', 'receipt']) returning id into k2;
  insert into public.customer_contacts (company_id, customer_id, name, email, receives_email, documents) values (co, cust, 'Baraka Mushi', 'baraka@moshi.test', false, array['quotation']) returning id into k3;
  list := public.customer_recipients(cust, 'quotation');
  perform pg_temp.check('a quotation goes only to the contacts set to get quotations by email', jsonb_array_length(list) = 1 and list -> 0 ->> 'email' = 'juma@moshi.test');
  list := public.customer_recipients(cust, 'receipt');
  perform pg_temp.check('a receipt goes to the contacts set to get receipts', jsonb_array_length(list) = 1 and list -> 0 ->> 'name' = 'Rehema Kweka');
  list := public.customer_recipients(cust, 'invoice');
  perform pg_temp.check('an invoice goes to the two invoice contacts, not the company address', jsonb_array_length(list) = 2 and not list @> '[{"email":"office@moshi.test"}]');
  list := public.customer_recipients(person, 'quotation');
  perform pg_temp.check('a personal customer gets documents at their own address', jsonb_array_length(list) = 1 and list -> 0 ->> 'email' = 'neema@person.test');
  perform pg_temp.check('contacts only take known documents',
    pg_temp.fails(format('insert into public.customer_contacts (company_id, customer_id, name, documents) values (%L, %L, %L, %L)', co, cust, 'X', '{statement}'), '23514'));

  -- Valid for 7 days, filled in.
  qt := public.save_document(null, jsonb_build_object('type', 'quotation', 'customer_id', cust, 'project_id', fms),
    jsonb_build_array(jsonb_build_object('description', 'Fleet tracking', 'quantity', 3, 'unit', 'vehicle', 'unit_price', 120000)));
  perform pg_temp.check('a new quotation is valid for 7 days', (select valid_until = issue_date + 7 from public.documents where id = qt));

  -- Sending: one link per recipient.
  r := public.issue_document(qt);
  tok_main := r ->> 'action_token';
  tok1 := public.quotation_recipient(qt, 'Juma@Moshi.test', 'Juma Mollel', k1);
  tok2 := public.quotation_recipient(qt, 'extra@moshi.test', null, null);
  perform pg_temp.check('each recipient has their own link', length(tok1) = 64 and tok1 <> tok2 and tok1 <> tok_main);
  perform pg_temp.check('the same address gets the same link again', public.quotation_recipient(qt, 'juma@moshi.test', 'Juma Mollel', k1) = tok1);
  pub := (select public_token from public.documents where id = qt);

  -- Opening is recorded, with who and how.
  perform pg_temp.as_anon();
  r := public.quotation_by_action(tok1);
  perform pg_temp.check('the link knows who it was sent to', r ->> 'recipient' = 'Juma Mollel' and r ->> 'customer' = 'Moshi Haulage Ltd');
  perform public.quotation_by_action(tok1);
  perform public.public_document(pub, 'qr');
  perform public.public_document(pub, 'pdf');
  perform pg_temp.as_user(acc);
  perform pg_temp.check('opening from the email is recorded by name, once a minute', (select count(*) from public.document_events where document_id = qt and event = 'viewed'
    and detail ->> 'via' = 'email' and detail ->> 'name' = 'Juma Mollel') = 1);
  perform pg_temp.check('the recipient''s openings are counted', (select open_count = 2 and opened_at is not null from public.document_recipients where action_token = tok1));
  perform pg_temp.check('opening from the QR code and downloading are recorded', exists (select 1 from public.document_events where document_id = qt and event = 'viewed' and detail ->> 'via' = 'qr')
    and exists (select 1 from public.document_events where document_id = qt and event = 'viewed' and detail ->> 'via' = 'pdf'));
  perform pg_temp.check('the public view carries the director''s signature, not the sender''s', (public.public_document(pub) -> 'signer' ->> 'name') = 'Dina Director');

  -- Accepted by name from the recipient's link.
  perform pg_temp.as_anon();
  r := public.respond_to_quotation(tok1, true);
  perform pg_temp.check('the second link cannot answer again', pg_temp.raises(format('select public.respond_to_quotation(%L, false, %L)', tok2, 'Too late'), 'already_answered'));
  perform pg_temp.as_user(acc);
  perform pg_temp.check('the quotation is accepted by the contact''s name', (select status = 'accepted' and responded_by = 'Juma Mollel' and responded_at is not null from public.documents where id = qt));
  perform pg_temp.check('the history names the contact and the company', exists (select 1 from public.document_events where document_id = qt and event = 'accepted'
    and detail ->> 'name' = 'Juma Mollel' and detail ->> 'customer' = 'Moshi Haulage Ltd' and detail ->> 'email' = 'juma@moshi.test'));
  perform pg_temp.check('an accepted quotation is not sent again', pg_temp.raises(format('select public.issue_document(%L)', qt), 'already_accepted'));

  -- Rejected: by name, with the reason; it must be revised before it is sent again.
  qt2 := public.save_document(null, jsonb_build_object('type', 'quotation', 'customer_id', cust),
    jsonb_build_array(jsonb_build_object('description', 'Inspection', 'quantity', 1, 'unit', 'inspection', 'unit_price', 80000)));
  perform public.issue_document(qt2);
  tok1 := public.quotation_recipient(qt2, 'juma@moshi.test', 'Juma Mollel', k1);
  perform pg_temp.as_anon();
  perform public.respond_to_quotation(tok1, false, 'We found a cheaper offer');
  perform pg_temp.as_user(acc);
  perform pg_temp.check('the rejection keeps who and why', (select status = 'declined' and responded_by = 'Juma Mollel' and response_reason = 'We found a cheaper offer' from public.documents where id = qt2));
  perform pg_temp.check('a rejected quotation is revised before it is sent again', pg_temp.raises(format('select public.issue_document(%L)', qt2), 'revise_first'));
  perform public.revise_quotation(qt2);
  perform pg_temp.check('revising clears who answered and fills the 7 days again', (select responded_by is null and valid_until = issue_date + 7 from public.documents where id = qt2));
  r := public.issue_document(qt2);
  perform pg_temp.as_anon();
  perform pg_temp.check('the old recipient link is dead after the revision', public.quotation_by_action(tok1) is null);
  perform pg_temp.as_user(acc);
  tok2 := public.quotation_recipient(qt2, 'juma@moshi.test', 'Juma Mollel', k1);
  perform pg_temp.check('the new revision gives a new link', tok2 <> tok1);

  -- Staff record an answer: the name given, else the customer.
  perform public.mark_document(qt2, 'accepted');
  perform pg_temp.check('marked accepted by staff: the customer''s name is kept', (select responded_by = 'Moshi Haulage Ltd' from public.documents where id = qt2)
    and exists (select 1 from public.document_events where document_id = qt2 and event = 'accepted' and detail ->> 'by' = 'staff' and actor_id = acc));
  perform pg_temp.as_admin();
end $t$;

select 'QUOTATIONS V3 TESTS PASSED' as result;

rollback;
select '08_quotations_v3_tests.sql: all checks passed. Nothing was saved.' as result;
