-- Quotations v3:
--   * One signature on every document: the director's, kept in the company settings.
--   * Quotations are valid for 7 days, filled in automatically.
--   * Who answered a quotation (name) is kept for the stamp under the grand total.
--   * Customer contacts choose whether they get emails and which documents (quotation, invoice, receipt).
--     A document goes only to them, and each recipient gets their own Accept / Reject link.
--   * An accepted quotation is never sent again; a rejected one is revised first.
--   * Every time a document is opened (email link, QR code, public page, PDF) it is recorded.

-- ---------------------------------------------------------------------------
-- The director's signature (one per company). Kept apart from companies so it does not travel with
-- every read of the company row.
-- ---------------------------------------------------------------------------
create table if not exists public.company_director (
  company_id uuid primary key references public.companies(id),
  name text,
  signature_image text check (signature_image is null or (signature_image like 'data:image/%' and length(signature_image) < 700000)),
  updated_at timestamptz not null default now(),
  updated_by uuid
);
alter table public.company_director enable row level security;
drop policy if exists company_director_select on public.company_director;
create policy company_director_select on public.company_director for select to authenticated using (company_id = public.my_company_id());
grant select on public.company_director to authenticated;
grant all on public.company_director to service_role;

create or replace function public.set_director_signature(p_name text, p_image text)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_co uuid := public.my_company_id();
begin
  if v_co is null or not public.has_permission('settings.company', 'edit') then
    raise exception 'You may not change the director''s signature' using errcode = '42501', hint = 'permission_denied';
  end if;
  if p_image is not null and (p_image not like 'data:image/%' or length(p_image) >= 700000) then
    raise exception 'The signature must be an image under 500 KB' using errcode = '23514', hint = 'bad_signature';
  end if;
  insert into public.company_director (company_id, name, signature_image, updated_at, updated_by)
  values (v_co, nullif(trim(coalesce(p_name, '')), ''), p_image, now(), auth.uid())
  on conflict (company_id) do update set name = excluded.name, signature_image = excluded.signature_image, updated_at = now(), updated_by = auth.uid();
end;
$$;
grant execute on function public.set_director_signature(text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Quotations are valid for 7 days from their date, filled in automatically.
-- ---------------------------------------------------------------------------
update public.companies set settings = jsonb_set(coalesce(settings, '{}'::jsonb), '{quotation_valid_days}', '7'::jsonb);

create or replace function public.quotation_valid_days(p_company uuid)
returns integer language sql stable security definer set search_path = public as $$
  select coalesce((settings ->> 'quotation_valid_days')::int, 7) from public.companies where id = p_company;
$$;

create or replace function public.documents_valid_until()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.type = 'quotation' and new.valid_until is null then
    new.valid_until := coalesce(new.issue_date, current_date) + coalesce(public.quotation_valid_days(new.company_id), 7);
  end if;
  return new;
end;
$$;
drop trigger if exists documents_valid_until on public.documents;
create trigger documents_valid_until before insert or update of valid_until, issue_date on public.documents for each row execute function public.documents_valid_until();

-- ---------------------------------------------------------------------------
-- Who answered (accepted or rejected) a quotation: shown under the stamp.
-- ---------------------------------------------------------------------------
alter table public.documents add column if not exists responded_by text;

-- ---------------------------------------------------------------------------
-- Customer contacts: their own email settings.
-- ---------------------------------------------------------------------------
alter table public.customer_contacts add column if not exists receives_email boolean not null default true;
alter table public.customer_contacts add column if not exists documents text[] not null default array['quotation', 'invoice', 'receipt'];
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'customer_contacts_documents_check') then
    alter table public.customer_contacts add constraint customer_contacts_documents_check check (documents <@ array['quotation', 'invoice', 'receipt']);
  end if;
end $$;
update public.customer_contacts set receives_email = is_billing;

-- Which key of a contact's settings a document type falls under.
create or replace function public.contact_document_key(p_type text)
returns text language sql immutable as $$
  select case p_type when 'quotation' then 'quotation' when 'receipt' then 'receipt' else 'invoice' end;
$$;

