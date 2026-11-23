-- MDV Accounts, phase 1: the company, staff, roles and permissions, projects, the audit log.
-- Every data table carries id, company_id, created_at, created_by, updated_at, updated_by, deleted_at;
-- rows are soft-deleted only. Permissions are per resource (menu key) and action, with a scope:
-- all records, the records of the user's projects, or the user's own records.

create extension if not exists pgcrypto;

create type public.permission_action as enum ('view', 'create', 'edit', 'delete', 'approve', 'export');
create type public.grant_scope as enum ('own', 'project', 'all');

-- ---------------------------------------------------------------------------
-- Company and staff
-- ---------------------------------------------------------------------------
create table public.companies (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  legal_name text,
  tin text,
  vrn text,
  address text,
  city text,
  country text not null default 'Tanzania',
  phone text,
  email text,
  website text,
  logo_url text,
  base_currency text not null default 'TZS',
  vat_rate numeric(5,2) not null default 18,
  settings jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);

create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  company_id uuid references public.companies(id),
  full_name text not null default '',
  email text,
  phone text,
  job_title text,
  avatar_url text,
  signature_image text,
  is_active boolean not null default true,
  notification_prefs jsonb not null default '{"email": true, "sms": true}'::jsonb,
  last_seen_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index profiles_company_idx on public.profiles (company_id);

-- ---------------------------------------------------------------------------
-- Access control
-- ---------------------------------------------------------------------------
create table public.resources (
  key text primary key,
  parent_key text references public.resources(key) on delete cascade,
  name text not null,
  label_prefix text,            -- "1", "2" ... so the menu is numbered
  path text,                    -- app route
  icon text,                    -- lucide icon name
  sort_order integer not null default 0,
  check (key ~ '^[a-z0-9_]+(\.[a-z0-9_]+)*$')
);

create table public.roles (
  id uuid primary key default gen_random_uuid(),
  company_id uuid references public.companies(id) on delete cascade,
  name text not null,
  description text,
  is_system boolean not null default false,
  is_owner boolean not null default false,  -- Owner / Director: everything
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid
);
create unique index roles_company_name_idx on public.roles (coalesce(company_id, '00000000-0000-0000-0000-000000000000'::uuid), lower(name));

create table public.role_grants (
  id uuid primary key default gen_random_uuid(),
  role_id uuid not null references public.roles(id) on delete cascade,
  resource_key text not null references public.resources(key) on delete cascade,
  actions public.permission_action[] not null default '{}',
  scope public.grant_scope not null default 'all',
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  unique (role_id, resource_key)
);

create table public.user_roles (
  user_id uuid not null references public.profiles(id) on delete cascade,
  role_id uuid not null references public.roles(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (user_id, role_id)
);

-- Business lines: FMS, Dereva Kiganjani, Ukaguzi Magari, the next app, MDV general.
create table public.projects (
  id uuid primary key default gen_random_uuid(),
  company_id uuid not null references public.companies(id),
  code text not null check (code ~ '^[A-Z0-9_]{2,12}$'),
  name text not null,
  description text,
  lead_id uuid references public.profiles(id),
  is_default boolean not null default false,  -- "MDV general": documents not tied to an app
  active boolean not null default true,
  created_at timestamptz not null default now(),
  created_by uuid,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  deleted_at timestamptz
);
create unique index projects_company_code_idx on public.projects (company_id, code) where deleted_at is null;
create unique index projects_one_default_idx on public.projects (company_id) where is_default and deleted_at is null;

-- Staff who work on a project (project-scoped grants see only these projects).
create table public.project_members (
  project_id uuid not null references public.projects(id) on delete cascade,
  user_id uuid not null references public.profiles(id) on delete cascade,
  created_at timestamptz not null default now(),
  created_by uuid,
  primary key (project_id, user_id)
);

create table public.audit_log (
  id bigint generated always as identity primary key,
  company_id uuid,
  actor_id uuid,
  action text not null,           -- insert, update, delete, send, payment, approve, void, login ...
  table_name text not null,
  row_id text,
  before jsonb,
  after jsonb,
  created_at timestamptz not null default now()
);
create index audit_log_company_created_idx on public.audit_log (company_id, created_at desc);
create index audit_log_row_idx on public.audit_log (table_name, row_id);

-- ---------------------------------------------------------------------------
-- The signed-in user
-- ---------------------------------------------------------------------------
create or replace function public.my_company_id()
returns uuid language sql stable security definer set search_path = public as $$
  select company_id from public.profiles where id = auth.uid();
$$;

create or replace function public.is_owner()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id
    join public.profiles p on p.id = ur.user_id
    where ur.user_id = auth.uid() and r.is_owner and p.is_active
  );
