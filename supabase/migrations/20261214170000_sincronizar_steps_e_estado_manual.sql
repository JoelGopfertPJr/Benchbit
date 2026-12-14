-- BenchBit 1.1.1 · Correções: steps da execução, estado manual do teste e reabertura de execuções
--
-- Problema: uma execução iniciada antes de o teste ter steps (por exemplo, iniciar e só depois gravar com a extensão)
-- ficava sem run_steps para sempre. Sem steps não havia nada para marcar, o botão "Terminar execução" não aparecia
-- e a evidência em Word/PDF saía vazia.

-- Acrescenta à execução ativa os steps do teste que ainda lá não estão e atualiza o texto dos steps por executar.
create or replace function public.sync_run_steps(p_run uuid)
returns integer language plpgsql security definer set search_path = '' as $$
declare r public.test_runs; ct public.cycle_tests; v_uid uuid := (select auth.uid()); v_added integer;
begin
  select * into r from public.test_runs where id = p_run;
  if r.id is null then raise exception 'execução não encontrada'; end if;
  if r.finished_at is not null then return 0; end if;
  select * into ct from public.cycle_tests where id = r.cycle_test_id;
  if not (private.has_org_role(r.org_id, array['org_admin','test_manager']::public.org_role[]) or r.executed_by = v_uid
          or (private.has_org_role(r.org_id, array['tester']::public.org_role[]) and ct.assigned_to = v_uid)) then
    raise exception 'sem permissão';
  end if;

  update public.run_steps rs
     set action = s.action, expected_result = s.expected_result, automation = s.automation,
         position = s.position, assigned_to = coalesce(s.assigned_to, ct.assigned_to)
    from public.test_steps s
   where rs.run_id = p_run and rs.step_id = s.id and rs.status = 'not_run';

  insert into public.run_steps (org_id, run_id, step_id, position, action, expected_result, assigned_to, automation)
    select ct.org_id, p_run, s.id, s.position, s.action, s.expected_result, coalesce(s.assigned_to, ct.assigned_to), s.automation
      from public.test_steps s
     where s.test_id = ct.test_id
       and not exists (select 1 from public.run_steps x where x.run_id = p_run and x.step_id = s.id)
     order by s.position;
  get diagnostics v_added = row_count;
  return v_added;
end $$;

-- Muda o estado do teste à mão. Com uma execução ativa e um estado final, termina essa execução com esse estado.
create or replace function public.set_test_status(p_cycle_test uuid, p_status public.run_status)
returns void language plpgsql security definer set search_path = '' as $$
declare ct public.cycle_tests; r public.test_runs; v_uid uuid := (select auth.uid());
begin
  select * into ct from public.cycle_tests where id = p_cycle_test;
  if ct.id is null then raise exception 'teste não encontrado'; end if;
  select * into r from public.test_runs where cycle_test_id = ct.id order by started_at desc limit 1;
  if not (private.has_org_role(ct.org_id, array['org_admin','test_manager']::public.org_role[])
          or (private.has_org_role(ct.org_id, array['tester']::public.org_role[])
              and (ct.assigned_to = v_uid or (r.id is not null and r.executed_by = v_uid)))) then
    raise exception 'sem permissão';
  end if;

  if r.id is not null and r.finished_at is null and p_status in ('passed', 'failed', 'blocked') then
    update public.test_runs set status = p_status, finished_at = now() where id = r.id;
  elsif r.id is not null and r.finished_at is not null and p_status = 'in_progress' then
    update public.test_runs set status = 'in_progress', finished_at = null where id = r.id;
  elsif r.id is not null and r.finished_at is null and p_status = 'not_run' then
    update public.test_runs set status = 'in_progress' where id = r.id;
  elsif r.id is not null then
    update public.test_runs set status = p_status where id = r.id and p_status <> 'not_run';
  end if;
  update public.cycle_tests set status = p_status where id = ct.id;
end $$;

-- Reabre a última execução terminada para corrigir o estado dos steps
create or replace function public.reopen_run(p_run uuid)
returns void language plpgsql security definer set search_path = '' as $$
declare r public.test_runs; v_uid uuid := (select auth.uid());
begin
  select * into r from public.test_runs where id = p_run;
  if r.id is null then raise exception 'execução não encontrada'; end if;
  if not (private.has_org_role(r.org_id, array['org_admin','test_manager']::public.org_role[]) or r.executed_by = v_uid) then
    raise exception 'sem permissão';
  end if;
  if exists (select 1 from public.test_runs x where x.cycle_test_id = r.cycle_test_id and x.finished_at is null and x.id <> r.id) then
    raise exception 'já existe uma execução ativa para este teste';
  end if;
  update public.test_runs set finished_at = null, status = 'in_progress' where id = p_run;
  update public.cycle_tests set status = 'in_progress', last_run_id = p_run where id = r.cycle_test_id;
end $$;

revoke all on function public.sync_run_steps(uuid) from public, anon;
grant execute on function public.sync_run_steps(uuid) to authenticated;
revoke all on function public.set_test_status(uuid, public.run_status) from public, anon;
grant execute on function public.set_test_status(uuid, public.run_status) to authenticated;
revoke all on function public.reopen_run(uuid) from public, anon;
grant execute on function public.reopen_run(uuid) to authenticated;
