-- BenchBit · Passo 2: testes nos ciclos/cenários, execuções, evidências, defeitos e notificações

create type public.run_status as enum ('not_run', 'in_progress', 'passed', 'failed', 'blocked');
create type public.step_status as enum ('not_run', 'passed', 'failed', 'blocked');
create type public.defect_status as enum ('open', 'in_progress', 'fixed', 'retest', 'closed', 'rejected');
create type public.defect_severity as enum ('low', 'medium', 'high', 'critical');

-- Teste da biblioteca colocado num ciclo e/ou cenário, com testador atribuído e ordem de execução
create table public.cycle_tests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid not null references public.test_projects (id) on delete cascade,
  cycle_id uuid references public.test_cycles (id) on delete cascade,
  scenario_id uuid references public.test_scenarios (id) on delete cascade,
  test_id uuid not null references public.tests (id) on delete cascade,
  assigned_to uuid references auth.users (id) on delete set null,
  position int not null default 0,
  status public.run_status not null default 'not_run',
  last_run_id uuid,
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index cycle_tests_org_idx on public.cycle_tests (org_id);
create index cycle_tests_cycle_idx on public.cycle_tests (cycle_id, position);
create index cycle_tests_scenario_idx on public.cycle_tests (scenario_id, position);
create index cycle_tests_assignee_idx on public.cycle_tests (assigned_to);
create index cycle_tests_test_idx on public.cycle_tests (test_id);

-- Uma execução de um cycle_test (cada re-teste cria uma nova)
create table public.test_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  cycle_test_id uuid not null references public.cycle_tests (id) on delete cascade,
  executed_by uuid references auth.users (id) on delete set null default auth.uid(),
  status public.run_status not null default 'in_progress',
  started_at timestamptz not null default now(),
  finished_at timestamptz,
  notes text
);
create index test_runs_org_idx on public.test_runs (org_id);
create index test_runs_ct_idx on public.test_runs (cycle_test_id, started_at desc);
alter table public.cycle_tests add constraint cycle_tests_last_run_fk foreign key (last_run_id) references public.test_runs (id) on delete set null;

-- Resultado de cada step numa execução (cópia do step no momento da execução)
create table public.run_steps (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  run_id uuid not null references public.test_runs (id) on delete cascade,
  step_id uuid references public.test_steps (id) on delete set null,
  position int not null,
  action text not null,
  expected_result text,
  status public.step_status not null default 'not_run',
  actual_result text,
  executed_at timestamptz
);
create index run_steps_run_idx on public.run_steps (run_id, position);
create index run_steps_org_idx on public.run_steps (org_id);

-- Evidências (ficheiros no bucket "evidence", caminho <org_id>/<run_id>/<ficheiro>)
create table public.evidence (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  run_step_id uuid not null references public.run_steps (id) on delete cascade,
  storage_path text not null,
  file_name text,
  kind text not null default 'screenshot',
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index evidence_step_idx on public.evidence (run_step_id);
create index evidence_org_idx on public.evidence (org_id);

-- Defeitos
create table public.defects (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  project_id uuid not null references public.test_projects (id) on delete cascade,
  number int not null,
  cycle_test_id uuid references public.cycle_tests (id) on delete set null,
  run_id uuid references public.test_runs (id) on delete set null,
  run_step_id uuid references public.run_steps (id) on delete set null,
  title text not null check (char_length(title) between 1 and 300),
  description text,
  steps_to_reproduce text,
  severity public.defect_severity not null default 'medium',
  status public.defect_status not null default 'open',
  assigned_to uuid references auth.users (id) on delete set null,
  reported_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (project_id, number)
);
create index defects_org_idx on public.defects (org_id);
create index defects_project_idx on public.defects (project_id, status);
create index defects_ct_idx on public.defects (cycle_test_id);

create table public.defect_comments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  defect_id uuid not null references public.defects (id) on delete cascade,
  author_id uuid references auth.users (id) on delete set null default auth.uid(),
  body text not null,
  created_at timestamptz not null default now()
);
create index defect_comments_defect_idx on public.defect_comments (defect_id, created_at);

-- Notificações na app (o email é enviado pela função "notify")
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  user_id uuid not null references auth.users (id) on delete cascade,
  kind text not null,
  title text not null,
  link text,
  read_at timestamptz,
  emailed_at timestamptz,
  created_at timestamptz not null default now()
);
create index notifications_user_idx on public.notifications (user_id, created_at desc);

-- Email dos membros visível aos colegas (para atribuição e convites)
alter table public.profiles add column email text;
update public.profiles p set email = u.email from auth.users u where u.id = p.id;
create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  insert into public.profiles (id, full_name, locale, email)
  values (new.id, new.raw_user_meta_data ->> 'full_name', coalesce(new.raw_user_meta_data ->> 'locale', 'pt'), new.email)
  on conflict (id) do update set email = excluded.email;
  return new;
end $$;

