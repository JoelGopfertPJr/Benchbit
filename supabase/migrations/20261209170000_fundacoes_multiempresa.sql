-- BenchBit · Passo 1: fundações multiempresa
-- Empresas (tenants), membros com perfis, e a estrutura Projeto > Ciclo > Cenário, mais a biblioteca de testes e steps.

-- ---------- Tipos ----------
create type public.org_role as enum ('org_admin', 'test_manager', 'tester', 'viewer');
create type public.app_type as enum ('web', 'sap_fiori', 'sap_gui');

-- ---------- Perfis de utilizador ----------
create table public.profiles (
  id uuid primary key references auth.users (id) on delete cascade,
  full_name text,
  locale text not null default 'pt' check (locale in ('pt', 'en')),
  created_at timestamptz not null default now()
);

-- ---------- Empresas e membros ----------
create table public.organizations (
  id uuid primary key default gen_random_uuid(),
  name text not null check (char_length(name) between 2 and 120),
  logo_url text,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);

create table public.organization_members (
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  role public.org_role not null default 'tester',
  created_at timestamptz not null default now(),
  primary key (org_id, user_id)
);
create index organization_members_user_idx on public.organization_members (user_id);

-- ---------- Estrutura de testes ----------
create table public.test_projects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  description text,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index test_projects_org_idx on public.test_projects (org_id);

