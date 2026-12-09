-- BenchBit · Passo 3: testador por step, dados de gravação/reexecução e logótipos das empresas

alter table public.test_steps
  add column assigned_to uuid references auth.users (id) on delete set null,
  add column automation jsonb,          -- ação gravada: { kind, selector, value, url, ... }
  add column screenshot_path text;      -- captura da gravação (bucket evidence)

alter table public.run_steps
  add column assigned_to uuid references auth.users (id) on delete set null,
  add column automation jsonb;

create trigger test_steps_assignee before insert or update of assigned_to on public.test_steps
  for each row execute function public.enforce_member_assignee();

-- start_run: copia o testador e a automação de cada step; pode iniciar o testador do teste ou de qualquer step
create or replace function public.start_run(p_cycle_test uuid)
returns uuid language plpgsql security definer set search_path = '' as $$
declare ct public.cycle_tests; v_run uuid; v_uid uuid := (select auth.uid());
begin
  select * into ct from public.cycle_tests where id = p_cycle_test;
  if ct.id is null then raise exception 'teste não encontrado'; end if;
  if not (private.has_org_role(ct.org_id, array['org_admin','test_manager']::public.org_role[])
          or (private.has_org_role(ct.org_id, array['tester']::public.org_role[])
              and (ct.assigned_to = v_uid or exists (select 1 from public.test_steps s where s.test_id = ct.test_id and s.assigned_to = v_uid)))) then
    raise exception 'sem permissão para executar este teste';
  end if;
  insert into public.test_runs (org_id, cycle_test_id, executed_by) values (ct.org_id, ct.id, v_uid) returning id into v_run;
  insert into public.run_steps (org_id, run_id, step_id, position, action, expected_result, assigned_to, automation)
    select ct.org_id, v_run, s.id, s.position, s.action, s.expected_result, coalesce(s.assigned_to, ct.assigned_to), s.automation
    from public.test_steps s where s.test_id = ct.test_id order by s.position;
  update public.cycle_tests set status = 'in_progress', last_run_id = v_run where id = ct.id;
  return v_run;
end $$;

-- finish_run: também o pode fazer quem tem steps atribuídos nessa execução
create or replace function public.finish_run(p_run uuid)
returns public.run_status language plpgsql security definer set search_path = '' as $$
declare r public.test_runs; ct public.cycle_tests; v_status public.run_status; nxt public.cycle_tests; v_test text; v_uid uuid := (select auth.uid());
begin
  select * into r from public.test_runs where id = p_run;
  if r.id is null then raise exception 'execução não encontrada'; end if;
  select * into ct from public.cycle_tests where id = r.cycle_test_id;
  if not (private.has_org_role(r.org_id, array['org_admin','test_manager']::public.org_role[]) or r.executed_by = v_uid
          or exists (select 1 from public.run_steps s where s.run_id = p_run and s.assigned_to = v_uid)) then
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

-- Passagem entre testadores dentro do mesmo teste: ao executar um step, avisa o testador do step seguinte
create or replace function public.step_handoff()
returns trigger language plpgsql security definer set search_path = '' as $$
declare nxt public.run_steps; v_ct uuid; v_test text;
begin
  if old.status = 'not_run' and new.status <> 'not_run' then
    select * into nxt from public.run_steps where run_id = new.run_id and position > new.position order by position limit 1;
    if nxt.id is not null and nxt.status = 'not_run' and nxt.assigned_to is not null
       and nxt.assigned_to is distinct from new.assigned_to then
      select r.cycle_test_id, t.name into v_ct, v_test
        from public.test_runs r join public.cycle_tests c on c.id = r.cycle_test_id join public.tests t on t.id = c.test_id
        where r.id = new.run_id;
      insert into public.notifications (org_id, user_id, kind, title, link)
      values (new.org_id, nxt.assigned_to, 'step_handoff', v_test || ' · step ' || nxt.position, '/run/' || v_ct);
    end if;
  end if;
  return new;
end $$;
revoke all on function public.step_handoff() from public, anon, authenticated;
create trigger run_steps_handoff after update of status on public.run_steps for each row execute function public.step_handoff();

-- RLS: o testador de um step pode registar esse step e as suas evidências
drop policy run_steps_update on public.run_steps;
create policy run_steps_update on public.run_steps for update to authenticated
  using (exists (select 1 from public.test_runs r where r.id = run_id and r.finished_at is null
                 and (r.executed_by = (select auth.uid()) or run_steps.assigned_to = (select auth.uid())
                      or private.has_org_role(r.org_id, array['org_admin','test_manager']::public.org_role[]))))
  with check (private.is_org_member(org_id));

drop policy evidence_insert on public.evidence;
create policy evidence_insert on public.evidence for insert to authenticated
  with check (exists (select 1 from public.run_steps s join public.test_runs r on r.id = s.run_id
                      where s.id = run_step_id and r.finished_at is null
                        and (r.executed_by = (select auth.uid()) or s.assigned_to = (select auth.uid())
                             or private.has_org_role(r.org_id, array['org_admin','test_manager']::public.org_role[]))));

-- Logótipos das empresas (bucket público; só administradores escrevem na pasta da sua empresa)
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('logos', 'logos', true, 2097152, array['image/png', 'image/jpeg', 'image/svg+xml', 'image/webp'])
on conflict (id) do nothing;
create policy logos_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'logos' and private.has_org_role(((storage.foldername(name))[1])::uuid, array['org_admin']::public.org_role[]));
create policy logos_update on storage.objects for update to authenticated
  using (bucket_id = 'logos' and private.has_org_role(((storage.foldername(name))[1])::uuid, array['org_admin']::public.org_role[]));
create policy logos_delete on storage.objects for delete to authenticated
  using (bucket_id = 'logos' and private.has_org_role(((storage.foldername(name))[1])::uuid, array['org_admin']::public.org_role[]));

-- Capturas da gravação: gestores e testadores podem guardar na pasta da empresa (já coberto por evidence_objects_insert)