-- Numeração sequencial de defeitos por projeto
create or replace function public.defect_number()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  perform pg_advisory_xact_lock(hashtext(new.project_id::text));
  select coalesce(max(number), 0) + 1 into new.number from public.defects where project_id = new.project_id;
  return new;
end $$;
create trigger defects_number before insert on public.defects for each row execute function public.defect_number();
alter table public.defects alter column number set default 0;

-- Coerência de empresa entre pai e filho
create or replace function public.enforce_same_org_v2()
returns trigger language plpgsql set search_path = '' as $$
declare parent_org uuid;
begin
  if tg_table_name in ('cycle_tests', 'defects') then
    select org_id into parent_org from public.test_projects where id = new.project_id;
  elsif tg_table_name = 'test_runs' then
    select org_id into parent_org from public.cycle_tests where id = new.cycle_test_id;
  elsif tg_table_name = 'run_steps' then
    select org_id into parent_org from public.test_runs where id = new.run_id;
  elsif tg_table_name = 'evidence' then
    select org_id into parent_org from public.run_steps where id = new.run_step_id;
  elsif tg_table_name = 'defect_comments' then
    select org_id into parent_org from public.defects where id = new.defect_id;
  end if;
  if parent_org is distinct from new.org_id then
    raise exception 'org_id não corresponde ao registo pai (%)', tg_table_name;
  end if;
  if tg_table_name = 'cycle_tests' then
    if not exists (select 1 from public.tests t where t.id = new.test_id and t.project_id = new.project_id) then
      raise exception 'o teste não pertence ao projeto';
    end if;
    if new.cycle_id is null and new.scenario_id is null then
      raise exception 'indique um ciclo ou um cenário';
    end if;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['cycle_tests', 'test_runs', 'run_steps', 'evidence', 'defects', 'defect_comments'] loop
    execute format('create trigger %1$s_same_org before insert or update on public.%1$s for each row execute function public.enforce_same_org_v2()', t);
  end loop;
  foreach t in array array['cycle_tests', 'defects'] loop
    execute format('create trigger %1$s_touch before update on public.%1$s for each row execute function public.touch_updated_at()', t);
  end loop;
end $$;

-- Membro atribuído tem de pertencer à empresa
create or replace function public.enforce_member_assignee()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.assigned_to is not null and not exists (
    select 1 from public.organization_members m where m.org_id = new.org_id and m.user_id = new.assigned_to) then
    raise exception 'o utilizador atribuído não é membro da empresa';
  end if;
  return new;
end $$;
create trigger cycle_tests_assignee before insert or update of assigned_to on public.cycle_tests for each row execute function public.enforce_member_assignee();
create trigger defects_assignee before insert or update of assigned_to on public.defects for each row execute function public.enforce_member_assignee();

-- ---------- Execução (funções chamadas pela app) ----------

-- Inicia uma execução: cria test_run e copia os steps do teste
create or replace function public.start_run(p_cycle_test uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare ct public.cycle_tests; v_run uuid;
begin
  select * into ct from public.cycle_tests where id = p_cycle_test;
  if ct.id is null then raise exception 'teste não encontrado'; end if;
  if not (private.has_org_role(ct.org_id, array['org_admin','test_manager']::public.org_role[])
          or (ct.assigned_to = (select auth.uid()) and private.has_org_role(ct.org_id, array['tester']::public.org_role[]))) then
    raise exception 'sem permissão para executar este teste';
  end if;
  insert into public.test_runs (org_id, cycle_test_id, executed_by) values (ct.org_id, ct.id, (select auth.uid())) returning id into v_run;
  insert into public.run_steps (org_id, run_id, step_id, position, action, expected_result)
    select ct.org_id, v_run, s.id, s.position, s.action, s.expected_result
    from public.test_steps s where s.test_id = ct.test_id order by s.position;
  update public.cycle_tests set status = 'in_progress', last_run_id = v_run where id = ct.id;
  return v_run;
end $$;

-- Termina uma execução: calcula o estado e notifica o testador seguinte
create or replace function public.finish_run(p_run uuid)
returns public.run_status language plpgsql security definer set search_path = '' as $$
declare r public.test_runs; ct public.cycle_tests; v_status public.run_status; nxt public.cycle_tests; v_test text;
begin
  select * into r from public.test_runs where id = p_run;
  if r.id is null then raise exception 'execução não encontrada'; end if;
  select * into ct from public.cycle_tests where id = r.cycle_test_id;
  if not (private.has_org_role(r.org_id, array['org_admin','test_manager']::public.org_role[]) or r.executed_by = (select auth.uid())) then
    raise exception 'sem permissão';
  end if;
  select case
    when bool_or(status = 'failed') then 'failed'
    when bool_or(status = 'blocked') then 'blocked'
    when count(*) > 0 and bool_and(status = 'passed') then 'passed'
    else 'in_progress' end::public.run_status
  into v_status from public.run_steps where run_id = p_run;
  if v_status = 'in_progress' then raise exception 'há steps por executar'; end if;
  update public.test_runs set status = v_status, finished_at = now() where id = p_run;
  update public.cycle_tests set status = v_status where id = ct.id;

  -- Passagem ao testador seguinte: próximo teste por executar no mesmo cenário (ou ciclo)
  select * into nxt from public.cycle_tests n
   where n.id <> ct.id and n.status = 'not_run' and n.assigned_to is not null
     and ((ct.scenario_id is not null and n.scenario_id = ct.scenario_id)
       or (ct.scenario_id is null and n.cycle_id = ct.cycle_id and n.scenario_id is null))
     and n.position >= ct.position
   order by n.position, n.created_at limit 1;
  if nxt.id is not null then
    select name into v_test from public.tests where id = nxt.test_id;
    insert into public.notifications (org_id, user_id, kind, title, link)
    values (nxt.org_id, nxt.assigned_to, 'handoff', v_test, '/run/' || nxt.id);
  end if;
  return v_status;
end $$;

revoke all on function public.start_run(uuid) from public, anon;
grant execute on function public.start_run(uuid) to authenticated;
revoke all on function public.finish_run(uuid) from public, anon;
grant execute on function public.finish_run(uuid) to authenticated;
revoke all on function public.defect_number() from public, anon, authenticated;
revoke all on function public.enforce_member_assignee() from public, anon, authenticated;

-- ---------- RLS ----------
alter table public.cycle_tests enable row level security;
alter table public.test_runs enable row level security;
alter table public.run_steps enable row level security;
alter table public.evidence enable row level security;
alter table public.defects enable row level security;
alter table public.defect_comments enable row level security;
alter table public.notifications enable row level security;

-- cycle_tests: membros leem; gestores escrevem
create policy cycle_tests_select on public.cycle_tests for select to authenticated using (private.is_org_member(org_id));
create policy cycle_tests_write on public.cycle_tests for all to authenticated
  using (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]))
  with check (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));