$$;

-- The widest scope the user's roles give for the action: per role the most specific grant wins
-- (the grant on the resource itself, else its closest parent), then the widest across roles.
create or replace function public.permission_scope_for(p_user uuid, p_resource text, p_action public.permission_action)
returns public.grant_scope language plpgsql stable security definer set search_path = public as $$
declare
  v_scope public.grant_scope;
begin
  if p_user is null or not exists (select 1 from public.profiles where id = p_user and is_active) then
    return null;
  end if;
  if exists (select 1 from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = p_user and r.is_owner) then
    return 'all'::public.grant_scope;
  end if;
  with best as (
    select distinct on (ur.role_id) ur.role_id, g.actions, g.scope
    from public.user_roles ur
    join public.role_grants g on g.role_id = ur.role_id
    where ur.user_id = p_user
      and (g.resource_key = p_resource or p_resource like g.resource_key || '.%')
    order by ur.role_id, length(g.resource_key) desc
  )
  select max(scope) into v_scope from best where p_action = any(actions);
  return v_scope;
end;
$$;

create or replace function public.permission_scope(p_resource text, p_action public.permission_action)
returns public.grant_scope language sql stable security definer set search_path = public as $$
  select public.permission_scope_for(auth.uid(), p_resource, p_action);
$$;

create or replace function public.has_permission(p_resource text, p_action public.permission_action)
returns boolean language sql stable security definer set search_path = public as $$
  select public.permission_scope(p_resource, p_action) is not null;
$$;

create or replace function public.is_project_member(p_project uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.project_members where project_id = p_project and user_id = auth.uid())
      or exists (select 1 from public.projects where id = p_project and lead_id = auth.uid());
$$;

-- Row check used by every data table: the company, then the scope (all, the user's projects, own).
create or replace function public.row_access(p_resource text, p_action public.permission_action, p_company uuid, p_created_by uuid, p_project uuid default null)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  v_scope public.grant_scope := public.permission_scope(p_resource, p_action);
begin
  if v_scope is null or p_company is distinct from public.my_company_id() then
    return false;
  end if;
  if v_scope = 'all' then
    return true;
  end if;
  if v_scope = 'project' then
    return p_project is not null and public.is_project_member(p_project);
  end if;
  return p_created_by = auth.uid();
end;
$$;

-- ---------------------------------------------------------------------------
-- Audit: who and when on every row, the audit log, soft delete only
-- ---------------------------------------------------------------------------
create or replace function public.set_audit_fields()
returns trigger language plpgsql as $$
declare
  j jsonb := to_jsonb(new);
begin
  if tg_op = 'INSERT' then
    if j ? 'company_id' and (j ->> 'company_id') is null then
      new := jsonb_populate_record(new, jsonb_build_object('company_id', public.my_company_id()));
    end if;
    new.created_at := coalesce(new.created_at, now());
    new.created_by := coalesce(new.created_by, auth.uid());
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), new.created_by);
  else
    new.created_at := old.created_at;
    new.created_by := old.created_by;
    new.updated_at := now();
    new.updated_by := coalesce(auth.uid(), old.updated_by);
  end if;
  return new;
end;
$$;

create or replace function public.audit_write(p_action text, p_table text, p_row_id text, p_before jsonb, p_after jsonb, p_company uuid default null)
returns void language plpgsql security definer set search_path = public as $$
begin
  insert into public.audit_log (company_id, actor_id, action, table_name, row_id, before, after)
  values (coalesce(p_company, public.my_company_id()), auth.uid(), p_action, p_table, p_row_id, p_before, p_after);
end;
$$;

-- Every insert, change and soft delete of an audited table goes to the audit log.
create or replace function public.audit_row()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_action text;
  v_company uuid;
