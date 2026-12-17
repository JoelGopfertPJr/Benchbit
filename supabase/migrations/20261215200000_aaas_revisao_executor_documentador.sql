-- BenchBit 1.3 · AaaS: revisão das perguntas pelo gestor, vários respondentes (equipa e/ou utilizadores do cliente),
-- conhecimento partilhado entre pedidos do mesmo cliente, agente Executor e agente Documentador.

-- ---------- Pedidos: cliente, respondentes e ciclo de execução ----------
alter table public.aaas_requests
  add column client text,                                   -- ex.: "WA FENIX"; o conhecimento partilhado circula entre pedidos do mesmo cliente
  add column responders uuid[] not null default '{}',       -- membros (equipa e/ou cliente) que respondem às perguntas
  add column cycle_id uuid references public.test_cycles (id) on delete set null;   -- ciclo preparado pelo Executor
create index aaas_requests_client_idx on public.aaas_requests (org_id, lower(client));

-- ---------- Perguntas: rascunho até o gestor publicar ----------
alter table public.aaas_questions add column published_at timestamptz;
update public.aaas_questions set published_at = created_at where published_at is null;

-- ---------- Conhecimento partilhado com os outros pedidos do mesmo cliente ----------
alter table public.aaas_knowledge add column shared boolean not null default false;
create index aaas_knowledge_shared_idx on public.aaas_knowledge (org_id) where shared;

-- ---------- Novos agentes ----------
alter table public.aaas_agent_runs drop constraint aaas_agent_runs_agent_check;
alter table public.aaas_agent_runs add constraint aaas_agent_runs_agent_check
  check (agent in ('analyst', 'designer', 'data', 'executor', 'documenter'));
alter table public.aaas_agent_runs drop constraint aaas_agent_runs_action_check;
alter table public.aaas_agent_runs add constraint aaas_agent_runs_action_check
  check (action in ('questions', 'consolidate', 'design_tests', 'test_data', 'execute', 'document'));

-- O Executor corre no browser (extensão de gravação): os gestores registam o trabalho dele
create policy aaas_agent_runs_insert on public.aaas_agent_runs for insert to authenticated
  with check (agent = 'executor' and created_by = (select auth.uid())
              and private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));
create policy aaas_agent_runs_update on public.aaas_agent_runs for update to authenticated
  using (agent = 'executor' and created_by = (select auth.uid()))
  with check (agent = 'executor' and created_by = (select auth.uid()));

-- ---------- Relatórios do Documentador ----------
create table public.aaas_reports (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  request_id uuid not null references public.aaas_requests (id) on delete cascade,
  run_id uuid references public.aaas_agent_runs (id) on delete set null,
  content jsonb not null,        -- { executive_summary, sections[{title, body}], risks[], recommendation, recommendation_text, next_steps[] }
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now()
);
create index aaas_reports_request_idx on public.aaas_reports (request_id, created_at desc);
create trigger aaas_reports_same_org before insert or update on public.aaas_reports
  for each row execute function public.aaas_same_org();
alter table public.aaas_reports enable row level security;
create policy aaas_reports_select on public.aaas_reports for select to authenticated using (private.is_org_member(org_id));
create policy aaas_reports_delete on public.aaas_reports for delete to authenticated
  using (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));

-- ---------- Respondentes ----------
create or replace function private.aaas_is_responder(p_request uuid)
returns boolean language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.aaas_requests r
    where r.id = p_request and private.is_org_member(r.org_id)
      and ((select auth.uid()) = r.assigned_to or (select auth.uid()) = any (r.responders))
  )
$$;
grant execute on function private.aaas_is_responder(uuid) to authenticated;

-- Os respondentes têm de ser membros da empresa
create or replace function public.aaas_check_responders()
returns trigger language plpgsql set search_path = '' as $$
begin
  if exists (select 1 from unnest(new.responders) u
             where not exists (select 1 from public.organization_members m where m.org_id = new.org_id and m.user_id = u)) then
    raise exception 'os respondentes têm de ser membros da empresa';
  end if;
  return new;
end $$;
create trigger aaas_requests_responders before insert or update of responders on public.aaas_requests
  for each row execute function public.aaas_check_responders();

-- Os rascunhos de perguntas só são visíveis aos gestores
alter policy aaas_questions_select on public.aaas_questions
  using (private.is_org_member(org_id)
         and (published_at is not null or private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[])));

-- Respondem: gestores, testadores e os respondentes escolhidos (mesmo com perfil Leitor, ex.: utilizadores do cliente)
alter policy aaas_questions_update on public.aaas_questions
  using (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[])
         or (published_at is not null and (private.has_org_role(org_id, array['tester']::public.org_role[]) or private.aaas_is_responder(request_id))))
  with check (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[])
         or (published_at is not null and (private.has_org_role(org_id, array['tester']::public.org_role[]) or private.aaas_is_responder(request_id))));

alter policy aaas_attachments_insert on public.aaas_attachments
  with check (private.has_org_role(org_id, array['org_admin','test_manager','tester']::public.org_role[]) or private.aaas_is_responder(request_id));

alter policy aaas_objects_insert on storage.objects
  with check (bucket_id = 'aaas' and (
    private.has_org_role(((storage.foldername(name))[1])::uuid, array['org_admin','test_manager','tester']::public.org_role[])
    or private.aaas_is_responder(case when (storage.foldername(name))[2] ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$'
                                      then ((storage.foldername(name))[2])::uuid end)));

-- ---------- Publicar perguntas (o gestor revê os rascunhos do Analista) ----------
create or replace function public.aaas_publish_questions(p_request uuid)
returns int language plpgsql security definer set search_path = '' as $$
declare
  r public.aaas_requests;
  n int;
begin
  select * into r from public.aaas_requests where id = p_request;
  if r.id is null or not private.has_org_role(r.org_id, array['org_admin','test_manager']::public.org_role[]) then
    raise exception 'sem permissão';
  end if;
  update public.aaas_questions set published_at = now() where request_id = p_request and published_at is null;
  get diagnostics n = row_count;
  if n > 0 then
    insert into public.notifications (org_id, user_id, kind, title, link)
    select distinct r.org_id, u, 'aaas_questions', format('%s pergunta(s) para responder: %s', n, r.title), '/aaas/' || r.id
    from unnest(array_append(r.responders, r.assigned_to)) u
    where u is not null and u <> (select auth.uid())
      and exists (select 1 from public.organization_members m where m.org_id = r.org_id and m.user_id = u);
  end if;
  return n;
end $$;
revoke execute on function public.aaas_publish_questions(uuid) from public, anon;
grant execute on function public.aaas_publish_questions(uuid) to authenticated;
