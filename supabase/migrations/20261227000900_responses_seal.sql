-- Customer responses, the company seal and the activity feed:
--   * The company's legal name is "MDV Vehicle Fleet Company Limited" (read from the settings everywhere).
--   * The company seal (muhuri): an image in the settings, printed next to the director's signature on
--     invoices and receipts.
--   * Invoices carry a "Received" link per recipient (no sign-in). The first click records it; the next
--     ones are told it was already confirmed.
--   * When a customer accepts or rejects a quotation, or confirms an invoice was received, the responsible
--     people are emailed: the document's creator plus the users and roles chosen in the settings.
--   * An activity feed of acceptances and approvals, for the pop-ups. Each user is shown what others did,
--     never their own actions (filtered on the server).

-- ---------------------------------------------------------------------------
-- The company name.
-- ---------------------------------------------------------------------------
update public.companies set legal_name = 'MDV Vehicle Fleet Company Limited'
where id = 'a0000000-0000-4000-8000-000000000001'
  and (legal_name is null or trim(legal_name) in ('', 'MDV Company Limited', 'MDV Vehicle Fleet Limited'));

-- ---------------------------------------------------------------------------
-- The company seal, kept with the director's signature.
-- ---------------------------------------------------------------------------
alter table public.company_director add column if not exists seal_image text;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'company_director_seal_check') then
    alter table public.company_director add constraint company_director_seal_check
      check (seal_image is null or (seal_image like 'data:image/%' and length(seal_image) < 1400000));
  end if;
end $$;

