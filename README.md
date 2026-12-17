# BenchBit

Plataforma multiempresa para planear, executar e documentar testes de sistemas de gestão (ERP, CRM) e aplicações web.

## Stack

- **Frontend:** React 19 + TypeScript + Vite, React Router, i18next (português e inglês)
- **Backend / Base de dados / Autenticação:** Supabase (Postgres com RLS por empresa)
- **Deploy:** Netlify (`netlify.toml`)

## Estado

Passo 1 do MVP (fundações multiempresa):

- Login e registo por email e palavra-passe; criação da empresa no primeiro acesso.
- Perfis: Administrador, Gestor de testes, Testador, Leitor.
- Menu lateral em árvore: Projeto de Testes > Ciclo > Cenário (Ciclo e Cenário opcionais).
- Criar, editar e apagar projetos, ciclos e cenários (Administrador e Gestor de testes).
- Interface em português e inglês.

Passo 2 do MVP (testes manuais):

- Biblioteca de testes por projeto, com editor de steps (ação e resultado esperado).
- Testes adicionados a ciclos e cenários, com ordem e testador atribuído.
- Execução step a step (Passou, Falhou, Bloqueado), resultado obtido e evidências (upload ou colar captura de ecrã).
- Defeitos criados a partir do step falhado, com passos para reproduzir, severidade, responsável, comentários e re-teste.
- "Os meus testes", notificações na app e email ao testador seguinte (função `notify`, precisa de `RESEND_API_KEY`).
- Convite de membros por email com perfil (função `invite-member`).

Passo 3 do MVP (dashboard, testador por step, gravação e reexecução):

- Menu superior: Dashboard, Biblioteca de testes, Membros, Administração.
- Dashboard com testes, steps e defeitos por estado (filtro por projeto e ciclo) e tabela por testador.
- Testador atribuído a cada step; quem tem steps atribuídos pode executá-los, e o testador do step seguinte é avisado (app e email).
- Extensão do Chrome "BenchBit Recorder" (`extension/`): grava cliques, preenchimentos e seleções com capturas de ecrã; a gravação vira steps editáveis (ação, seletor, valor) e o script pode ser reproduzido no editor ou na execução, com capturas antes/depois guardadas como evidência.
- Administração: nome da empresa, logótipo (bucket `logos`) e downloads da extensão e dos scripts SAP GUI (`tools/sap-gui/`, para mais tarde).
- `npm run zip` gera `public/benchbit-recorder.zip` e `public/benchbit-sapgui.zip`.

Passo 4 e versão 1.0:

- Gravações guardadas automaticamente ao importar, com "Ver gravação" (captura de cada step) e retoma da gravação se a página for recarregada.
- Relatórios (menu superior): relatório do projeto, ciclo ou cenário (indicadores, testes, por testador, defeitos e, opcionalmente, as evidências de cada teste) e evidência de cada execução, em Word e PDF, com o logótipo da empresa e área de aprovação. Também disponível na página da execução.
- Página de Ajuda com o fluxo de trabalho e versão 1.0 no topo.

Versão 1.1 (pedidos da especificação funcional v1.1):

- Árvore lateral com os testes de cada cenário (e de ciclos sem cenário), estado por cor, expandir/encolher cada nível e tudo de uma vez; ícones novos e letra mais pequena (RF-EST-05, RF-EST-06).
- URL do sistema em teste no projeto, preenchido por defeito em cada teste novo (RF-BIB-05).
- "Novo teste" dentro de "Adicionar testes" no cenário; o teste criado fica selecionado (RF-BIB-06).
- Fluxograma do fluxo de trabalho na Ajuda, por perfil (RF-NAV-02).

Versão 1.4 (Executor com IA):

- Separador **Execução** com o campo oficial **Aplicação em teste** (URL guardado no pedido e no projeto).
- **Executar com IA**: o Executor usa o separador da aplicação que já está aberto no Chrome (mantém a sessão iniciada), lê o ecrã através da extensão e executa cada step escrito pelos agentes, verificando o resultado esperado; guarda capturas antes/depois, marca cada step e fecha a execução. Registo ao vivo e botão Parar.
- Edge Function `aaas-exec` (uma decisão por pedido, `claude-opus-5-5` com esforço baixo; `AAAS_EXEC_MODEL`/`AAAS_EXEC_EFFORT` opcionais).
- Extensão **BenchBit Recorder 1.1.0** (novas mensagens `session:*`): é preciso descarregá-la de novo em Administração e recarregá-la em chrome://extensions.

Versão 1.3 (AaaS: revisão, Executor, Documentador, conhecimento do cliente):

- **Revisão das perguntas**: as perguntas do Analista chegam como rascunho; o gestor edita, apaga ou acrescenta e publica. Só então quem responde as vê e é avisado na app e por email.
- **Vários respondentes**: além do testador principal, o pedido pode ter respondentes da equipa e/ou utilizadores do cliente com acesso à plataforma (mesmo com perfil Leitor), que respondem e anexam ficheiros.
- **Cliente e conhecimento partilhado**: cada pedido pode indicar o cliente (ex.: WA FENIX). Itens da base de conhecimento marcados como partilhados aparecem e são usados pelos agentes nos outros pedidos do mesmo cliente.
- **Executor**: prepara um ciclo com os testes do projeto e corre na extensão BenchBit Recorder os steps gravados, guardando capturas antes/depois como evidência; os steps manuais ficam para os testadores.
- **Documentador**: escreve o relatório (sumário executivo, secções, riscos, recomendação avançar / avançar com riscos / não avançar, próximos passos) a partir dos resultados e defeitos; exporta Word/PDF com logótipo, tabelas de resultados e, opcionalmente, a evidência.
- Emails do AaaS (perguntas para responder, perguntas para rever, propostas, relatório) pela função `notify` (Resend).

Versão 1.2 (AaaS, primeira versão para avaliação):

- Menu **AaaS**: o gestor faz um pedido de testes e nasce um Projeto de Testes ligado ao pedido.
- Conversa agente-testador: o agente **Analista** faz rondas de perguntas (âmbito, objetivo, sistema, dados, ambiente, riscos); o testador responde com texto e anexos (texto, CSV, Word .docx, PDF e imagens são lidos pelo agente).
- Base de conhecimento incremental por pedido/projeto: o Analista consolida respostas e anexos; itens manuais ou editados não são reescritos.
- Agente **Desenhador** propõe casos de teste com steps; ao aprovar, entram na biblioteca do projeto.
- Agente **Dados** propõe massa de dados sintética (tabelas, CSV com `;`).
- Registo da atividade dos agentes (tarefa, resultado, tokens).
- Tabelas `aaas_*` e bucket `aaas` (migração `20261215180000_aaas_agentes.sql`); Edge Function `aaas-agent` com a API Claude (`claude-opus-5-5`). Segredos: `ANTHROPIC_API_KEY` (obrigatório), `AAAS_MODEL` e `AAAS_EFFORT` (opcionais).

## Desenvolvimento local

```bash
npm install
cp .env.example .env   # preencher VITE_SUPABASE_PUBLISHABLE_KEY
npm run dev
```

## Base de dados

As migrações estão em `supabase/migrations/` e as Edge Functions em `supabase/functions/`; ambas já foram aplicadas ao projeto Supabase `benchbit`.
Cada tabela tem `org_id` e políticas RLS: membros leem os dados da sua empresa; só Administradores e Gestores de testes alteram a estrutura.

## Licença

Distribuído sob a licença MIT. Ver [LICENSE](LICENSE).