begin
  if tg_op = 'INSERT' then
    v_action := 'insert';
  elsif (to_jsonb(new) ->> 'deleted_at') is not null and (to_jsonb(old) ->> 'deleted_at') is null then
    v_action := 'delete';
  else
    v_action := 'update';
  end if;
  v_company := nullif(to_jsonb(new) ->> 'company_id', '')::uuid;
  if tg_table_name = 'companies' then v_company := new.id; end if;
  insert into public.audit_log (company_id, actor_id, action, table_name, row_id, before, after)
  values (v_company, auth.uid(), v_action, tg_table_name, (to_jsonb(new) ->> 'id'),
          case when tg_op = 'UPDATE' then to_jsonb(old) end, to_jsonb(new));
  return null;
end;
$$;

-- Setting deleted_at needs the delete action on the table's resource; hard deletes are refused.
create or replace function public.guard_soft_delete()
returns trigger language plpgsql as $$
begin
  if new.deleted_at is not null and old.deleted_at is null and auth.uid() is not null
     and not public.has_permission(tg_argv[0], 'delete') then
    raise exception 'You do not have permission to delete records in %', tg_argv[0] using errcode = '42501', hint = 'permission_denied';
  end if;
  return new;
end;
$$;

create or replace function public.refuse_hard_delete()
returns trigger language plpgsql as $$
begin
  raise exception 'Records are never deleted; mark them deleted instead' using errcode = '42501', hint = 'soft_delete_only';
end;
$$;

-- Standard columns, triggers, grants and row security for a data table governed by a resource.
-- A project_id column makes the "project" scope apply.
create or replace function public.apply_standard_table(p_table text, p_resource text)
returns void language plpgsql as $$
declare
  has_project boolean;
  proj text;
begin
  select exists (select 1 from information_schema.columns where table_schema = 'public' and table_name = p_table and column_name = 'project_id') into has_project;
  proj := case when has_project then 'project_id' else 'null::uuid' end;
  execute format('create index if not exists %I on public.%I (company_id) where deleted_at is null', p_table || '_company_idx', p_table);
  execute format('drop trigger if exists %I on public.%I', p_table || '_audit_fields', p_table);
  execute format('create trigger %I before insert or update on public.%I for each row execute function public.set_audit_fields()', p_table || '_audit_fields', p_table);
  execute format('drop trigger if exists %I on public.%I', p_table || '_audit', p_table);
  execute format('create trigger %I after insert or update on public.%I for each row execute function public.audit_row()', p_table || '_audit', p_table);
  execute format('drop trigger if exists %I on public.%I', p_table || '_soft_delete', p_table);
  execute format('create trigger %I before update on public.%I for each row execute function public.guard_soft_delete(%L)', p_table || '_soft_delete', p_table, p_resource);
  execute format('drop trigger if exists %I on public.%I', p_table || '_no_delete', p_table);
  execute format('create trigger %I before delete on public.%I for each row when (current_setting(''mdv.allow_delete'', true) is distinct from ''on'') execute function public.refuse_hard_delete()', p_table || '_no_delete', p_table);
  execute format('grant select, insert, update on public.%I to authenticated', p_table);
  execute format('grant all on public.%I to service_role', p_table);
  execute format('alter table public.%I enable row level security', p_table);
  execute format('drop policy if exists %I on public.%I', p_table || '_select', p_table);
  execute format('create policy %I on public.%I for select to authenticated using (deleted_at is null and public.row_access(%L, ''view'', company_id, created_by, %s))', p_table || '_select', p_table, p_resource, proj);
  execute format('drop policy if exists %I on public.%I', p_table || '_insert', p_table);
  execute format('create policy %I on public.%I for insert to authenticated with check (company_id = public.my_company_id() and public.has_permission(%L, ''create'') and (public.permission_scope(%L, ''create'') <> ''project'' or public.is_project_member(%s)))', p_table || '_insert', p_table, p_resource, p_resource, proj);
  execute format('drop policy if exists %I on public.%I', p_table || '_update', p_table);
  execute format('create policy %I on public.%I for update to authenticated using (deleted_at is null and (public.row_access(%L, ''edit'', company_id, created_by, %s) or public.row_access(%L, ''delete'', company_id, created_by, %s) or public.row_access(%L, ''approve'', company_id, created_by, %s))) with check (company_id = public.my_company_id())',
    p_table || '_update', p_table, p_resource, proj, p_resource, proj, p_resource, proj);