create or replace function public.set_company_seal(p_image text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_co uuid := public.my_company_id();
begin
  if v_co is null or not public.has_permission('settings.company', 'edit') then
    raise exception 'You may not change the company seal' using errcode = '42501', hint = 'permission_denied';
  end if;
  if p_image is not null and (p_image not like 'data:image/%' or length(p_image) >= 1400000) then
    raise exception 'The seal must be an image under 1 MB' using errcode = '23514', hint = 'bad_seal';
  end if;
  insert into public.company_director (company_id, seal_image, updated_at, updated_by)
  values (v_co, p_image, now(), auth.uid())
  on conflict (company_id) do update set seal_image = excluded.seal_image, updated_at = now(), updated_by = auth.uid();
end;
$$;
grant execute on function public.set_company_seal(text) to authenticated;

-- ---------------------------------------------------------------------------
-- Who else is told about customer responses: users, or everyone with a role (Settings > Customer responses).
-- ---------------------------------------------------------------------------
insert into public.resources (key, parent_key, name, label_prefix, path, icon, sort_order) values
  ('settings.notifications', 'settings', 'Customer responses', null, '/settings/notifications', null, 908)
on conflict (key) do update set parent_key = excluded.parent_key, name = excluded.name, path = excluded.path, sort_order = excluded.sort_order;

create table if not exists public.response_watchers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  user_id uuid references public.profiles(id) on delete cascade,
  role_id uuid references public.roles(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid,
  check ((user_id is null) <> (role_id is null))
);
create unique index if not exists response_watchers_user_idx on public.response_watchers (company_id, user_id) where user_id is not null;
create unique index if not exists response_watchers_role_idx on public.response_watchers (company_id, role_id) where role_id is not null;
alter table public.response_watchers enable row level security;
drop policy if exists response_watchers_select on public.response_watchers;
create policy response_watchers_select on public.response_watchers for select to authenticated using (company_id = public.my_company_id());
grant select on public.response_watchers to authenticated;
grant all on public.response_watchers to service_role;

create or replace function public.add_response_watcher(p_user uuid default null, p_role uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_co uuid := public.my_company_id();
  v_id uuid;
begin
  if v_co is null or not public.has_permission('settings.notifications', 'edit') then
    raise exception 'You may not change who is told about customer responses' using errcode = '42501', hint = 'permission_denied';
  end if;
  if (p_user is null) = (p_role is null) then
    raise exception 'Choose a user or a role' using errcode = '23514', hint = 'choose_one';
  end if;
  if p_user is not null and not exists (select 1 from public.profiles where id = p_user and company_id = v_co) then
    raise exception 'Not a user of this company' using errcode = '23514', hint = 'not_found';
  end if;
  if p_role is not null and not exists (select 1 from public.roles where id = p_role and (company_id = v_co or company_id is null)) then
    raise exception 'Not a role of this company' using errcode = '23514', hint = 'not_found';
  end if;
  select id into v_id from public.response_watchers where company_id = v_co and (user_id = p_user or role_id = p_role);
  if v_id is not null then return v_id; end if;
  insert into public.response_watchers (company_id, user_id, role_id, created_by) values (v_co, p_user, p_role, auth.uid()) returning id into v_id;
  return v_id;
end;
$$;

create or replace function public.remove_response_watcher(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if public.my_company_id() is null or not public.has_permission('settings.notifications', 'edit') then
    raise exception 'You may not change who is told about customer responses' using errcode = '42501', hint = 'permission_denied';
  end if;
  delete from public.response_watchers where id = p_id and company_id = public.my_company_id();
end;
$$;
grant execute on function public.add_response_watcher(uuid, uuid), public.remove_response_watcher(uuid) to authenticated;

-- The responsible people of a document: whoever made it, plus the users and roles chosen in the settings.
create or replace function public.responsible_people(p_doc uuid)
returns table (email text, full_name text) language sql stable security definer set search_path = public as $$
  with d as (select id, company_id, created_by from public.documents where id = p_doc),
  ids as (
    select d.created_by as uid from d where d.created_by is not null
    union select w.user_id from public.response_watchers w join d on w.company_id = d.company_id where w.user_id is not null
    union select ur.user_id from public.response_watchers w join d on w.company_id = d.company_id join public.user_roles ur on ur.role_id = w.role_id where w.role_id is not null
  )
  select distinct on (lower(trim(p.email))) lower(trim(p.email)), p.full_name
  from ids join public.profiles p on p.id = ids.uid
  where p.is_active and p.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$'
  order by lower(trim(p.email));
$$;
revoke all on function public.responsible_people(uuid) from public, anon, authenticated;

-- Queues the email about a customer's response to every responsible person. The office mailbox is copied
-- on each email by the mailer, as on every email.
create or replace function public.notify_responsible(p_doc uuid, p_template text, p_subject text, p_body text, p_data jsonb)
returns integer language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
  p record;
  n integer := 0;
begin
  select * into d from public.documents where id = p_doc;
  if d.id is null then return 0; end if;
  for p in select * from public.responsible_people(p_doc) loop
    insert into public.message_outbox (company_id, channel, recipient, template, subject, body_text, document_id, data)
    values (d.company_id, 'email', p.email, p_template, p_subject, p_body, d.id, coalesce(p_data, '{}'::jsonb) || jsonb_build_object('attach', false, 'owner', p.full_name));
    n := n + 1;
  end loop;
  return n;
end;
$$;
revoke all on function public.notify_responsible(uuid, text, text, text, jsonb) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Quotation answers from the email link: the responsible people are told of both answers.
-- ---------------------------------------------------------------------------
create or replace function public.respond_to_quotation(p_token text, p_accept boolean, p_reason text default null, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t record;
  d public.documents;
  r public.document_recipients;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_name text;
  v_customer text;
  v_who text;
  v_invoice uuid;
  v_label text;
begin
  select * into t from public.quotation_from_token(p_token);
  if t.doc_id is null then
    raise exception 'This link is not valid' using errcode = 'P0002', hint = 'not_found';
  end if;
  select * into d from public.documents where id = t.doc_id for update;
  if t.recipient_id is not null then select * into r from public.document_recipients where id = t.recipient_id; end if;
  if d.status in ('accepted', 'declined') then
    raise exception 'This quotation was already %', case d.status when 'accepted' then 'accepted' else 'rejected' end using errcode = '23514', hint = 'already_answered';
  end if;
  if d.status <> 'sent' then
    raise exception 'This quotation can no longer be answered' using errcode = '23514', hint = 'not_open';
  end if;
  if not p_accept and v_reason is null then
    raise exception 'Give the reason for rejecting' using errcode = '23514', hint = 'reason_required';
  end if;
  if length(coalesce(v_reason, '')) > 2000 then
    raise exception 'The reason is too long' using errcode = '23514', hint = 'reason_too_long';
  end if;
  v_customer := (select name from public.customers where id = d.customer_id);
  v_name := coalesce(nullif(left(trim(coalesce(p_name, '')), 120), ''), r.name, v_customer);
  v_who := v_name || case when v_name <> v_customer then ' (' || v_customer || ')' else '' end;
  perform set_config('mdv.system', 'on', true);
  update public.documents set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now(), responded_by = v_name,
    response_reason = case when p_accept then null else v_reason end
  where id = d.id;
  perform set_config('mdv.system', 'off', true);
  insert into public.document_events (company_id, document_id, event, detail)
  values (d.company_id, d.id, case when p_accept then 'accepted' else 'declined' end,
    jsonb_strip_nulls(jsonb_build_object('by', 'customer', 'reason', v_reason, 'name', v_name, 'customer', v_customer, 'email', r.email, 'recipient', r.id, 'revision', d.revision)));
  v_label := 'Quotation ' || coalesce(d.number, '') || case when d.revision > 1 then ' (Rev ' || d.revision || ')' else '' end;
  if p_accept then
    v_invoice := public.invoice_from_accepted(d.id);
    perform public.notify_responsible(d.id, 'quotation_accepted', v_label || ' was accepted', v_label || ' was accepted by ' || v_who || '.',
      jsonb_build_object('name', v_name, 'customer', v_customer, 'label', v_label));
  else
    perform public.notify_responsible(d.id, 'quotation_rejected', v_label || ' was rejected', v_label || ' was rejected by ' || v_who || '. Reason: ' || v_reason,
      jsonb_build_object('name', v_name, 'customer', v_customer, 'label', v_label, 'reason', v_reason));
  end if;
  return jsonb_build_object('status', case when p_accept then 'accepted' else 'declined' end, 'invoice_id', v_invoice);
end;
$$;
grant execute on function public.respond_to_quotation(text, boolean, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Invoices: "Received" from the email link (no sign-in), one link per recipient.
-- ---------------------------------------------------------------------------
alter table public.documents add column if not exists received_at timestamptz;
alter table public.documents add column if not exists received_by text;

-- The "Received" link for one recipient of a sent invoice (the same one again for the same address).
create or replace function public.invoice_recipient(p_document uuid, p_email text, p_name text default null, p_contact uuid default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  d public.documents := public.document_for(p_document, 'edit');
  v_email text := lower(trim(coalesce(p_email, '')));
  v_token text;
begin
  if d.type <> 'invoice' or d.status not in ('sent', 'partly_paid', 'paid') then
    raise exception 'Only a sent invoice has a Received link' using errcode = '23514', hint = 'not_open';
  end if;
  if v_email !~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
    raise exception 'Not a valid email address: %', p_email using errcode = '23514', hint = 'bad_email';
  end if;
  select action_token into v_token from public.document_recipients where document_id = d.id and revision = d.revision and email = v_email;
  if v_token is not null then return v_token; end if;
  v_token := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
  insert into public.document_recipients (company_id, document_id, revision, contact_id, name, email, action_token, created_by)
  values (d.company_id, d.id, d.revision, p_contact, nullif(left(trim(coalesce(p_name, '')), 120), ''), v_email, v_token, auth.uid());
  return v_token;
end;
$$;
grant execute on function public.invoice_recipient(uuid, text, text, uuid) to authenticated;

create or replace function public.invoice_from_token(p_token text, out doc_id uuid, out recipient_id uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_token is null or length(p_token) < 32 then return; end if;
  select d.id, r.id into doc_id, recipient_id
  from public.document_recipients r join public.documents d on d.id = r.document_id
  where r.action_token = p_token and d.type = 'invoice' and d.deleted_at is null;
end;
$$;
revoke all on function public.invoice_from_token(text) from public, anon, authenticated;

create or replace function public.invoice_by_receipt_token(p_token text, p_record boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t record;
  d public.documents;
  r public.document_recipients;
begin
  select * into t from public.invoice_from_token(p_token);
  if t.doc_id is null then return null; end if;
  select * into d from public.documents where id = t.doc_id;
  select * into r from public.document_recipients where id = t.recipient_id;
  if p_record then
    perform public.record_document_view(d.id, 'email', r.id);
  end if;
  return jsonb_build_object(
    'number', d.number, 'status', d.status, 'currency', d.currency, 'total', d.total, 'balance', d.balance, 'issue_date', d.issue_date, 'due_date', d.due_date,
    'subject', d.subject, 'received_at', d.received_at, 'received_by', d.received_by, 'public_token', d.public_token, 'recipient', r.name,
    'customer', (select c.name from public.customers c where c.id = d.customer_id),
    'company', (select coalesce(co.legal_name, co.name) from public.companies co where co.id = d.company_id));
end;
$$;

create or replace function public.confirm_invoice_receipt(p_token text, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t record;
  d public.documents;
  r public.document_recipients;
  v_name text;
  v_customer text;
  v_who text;
  v_label text;
begin
  select * into t from public.invoice_from_token(p_token);
  if t.doc_id is null then
    raise exception 'This link is not valid' using errcode = 'P0002', hint = 'not_found';
  end if;
  select * into d from public.documents where id = t.doc_id for update;
  select * into r from public.document_recipients where id = t.recipient_id;
  if d.received_at is not null then
    raise exception 'Receipt of this invoice was already confirmed' using errcode = '23514', hint = 'already_received';
  end if;
  if d.status = 'void' then
    raise exception 'This invoice was cancelled' using errcode = '23514', hint = 'not_open';
  end if;
  v_customer := (select name from public.customers where id = d.customer_id);
  v_name := coalesce(nullif(left(trim(coalesce(p_name, '')), 120), ''), r.name, v_customer);
  v_who := v_name || case when v_name <> v_customer then ' (' || v_customer || ')' else '' end;
  perform set_config('mdv.system', 'on', true);
  update public.documents set received_at = now(), received_by = v_name where id = d.id;
  perform set_config('mdv.system', 'off', true);
  insert into public.document_events (company_id, document_id, event, detail)
  values (d.company_id, d.id, 'received', jsonb_strip_nulls(jsonb_build_object('by', 'customer', 'name', v_name, 'customer', v_customer, 'email', r.email, 'recipient', r.id)));
  v_label := 'Invoice ' || coalesce(d.number, '');
  perform public.notify_responsible(d.id, 'invoice_received', v_label || ': receipt confirmed', v_who || ' confirmed receipt of ' || lower(v_label) || '.',
    jsonb_build_object('name', v_name, 'customer', v_customer, 'label', v_label));
  return jsonb_build_object('status', 'received', 'received_by', v_name);
end;
$$;
grant execute on function public.invoice_by_receipt_token(text, boolean), public.confirm_invoice_receipt(text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The public view: the seal goes with the signature on invoices.
-- ---------------------------------------------------------------------------
create or replace function public.public_document(p_token text, p_via text default null, p_recipient uuid default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into d from public.documents where public_token = p_token and deleted_at is null;
  if d.id is null then return null; end if;
  perform public.record_document_view(d.id, coalesce(p_via, 'link'), p_recipient);
  return jsonb_build_object(
    'document', to_jsonb(d) - 'internal_note' - 'public_token' - 'delivery_signature' - 'action_token',
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.seq) from public.document_lines l where l.document_id = d.id and l.deleted_at is null), '[]'::jsonb),
    'customer', (select jsonb_build_object('name', c.name, 'tin', c.tin, 'vrn', c.vrn, 'address', c.address, 'city', c.city, 'email', c.email, 'phone', c.phone) from public.customers c where c.id = d.customer_id),
    'company', (select to_jsonb(co) - 'settings' || jsonb_build_object('payment_details', co.settings -> 'payment_details') from public.companies co where co.id = d.company_id),
    'project', (select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'logo_url', p.logo_url) from public.projects p where p.id = d.project_id),
    'source', (select jsonb_build_object('type', s.type, 'number', s.number) from public.documents s where s.id = d.source_document_id),
    'signer', (select jsonb_build_object('name', cd.name, 'job_title', null, 'signature', cd.signature_image, 'signed_at', null,
        'seal', case when d.type = 'invoice' then cd.seal_image end)
      from public.company_director cd where cd.company_id = d.company_id));
end;
$$;
grant execute on function public.public_document(text, text, uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The activity feed behind the pop-ups: acceptances and approvals, with who did them.
-- ---------------------------------------------------------------------------
create table if not exists public.activity_feed (
  id bigint generated always as identity primary key,
  company_id uuid not null references public.companies(id),
  actor_id uuid,
  message text not null,
  href text,
  created_at timestamptz not null default now()
);
create index if not exists activity_feed_company_idx on public.activity_feed (company_id, id desc);
alter table public.activity_feed enable row level security;
drop policy if exists activity_feed_select on public.activity_feed;
create policy activity_feed_select on public.activity_feed for select to authenticated using (company_id = public.my_company_id());
grant select on public.activity_feed to authenticated;
grant all on public.activity_feed to service_role;

create or replace function public.activity_money(p_amount numeric, p_currency text)
returns text language sql immutable as $$
  select coalesce(p_currency, 'TZS') || ' ' || to_char(coalesce(p_amount, 0), 'FM999,999,999,990');
$$;

create or replace function public.activity_actor(p_user uuid)
returns text language sql stable security definer set search_path = public as $$
  select coalesce((select nullif(trim(full_name), '') from public.profiles where id = p_user), 'A colleague');
$$;

create or replace function public.activity_add(p_company uuid, p_actor uuid, p_message text, p_href text)
returns void language sql security definer set search_path = public as $$
  insert into public.activity_feed (company_id, actor_id, message, href) values (p_company, p_actor, p_message, p_href);
$$;
revoke all on function public.activity_add(uuid, uuid, text, text) from public, anon, authenticated;

-- Quotations accepted or rejected, invoices confirmed received, credit notes approved.
create or replace function public.activity_from_document_event()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
  v_who text;
  v_doc text;
  v_href text;
  v_msg text;
begin
  if new.event not in ('accepted', 'declined', 'received', 'approved') then return new; end if;
  select * into d from public.documents where id = new.document_id;
  if d.id is null or (new.event = 'approved' and d.type <> 'credit_note') then return new; end if;
  v_doc := lower(public.doc_label(d.type)) || ' ' || coalesce(d.number, '(draft)');
  v_href := '/sales/' || case d.type when 'quotation' then 'quotations' when 'invoice' then 'invoices' when 'credit_note' then 'credit-notes' else 'delivery-notes' end || '/' || d.id;
  if new.actor_id is not null then
    v_who := public.activity_actor(new.actor_id);
    v_msg := case new.event
      when 'accepted' then v_who || ' marked ' || v_doc || ' as accepted'
      when 'declined' then v_who || ' marked ' || v_doc || ' as rejected'
      when 'received' then v_who || ' marked ' || v_doc || ' as received'
      else v_who || ' approved ' || v_doc end;
  else
    v_who := coalesce(nullif(new.detail ->> 'customer', ''), nullif(new.detail ->> 'name', ''), 'The customer');
    v_msg := case new.event
      when 'accepted' then v_who || ' accepted ' || v_doc
      when 'declined' then v_who || ' rejected ' || v_doc
      when 'received' then v_who || ' confirmed receipt of ' || v_doc
      else v_who || ' approved ' || v_doc end;
  end if;
  perform public.activity_add(d.company_id, new.actor_id, v_msg, v_href);
  return new;
end;
$$;
drop trigger if exists document_events_activity on public.document_events;
create trigger document_events_activity after insert on public.document_events for each row execute function public.activity_from_document_event();

create or replace function public.activity_from_fund_request()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_who text := public.activity_actor(auth.uid());
  v_what text := 'the fund request "' || left(new.purpose, 80) || '" (' || public.activity_money(new.amount, 'TZS') || ')';
begin
  if new.status is not distinct from old.status then return new; end if;
  if new.status in ('approved_fm', 'awaiting_ceo', 'approved') and old.status in ('submitted', 'approved_fm', 'awaiting_ceo') then
    perform public.activity_add(new.company_id, auth.uid(), coalesce(v_who, 'A colleague') || ' approved ' || v_what, '/funds/requests');
  elsif new.status = 'rejected' then
    perform public.activity_add(new.company_id, auth.uid(), coalesce(v_who, 'A colleague') || ' rejected ' || v_what, '/funds/requests');
  end if;
  return new;
end;
$$;
drop trigger if exists fund_requests_activity on public.fund_requests;
create trigger fund_requests_activity after update of status on public.fund_requests for each row execute function public.activity_from_fund_request();

create or replace function public.activity_from_expense()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_who text := coalesce(public.activity_actor(auth.uid()), 'A colleague');
  v_what text := 'the expense "' || left(new.description, 80) || '" (' || public.activity_money(new.amount, new.currency) || ')';
begin
  if old.status <> 'pending_approval' or new.status is not distinct from old.status then return new; end if;
  if new.status = 'approved' then
    perform public.activity_add(new.company_id, auth.uid(), v_who || ' approved ' || v_what, '/funds/expenses');
  elsif new.status = 'rejected' then
    perform public.activity_add(new.company_id, auth.uid(), v_who || ' rejected ' || v_what, '/funds/expenses');
  end if;
  return new;
end;
$$;
drop trigger if exists expenses_activity on public.expenses;
create trigger expenses_activity after update of status on public.expenses for each row execute function public.activity_from_expense();

create or replace function public.activity_from_payment()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'pending' and new.status = 'confirmed' then
    perform public.activity_add(new.company_id, auth.uid(),
      coalesce(public.activity_actor(auth.uid()), 'A colleague') || ' confirmed payment ' || coalesce(new.receipt_number, '') || ' from '
        || coalesce((select name from public.customers where id = new.customer_id), 'a customer') || ' (' || public.activity_money(new.amount, new.currency) || ')',
      '/payments/' || new.id);
  end if;
  return new;
end;
$$;
drop trigger if exists payments_activity on public.payments;
create trigger payments_activity after update of status on public.payments for each row execute function public.activity_from_payment();

-- What others did since the last look (never the caller's own actions). With no cursor, only the cursor.
create or replace function public.activity_since(p_after bigint default null)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  v_co uuid := public.my_company_id();
  v_last bigint;
begin
  if v_co is null then return jsonb_build_object('last', null, 'items', '[]'::jsonb); end if;
  select max(id) into v_last from public.activity_feed where company_id = v_co;
  if p_after is null then return jsonb_build_object('last', coalesce(v_last, 0), 'items', '[]'::jsonb); end if;
  return jsonb_build_object('last', coalesce(v_last, p_after), 'items', coalesce((
    select jsonb_agg(jsonb_build_object('id', a.id, 'message', a.message, 'href', a.href) order by a.id)
    from (select * from public.activity_feed a
          where a.company_id = v_co and a.id > p_after and a.actor_id is distinct from auth.uid() and a.created_at > now() - interval '1 hour'
          order by a.id limit 10) a), '[]'::jsonb));
end;
$$;
grant execute on function public.activity_since(bigint) to authenticated;
