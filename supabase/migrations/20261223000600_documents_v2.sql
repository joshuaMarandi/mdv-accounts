-- MDV Accounts: documents v2.
--  * Discount is one percentage on the document; VAT follows the company setting (on/off and rate).
--    Total - discount = total after discount; VAT = total after discount x rate; grand total = after + VAT.
--  * Quotations: Accept and Reject from the email with no sign-in (a token per send), a reason to
--    reject, the owner told; a rejected quotation sent again keeps its number as a new revision.
--  * Accepting a quotation makes its invoice as a draft.
--  * The person who sends, issues or approves a document signs it.
--  * Every new quotation is announced to the office mailbox.
--  * A fund request bigger than what its project holds takes money from another project, once the
--    director (CEO) approves; the move is recorded as a project transfer.

-- ---------------------------------------------------------------------------
-- Company VAT switch
-- ---------------------------------------------------------------------------
alter table public.companies add column if not exists vat_enabled boolean not null default true;

-- The VAT rate a new document gets: the company rate when VAT is on, else 0.
create or replace function public.company_vat_rate(p_company uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select case when c.vat_enabled then c.vat_rate else 0 end from public.companies c where c.id = p_company;
$$;

-- ---------------------------------------------------------------------------
-- Documents: discount and VAT on the document, revisions, the customer's answer, the signer
-- ---------------------------------------------------------------------------
alter table public.documents
  add column if not exists discount_pct numeric(5,2) not null default 0 check (discount_pct between 0 and 100),
  add column if not exists vat_rate numeric(5,2) check (vat_rate is null or vat_rate between 0 and 100),  -- null: made before v2 (VAT per line)
  add column if not exists revision integer not null default 1,
  add column if not exists action_token text unique,       -- Accept / Reject link of the quotation as last sent
  add column if not exists responded_at timestamptz,
  add column if not exists response_reason text,
  add column if not exists signed_by uuid,
  add column if not exists signed_at timestamptz;

-- Earlier revisions of a quotation: what was sent and what the customer answered.
create table if not exists public.document_revisions (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  document_id uuid not null references public.documents(id),
  revision integer not null,
  number text,
  status text not null,
  sent_at timestamptz,
  responded_at timestamptz,
  response_reason text,
  total numeric(14,2) not null default 0,
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid,
  unique (document_id, revision)
);
alter table public.document_revisions enable row level security;
drop policy if exists document_revisions_select on public.document_revisions;
create policy document_revisions_select on public.document_revisions for select to authenticated
  using (exists (select 1 from public.documents d where d.id = document_id));  -- the document's own row security
grant select on public.document_revisions to authenticated;
grant all on public.document_revisions to service_role;

-- Line amount = quantity x price. Discount and VAT live on the document.
create or replace function public.document_lines_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_doc public.documents;
begin
  select * into v_doc from public.documents where id = coalesce(new.document_id, old.document_id);
  if v_doc.status <> 'draft' and current_setting('mdv.system', true) is distinct from 'on' then
    raise exception 'A % that is not a draft cannot be changed; correct it with a credit note or void it', lower(public.doc_label(v_doc.type))
      using errcode = '23514', hint = 'document_locked';
  end if;
  if tg_op in ('INSERT', 'UPDATE') then
    new.company_id := v_doc.company_id;
    if v_doc.vat_rate is not null then
      new.include_vat := false;
      new.discount_pct := 0;
      new.vat_rate := 0;
    else
      new.include_vat := v_doc.prices_include_vat;
    end if;
  end if;
  return coalesce(new, old);
end;
$$;

-- Total (sum of line amounts), discount (document %), total after discount, VAT (document rate), grand total.
create or replace function public.recompute_document_totals(p_doc uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
  v_sub numeric;
  v_disc numeric;
  v_vat numeric;
begin
  select * into d from public.documents where id = p_doc;
  perform set_config('mdv.system', 'on', true);
  if d.vat_rate is null then
    -- Made before v2: VAT and discount per line.
    update public.documents x set
      subtotal = coalesce(s.gross, 0), discount_total = coalesce(s.discount, 0), vat_total = coalesce(s.vat, 0), total = coalesce(s.total, 0)
    from (
      select round(sum(case when l.include_vat then l.quantity * l.unit_price / (1 + l.vat_rate / 100) else l.quantity * l.unit_price end), 2) as gross,
             round(sum(case when l.include_vat then l.quantity * l.unit_price / (1 + l.vat_rate / 100) else l.quantity * l.unit_price end), 2) - sum(l.line_net) as discount,
             sum(l.line_vat) as vat, sum(l.line_total) as total
      from public.document_lines l where l.document_id = p_doc and l.deleted_at is null
    ) s where x.id = p_doc;
  else
    select coalesce(sum(l.line_total), 0) into v_sub from public.document_lines l where l.document_id = p_doc and l.deleted_at is null;
    v_disc := round(v_sub * d.discount_pct / 100, 2);
    v_vat := round((v_sub - v_disc) * d.vat_rate / 100, 2);
    update public.documents set subtotal = v_sub, discount_total = v_disc, vat_total = v_vat, total = v_sub - v_disc + v_vat where id = p_doc;
  end if;
  perform set_config('mdv.system', 'off', true);
end;
$$;
revoke all on function public.recompute_document_totals(uuid) from public, anon, authenticated;

-- Once a document leaves draft, what it says is fixed. Status changes go through the functions below.
create or replace function public.documents_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_free text[] := array['status', 'number', 'sent_at', 'viewed_at', 'delivered_at', 'delivered_to', 'delivery_signature', 'void_reason', 'voided_at', 'voided_by',
    'approved_at', 'approved_by', 'public_token', 'paid_total', 'credited_total', 'balance', 'internal_note', 'updated_at', 'updated_by', 'due_date', 'valid_until', 'reminder_count', 'overdue_notified_at',
    'action_token', 'responded_at', 'response_reason', 'signed_by', 'signed_at'];
  v_system boolean := current_setting('mdv.system', true) = 'on';
  k text;
begin
  if tg_op = 'INSERT' then
    if new.status <> 'draft' and not v_system then
      raise exception 'A new document starts as a draft' using errcode = '23514', hint = 'illegal_transition';
    end if;
    if new.type = 'credit_note' and new.source_document_id is null then
      raise exception 'A credit note is made from the invoice it corrects' using errcode = '23514', hint = 'credit_needs_invoice';
    end if;
    -- v2: VAT from the company setting unless given; prices never include VAT.
    new.vat_rate := coalesce(new.vat_rate, public.company_vat_rate(new.company_id), 0);
    new.prices_include_vat := false;
    return new;
  end if;
  if new.type is distinct from old.type or new.company_id is distinct from old.company_id then
    raise exception 'The document type cannot change' using errcode = '23514', hint = 'illegal_change';
  end if;
  if new.deleted_at is not null and old.deleted_at is null and old.status <> 'draft' then
    raise exception 'Only drafts can be deleted; void or cancel it instead' using errcode = '23514', hint = 'not_draft';
  end if;
  if old.status <> 'draft' and not v_system then
    for k in select jsonb_object_keys(to_jsonb(new)) loop
      if not (k = any(v_free)) and (to_jsonb(new) -> k) is distinct from (to_jsonb(old) -> k) then
        raise exception 'This % is %; it can no longer be changed (field %)', lower(public.doc_label(old.type)), old.status, k
          using errcode = '23514', hint = 'document_locked';
      end if;
    end loop;
  end if;
  if new.status is distinct from old.status and not v_system then
    raise exception 'Use the document actions to change its status' using errcode = '42501', hint = 'use_rpc';
  end if;
  if new.number is distinct from old.number and old.number is not null then
    raise exception 'A document number never changes' using errcode = '23514', hint = 'number_fixed';
  end if;
  if new.vat_rate is not null then
    new.prices_include_vat := false;
  end if;
  if new.prices_include_vat is distinct from old.prices_include_vat then
    perform set_config('mdv.system', 'on', true);
    update public.document_lines set include_vat = new.prices_include_vat where document_id = new.id;
    perform set_config('mdv.system', 'off', true);
  end if;
  return new;
end;
$$;

-- A change of discount or VAT rate changes the totals.
create or replace function public.documents_totals_after()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if (new.discount_pct, new.vat_rate) is distinct from (old.discount_pct, old.vat_rate) then
    perform public.recompute_document_totals(new.id);
  end if;
  return null;
end;
$$;
drop trigger if exists documents_totals_after on public.documents;
create trigger documents_totals_after after update of discount_pct, vat_rate on public.documents for each row execute function public.documents_totals_after();

-- Save a draft in one call: the header and all its lines (new document when p_id is null).
create or replace function public.save_document(p_id uuid, p_doc jsonb, p_lines jsonb)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_id uuid := p_id;
  d public.documents;
  v_type text := p_doc ->> 'type';
  v_project uuid := nullif(p_doc ->> 'project_id', '')::uuid;
  v_disc numeric := coalesce(nullif(p_doc ->> 'discount_pct', '')::numeric, 0);
  l jsonb;
  i integer := 0;
begin
  if jsonb_typeof(p_lines) <> 'array' or jsonb_array_length(p_lines) = 0 then
    raise exception 'Add at least one line' using errcode = '23514', hint = 'no_lines';
  end if;
  if v_disc < 0 or v_disc > 100 then
    raise exception 'The discount is a percentage from 0 to 100' using errcode = '23514', hint = 'bad_discount';
  end if;
  if v_project is null then
    select id into v_project from public.projects where company_id = public.my_company_id() and is_default and deleted_at is null;
  end if;
  if not exists (select 1 from public.customers where id = nullif(p_doc ->> 'customer_id', '')::uuid and company_id = public.my_company_id() and deleted_at is null) then
    raise exception 'Choose the customer' using errcode = '23514', hint = 'customer_required';
  end if;
  if v_id is null then
    if not public.has_permission(public.doc_resource(v_type), 'create') then
      raise exception 'You may not create this kind of document' using errcode = '42501', hint = 'permission_denied';
    end if;
    if public.permission_scope(public.doc_resource(v_type), 'create') = 'project' and not public.is_project_member(v_project) then
      raise exception 'You may only create documents for your projects' using errcode = '42501', hint = 'permission_denied';
    end if;
    insert into public.documents (company_id, project_id, customer_id, type, issue_date, due_date, valid_until, currency, fx_rate, prices_include_vat,
      reference, subject, notes, terms, internal_note, credit_reason, source_document_id, discount_pct, vat_rate)
    values (public.my_company_id(), v_project, (p_doc ->> 'customer_id')::uuid, v_type,
      coalesce(nullif(p_doc ->> 'issue_date', '')::date, current_date), nullif(p_doc ->> 'due_date', '')::date, nullif(p_doc ->> 'valid_until', '')::date,
      coalesce(nullif(p_doc ->> 'currency', ''), 'TZS'), coalesce(nullif(p_doc ->> 'fx_rate', '')::numeric, 1), false,
      nullif(p_doc ->> 'reference', ''), nullif(p_doc ->> 'subject', ''), nullif(p_doc ->> 'notes', ''), nullif(p_doc ->> 'terms', ''),
      nullif(p_doc ->> 'internal_note', ''), nullif(p_doc ->> 'credit_reason', ''), nullif(p_doc ->> 'source_document_id', '')::uuid, v_disc,
      case when nullif(p_doc ->> 'source_document_id', '') is not null then (select s.vat_rate from public.documents s where s.id = (p_doc ->> 'source_document_id')::uuid) end)
    returning id into v_id;
    perform public.document_event(v_id, 'created');
  else
    d := public.document_for(v_id, 'edit');
    if d.status <> 'draft' then
      raise exception 'Only drafts can be changed' using errcode = '23514', hint = 'document_locked';
    end if;
    update public.documents set project_id = v_project, customer_id = (p_doc ->> 'customer_id')::uuid,
      issue_date = coalesce(nullif(p_doc ->> 'issue_date', '')::date, issue_date), due_date = nullif(p_doc ->> 'due_date', '')::date,
      valid_until = nullif(p_doc ->> 'valid_until', '')::date, currency = coalesce(nullif(p_doc ->> 'currency', ''), currency),
      fx_rate = coalesce(nullif(p_doc ->> 'fx_rate', '')::numeric, fx_rate), prices_include_vat = false,
      reference = nullif(p_doc ->> 'reference', ''), subject = nullif(p_doc ->> 'subject', ''), notes = nullif(p_doc ->> 'notes', ''),
      terms = nullif(p_doc ->> 'terms', ''), internal_note = nullif(p_doc ->> 'internal_note', ''), credit_reason = nullif(p_doc ->> 'credit_reason', ''),
      discount_pct = v_disc,
      -- A draft follows today's VAT setting; one made from another document keeps that document's rate.
      vat_rate = case when d.source_document_id is null then public.company_vat_rate(d.company_id) else coalesce(d.vat_rate, public.company_vat_rate(d.company_id)) end
    where id = v_id;
    perform set_config('mdv.allow_delete', 'on', true);
    delete from public.document_lines where document_id = v_id;
    perform set_config('mdv.allow_delete', 'off', true);
  end if;
  for l in select * from jsonb_array_elements(p_lines) loop
    i := i + 1;
    insert into public.document_lines (company_id, document_id, seq, product_id, source_line_id, description, quantity, unit, unit_price, discount_pct, vat_rate)
    values (public.my_company_id(), v_id, i, nullif(l ->> 'product_id', '')::uuid, nullif(l ->> 'source_line_id', '')::uuid,
      coalesce(nullif(trim(l ->> 'description'), ''), 'Item'), coalesce(nullif(l ->> 'quantity', '')::numeric, 1), coalesce(nullif(trim(l ->> 'unit'), ''), 'item'),
      coalesce(nullif(l ->> 'unit_price', '')::numeric, 0), 0, 0);
  end loop;
  perform public.recompute_document_totals(v_id);
  return v_id;
end;
$$;

-- Send (quotation, invoice), issue (delivery note) or approve (credit note): the number is given now
-- (kept when a quotation is sent again as a new revision), the sender signs it, and a quotation gets
-- a new Accept / Reject token.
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
  select coalesce((settings ->> 'quotation_valid_days')::int, 30) into v_valid from public.companies where id = d.company_id;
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

-- The copy of a document into a new draft (no permission checks: callers check). Discount and VAT
-- rate travel with it, except for a plain copy, which follows today's settings when it is saved.
create or replace function public.convert_document_core(s public.documents, p_type text, p_lines uuid[], p_actor uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_new uuid;
  v_copy boolean := p_type = s.type;
begin
  insert into public.documents (company_id, project_id, customer_id, type, issue_date, currency, fx_rate, prices_include_vat, reference, subject, notes, terms, credit_reason,
    source_document_id, discount_pct, vat_rate, created_by)
  values (s.company_id, s.project_id, s.customer_id, p_type, current_date, s.currency, s.fx_rate, false, s.reference, s.subject,
    case when v_copy then s.notes else null end, case when p_type = s.type then s.terms else null end,
    case when p_type = 'credit_note' then 'other' else null end, case when v_copy then null else s.id end,
    s.discount_pct, case when v_copy then null else s.vat_rate end, coalesce(auth.uid(), p_actor))
  returning id into v_new;
  insert into public.document_lines (company_id, document_id, seq, product_id, source_line_id, description, quantity, unit, unit_price, discount_pct, vat_rate, created_by)
  select s.company_id, v_new, l.seq, l.product_id, case when v_copy then null else l.id end, l.description,
    case when s.type = 'quotation' and p_type = 'invoice' then l.quantity - coalesce(inv.q, 0) else l.quantity end,
    l.unit, l.unit_price, l.discount_pct, l.vat_rate, coalesce(auth.uid(), p_actor)
  from public.document_lines l
  left join lateral (
    select sum(x.quantity) as q from public.document_lines x join public.documents dx on dx.id = x.document_id
    where x.source_line_id = l.id and x.deleted_at is null and dx.deleted_at is null and dx.type = 'invoice' and dx.status <> 'void'
  ) inv on true
  where l.document_id = s.id and l.deleted_at is null and (p_lines is null or l.id = any(p_lines))
    and not (s.type = 'quotation' and p_type = 'invoice' and l.quantity - coalesce(inv.q, 0) <= 0);
  if not exists (select 1 from public.document_lines where document_id = v_new) then
    raise exception 'Everything on this quotation is already invoiced' using errcode = '23514', hint = 'nothing_left';
  end if;
  perform public.recompute_document_totals(v_new);
  perform public.document_event(v_new, 'created', jsonb_build_object('from', s.number, 'from_type', s.type));
  if not v_copy then
    perform public.document_event(s.id, 'converted', jsonb_build_object('to_type', p_type, 'to_id', v_new));
  end if;
  return v_new;
end;
$$;
revoke all on function public.convert_document_core(public.documents, text, uuid[], uuid) from public, anon, authenticated;

create or replace function public.convert_document(p_id uuid, p_type text, p_lines uuid[] default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s public.documents := public.document_for(p_id, 'view');
  v_new uuid;
  v_copy boolean := p_type = s.type;
begin
  if v_copy and s.type = 'credit_note' then
    raise exception 'Make a new credit note from its invoice instead' using errcode = '23514', hint = 'illegal_conversion';
  end if;
  if not v_copy and not ((s.type = 'quotation' and p_type in ('invoice', 'delivery_note')) or (s.type = 'invoice' and p_type in ('delivery_note', 'credit_note')) or (s.type = 'delivery_note' and p_type = 'invoice')) then
    raise exception 'A % cannot become a %', lower(public.doc_label(s.type)), lower(public.doc_label(p_type)) using errcode = '23514', hint = 'illegal_conversion';
  end if;
  if not public.has_permission(public.doc_resource(p_type), 'create') then
    raise exception 'You may not create a %', lower(public.doc_label(p_type)) using errcode = '42501', hint = 'permission_denied';
  end if;
  if not v_copy and s.status in ('draft', 'void', 'cancelled', 'declined') then
    raise exception 'Send or issue the % first', lower(public.doc_label(s.type)) using errcode = '23514', hint = 'not_issued';
  end if;
  v_new := public.convert_document_core(s, p_type, p_lines, auth.uid());
  if s.type = 'quotation' and p_type = 'invoice' and s.status = 'sent' then
    perform public.set_document_status(s.id, 'accepted');
    perform public.document_event(s.id, 'accepted', jsonb_build_object('by', 'conversion'));
  end if;
  return v_new;
end;
$$;

-- The invoice of an accepted quotation, made as a draft (none when one is already made from it).
create or replace function public.invoice_from_accepted(p_quotation uuid)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  s public.documents;
begin
  select * into s from public.documents where id = p_quotation;
  if s.type <> 'quotation' or exists (select 1 from public.documents x where x.source_document_id = s.id and x.type = 'invoice' and x.status <> 'void' and x.deleted_at is null) then
    return null;
  end if;
  return public.convert_document_core(s, 'invoice', null, s.created_by);
end;
$$;
revoke all on function public.invoice_from_accepted(uuid) from public, anon, authenticated;

-- Accepted, declined, cancelled (quotation); delivered, cancelled (delivery note). An accepted
-- quotation makes its invoice as a draft.
create or replace function public.mark_document(p_id uuid, p_status text, p_detail jsonb default '{}'::jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  d public.documents := public.document_for(p_id, 'edit');
  ok boolean;
begin
  ok := (d.type = 'quotation' and ((d.status = 'sent' and p_status in ('accepted', 'declined', 'cancelled')) or (d.status = 'draft' and p_status = 'cancelled')))
     or (d.type = 'delivery_note' and ((d.status in ('draft', 'issued') and p_status in ('delivered', 'cancelled'))));
  if not ok then
    raise exception 'A % that is % cannot become %', lower(public.doc_label(d.type)), d.status, p_status using errcode = '23514', hint = 'illegal_transition';
  end if;
  if d.type = 'delivery_note' and p_status = 'delivered' and coalesce(trim(p_detail ->> 'received_by'), '') = '' then
    raise exception 'Enter who received the goods' using errcode = '23514', hint = 'receiver_required';
  end if;
  perform set_config('mdv.system', 'on', true);
  update public.documents set status = p_status,
    number = case when type = 'delivery_note' and number is null then public.next_document_number(company_id, type, issue_date) else number end,
    delivered_at = case when p_status = 'delivered' then coalesce(nullif(p_detail ->> 'delivered_at', '')::timestamptz, now()) else delivered_at end,
    delivered_to = case when p_status = 'delivered' then trim(p_detail ->> 'received_by') else delivered_to end,
    delivery_signature = case when p_status = 'delivered' then p_detail -> 'signature' else delivery_signature end,
    responded_at = case when p_status in ('accepted', 'declined') then now() else responded_at end,
    response_reason = case when p_status = 'declined' then nullif(trim(p_detail ->> 'reason'), '') when p_status = 'accepted' then null else response_reason end,
    public_token = coalesce(public_token, replace(gen_random_uuid()::text, '-', '') || replace(gen_random_uuid()::text, '-', ''))
  where id = p_id;
  perform set_config('mdv.system', 'off', true);
  perform public.document_event(p_id, p_status, p_detail - 'signature');
  if d.type = 'quotation' and p_status = 'accepted' then
    perform public.invoice_from_accepted(p_id);
  end if;
end;
$$;

-- A rejected (declined) quotation goes back to draft as its next revision: same number; what was
-- sent and the customer's reason are kept in its revisions.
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
  update public.documents set status = 'draft', revision = revision + 1, action_token = null, responded_at = null, response_reason = null,
    sent_at = null, viewed_at = null, valid_until = null, issue_date = current_date, signed_by = null, signed_at = null
  where id = p_id;
  perform set_config('mdv.system', 'off', true);
  perform public.document_event(p_id, 'revised', jsonb_build_object('revision', d.revision + 1, 'reason', d.response_reason));
  return d.revision + 1;
end;
$$;

-- ---------------------------------------------------------------------------
-- The customer's answer from the quotation email (no sign-in)
-- ---------------------------------------------------------------------------
create or replace function public.quotation_by_action(p_token text)
returns jsonb language plpgsql stable security definer set search_path = public as $$
declare
  d public.documents;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into d from public.documents where action_token = p_token and type = 'quotation' and deleted_at is null;
  if d.id is null then return null; end if;
  return jsonb_build_object(
    'number', d.number, 'revision', d.revision, 'status', d.status, 'currency', d.currency, 'total', d.total, 'issue_date', d.issue_date, 'valid_until', d.valid_until,
    'subject', d.subject, 'responded_at', d.responded_at, 'response_reason', d.response_reason, 'public_token', d.public_token,
    'customer', (select c.name from public.customers c where c.id = d.customer_id),
    'company', (select coalesce(co.legal_name, co.name) from public.companies co where co.id = d.company_id),
    'company_id', d.company_id);
end;
$$;

create or replace function public.respond_to_quotation(p_token text, p_accept boolean, p_reason text default null, p_name text default null)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
  v_reason text := nullif(trim(coalesce(p_reason, '')), '');
  v_name text := nullif(left(trim(coalesce(p_name, '')), 120), '');
  v_owner record;
  v_invoice uuid;
  v_label text;
begin
  if p_token is null or length(p_token) < 32 then
    raise exception 'This link is not valid' using errcode = 'P0002', hint = 'not_found';
  end if;
  select * into d from public.documents where action_token = p_token and type = 'quotation' and deleted_at is null for update;
  if d.id is null then
    raise exception 'This link is not valid' using errcode = 'P0002', hint = 'not_found';
  end if;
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
  perform set_config('mdv.system', 'on', true);
  update public.documents set status = case when p_accept then 'accepted' else 'declined' end, responded_at = now(),
    response_reason = case when p_accept then null else v_reason end
  where id = d.id;
  perform set_config('mdv.system', 'off', true);
  insert into public.document_events (company_id, document_id, event, detail)
  values (d.company_id, d.id, case when p_accept then 'accepted' else 'declined' end,
    jsonb_strip_nulls(jsonb_build_object('by', 'customer', 'reason', v_reason, 'name', v_name, 'revision', d.revision)));
  if p_accept then
    v_invoice := public.invoice_from_accepted(d.id);
  else
    -- Tell the quotation's owner.
    select p.email, p.full_name into v_owner from public.profiles p where p.id = d.created_by;
    v_label := 'Quotation ' || coalesce(d.number, '') || case when d.revision > 1 then ' (Rev ' || d.revision || ')' else '' end;
    if v_owner.email is not null and v_owner.email ~ '^[^@\s]+@[^@\s]+\.[^@\s]+$' then
      insert into public.message_outbox (company_id, channel, recipient, template, subject, body_text, document_id, data)
      values (d.company_id, 'email', v_owner.email, 'quotation_rejected', v_label || ' was rejected',
        v_label || ' was rejected by ' || coalesce(v_name, (select name from public.customers where id = d.customer_id), 'the customer') || '. Reason: ' || v_reason,
        d.id, jsonb_build_object('attach', false, 'reason', v_reason, 'name', v_name, 'owner', v_owner.full_name));
    end if;
  end if;
  return jsonb_build_object('status', case when p_accept then 'accepted' else 'declined' end, 'invoice_id', v_invoice);
end;
$$;
grant execute on function public.quotation_by_action(text), public.respond_to_quotation(text, boolean, text, text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Every new quotation is announced to the office mailbox (company setting office_email, default
-- info@mdvfleet.co.tz). Sandboxes (API test keys) never send it.
-- ---------------------------------------------------------------------------
create or replace function public.documents_quotation_created()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_to text;
  v_sandbox boolean;
begin
  if new.type <> 'quotation' then return null; end if;
  select coalesce(nullif(settings ->> 'office_email', ''), 'info@mdvfleet.co.tz'), settings ? 'sandbox_of' into v_to, v_sandbox from public.companies where id = new.company_id;
  if v_sandbox then return null; end if;
  insert into public.message_outbox (company_id, channel, recipient, template, subject, body_text, document_id, data, created_by)
  values (new.company_id, 'email', v_to, 'quotation_created', 'New quotation created',
    'A new quotation was created for ' || coalesce((select name from public.customers where id = new.customer_id), 'a customer') || '.',
    new.id, jsonb_build_object('attach', false, 'no_cc', true), new.created_by);
  return null;
end;
$$;
drop trigger if exists documents_quotation_created on public.documents;
create trigger documents_quotation_created after insert on public.documents for each row execute function public.documents_quotation_created();

-- ---------------------------------------------------------------------------
-- The public view: the signer (name, position, signature) goes with the document.
-- ---------------------------------------------------------------------------
create or replace function public.public_document(p_token text)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  d public.documents;
begin
  if p_token is null or length(p_token) < 32 then return null; end if;
  select * into d from public.documents where public_token = p_token and deleted_at is null;
  if d.id is null then return null; end if;
  if d.viewed_at is null then
    perform set_config('mdv.system', 'on', true);
    update public.documents set viewed_at = now() where id = d.id;
    perform set_config('mdv.system', 'off', true);
    insert into public.document_events (company_id, document_id, event, detail) values (d.company_id, d.id, 'viewed', '{"by":"customer"}');
  end if;
  return jsonb_build_object(
    'document', to_jsonb(d) - 'internal_note' - 'public_token' - 'delivery_signature' - 'action_token',
    'lines', coalesce((select jsonb_agg(to_jsonb(l) order by l.seq) from public.document_lines l where l.document_id = d.id and l.deleted_at is null), '[]'::jsonb),
    'customer', (select jsonb_build_object('name', c.name, 'tin', c.tin, 'vrn', c.vrn, 'address', c.address, 'city', c.city, 'email', c.email, 'phone', c.phone) from public.customers c where c.id = d.customer_id),
    'company', (select to_jsonb(co) - 'settings' || jsonb_build_object('payment_details', co.settings -> 'payment_details') from public.companies co where co.id = d.company_id),
    'project', (select jsonb_build_object('code', p.code, 'name', p.name) from public.projects p where p.id = d.project_id),
    'source', (select jsonb_build_object('type', s.type, 'number', s.number) from public.documents s where s.id = d.source_document_id),
    'signer', (select jsonb_build_object('name', p.full_name, 'job_title', p.job_title, 'signature', p.signature_image, 'signed_at', d.signed_at) from public.profiles p where p.id = coalesce(d.signed_by, d.approved_by)));
end;
$$;
grant execute on function public.public_document(text) to anon, authenticated;

-- A write-off is a credit note for the amount owed: no discount, no VAT on top.
create or replace function public.write_off_invoice(p_invoice uuid, p_amount numeric, p_reason text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  inv public.documents := public.document_for(p_invoice, 'view');
  v_cn uuid;
begin
  if not public.has_permission('sales.credit_notes', 'approve') then
    raise exception 'Only an approver can write off' using errcode = '42501', hint = 'permission_denied';
  end if;
  if coalesce(trim(p_reason), '') = '' then
    raise exception 'Give the reason' using errcode = '23514', hint = 'reason_required';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > inv.balance + 0.004 then
    raise exception 'Write off between 0 and %', inv.balance using errcode = '23514', hint = 'bad_amount';
  end if;
  insert into public.documents (company_id, project_id, customer_id, type, currency, fx_rate, credit_reason, source_document_id, notes, discount_pct, vat_rate)
  values (inv.company_id, inv.project_id, inv.customer_id, 'credit_note', inv.currency, inv.fx_rate, 'write_off', inv.id, 'Write-off: ' || trim(p_reason), 0, 0)
  returning id into v_cn;
  insert into public.document_lines (company_id, document_id, seq, description, quantity, unit, unit_price, vat_rate)
  values (inv.company_id, v_cn, 1, 'Write-off of ' || coalesce(inv.number, 'invoice') || ': ' || trim(p_reason), 1, 'item', round(p_amount, 2), 0);
  perform public.document_event(v_cn, 'created', jsonb_build_object('write_off', true));
  perform public.issue_document(v_cn);
  return v_cn;
end;
$$;

-- Sales by product share each document's discount and VAT over its lines.
create or replace function public.sales_report(p_from date, p_to date, p_group text, p_project uuid default null)
returns table (label text, documents bigint, net numeric, vat numeric, total numeric, paid numeric, outstanding numeric)
language sql stable security invoker set search_path = public as $$
  with base as (
    select d.*, case p_group when 'project' then (select code || ' · ' || name from public.projects where id = d.project_id)
                             when 'customer' then (select name from public.customers where id = d.customer_id)
                             else to_char(d.issue_date, 'YYYY-MM') end as label
    from public.documents d
    where d.type = 'invoice' and d.status in ('sent', 'partly_paid', 'paid') and d.deleted_at is null and d.issue_date between p_from and p_to
      and (p_project is null or d.project_id = p_project)
  ), lines as (
    select coalesce(pr.name, l.description) as label, d.id as doc, d.fx_rate,
      case when d.vat_rate is null then l.line_net else round(l.line_total * (1 - d.discount_pct / 100), 2) end as net,
      case when d.vat_rate is null then l.line_vat else round(round(l.line_total * (1 - d.discount_pct / 100), 2) * d.vat_rate / 100, 2) end as vat
    from public.document_lines l join public.documents d on d.id = l.document_id left join public.products pr on pr.id = l.product_id
    where p_group = 'product' and d.type = 'invoice' and d.status in ('sent', 'partly_paid', 'paid') and d.deleted_at is null and l.deleted_at is null
      and d.issue_date between p_from and p_to and (p_project is null or d.project_id = p_project)
  )
  select label, count(*), sum(round((subtotal - discount_total) * fx_rate, 2)), sum(round(vat_total * fx_rate, 2)), sum(round(total * fx_rate, 2)),
    sum(round(paid_total * fx_rate, 2)), sum(round(balance * fx_rate, 2))
  from base where p_group in ('project', 'customer', 'month') group by label
  union all
  select label, count(distinct doc), sum(round(net * fx_rate, 2)), sum(round(vat * fx_rate, 2)), sum(round((net + vat) * fx_rate, 2)), null, null
  from lines group by label;
$$;

-- Office mailbox for the "new quotation" email (optional setting).
create or replace function public.set_company_settings(p_patch jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  k text;
begin
  if not public.has_permission('settings.company', 'edit') then
    raise exception 'You may not change the company settings' using errcode = '42501', hint = 'permission_denied';
  end if;
  for k in select jsonb_object_keys(p_patch) loop
    if not (k = any(array['prefixes', 'payment_details', 'terms', 'quotation_valid_days', 'reminder_days', 'start_numbers', 'expense_approval_limit', 'office_email',
      'invoice_lead_days', 'grace_days', 'billing_paused'])) then
      raise exception 'Unknown setting %', k using errcode = '22023';
    end if;
  end loop;
  update public.companies set settings = settings || p_patch where id = public.my_company_id();
  perform public.audit_write('settings', 'companies', public.my_company_id()::text, null, p_patch);
end;
$$;

grant execute on function public.revise_quotation(uuid) to authenticated;
grant execute on function public.company_vat_rate(uuid) to authenticated;

-- ---------------------------------------------------------------------------
-- Project transfers: money moved from one project's funds to another's (from a fund request the
-- director approved). Never income or expense.
-- ---------------------------------------------------------------------------
create table if not exists public.project_transfers (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  from_project_id uuid not null references public.projects(id),
  to_project_id uuid not null references public.projects(id),
  project_id uuid generated always as (to_project_id) stored,  -- for project-scoped row security
  amount numeric(14,2) not null check (amount > 0),
  transfer_date date not null default current_date,
  fund_request_id uuid references public.fund_requests(id),
  notes text,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz,
  check (from_project_id <> to_project_id)
);
select public.apply_standard_table('project_transfers', 'funds.requests');
-- Made only by the approval below.
drop policy if exists project_transfers_insert on public.project_transfers;
drop policy if exists project_transfers_update on public.project_transfers;
revoke insert, update on public.project_transfers from authenticated;

-- What a project holds now (TZS): confirmed payments - approved expenses + transfers in - transfers out.
create or replace function public.project_available_balance(p_project uuid)
returns numeric language sql stable security definer set search_path = public as $$
  select coalesce((select sum(p.amount_tzs) from public.payments p where p.project_id = p_project and p.status = 'confirmed' and p.deleted_at is null), 0)
       - coalesce((select sum(e.amount_tzs) from public.expenses e where e.project_id = p_project and e.status = 'approved' and e.deleted_at is null), 0)
       + coalesce((select sum(t.amount) from public.project_transfers t where t.to_project_id = p_project and t.deleted_at is null), 0)
       - coalesce((select sum(t.amount) from public.project_transfers t where t.from_project_id = p_project and t.deleted_at is null), 0);
$$;
revoke all on function public.project_available_balance(uuid) from public, anon, authenticated;

-- Every project of the company with what it holds now, for whoever asks for or decides funds.
create or replace function public.project_balances()
returns table (project_id uuid, code text, name text, available numeric)
language plpgsql stable security definer set search_path = public as $$
begin
  if not (public.has_permission('funds.requests', 'create') or public.has_permission('funds.requests', 'approve') or public.has_permission('funds.overview', 'view')) then
    raise exception 'You may not see project funds' using errcode = '42501', hint = 'permission_denied';
  end if;
  return query select p.id, p.code, p.name, public.project_available_balance(p.id) from public.projects p
    where p.company_id = public.my_company_id() and p.deleted_at is null order by p.code;
end;
$$;
grant execute on function public.project_balances() to authenticated;

alter table public.fund_requests
  add column if not exists source_project_id uuid references public.projects(id),
  add column if not exists needs_ceo boolean not null default false,
  add column if not exists available_at_request numeric(14,2),
  add column if not exists transfer_id uuid references public.project_transfers(id);
alter table public.fund_requests drop constraint if exists fund_requests_status_check;
alter table public.fund_requests add constraint fund_requests_status_check check (status in ('submitted', 'approved_fm', 'awaiting_ceo', 'approved', 'rejected', 'paid'));

-- A request the project cannot cover names the project to take from, and goes to the director (CEO).
create or replace function public.fund_requests_rules()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_avail numeric;
  v_short numeric;
begin
  if tg_op = 'UPDATE' and current_setting('mdv.system', true) is distinct from 'on' then
    if new.status is distinct from old.status then
      raise exception 'Use the request actions' using errcode = '42501', hint = 'use_rpc';
    end if;
    if (new.amount, new.purpose, new.project_id, new.source_project_id) is distinct from (old.amount, old.purpose, old.project_id, old.source_project_id) then
      raise exception 'A request cannot be changed once sent; reject it and make a new one' using errcode = '23514', hint = 'request_locked';
    end if;
    if (new.needs_ceo, new.available_at_request, new.transfer_id) is distinct from (old.needs_ceo, old.available_at_request, old.transfer_id) then
      raise exception 'Use the request actions' using errcode = '42501', hint = 'use_rpc';
    end if;
  end if;
  if tg_op = 'INSERT' and current_setting('mdv.system', true) is distinct from 'on' then
    v_avail := public.project_available_balance(new.project_id);
    new.available_at_request := v_avail;
    new.transfer_id := null;
    if new.amount > v_avail then
      v_short := new.amount - greatest(v_avail, 0);
      if new.source_project_id is null then
        raise exception 'The project holds %; choose the project to take the rest from', to_char(v_avail, 'FM999,999,999,990.00') using errcode = '23514', hint = 'source_required';
      end if;
      if new.source_project_id = new.project_id or not exists (select 1 from public.projects where id = new.source_project_id and company_id = new.company_id and deleted_at is null) then
        raise exception 'Choose another project to take the funds from' using errcode = '23514', hint = 'bad_source';
      end if;
      if public.project_available_balance(new.source_project_id) < v_short then
        raise exception 'That project does not hold enough (it needs %)', to_char(v_short, 'FM999,999,999,990.00') using errcode = '23514', hint = 'source_short';
      end if;
      new.needs_ceo := true;
      new.status := 'awaiting_ceo';
    else
      new.source_project_id := null;
      new.needs_ceo := false;
      new.status := 'submitted';
    end if;
  end if;
  return new;
end;
$$;

create or replace function public.decide_fund_request(p_id uuid, p_approve boolean, p_reason text default null)
returns text language plpgsql security definer set search_path = public as $$
declare
  f public.fund_requests;
  v_new text;
  v_short numeric;
  v_transfer uuid;
begin
  select * into f from public.fund_requests where id = p_id and deleted_at is null for update;
  if f.id is null or f.company_id is distinct from public.my_company_id() then
    raise exception 'Request not found' using errcode = 'P0002', hint = 'not_found';
  end if;
  if f.status = 'submitted' then
    if not public.row_access('funds.requests', 'approve', f.company_id, f.created_by, f.project_id) then
      raise exception 'The finance manager decides this step' using errcode = '42501', hint = 'permission_denied';
    end if;
  elsif f.status in ('approved_fm', 'awaiting_ceo') then
    if not public.has_permission('funds.requests.final', 'approve') then
      raise exception 'The director decides this step' using errcode = '42501', hint = 'permission_denied';
    end if;
  else
    raise exception 'This request is already %', f.status using errcode = '23514', hint = 'illegal_transition';
  end if;
  if not p_approve and coalesce(trim(p_reason), '') = '' then
    raise exception 'Give the reason' using errcode = '23514', hint = 'reason_required';
  end if;
  v_new := case when not p_approve then 'rejected' when f.status = 'submitted' then 'approved_fm' else 'approved' end;
  -- The CEO's approval moves what the project lacks from the source project (checked again now).
  if p_approve and f.status = 'awaiting_ceo' then
    v_short := f.amount - greatest(public.project_available_balance(f.project_id), 0);
    if v_short > 0 then
      if public.project_available_balance(f.source_project_id) < v_short then
        raise exception 'The source project no longer holds enough (it needs %)', to_char(v_short, 'FM999,999,999,990.00') using errcode = '23514', hint = 'source_short';
      end if;
      insert into public.project_transfers (company_id, from_project_id, to_project_id, amount, fund_request_id, notes, created_by)
      values (f.company_id, f.source_project_id, f.project_id, round(v_short, 2), f.id, 'For fund request: ' || f.purpose, auth.uid())
      returning id into v_transfer;
    end if;
  end if;
  perform set_config('mdv.system', 'on', true);
  update public.fund_requests set status = v_new,
    fm_approved_by = case when f.status = 'submitted' and p_approve then auth.uid() else fm_approved_by end,
    fm_approved_at = case when f.status = 'submitted' and p_approve then now() else fm_approved_at end,
    approved_by = case when f.status in ('approved_fm', 'awaiting_ceo') and p_approve then auth.uid() else approved_by end,
    approved_at = case when f.status in ('approved_fm', 'awaiting_ceo') and p_approve then now() else approved_at end,
    rejection_reason = case when p_approve then null else trim(p_reason) end,
    rejected_by = case when p_approve then null else auth.uid() end,
    transfer_id = coalesce(v_transfer, transfer_id)
  where id = p_id;
  perform set_config('mdv.system', 'off', true);
  perform public.audit_write(case when p_approve then 'approve' else 'reject' end, 'fund_requests', p_id::text, null,
    jsonb_strip_nulls(jsonb_build_object('status', v_new, 'reason', p_reason, 'transfer', v_transfer, 'transfer_amount', case when v_transfer is not null then v_short end)));
  return v_new;
end;
$$;

-- Project funds with the transfers between projects (net = received - spent + in - out).
drop function if exists public.project_funds(date, date);
create or replace function public.project_funds(p_from date, p_to date)
returns table (project_id uuid, code text, name text, received numeric, spent numeric, net numeric, invoiced numeric, budget numeric, budget_used numeric, outstanding numeric,
  transferred_in numeric, transferred_out numeric)
language sql stable security invoker set search_path = public as $$
  with t as (
    select pr.id, pr.code, pr.name,
      coalesce((select sum(p.amount_tzs) from public.payments p where p.project_id = pr.id and p.status = 'confirmed' and p.deleted_at is null and p.payment_date between p_from and p_to), 0) as received,
      coalesce((select sum(e.amount_tzs) from public.expenses e where e.project_id = pr.id and e.status = 'approved' and e.deleted_at is null and e.expense_date between p_from and p_to), 0) as spent,
      coalesce((select sum(x.amount) from public.project_transfers x where x.to_project_id = pr.id and x.deleted_at is null and x.transfer_date between p_from and p_to), 0) as t_in,
      coalesce((select sum(x.amount) from public.project_transfers x where x.from_project_id = pr.id and x.deleted_at is null and x.transfer_date between p_from and p_to), 0) as t_out,
      coalesce((select sum(round(d.total * d.fx_rate, 2)) from public.documents d where d.project_id = pr.id and d.type = 'invoice' and d.status in ('sent', 'partly_paid', 'paid') and d.deleted_at is null and d.issue_date between p_from and p_to), 0) as invoiced,
      coalesce((select sum(b.amount) from public.budgets b where b.project_id = pr.id and b.year = extract(year from p_to)::int and b.deleted_at is null and b.category_id is null), 0)
        + case when exists (select 1 from public.budgets b where b.project_id = pr.id and b.year = extract(year from p_to)::int and b.deleted_at is null and b.category_id is null) then 0
               else coalesce((select sum(b.amount) from public.budgets b where b.project_id = pr.id and b.year = extract(year from p_to)::int and b.deleted_at is null), 0) end as budget,
      coalesce((select sum(e.amount_tzs) from public.expenses e where e.project_id = pr.id and e.status = 'approved' and e.deleted_at is null and extract(year from e.expense_date) = extract(year from p_to)), 0) as budget_used,
      coalesce((select sum(round(d.balance * d.fx_rate, 2)) from public.documents d where d.project_id = pr.id and d.type = 'invoice' and d.status in ('sent', 'partly_paid') and d.deleted_at is null), 0) as outstanding
    from public.projects pr where pr.deleted_at is null
  )
  select id, code, name, received, spent, received - spent + t_in - t_out, invoiced, budget, budget_used, outstanding, t_in, t_out from t;
$$;
grant execute on function public.project_funds(date, date) to authenticated;

create or replace function public.table_resource(p_table text, p_row jsonb default null)
returns text language sql immutable as $$
  select case p_table
    when 'projects' then 'settings.projects'
    when 'customers' then 'catalog.customers'
    when 'customer_contacts' then 'catalog.customers'
    when 'products' then 'catalog.products'
    when 'documents' then coalesce(public.doc_resource(p_row ->> 'type'), 'sales')
    when 'payments' then 'payments.received'
    when 'money_accounts' then 'funds.accounts'
    when 'transfers' then 'funds.accounts'
    when 'expenses' then 'funds.expenses'
    when 'expense_categories' then 'funds.expenses'
    when 'fund_requests' then 'funds.requests'
    when 'project_transfers' then 'funds.requests'
    when 'budgets' then 'funds.budgets'
    when 'bank_statement_lines' then 'funds.reconcile'
    when 'packages' then 'subscriptions.packages'
    when 'subscriptions' then 'subscriptions.list'
  end;
$$;