-- test_runs: membros leem; criação via start_run; gestores ou o executor atualizam notas
create policy test_runs_select on public.test_runs for select to authenticated using (private.is_org_member(org_id));
create policy test_runs_update on public.test_runs for update to authenticated
  using (executed_by = (select auth.uid()) or private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]))
  with check (private.is_org_member(org_id));
create policy test_runs_delete on public.test_runs for delete to authenticated
  using (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));

-- run_steps: membros leem; o executor (ou gestor) regista resultados
create policy run_steps_select on public.run_steps for select to authenticated using (private.is_org_member(org_id));
create policy run_steps_update on public.run_steps for update to authenticated
  using (exists (select 1 from public.test_runs r where r.id = run_id and r.finished_at is null
                 and (r.executed_by = (select auth.uid()) or private.has_org_role(r.org_id, array['org_admin','test_manager']::public.org_role[]))))
  with check (private.is_org_member(org_id));

-- evidence: membros leem; o executor acrescenta/remove
create policy evidence_select on public.evidence for select to authenticated using (private.is_org_member(org_id));
create policy evidence_insert on public.evidence for insert to authenticated
  with check (exists (select 1 from public.run_steps s join public.test_runs r on r.id = s.run_id
                      where s.id = run_step_id and r.executed_by = (select auth.uid()) and r.finished_at is null));
create policy evidence_delete on public.evidence for delete to authenticated
  using (created_by = (select auth.uid()) or private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));

-- defects: membros leem; todos menos Leitor criam; gestores, autor ou atribuído atualizam
create policy defects_select on public.defects for select to authenticated using (private.is_org_member(org_id));
create policy defects_insert on public.defects for insert to authenticated
  with check (private.has_org_role(org_id, array['org_admin','test_manager','tester']::public.org_role[]));
create policy defects_update on public.defects for update to authenticated
  using (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[])
         or (private.has_org_role(org_id, array['tester']::public.org_role[]) and (reported_by = (select auth.uid()) or assigned_to = (select auth.uid()))))
  with check (private.is_org_member(org_id));
create policy defects_delete on public.defects for delete to authenticated
  using (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));

create policy defect_comments_select on public.defect_comments for select to authenticated using (private.is_org_member(org_id));
create policy defect_comments_insert on public.defect_comments for insert to authenticated
  with check (author_id = (select auth.uid()) and private.has_org_role(org_id, array['org_admin','test_manager','tester']::public.org_role[]));

-- notifications: cada um vê e marca as suas
create policy notifications_select on public.notifications for select to authenticated using (user_id = (select auth.uid()));
create policy notifications_update on public.notifications for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

-- ---------- Storage: bucket privado de evidências ----------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('evidence', 'evidence', false, 10485760, array['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf', 'video/webm', 'video/mp4'])
on conflict (id) do nothing;

create policy evidence_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'evidence' and private.is_org_member(((storage.foldername(name))[1])::uuid));
create policy evidence_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'evidence' and private.has_org_role(((storage.foldername(name))[1])::uuid, array['org_admin','test_manager','tester']::public.org_role[]));
create policy evidence_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'evidence' and owner = (select auth.uid()));