end;
$$;

-- ---------------------------------------------------------------------------
-- New users: a profile for every sign-up (invited by the director, with the company and roles)
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name, company_id, phone, job_title)
  values (
    new.id,
    new.email,
    coalesce(nullif(new.raw_user_meta_data ->> 'full_name', ''), split_part(coalesce(new.email, ''), '@', 1)),
    nullif(new.raw_user_meta_data ->> 'company_id', '')::uuid,
    new.raw_user_meta_data ->> 'phone',
    new.raw_user_meta_data ->> 'job_title'
  )
  on conflict (id) do nothing;
  return new;
end;
$$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- A user may change their own name, phone, picture and signature, never their company or active flag.
create or replace function public.profiles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is not null and not public.has_permission('settings.users', 'edit') then
    if new.company_id is distinct from old.company_id or new.is_active is distinct from old.is_active or new.email is distinct from old.email then
      raise exception 'Only a user administrator can change this' using errcode = '42501', hint = 'permission_denied';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;
create trigger profiles_guard before update on public.profiles for each row execute function public.profiles_guard();

-- Roles and grants change only through settings.roles (edit); the owner role cannot be removed from the last owner.
create or replace function public.user_roles_guard()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_role uuid := coalesce(old.role_id, new.role_id);
begin
  if auth.uid() is not null and not public.has_permission('settings.users', 'edit') then
    raise exception 'Only a user administrator can change roles' using errcode = '42501', hint = 'permission_denied';
  end if;
  if tg_op = 'DELETE' and (select is_owner from public.roles where id = v_role)
     and (select count(*) from public.user_roles ur join public.profiles p on p.id = ur.user_id where ur.role_id = v_role and p.is_active) <= 1 then
    raise exception 'The company must keep at least one director' using errcode = '23514', hint = 'last_owner';
  end if;
  perform public.audit_write(lower(tg_op) || '_role', 'user_roles', coalesce(old.user_id, new.user_id)::text,
    case when tg_op = 'DELETE' then to_jsonb(old) end, case when tg_op = 'INSERT' then to_jsonb(new) end);
  return coalesce(new, old);
end;
$$;
create trigger user_roles_guard before insert or delete on public.user_roles for each row execute function public.user_roles_guard();

-- ---------------------------------------------------------------------------
-- Session context: everything the app shell needs, in one call
-- ---------------------------------------------------------------------------
create or replace function public.session_context()
returns jsonb language plpgsql volatile security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_company uuid;
begin
  if v_uid is null then return null; end if;
  update public.profiles set last_seen_at = now() where id = v_uid and (last_seen_at is null or last_seen_at < now() - interval '5 minutes');
  select company_id into v_company from public.profiles where id = v_uid;
  return jsonb_build_object(
    'profile', (select to_jsonb(p) - 'signature_image' from public.profiles p where p.id = v_uid),
    'roles', coalesce((select jsonb_agg(jsonb_build_object('id', r.id, 'name', r.name, 'is_owner', r.is_owner) order by r.name)
                       from public.user_roles ur join public.roles r on r.id = ur.role_id where ur.user_id = v_uid), '[]'::jsonb),
    'grants', coalesce((select jsonb_agg(jsonb_build_object('role_id', g.role_id, 'resource_key', g.resource_key, 'actions', g.actions, 'scope', g.scope))
                        from public.role_grants g join public.user_roles ur on ur.role_id = g.role_id where ur.user_id = v_uid), '[]'::jsonb),
    'resources', coalesce((select jsonb_agg(to_jsonb(r) order by r.sort_order) from public.resources r), '[]'::jsonb),
    'company', (select to_jsonb(c) - 'settings' from public.companies c where c.id = v_company),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'code', p.code, 'name', p.name) order by p.is_default desc, p.code)
                          from public.projects p where p.company_id = v_company and p.deleted_at is null and p.active), '[]'::jsonb),
    'my_projects', coalesce((select jsonb_agg(project_id) from public.project_members where user_id = v_uid), '[]'::jsonb)
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Row security for the access-control tables
-- ---------------------------------------------------------------------------
alter table public.companies enable row level security;
alter table public.profiles enable row level security;
alter table public.resources enable row level security;
alter table public.roles enable row level security;
alter table public.role_grants enable row level security;
alter table public.user_roles enable row level security;
alter table public.project_members enable row level security;
alter table public.audit_log enable row level security;

