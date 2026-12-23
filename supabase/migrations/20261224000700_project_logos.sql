-- Each project may have its own logo. Documents of that project (and their emails) use it; without one they
-- use the company logo. The image is in the private "files" bucket at projects/<id>/logo.png;
-- logo_url (/api/project-logo/<id>?v=<version>) says there is one and changes when it is replaced.
alter table public.projects add column if not exists logo_url text;

-- The public view also carries the project logo.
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
    'project', (select jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name, 'logo_url', p.logo_url) from public.projects p where p.id = d.project_id),
    'source', (select jsonb_build_object('type', s.type, 'number', s.number) from public.documents s where s.id = d.source_document_id),
    'signer', (select jsonb_build_object('name', p.full_name, 'job_title', p.job_title, 'signature', p.signature_image, 'signed_at', d.signed_at) from public.profiles p where p.id = coalesce(d.signed_by, d.approved_by)));
end;
$$;
grant execute on function public.public_document(text) to anon, authenticated;