-- Who a customer's document (or receipt) goes to by email: the contacts set to get it. A customer with
-- no contacts at all (a personal customer) gets it at their own address.
create or replace function public.customer_recipients(p_customer uuid, p_kind text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  c public.customers;
  v jsonb;
begin
  select * into c from public.customers where id = p_customer and company_id = public.my_company_id();
  if c.id is null then return '[]'::jsonb; end if;
  if exists (select 1 from public.customer_contacts k where k.customer_id = c.id and k.deleted_at is null) then
    select coalesce(jsonb_agg(jsonb_build_object('email', lower(trim(k.email)), 'name', k.name, 'contact_id', k.id) order by k.created_at), '[]'::jsonb) into v
    from public.customer_contacts k
    where k.customer_id = c.id and k.deleted_at is null and k.receives_email and coalesce(trim(k.email), '') <> ''
      and public.contact_document_key(p_kind) = any(k.documents);
    return v;
  end if;
  if coalesce(trim(c.email), '') = '' then return '[]'::jsonb; end if;
  return jsonb_build_array(jsonb_build_object('email', lower(trim(c.email)), 'name', c.name, 'contact_id', null));
end;
$$;
grant execute on function public.customer_recipients(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Each recipient of a quotation gets their own Accept / Reject link (for that revision).
-- ---------------------------------------------------------------------------
create table if not exists public.document_recipients (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  document_id uuid not null references public.documents(id),
  revision integer not null default 1,
  contact_id uuid references public.customer_contacts(id),
  name text,
  email text not null,
  action_token text not null unique,
  opened_at timestamptz,
  last_opened_at timestamptz,
  open_count integer not null default 0,
  created_at timestamptz not null default now(),
  created_by uuid
);
create index if not exists document_recipients_document_idx on public.document_recipients (document_id, revision);
alter table public.document_recipients enable row level security;
drop policy if exists document_recipients_select on public.document_recipients;
create policy document_recipients_select on public.document_recipients for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));
grant select on public.document_recipients to authenticated;
grant all on public.document_recipients to service_role;

