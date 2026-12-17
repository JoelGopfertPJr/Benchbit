-- BenchBit 1.2 · AaaS (testes como serviço com agentes)
--
-- Fluxo: o gestor faz um pedido → nasce um Projeto de Testes ligado ao pedido → o agente Analista faz perguntas ao
-- testador (com anexos) → as respostas alimentam uma base de conhecimento incremental do pedido/projeto → os agentes
-- Desenhador e Dados propõem casos de teste e massa de dados, que o gestor aprova antes de entrarem no projeto.
-- Os agentes correm na Edge Function "aaas-agent" (chave ANTHROPIC_API_KEY nos segredos do Supabase).

create table public.aaas_requests (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  number int not null default 0,
  project_id uuid references public.test_projects (id) on delete set null,
  title text not null check (char_length(title) between 1 and 200),
  request text not null,                       -- o pedido, nas palavras do gestor
  objective text,
  system_name text,
  system_url text,
  test_types text[] not null default '{}',     -- funcional, integracao, regressao, uat, e2e, desempenho, seguranca, migracao
  due_date date,
  status text not null default 'clarifying' check (status in ('clarifying', 'ready', 'in_progress', 'done', 'cancelled')),
  scope_summary text,                          -- síntese do âmbito escrita pelo Analista
  assigned_to uuid references auth.users (id) on delete set null,   -- testador que responde às perguntas
  requested_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index aaas_requests_org_idx on public.aaas_requests (org_id, created_at desc);
create index aaas_requests_project_idx on public.aaas_requests (project_id);

-- Perguntas do agente ao testador, por rondas, com a resposta na mesma linha
create table public.aaas_questions (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  request_id uuid not null references public.aaas_requests (id) on delete cascade,
  round int not null default 1,
  position int not null default 0,
  topic text not null default 'other' check (topic in ('scope', 'objective', 'system', 'data', 'environment', 'risk', 'other')),
  question text not null,
  rationale text,                              -- porque é que o agente pergunta
  answer text,
  status text not null default 'open' check (status in ('open', 'answered', 'skipped')),
  answered_by uuid references auth.users (id) on delete set null,
  answered_at timestamptz,
  created_at timestamptz not null default now()
);
create index aaas_questions_request_idx on public.aaas_questions (request_id, round, position);

-- Anexos (exemplos, documentos, capturas) do pedido ou de uma resposta; ficheiros no bucket "aaas"
create table public.aaas_attachments (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  request_id uuid not null references public.aaas_requests (id) on delete cascade,
  question_id uuid references public.aaas_questions (id) on delete set null,
  storage_path text not null,
  file_name text not null,
  mime_type text,
  size_bytes bigint,
  extracted_text text,                         -- texto extraído no browser (txt, csv, md, json, docx)
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now()
);
create index aaas_attachments_request_idx on public.aaas_attachments (request_id);

-- Base de conhecimento incremental do pedido (e do projeto que dele nasce)
create table public.aaas_knowledge (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  request_id uuid not null references public.aaas_requests (id) on delete cascade,
  project_id uuid references public.test_projects (id) on delete set null,
  kind text not null default 'other' check (kind in ('scope', 'objective', 'system', 'process', 'data', 'rule', 'environment', 'risk', 'glossary', 'other')),
  title text not null,
  content text not null,
  source text not null default 'manual' check (source in ('agent', 'answer', 'attachment', 'manual')),
  created_by uuid references auth.users (id) on delete set null default auth.uid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index aaas_knowledge_request_idx on public.aaas_knowledge (request_id, kind);

-- Registo de cada trabalho de um agente
create table public.aaas_agent_runs (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  request_id uuid not null references public.aaas_requests (id) on delete cascade,
  agent text not null check (agent in ('analyst', 'designer', 'data')),
  action text not null check (action in ('questions', 'consolidate', 'design_tests', 'test_data')),
  status text not null default 'running' check (status in ('running', 'done', 'error')),
  instructions text,                           -- indicações extra do utilizador para esta tarefa
  summary text,                                -- o que o agente fez, em uma ou duas frases
  error text,
  model text,
  input_tokens int,
  output_tokens int,
  created_by uuid references auth.users (id) on delete set null,
  created_at timestamptz not null default now(),
  finished_at timestamptz
);
create index aaas_agent_runs_request_idx on public.aaas_agent_runs (request_id, created_at desc);

-- Propostas dos agentes à espera de aprovação humana
create table public.aaas_proposals (
  id uuid primary key default gen_random_uuid(),
  org_id uuid not null references public.organizations (id) on delete cascade,
  request_id uuid not null references public.aaas_requests (id) on delete cascade,
  run_id uuid references public.aaas_agent_runs (id) on delete set null,
  kind text not null check (kind in ('test_case', 'test_data')),
  title text not null,
  payload jsonb not null,
  status text not null default 'proposed' check (status in ('proposed', 'approved', 'rejected')),
  applied_test_id uuid references public.tests (id) on delete set null,
  decided_by uuid references auth.users (id) on delete set null,
  decided_at timestamptz,
  created_at timestamptz not null default now()
);
create index aaas_proposals_request_idx on public.aaas_proposals (request_id, kind, created_at);

-- ---------- Regras de integridade ----------
create or replace function public.aaas_request_number()
returns trigger language plpgsql set search_path = '' as $$
begin
  select coalesce(max(number), 0) + 1 into new.number from public.aaas_requests where org_id = new.org_id;
  return new;
end $$;
create trigger aaas_requests_number before insert on public.aaas_requests for each row execute function public.aaas_request_number();
create trigger aaas_requests_touch before update on public.aaas_requests for each row execute function public.touch_updated_at();
create trigger aaas_knowledge_touch before update on public.aaas_knowledge for each row execute function public.touch_updated_at();
create trigger aaas_requests_assignee before insert or update of assigned_to on public.aaas_requests
  for each row execute function public.enforce_member_assignee();

create or replace function public.aaas_same_org()
returns trigger language plpgsql set search_path = '' as $$
declare parent_org uuid;
begin
  if tg_table_name = 'aaas_requests' then
    if new.project_id is not null then
      select org_id into parent_org from public.test_projects where id = new.project_id;
      if parent_org is distinct from new.org_id then raise exception 'org_id não corresponde ao projeto'; end if;
    end if;
    return new;
  end if;
  select org_id into parent_org from public.aaas_requests where id = new.request_id;
  if parent_org is distinct from new.org_id then
    raise exception 'org_id não corresponde ao pedido (%)', tg_table_name;
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['aaas_requests', 'aaas_questions', 'aaas_attachments', 'aaas_knowledge', 'aaas_agent_runs', 'aaas_proposals'] loop
    execute format('create trigger %1$s_same_org before insert or update on public.%1$s for each row execute function public.aaas_same_org()', t);
    execute format('alter table public.%1$s enable row level security', t);
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using (private.is_org_member(org_id))', t);
  end loop;
end $$;

-- ---------- Acessos ----------
-- Pedidos: gestores criam e alteram
create policy aaas_requests_insert on public.aaas_requests for insert to authenticated
  with check (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));
create policy aaas_requests_update on public.aaas_requests for update to authenticated
  using (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]))
  with check (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));