create table public.test_cycles (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid not null references public.test_projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  description text,
  start_date date,
  end_date date,
  position int not null default 0,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index test_cycles_project_idx on public.test_cycles (project_id);
create index test_cycles_org_idx on public.test_cycles (org_id);

create table public.test_scenarios (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid not null references public.test_projects (id) on delete cascade,
  cycle_id uuid references public.test_cycles (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  description text,
  position int not null default 0,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index test_scenarios_project_idx on public.test_scenarios (project_id);
create index test_scenarios_cycle_idx on public.test_scenarios (cycle_id);
create index test_scenarios_org_idx on public.test_scenarios (org_id);

-- Biblioteca de testes do projeto (reutilizáveis em vários ciclos/cenários no passo 2)
create table public.tests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid not null references public.test_projects (id) on delete cascade,
  name text not null check (char_length(name) between 1 and 200),
  description text,
  app_type public.app_type not null default 'web',
  app_url text,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index tests_project_idx on public.tests (project_id);
create index tests_org_idx on public.tests (org_id);

create table public.test_steps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  test_id uuid not null references public.tests (id) on delete cascade,
  position int not null default 0,
  action text not null,
  expected_result text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index test_steps_test_idx on public.test_steps (test_id, position);
create index test_steps_org_idx on public.test_steps (org_id);

-- ---------- Coerência de empresa entre pai e filho ----------
create or replace function public.enforce_same_org()
returns trigger language plpgsql set search_path = '' as $$
declare parent_org uuid;
begin
  if tg_table_name in ('test_cycles', 'test_scenarios', 'tests') then
    select org_id into parent_org from public.test_projects where id = new.project_id;
    if parent_org is distinct from new.org_id then
      raise exception 'org_id não corresponde ao projeto';
    end if;
  end if;
  if tg_table_name = 'test_scenarios' and new.cycle_id is not null then
    if not exists (select 1 from public.test_cycles c where c.id = new.cycle_id and c.project_id = new.project_id) then
      raise exception 'o ciclo não pertence ao projeto';
    end if;
  end if;
  if tg_table_name = 'test_steps' then
    select org_id into parent_org from public.tests where id = new.test_id;
    if parent_org is distinct from new.org_id then
      raise exception 'org_id não corresponde ao teste';
    end if;
  end if;
  return new;
end $$;

create trigger test_cycles_same_org before insert or update on public.test_cycles for each row execute function public.enforce_same_org();
create trigger test_scenarios_same_org before insert or update on public.test_scenarios for each row execute function public.enforce_same_org();
create trigger tests_same_org before insert or update on public.tests for each row execute function public.enforce_same_org();
create trigger test_steps_same_org before insert or update on public.test_steps for each row execute function public.enforce_same_org();

create or replace function public.touch_updated_at()
returns trigger language plpgsql set search_path = '' as $$
begin new.updated_at = now(); return new; end $$;

create trigger test_projects_touch before update on public.test_projects for each row execute function public.touch_updated_at();
create trigger test_cycles_touch before update on public.test_cycles for each row execute function public.touch_updated_at();
create trigger test_scenarios_touch before update on public.test_scenarios for each row execute function public.touch_updated_at();
create trigger tests_touch before update on public.tests for each row execute function public.touch_updated_at();
create trigger test_steps_touch before update on public.test_steps for each row execute function public.touch_updated_at();

-- ---------- Funções de acesso (usadas pelas políticas RLS) ----------
create or replace function public.is_org_member(p_org uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.organization_members m where m.org_id = p_org and m.user_id = (select auth.uid()));
$$;

create or replace function public.has_org_role(p_org uuid, p_roles public.org_role[])
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.organization_members m
                 where m.org_id = p_org and m.user_id = (select auth.uid()) and m.role = any (p_roles));
$$;

-- Cria uma empresa e torna o utilizador atual o seu administrador
create or replace function public.create_organization(p_name text)
returns uuid language plpgsql security definer set search_path = '' as $$
declare v_org uuid;
begin
  if (select auth.uid()) is null then raise exception 'não autenticado'; end if;
  insert into public.organizations (name, created_by) values (trim(p_name), (select auth.uid())) returning id into v_org;
  insert into public.organization_members (org_id, user_id, role) values (v_org, (select auth.uid()), 'org_admin');
  return v_org;
end $$;

revoke all on function public.create_organization(text) from public, anon;
grant execute on function public.create_organization(text) to authenticated;
revoke all on function public.is_org_member(uuid) from public, anon;
grant execute on function public.is_org_member(uuid) to authenticated;
revoke all on function public.has_org_role(uuid, public.org_role[]) from public, anon;
grant execute on function public.has_org_role(uuid, public.org_role[]) to authenticated;

-- Perfil criado automaticamente no registo
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, locale)
  values (new.id, new.raw_user_meta_data ->> 'full_name', coalesce(new.raw_user_meta_data ->> 'locale', 'pt'))
  on conflict (id) do nothing;
  return new;
end $$;
revoke all on function public.handle_new_user() from public, anon, authenticated;

create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- ---------- RLS ----------
alter table public.profiles enable row level security;
alter table public.organizations enable row level security;
alter table public.organization_members enable row level security;
alter table public.test_projects enable row level security;
alter table public.test_cycles enable row level security;
alter table public.test_scenarios enable row level security;
alter table public.tests enable row level security;
alter table public.test_steps enable row level security;

-- Perfis: o próprio, e colegas da mesma empresa (só leitura)
create policy profiles_select on public.profiles for select to authenticated using (
  id = (select auth.uid()) or exists (
    select 1 from public.organization_members a join public.organization_members b on a.org_id = b.org_id
    where a.user_id = (select auth.uid()) and b.user_id = profiles.id));
create policy profiles_update on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- Empresas: membros veem; administradores editam. Criação só via create_organization().
create policy organizations_select on public.organizations for select to authenticated using (public.is_org_member(id));
create policy organizations_update on public.organizations for update to authenticated
  using (public.has_org_role(id, array['org_admin']::public.org_role[]))
  with check (public.has_org_role(id, array['org_admin']::public.org_role[]));

-- Membros: membros veem a lista; administradores gerem.
create policy members_select on public.organization_members for select to authenticated using (public.is_org_member(org_id));
create policy members_insert on public.organization_members for insert to authenticated
  with check (public.has_org_role(org_id, array['org_admin']::public.org_role[]));
create policy members_update on public.organization_members for update to authenticated
  using (public.has_org_role(org_id, array['org_admin']::public.org_role[]))
  with check (public.has_org_role(org_id, array['org_admin']::public.org_role[]));
create policy members_delete on public.organization_members for delete to authenticated
  using (public.has_org_role(org_id, array['org_admin']::public.org_role[]));

-- Estrutura de testes: todos os membros leem; administradores e gestores de testes escrevem.
do $$
declare t text;
begin
  foreach t in array array['test_projects', 'test_cycles', 'test_scenarios', 'tests', 'test_steps'] loop
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using (public.is_org_member(org_id))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (public.has_org_role(org_id, array[''org_admin'',''test_manager'']::public.org_role[]))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (public.has_org_role(org_id, array[''org_admin'',''test_manager'']::public.org_role[])) with check (public.has_org_role(org_id, array[''org_admin'',''test_manager'']::public.org_role[]))', t);
    execute format('create policy %1$s_delete on public.%1$s for delete to authenticated using (public.has_org_role(org_id, array[''org_admin'',''test_manager'']::public.org_role[]))', t);
  end loop;
end $$;