-- The link for one recipient of a sent quotation (the same one again for the same address and revision).
create or replace function public.quotation_recipient(p_document uuid, p_email text, p_name text default null, p_contact uuid default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  d public.documents := public.document_for(p_document, 'edit');
  v_email text := lower(trim(coalesce(p_email, '')));
  v_token text;
begin
  if d.type <> 'quotation' or d.status <> 'sent' then
    raise exception 'Only a sent quotation has Accept and Reject links' using errcode = '23514', hint = 'not_open';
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
grant execute on function public.quotation_recipient(uuid, text, text, uuid) to authenticated;

-- A quotation and its recipient from a link token (the quotation's own token, or a recipient's for the
-- current revision). Links of earlier revisions find nothing.
create or replace function public.quotation_from_token(p_token text, out doc_id uuid, out recipient_id uuid)
language plpgsql stable security definer set search_path = public as $$
begin
  if p_token is null or length(p_token) < 32 then return; end if;
  select d.id into doc_id from public.documents d where d.action_token = p_token and d.type = 'quotation' and d.deleted_at is null;
  if doc_id is not null then return; end if;
  select d.id, r.id into doc_id, recipient_id
  from public.document_recipients r join public.documents d on d.id = r.document_id and r.revision = d.revision
  where r.action_token = p_token and d.type = 'quotation' and d.deleted_at is null and d.action_token is not null;
end;
$$;
revoke all on function public.quotation_from_token(text) from public, anon, authenticated;

-- Records that a document was opened (by whom when known, and how), at most once a minute for the same
-- way and person, so a page reload does not fill the history.
create or replace function public.record_document_view(p_doc uuid, p_via text, p_recipient uuid default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
  r public.document_recipients;
  v_via text := case when p_via in ('email', 'qr', 'link', 'pdf', 'respond') then p_via else 'link' end;
begin
  select * into d from public.documents where id = p_doc;
  if d.id is null then return; end if;
  if p_recipient is not null then
    select * into r from public.document_recipients where id = p_recipient and document_id = d.id;
  end if;
  if r.id is not null then
    update public.document_recipients set opened_at = coalesce(opened_at, now()), last_opened_at = now(), open_count = open_count + 1 where id = r.id;
  end if;
  if exists (select 1 from public.document_events e where e.document_id = d.id and e.event = 'viewed' and e.created_at > now() - interval '1 minute'
      and e.detail ->> 'via' = v_via and (e.detail ->> 'recipient') is not distinct from r.id::text) then
    return;
  end if;
  if d.viewed_at is null then
    perform set_config('mdv.system', 'on', true);
    update public.documents set viewed_at = now() where id = d.id;
    perform set_config('mdv.system', 'off', true);
  end if;
  insert into public.document_events (company_id, document_id, event, detail)
  values (d.company_id, d.id, 'viewed', jsonb_strip_nulls(jsonb_build_object('by', 'customer', 'via', v_via, 'recipient', r.id, 'name', r.name, 'email', r.email,
    'customer', (select name from public.customers where id = d.customer_id))));
end;
$$;
revoke all on function public.record_document_view(uuid, text, uuid) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Sending: an accepted quotation is never sent again; a rejected one is revised first. Valid for 7 days.
-- ---------------------------------------------------------------------------
create or replace function public.issue_document(p_id uuid)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
  v_terms integer;
  v_valid integer;
  v_new text;
  v_token text := replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', '');
begin
  d := public.document_for(p_id, case when (select type from public.documents where id = p_id) = 'credit_note' then 'approve'::public.permission_action else 'edit'::public.permission_action end);
  if d.type = 'quotation' and d.status = 'accepted' then
    raise exception 'This quotation is accepted; it is not sent again' using errcode = '23514', hint = 'already_accepted';
  end if;
  if d.type = 'quotation' and d.status = 'declined' then
    raise exception 'Revise the rejected quotation before sending it again' using errcode = '23514', hint = 'revise_first';
  end if;
  if d.type = 'quotation' and d.status = 'cancelled' then
    raise exception 'A cancelled quotation is not sent' using errcode = '23514', hint = 'illegal_transition';
  end if;
  if d.status <> 'draft' then
    -- Sent again (a reminder or a new copy): nothing changes but the record of it.
    perform public.document_event(p_id, 'resent');
    return jsonb_build_object('id', d.id, 'number', d.number, 'status', d.status, 'public_token', d.public_token, 'action_token', d.action_token, 'revision', d.revision);
  end if;
  if not exists (select 1 from public.document_lines where document_id = p_id and deleted_at is null) then
    raise exception 'Add at least one line before sending' using errcode = '23514', hint = 'no_lines';
  end if;
  if d.type = 'credit_note' and d.total > (select balance from public.documents where id = d.source_document_id) + 0.005 and d.credit_reason <> 'error' then
    raise exception 'A credit note cannot be more than what the invoice still owes' using errcode = '23514', hint = 'credit_too_big';
  end if;
  select terms_days into v_terms from public.customers where id = d.customer_id;
  v_valid := coalesce(public.quotation_valid_days(d.company_id), 7);
  v_new := case d.type when 'quotation' then 'sent' when 'invoice' then 'sent' when 'delivery_note' then 'issued' when 'credit_note' then 'approved' end;
  perform set_config('mdv.system', 'on', true);
  update public.documents set
    number = coalesce(number, public.next_document_number(company_id, type, issue_date)),
    status = v_new,
    sent_at = case when type in ('quotation', 'invoice') then now() else sent_at end,
    due_date = case when type = 'invoice' then coalesce(due_date, issue_date + coalesce(v_terms, 30)) else due_date end,
    valid_until = case when type = 'quotation' then coalesce(valid_until, issue_date + v_valid) else valid_until end,
    approved_at = case when type = 'credit_note' then now() else approved_at end,
    approved_by = case when type = 'credit_note' then auth.uid() else approved_by end,
    signed_by = coalesce(auth.uid(), signed_by),
    signed_at = case when auth.uid() is not null then now() else signed_at end,
    action_token = case when type = 'quotation' then v_token else action_token end,
    public_token = coalesce(public_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  where id = p_id
  returning * into d;
  perform set_config('mdv.system', 'off', true);
  perform public.document_event(p_id, case d.type when 'credit_note' then 'approved' when 'delivery_note' then 'issued' else 'sent' end,
    jsonb_build_object('number', d.number) || case when d.type = 'quotation' and d.revision > 1 then jsonb_build_object('revision', d.revision) else '{}'::jsonb end);
  return jsonb_build_object('id', d.id, 'number', d.number, 'status', d.status, 'public_token', d.public_token, 'action_token', d.action_token, 'revision', d.revision);
end;
$$;

-- Staff record the customer's answer: the name given, else the customer's.
create or replace function public.mark_document(p_id uuid, p_status text, p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  d public.documents := public.document_for(p_id, 'edit');
  ok boolean;
  v_by text;
begin
  ok := (d.type = 'quotation' and ((d.status = 'sent' and p_status in ('accepted', 'declined', 'cancelled')) or (d.status = 'draft' and p_status = 'cancelled')))
     or (d.type = 'delivery_note' and ((d.status in ('draft', 'issued') and p_status in ('delivered', 'cancelled'))));
  if not ok then
    raise exception 'A % that is % cannot become %', lower(public.doc_label(d.type)), d.status, p_status using errcode = '23514', hint = 'illegal_transition';
  end if;
  if d.type = 'delivery_note' and p_status = 'delivered' and coalesce(trim(p_detail ->> 'received_by'), '') = '' then
    raise exception 'Enter who received the goods' using errcode = '23514', hint = 'receiver_required';
  end if;
  v_by := coalesce(nullif(left(trim(coalesce(p_detail ->> 'name', '')), 120), ''), (select name from public.customers where id = d.customer_id));
  perform set_config('mdv.system', 'on', true);
  update public.documents set status = p_status,
    number = case when type = 'delivery_note' and number is null then public.next_document_number(company_id, type, issue_date) else number end,
    delivered_at = case when p_status = 'delivered' then coalesce(nullif(p_detail ->> 'delivered_at', '')::timestamptz, now()) else delivered_at end,
    delivered_to = case when p_status = 'delivered' then trim(p_detail ->> 'received_by') else delivered_to end,
    delivery_signature = case when p_status = 'delivered' then p_detail -> 'signature' else delivery_signature end,
    responded_at = case when p_status in ('accepted', 'declined') then now() else responded_at end,
    responded_by = case when p_status in ('accepted', 'declined') then v_by else responded_by end,
    response_reason = case when p_status = 'declined' then nullif(trim(p_detail ->> 'reason'), '') when p_status = 'accepted' then null else response_reason end,
    public_token = coalesce(public_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  where id = p_id;
  perform set_config('mdv.system', 'off', true);
  perform public.document_event(p_id, p_status, (p_detail - 'signature') || case when p_status in ('accepted', 'declined') then jsonb_build_object('name', v_by, 'by', 'staff') else '{}'::jsonb end);
  if d.type = 'quotation' and p_status = 'accepted' then
    perform public.invoice_from_accepted(p_id);
  end if;
end;
$$;

-- A rejected quotation goes back to draft as its next revision (same number; links of the last one die).
create or replace function public.revise_quotation(p_id uuid)
returns integer language plpgsql security definer set search_path = public as $$
declare
  d public.documents := public.document_for(p_id, 'edit');
begin
  if d.type <> 'quotation' or d.status <> 'declined' then
    raise exception 'Only a rejected quotation is revised' using errcode = '23514', hint = 'illegal_transition';
  end if;
  insert into public.document_revisions (company_id, document_id, revision, number, status, sent_at, responded_at, response_reason, total, snapshot, created_by)
  values (d.company_id, d.id, d.revision, d.number, d.status, d.sent_at, d.responded_at, d.response_reason, d.total,
    jsonb_build_object('document', to_jsonb(d) - 'action_token' - 'public_token',
      'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.seq) from public.document_lines l where l.document_id = d.id and l.deleted_at is null), '[]'::jsonb)),
    auth.uid());
  perform set_config('mdv.system', 'on', true);
  update public.documents set status = 'draft', revision = revision + 1, action_token = null, responded_at = null, responded_by = null, response_reason = null,
    sent_at = null, viewed_at = null, valid_until = null, issue_date = current_date, signed_by = null, signed_at = null
  where id = p_id;
  perform set_config('mdv.system', 'off', true);
  perform public.document_event(p_id, 'revised', jsonb_build_object('revision', d.revision + 1, 'reason', d.response_reason));
  return d.revision + 1;
end;
$$;

-- ---------------------------------------------------------------------------
-- The customer's answer from the quotation email (no sign-in), by name.
-- ---------------------------------------------------------------------------
drop function if exists public.quotation_by_action(text);
create or replace function public.quotation_by_action(p_token text, p_record boolean default true)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t record;
  d public.documents;
  r public.document_recipients;
begin
  select * into t from public.quotation_from_token(p_token);
  if t.doc_id is null then return null; end if;
  select * into d from public.documents where id = t.doc_id;
  if t.recipient_id is not null then select * into r from public.document_recipients where id = t.recipient_id; end if;
  if p_record then
    perform public.record_document_view(d.id, 'email', r.id);
  end if;
  return jsonb_build_object(
    'number', d.number, 'revision', d.revision, 'status', d.status, 'currency', d.currency, 'total', d.total, 'issue_date', d.issue_date, 'valid_until', d.valid_until,
    'subject', d.subject, 'responded_at', d.responded_at, 'responded_by', d.responded_by, 'response_reason', d.response_reason, 'public_token', d.public_token,
    'recipient', r.name,
    'customer', (select c.name from public.customers c where c.id = d.customer_id),
    'company', (select coalesce(co.legal_name, co.name) from public.companies co where co.id = d.company_id),
    'company_id', d.company_id);
end;
$$;

create or replace function public.respond_to_quotation(p_token text, p_accept boolean, p_reason text default null, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  t record;
  d public.documents;
  r public.document_recipients;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_name text;
  v_customer text;
  v_owner record;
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
  perform set_config('mdv.system', 'on', true);
  update public.documents set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now(), responded_by = v_name,
    response_reason = case when p_accept then null else v_reason end
  where id = d.id;
  perform set_config('mdv.system', 'off', true);
  insert into public.document_events (company_id, document_id, event, detail)
  values (d.company_id, d.id, case when p_accept then 'accepted' else 'declined' end,
    jsonb_strip_nulls(jsonb_build_object('by', 'customer', 'reason', v_reason, 'name', v_name, 'customer', v_customer, 'email', r.email, 'recipient', r.id, 'revision', d.revision)));
  if p_accept then
    v_invoice := public.invoice_from_accepted(d.id);
  else
    -- Tell the quotation's owner.
    select p.email, p.full_name into v_owner from public.profiles p where p.id = d.created_by;
    v_label := 'Quotation ' || coalesce(d.number, '') || case when d.revision > 1 then ' (Rev ' || d.revision || ')' else '' end;
    if v_owner.email is not null and v_owner.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      insert into public.message_outbox (company_id, channel, recipient, template, subject, body_text, document_id, data)
      values (d.company_id, 'email', v_owner.email, 'quotation_rejected', v_label || ' was rejected',
        v_label || ' was rejected by ' || v_name || case when v_name <> v_customer then ' (' || v_customer || ')' else '' end || '. Reason: ' || v_reason,
        d.id, jsonb_build_object('attach', false, 'reason', v_reason, 'name', v_name, 'owner', v_owner.full_name));
    end if;
  end if;
  return jsonb_build_object('status', case when p_accept then 'accepted' else 'declined' end, 'invoice_id', v_invoice);
end;
$$;
grant execute on function public.quotation_by_action(text, boolean), public.respond_to_quotation(text, boolean, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- The public view: every opening is recorded (how, and who when the email link names them); the
-- director's signature; who answered.
-- ---------------------------------------------------------------------------
drop function if exists public.public_document(text);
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
    'signer', (select jsonb_build_object('name', cd.name, 'job_title', null, 'signature', cd.signature_image, 'signed_at', null) from public.company_director cd where cd.company_id = d.company_id));
end;
$$;
grant execute on function public.public_document(text, text, uuid) to anon, authenticated;