create policy aaas_requests_delete on public.aaas_requests for delete to authenticated
  using (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));

-- Perguntas: os agentes criam (service role); gestores e testadores respondem; gestores também podem acrescentar
create policy aaas_questions_insert on public.aaas_questions for insert to authenticated
  with check (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));
create policy aaas_questions_update on public.aaas_questions for update to authenticated
  using (private.has_org_role(org_id, array['org_admin','test_manager','tester']::public.org_role[]))
  with check (private.has_org_role(org_id, array['org_admin','test_manager','tester']::public.org_role[]));
create policy aaas_questions_delete on public.aaas_questions for delete to authenticated
  using (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));

-- Anexos e conhecimento: quem executa testes pode acrescentar; apagar é do autor ou dos gestores
create policy aaas_attachments_insert on public.aaas_attachments for insert to authenticated
  with check (private.has_org_role(org_id, array['org_admin','test_manager','tester']::public.org_role[]));
create policy aaas_attachments_delete on public.aaas_attachments for delete to authenticated
  using (created_by = (select auth.uid()) or private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));

create policy aaas_knowledge_insert on public.aaas_knowledge for insert to authenticated
  with check (private.has_org_role(org_id, array['org_admin','test_manager','tester']::public.org_role[]));
create policy aaas_knowledge_update on public.aaas_knowledge for update to authenticated
  using (private.has_org_role(org_id, array['org_admin','test_manager','tester']::public.org_role[]))
  with check (private.has_org_role(org_id, array['org_admin','test_manager','tester']::public.org_role[]));
create policy aaas_knowledge_delete on public.aaas_knowledge for delete to authenticated
  using (created_by = (select auth.uid()) or private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));

-- Propostas: só os gestores aprovam ou rejeitam (os agentes criam com a service role)
create policy aaas_proposals_update on public.aaas_proposals for update to authenticated
  using (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]))
  with check (private.has_org_role(org_id, array['org_admin','test_manager']::public.org_role[]));
-- aaas_agent_runs: só leitura para os membros; escrita apenas pela Edge Function

-- ---------- Storage: bucket privado "aaas" (caminho <org_id>/<request_id>/<ficheiro>) ----------
insert into storage.buckets (id, name, public, file_size_limit)
values ('aaas', 'aaas', false, 20971520)
on conflict (id) do nothing;

create policy aaas_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'aaas' and private.is_org_member(((storage.foldername(name))[1])::uuid));
create policy aaas_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'aaas' and private.has_org_role(((storage.foldername(name))[1])::uuid, array['org_admin','test_manager','tester']::public.org_role[]));
create policy aaas_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'aaas' and (owner = (select auth.uid()) or private.has_org_role(((storage.foldername(name))[1])::uuid, array['org_admin','test_manager']::public.org_role[])));
