-- Phase 1: users, roles and scopes, row security, audit log, soft delete only, the last director.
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
  other_co uuid := gen_random_uuid();
  director uuid := 'd0000000-0000-4000-8000-000000000001';
  fm uuid := 'd0000000-0000-4000-8000-000000000002';
  sales uuid := 'd0000000-0000-4000-8000-000000000004';
  lead uuid := 'd0000000-0000-4000-8000-000000000005';
  stranger uuid := 'd0000000-0000-4000-8000-000000000009';
  fms uuid := 'c0000000-0000-4000-8000-000000000002';
  dereva uuid := 'c0000000-0000-4000-8000-000000000003';
  n integer;
  ok boolean;
  ctx jsonb;
begin
  -- Users (the auth trigger makes their profiles).
  insert into auth.users (id, email, raw_user_meta_data) values
    (director, 'director@mdv.test', jsonb_build_object('full_name', 'Dora Director', 'company_id', co)),
    (fm, 'finance@mdv.test', jsonb_build_object('full_name', 'Fatuma Finance', 'company_id', co)),
    (sales, 'sales@mdv.test', jsonb_build_object('full_name', 'Saidi Sales', 'company_id', co)),
    (lead, 'lead@mdv.test', jsonb_build_object('full_name', 'Lulu Lead', 'company_id', co));
  insert into public.companies (id, name) values (other_co, 'Other Ltd');
  insert into auth.users (id, email, raw_user_meta_data) values (stranger, 'x@other.test', jsonb_build_object('full_name', 'Stranger', 'company_id', other_co));
  perform pg_temp.check('a profile is made for each new user', (select count(*) from public.profiles where id in (director, fm, sales, lead, stranger)) = 5);
  perform pg_temp.check('the profile takes the name and company', (select full_name = 'Dora Director' and company_id = co from public.profiles where id = director));

  insert into public.user_roles (user_id, role_id) values
    (director, 'b0000000-0000-4000-8000-000000000001'),
    (fm, 'b0000000-0000-4000-8000-000000000002'),
    (sales, 'b0000000-0000-4000-8000-000000000004'),
    (lead, 'b0000000-0000-4000-8000-000000000005');
  insert into public.project_members (project_id, user_id) values (fms, lead);

  -- Scopes
  perform pg_temp.check('the director may do everything', public.permission_scope_for(director, 'settings.users', 'delete') = 'all');
  perform pg_temp.check('the finance manager edits projects', public.permission_scope_for(fm, 'settings.projects', 'edit') = 'all');
  perform pg_temp.check('the finance manager does not edit users', public.permission_scope_for(fm, 'settings.users', 'edit') is null);
  perform pg_temp.check('a sales officer sees their own', public.permission_scope_for(sales, 'dashboard', 'view') = 'own');
  perform pg_temp.check('a project lead sees their projects', public.permission_scope_for(lead, 'dashboard', 'view') = 'project');
  perform pg_temp.check('a child resource takes the parent grant', public.permission_scope_for((select id from public.profiles where id = director), 'settings.audit', 'view') = 'all');

  -- Session context
  perform pg_temp.as_user(fm);
  ctx := public.session_context();
  perform pg_temp.check('session has the profile, roles, grants, menu and projects',
    ctx -> 'profile' ->> 'full_name' = 'Fatuma Finance' and jsonb_array_length(ctx -> 'roles') = 1 and jsonb_array_length(ctx -> 'grants') > 0
    and jsonb_array_length(ctx -> 'resources') >= 7 and jsonb_array_length(ctx -> 'projects') = 4);
  perform pg_temp.check('the signature is not sent with the session', not (ctx -> 'profile' ? 'signature_image'));

  -- Row security: company
  perform pg_temp.check('staff see their company only', (select count(*) from public.companies) = 1);
  perform pg_temp.check('staff see the profiles of their company only', not exists (select 1 from public.profiles where id = stranger));
  perform pg_temp.as_user(stranger);
  perform pg_temp.check('another company sees none of MDV''s projects', (select count(*) from public.projects) = 0);

  -- Projects: the finance manager edits, the sales officer cannot.
  perform pg_temp.as_user(fm);
  update public.projects set description = 'Changed by finance' where id = dereva;
  get diagnostics n = row_count;
  perform pg_temp.check('the finance manager edits a project', n = 1);
  perform pg_temp.as_user(sales);
  update public.projects set description = 'Changed by sales' where id = dereva;
  get diagnostics n = row_count;
  perform pg_temp.check('a sales officer cannot edit a project', n = 0);
  ok := false;
  begin
    insert into public.projects (company_id, code, name) values (co, 'SALESX', 'Sales project');
  exception when insufficient_privilege then ok := true;
  end;
  perform pg_temp.check('a sales officer cannot add a project', ok);

  -- Audit log and soft delete
  perform pg_temp.as_admin();
  perform pg_temp.check('the change is in the audit log with its author',
    exists (select 1 from public.audit_log where table_name = 'projects' and row_id = dereva::text and action = 'update' and actor_id = fm and after ->> 'description' = 'Changed by finance'));
  perform pg_temp.check('the change records who and when', (select updated_by = fm from public.projects where id = dereva));
  ok := false;
  begin
    delete from public.projects where id = dereva;
  exception when insufficient_privilege then ok := true;
  end;
  perform pg_temp.check('records are never hard-deleted', ok);
  perform pg_temp.as_user(fm);
  ok := false;
  begin
    update public.projects set deleted_at = now() where id = dereva;
  exception when insufficient_privilege then ok := true;
  end;
  perform pg_temp.check('deleting needs the delete permission', ok);
  perform pg_temp.as_user(fm);
  perform pg_temp.check('the finance manager reads the audit log', (select count(*) from public.audit_log) > 0);
  perform pg_temp.as_user(sales);
  perform pg_temp.check('a sales officer does not read the audit log', (select count(*) from public.audit_log) = 0);

  -- Users and roles
  perform pg_temp.as_user(sales);
  ok := false;
  begin
    update public.profiles set is_active = false where id = sales;
  exception when insufficient_privilege then ok := true;
  end;
  perform pg_temp.check('a user cannot switch their own account on or off', ok);
  update public.profiles set phone = '+255700000004' where id = sales;
  perform pg_temp.as_admin();
  perform pg_temp.check('a user changes their own phone', (select phone from public.profiles where id = sales) = '+255700000004');
  perform pg_temp.as_user(fm);
  ok := false;
  begin
    insert into public.user_roles (user_id, role_id) values (sales, 'b0000000-0000-4000-8000-000000000001');
  exception when insufficient_privilege then ok := true;
  end;
  perform pg_temp.check('only a user administrator gives roles', ok);
  perform pg_temp.as_user(director);
  ok := false;
  begin
    delete from public.user_roles where user_id = director and role_id = 'b0000000-0000-4000-8000-000000000001';
  exception when check_violation then ok := true;
  end;
  perform pg_temp.check('the last director keeps the role', ok);
  insert into public.user_roles (user_id, role_id) values (fm, 'b0000000-0000-4000-8000-000000000003');
  perform pg_temp.check('the director gives a role', exists (select 1 from public.user_roles where user_id = fm and role_id = 'b0000000-0000-4000-8000-000000000003'));
  update public.profiles set is_active = false where id = sales;
  perform pg_temp.check('a switched-off user has no permissions', public.permission_scope_for(sales, 'dashboard', 'view') is null);
  perform pg_temp.as_admin();
end $t$;

select 'CORE TESTS PASSED' as result;

rollback;
select '01_core_tests.sql: all checks passed. Nothing was saved.' as result;