create policy companies_select on public.companies for select to authenticated using (id = public.my_company_id());
create policy companies_update on public.companies for update to authenticated
  using (id = public.my_company_id() and public.has_permission('settings.company', 'edit'))
  with check (id = public.my_company_id());

create policy profiles_select on public.profiles for select to authenticated using (id = auth.uid() or company_id = public.my_company_id());
create policy profiles_update_self on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy profiles_update_admin on public.profiles for update to authenticated
  using (company_id = public.my_company_id() and public.has_permission('settings.users', 'edit'))
  with check (company_id = public.my_company_id());

create policy resources_select on public.resources for select to authenticated using (true);

create policy roles_select on public.roles for select to authenticated using (company_id is null or company_id = public.my_company_id());
create policy roles_write on public.roles for all to authenticated
  using (company_id = public.my_company_id() and not is_system and public.has_permission('settings.roles', 'edit'))
  with check (company_id = public.my_company_id() and not is_system and not is_owner and public.has_permission('settings.roles', 'edit'));

create policy role_grants_select on public.role_grants for select to authenticated
  using (exists (select 1 from public.roles r where r.id = role_id and (r.company_id is null or r.company_id = public.my_company_id())));
create policy role_grants_write on public.role_grants for all to authenticated
  using (public.has_permission('settings.roles', 'edit') and exists (select 1 from public.roles r where r.id = role_id and r.company_id = public.my_company_id() and not r.is_owner))
  with check (public.has_permission('settings.roles', 'edit') and exists (select 1 from public.roles r where r.id = role_id and r.company_id = public.my_company_id() and not r.is_owner));

create policy user_roles_select on public.user_roles for select to authenticated
  using (exists (select 1 from public.profiles p where p.id = user_id and p.company_id = public.my_company_id()));
create policy user_roles_write on public.user_roles for all to authenticated
  using (public.has_permission('settings.users', 'edit') and exists (select 1 from public.profiles p where p.id = user_id and p.company_id = public.my_company_id()))
  with check (public.has_permission('settings.users', 'edit') and exists (select 1 from public.profiles p where p.id = user_id and p.company_id = public.my_company_id()));

create policy project_members_select on public.project_members for select to authenticated
  using (exists (select 1 from public.projects p where p.id = project_id and p.company_id = public.my_company_id()));
create policy project_members_write on public.project_members for all to authenticated
  using (public.has_permission('settings.projects', 'edit') and exists (select 1 from public.projects p where p.id = project_id and p.company_id = public.my_company_id()))
  with check (public.has_permission('settings.projects', 'edit') and exists (select 1 from public.projects p where p.id = project_id and p.company_id = public.my_company_id()));

create policy audit_log_select on public.audit_log for select to authenticated
  using (company_id = public.my_company_id() and public.has_permission('settings.audit', 'view'));

grant usage on schema public to authenticated, anon, service_role;
grant select on public.resources to authenticated;
grant select, update on public.companies, public.profiles to authenticated;
grant select, insert, update, delete on public.roles, public.role_grants, public.user_roles, public.project_members to authenticated;
grant select on public.audit_log to authenticated;
grant all on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

-- Projects: standard data table (resource settings.projects).
select public.apply_standard_table('projects', 'settings.projects');
-- The project's own row is its project: members and leads see it with project scope.
drop policy if exists projects_select on public.projects;
create policy projects_select on public.projects for select to authenticated
  using (deleted_at is null and company_id = public.my_company_id());

-- Company changes are audited too.
create trigger companies_audit after insert or update on public.companies for each row execute function public.audit_row();
create trigger companies_audit_fields before insert or update on public.companies for each row execute function public.set_audit_fields();
