-- Project logos: a project may have its own logo, and the public view of its documents carries it.
-- Runs on its own (SQL Editor or `npm run test:db`); everything is rolled back.
begin;

create or replace function pg_temp.check(p_name text, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok is distinct from true then raise exception 'FAILED: %', p_name; end if;
end $$;

do $t$
declare
  co uuid := 'a0000000-0000-4000-8000-000000000001';
  fms uuid := 'c0000000-0000-4000-8000-000000000002';
  cust uuid;
  doc uuid;
  tok text := encode(gen_random_bytes(24), 'hex');
  pub jsonb;
begin
  perform set_config('mdv.system', 'on', true);
  insert into public.customers (company_id, name) values (co, 'Logo Test Ltd') returning id into cust;
  insert into public.documents (company_id, project_id, customer_id, type, currency, public_token)
  values (co, fms, cust, 'quotation', 'TZS', tok) returning id into doc;

  pub := public.public_document(tok);
  perform pg_temp.check('the public view carries the project id', (pub -> 'project' ->> 'id')::uuid = fms);
  perform pg_temp.check('a project without a logo has none in the public view', (pub -> 'project' ->> 'logo_url') is null);

  update public.projects set logo_url = '/api/project-logo/' || fms || '?v=1' where id = fms;
  pub := public.public_document(tok);
  perform pg_temp.check('the public view carries the project logo', pub -> 'project' ->> 'logo_url' = '/api/project-logo/' || fms || '?v=1');
  perform pg_temp.check('the project code and name are still there', pub -> 'project' ->> 'code' is not null and pub -> 'project' ->> 'name' is not null);
  perform set_config('mdv.system', 'off', true);
end $t$;

select 'PROJECT LOGO TESTS PASSED' as result;

rollback;
select '07_project_logos_tests.sql: all checks passed. Nothing was saved.' as result;
