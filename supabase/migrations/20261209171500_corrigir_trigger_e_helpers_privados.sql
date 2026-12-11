-- Funções auxiliares das políticas RLS fora do schema exposto pela API
create schema if not exists private;
revoke all on schema private from public, anon;
grant usage on schema private to authenticated;
alter function public.is_org_member(uuid) set schema private;
alter function public.has_org_role(uuid, public.org_role[]) set schema private;

-- Corrige enforce_same_org: só lê cycle_id em test_scenarios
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
  if tg_table_name = 'test_scenarios' then
    if new.cycle_id is not null and not exists (
      select 1 from public.test_cycles c where c.id = new.cycle_id and c.project_id = new.project_id) then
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
