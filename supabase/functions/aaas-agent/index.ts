// Agentes do AaaS (Analista, Desenhador, Dados, Documentador) com a API Claude. O Executor corre no browser.
// POST { request_id, action: 'questions' | 'consolidate' | 'design_tests' | 'test_data' | 'document', instructions?, lang? }
// Responde logo com { run_id }; o trabalho corre em segundo plano e fica registado em aaas_agent_runs,
// com os resultados em aaas_questions (rascunhos que o gestor publica), aaas_knowledge, aaas_proposals ou aaas_reports.
// As notificações criadas seguem também por email através da função "notify".
// Precisa do segredo ANTHROPIC_API_KEY (opcional: AAAS_MODEL, por defeito claude-opus-5-5).
import Anthropic from 'npm:@anthropic-ai/sdk'
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2'

declare const EdgeRuntime: { waitUntil(p: Promise<unknown>): void }

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

type Action = 'questions' | 'consolidate' | 'design_tests' | 'test_data' | 'document'
const AGENT: Record<Action, 'analyst' | 'designer' | 'data' | 'documenter'> = {
  questions: 'analyst', consolidate: 'analyst', design_tests: 'designer', test_data: 'data', document: 'documenter',
}

const TOPICS = ['scope', 'objective', 'system', 'data', 'environment', 'risk', 'other']
const KINDS = ['scope', 'objective', 'system', 'process', 'data', 'rule', 'environment', 'risk', 'glossary', 'other']
const str = { type: 'string' }

const SCHEMAS: Record<Action, Record<string, unknown>> = {
  questions: {
    type: 'object', additionalProperties: false, required: ['enough_information', 'summary', 'questions'],
    properties: {
      enough_information: { type: 'boolean' },
      summary: str,
      questions: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false, required: ['topic', 'question', 'rationale'],
          properties: { topic: { type: 'string', enum: TOPICS }, question: str, rationale: str },
        },
      },
    },
  },
  consolidate: {
    type: 'object', additionalProperties: false, required: ['scope_summary', 'knowledge'],
    properties: {
      scope_summary: str,
      knowledge: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false,
          properties: { kind: { type: 'string', enum: KINDS }, title: str, content: str, shared: { type: 'boolean' } },
          required: ['kind', 'title', 'content', 'shared'],
        },
      },
    },
  },
  design_tests: {
    type: 'object', additionalProperties: false, required: ['summary', 'tests'],
    properties: {
      summary: str,
      tests: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false,
          required: ['name', 'description', 'priority', 'technique', 'preconditions', 'test_data', 'steps'],
          properties: {
            name: str, description: str, priority: { type: 'string', enum: ['high', 'medium', 'low'] },
            technique: str, preconditions: str, test_data: str,
            steps: {
              type: 'array',
              items: {
                type: 'object', additionalProperties: false, required: ['action', 'expected_result'],
                properties: { action: str, expected_result: str },
              },
            },
          },
        },
      },
    },
  },
  test_data: {
    type: 'object', additionalProperties: false, required: ['summary', 'datasets'],
    properties: {
      summary: str,
      datasets: {
        type: 'array',
        items: {
          type: 'object', additionalProperties: false, required: ['name', 'purpose', 'linked_tests', 'columns', 'rows'],
          properties: {
            name: str, purpose: str,
            linked_tests: { type: 'array', items: str },
            columns: { type: 'array', items: str },
            rows: { type: 'array', items: { type: 'array', items: str } },
          },
        },
      },
    },
  },
  document: {
    type: 'object', additionalProperties: false,
    required: ['executive_summary', 'sections', 'risks', 'recommendation', 'recommendation_text', 'next_steps'],
    properties: {
      executive_summary: str,
      sections: {
        type: 'array',
        items: { type: 'object', additionalProperties: false, required: ['title', 'body'], properties: { title: str, body: str } },
      },
      risks: { type: 'array', items: str },
      recommendation: { type: 'string', enum: ['go', 'go_with_risks', 'no_go', 'not_enough_data'] },
      recommendation_text: str,
      next_steps: { type: 'array', items: str },
    },
  },
}

const PRINCIPLES = `És um agente da plataforma BenchBit, usada pela Influential Panorama para prestar serviços de testes de software
(ERP, CRM e aplicações web). Trabalhas com consultores e testadores humanos: tudo o que produzes é uma proposta que um humano
revê antes de usar.
Princípios:
- Testa processos de negócio de ponta a ponta e prioriza por risco (impacto no negócio × probabilidade de falha).
- Usa técnicas de desenho ISTQB (partição de equivalência, valores-limite, tabelas de decisão, transição de estados,
  testes combinatórios) e diz qual usaste.
- Não inventes ecrãs, campos, regras ou transações do sistema em teste. O que não está no pedido, nas respostas, nos anexos
  ou na base de conhecimento é uma pergunta ou um pressuposto marcado como tal.
- Dados de teste são sempre sintéticos: nunca uses dados pessoais reais (RGPD).
- Escreve de forma clara e concreta, sem floreados.`

const ROLE: Record<Action, string> = {
  questions: `És o agente Analista. O teu trabalho agora é fazer perguntas ao testador para esclarecer ao máximo:
o âmbito dos testes (o que entra e o que fica de fora), o objetivo dos testes, as características principais do sistema
em teste (módulos, perfis, integrações, regras de negócio, ambiente) e exemplos de dados a usar.
Faz no máximo 8 perguntas por ronda, as mais importantes primeiro, cada uma sobre uma só coisa e fácil de responder.
Quando fizer sentido, pede ao testador que anexe exemplos ou documentos (manuais, especificações, ficheiros de dados,
capturas de ecrã). Não repitas perguntas já respondidas; aprofunda as respostas vagas ou incompletas.
Se já houver informação suficiente para desenhar os testes, marca enough_information = true e faz só as perguntas que
ainda faltem (pode ser nenhuma). Em summary escreve, em 3 a 6 frases, o que já se sabe e o que falta saber.`,
  consolidate: `És o agente Analista. Consolida tudo o que se sabe (pedido, respostas, anexos e conhecimento manual) na base de
conhecimento do projeto. Devolve a base completa e atualizada de itens tipo "agent" (substitui a versão anterior que
escreveste): itens curtos, factuais e reutilizáveis, um assunto por item, agrupados por tipo (scope, objective, system,
process, data, rule, environment, risk, glossary, other). Indica a origem no texto quando útil (ex.: "segundo a resposta
sobre perfis" ou "do anexo X"). Marca claramente os pressupostos e as dúvidas em aberto (tipo risk).
Em scope_summary escreve a síntese do âmbito dos testes em 5 a 10 frases: objetivo, o que entra, o que fica de fora,
sistemas e perfis, dados e riscos principais.
Em cada item, shared = true quando o conhecimento vale para outros projetos do mesmo cliente (sistema, processos, regras,
glossário, ambientes, dados de referência) e false quando é específico deste pedido (âmbito, objetivo, prazos).`,
  design_tests: `És o agente Desenhador de testes. Propõe casos de teste para o âmbito descrito, priorizados por risco, cobrindo
os caminhos principais, as variantes e os casos de erro relevantes. Cada teste: nome no formato
"Processo – variante – resultado esperado", descrição, prioridade, técnica de desenho usada, pré-condições, dados de teste
necessários e steps. Cada step é uma ação concreta com um resultado esperado verificável (um step = uma verificação).
Não repitas testes que já existem no projeto ou que já foram propostos. Propõe entre 5 e 15 testes, a não ser que as
indicações peçam outra coisa. Em summary explica em 2 a 4 frases a cobertura proposta e o que ficou de fora.`,
  test_data: `És o agente de Dados de teste. Propõe massa de dados sintética e realista para executar os testes: um ou mais
conjuntos (tabelas) com colunas claras e linhas prontas a usar, cobrindo casos válidos, valores-limite e casos inválidos.
Respeita formatos portugueses quando aplicável (NIF com 9 dígitos válidos pelo algoritmo, códigos postais 0000-000,
datas AAAA-MM-DD, moeda EUR com ponto decimal), mas segue os formatos do sistema se a base de conhecimento os indicar.
Em linked_tests indica os nomes dos testes que cada conjunto serve. Máximo de 40 linhas por conjunto. Em purpose explica
para que serve o conjunto e que casos cobre. Em summary resume em 2 a 3 frases.`,
  document: `És o agente Documentador. Escreve o relatório de testes deste pedido para o gestor e para o cliente, com base
no âmbito, na base de conhecimento e nos resultados reais da execução (testes, steps falhados, defeitos). Não inventes
resultados: se faltar execução, diz o que falta e usa recommendation = not_enough_data.
- executive_summary: 4 a 8 frases para um decisor (o que se testou, resultado global, defeitos críticos, recomendação).
- sections: 3 a 6 secções (ex.: Âmbito e abordagem, Resultados por processo, Defeitos e impacto, Cobertura e limitações,
  Dados e ambiente), cada uma com texto corrido e listas simples iniciadas por "- " quando ajudar.
- risks: riscos residuais concretos. recommendation: go, go_with_risks, no_go ou not_enough_data, com a justificação em
  recommendation_text. next_steps: ações seguintes, curtas e atribuíveis.`,
}

const MAX_BINARY_BYTES = 15 * 1024 * 1024
const MAX_TEXT_CHARS = 250_000

function b64(buf: ArrayBuffer) {
  const bytes = new Uint8Array(buf)
  let s = ''
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000))
  return btoa(s)
}

// Resultados reais da execução, para o Documentador
async function executionContext(admin: SupabaseClient, req: Record<string, any>) {
  if (!req.project_id) return '\n# Execução\nAinda não há projeto nem execução.'
  let q = admin.from('cycle_tests').select('id, status, last_run_id, tests(name)').eq('project_id', req.project_id)
  if (req.cycle_id) q = q.eq('cycle_id', req.cycle_id)
  const { data: cts } = await q.order('position').limit(300)
  const [{ data: defects }, { count: totalTests }] = await Promise.all([
    admin.from('defects').select('number, title, severity, status, description').eq('project_id', req.project_id).order('number').limit(200),
    admin.from('tests').select('id', { count: 'exact', head: true }).eq('project_id', req.project_id),
  ])
  const lines = ['\n# Execução']
  lines.push(`Testes no projeto: ${totalTests ?? 0}. Testes planeados para execução${req.cycle_id ? ' (ciclo do AaaS)' : ''}: ${cts?.length ?? 0}.`)
  const by: Record<string, number> = {}
  for (const c of cts ?? []) by[c.status] = (by[c.status] ?? 0) + 1
  lines.push(`Estado: ${Object.entries(by).map(([k, v]) => `${k} ${v}`).join(', ') || 'sem execuções'}`)
  for (const c of cts ?? []) lines.push(`- ${(c as any).tests?.name ?? '?'}: ${c.status}`)
  const runIds = (cts ?? []).map((c) => c.last_run_id).filter(Boolean)
  if (runIds.length) {
    const { data: bad } = await admin.from('run_steps').select('run_id, position, action, expected_result, actual_result, status')
      .in('run_id', runIds).in('status', ['failed', 'blocked']).order('position').limit(200)
    const nameByRun = new Map((cts ?? []).map((c) => [c.last_run_id, (c as any).tests?.name ?? '?']))
    if (bad?.length) {
      lines.push('\nSteps falhados ou bloqueados (última execução de cada teste):')
      for (const b of bad) {
        lines.push(`- ${nameByRun.get(b.run_id)} · step ${b.position} (${b.status}): ${b.action} | esperado: ${b.expected_result ?? '-'} | obtido: ${b.actual_result ?? '-'}`)
      }
    }
  }
  if (defects?.length) {
    lines.push('\nDefeitos do projeto:')
    for (const d of defects) lines.push(`- #${d.number} [${d.severity} · ${d.status}] ${d.title}${d.description ? `: ${String(d.description).slice(0, 300)}` : ''}`)
  } else lines.push('Sem defeitos registados.')
  return lines.join('\n')
}

// Envia por email as notificações pendentes, através da função "notify" (com o token de quem pediu o trabalho)
async function emailNotifications(token: string) {
  try {
    await fetch(`${Deno.env.get('SUPABASE_URL')}/functions/v1/notify`, {
      method: 'POST', headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' }, body: '{}',
    })
  } catch (e) {
    console.error('notify', e)
  }
}

async function buildContext(admin: SupabaseClient, req: Record<string, any>, action: Action) {
  const [{ data: questions }, { data: knowledge }, { data: attachments }, { data: proposals }] = await Promise.all([
    admin.from('aaas_questions').select('*').eq('request_id', req.id).order('round').order('position'),
    admin.from('aaas_knowledge').select('*').eq('request_id', req.id).order('kind').order('created_at'),
    admin.from('aaas_attachments').select('*').eq('request_id', req.id).order('created_at'),
    admin.from('aaas_proposals').select('kind, title, status, payload').eq('request_id', req.id).order('created_at'),
  ])
  let tests: { name: string }[] = []
  if (req.project_id) {
    const { data } = await admin.from('tests').select('name').eq('project_id', req.project_id).order('name')
    tests = data ?? []
  }
  // Conhecimento partilhado pelos outros pedidos do mesmo cliente
  let sharedKnowledge: Record<string, any>[] = []
  if (req.client?.trim()) {
    const { data: sibs } = await admin.from('aaas_requests').select('id, number, title')
      .eq('org_id', req.org_id).ilike('client', req.client.trim()).neq('id', req.id)
    const sibIds = (sibs ?? []).map((r) => r.id)
    if (sibIds.length) {
      const { data } = await admin.from('aaas_knowledge').select('*').in('request_id', sibIds).eq('shared', true).order('kind').limit(300)
      const title = new Map((sibs ?? []).map((r) => [r.id, `n.º ${r.number} ${r.title}`]))
      sharedKnowledge = (data ?? []).map((k) => ({ ...k, from: title.get(k.request_id) }))
    }
  }

  const qById = new Map((questions ?? []).map((q) => [q.id, q]))
  const lines: string[] = []
  lines.push(`# Pedido n.º ${req.number}: ${req.title}`)
  lines.push(`Pedido do gestor:\n${req.request}`)
  if (req.objective) lines.push(`Objetivo indicado: ${req.objective}`)
  if (req.system_name || req.system_url) lines.push(`Sistema em teste: ${req.system_name ?? ''} ${req.system_url ?? ''}`.trim())
  if (req.test_types?.length) lines.push(`Tipos de teste pedidos: ${req.test_types.join(', ')}`)
  if (req.due_date) lines.push(`Prazo: ${req.due_date}`)
  if (req.client) lines.push(`Cliente: ${req.client}`)
  if (req.scope_summary) lines.push(`\n# Síntese do âmbito (última versão)\n${req.scope_summary}`)

  const published = (questions ?? []).filter((q) => q.published_at)
  const drafts = (questions ?? []).filter((q) => !q.published_at)
  if (published.length) {
    lines.push('\n# Perguntas e respostas')
    for (const q of published) {
      const ans = q.status === 'answered' ? q.answer : q.status === 'skipped' ? '(o testador saltou esta pergunta)' : '(ainda sem resposta)'
      lines.push(`- [ronda ${q.round} · ${q.topic}] P: ${q.question}\n  R: ${ans}`)
    }
  }
  if (drafts.length) {
    lines.push('\n# Perguntas em rascunho (ainda à espera de revisão do gestor; não as repitas)')
    for (const q of drafts) lines.push(`- [${q.topic}] ${q.question}`)
  }
  if (knowledge?.length) {
    lines.push('\n# Base de conhecimento')
    for (const k of knowledge) lines.push(`- [${k.kind} · ${k.source}${k.shared ? ' · partilhado' : ''}] ${k.title}: ${k.content}`)
  }
  if (sharedKnowledge.length) {
    lines.push(`\n# Conhecimento partilhado de outros projetos do cliente ${req.client} (confirma se se aplica a este pedido)`)
    for (const k of sharedKnowledge) lines.push(`- [${k.kind} · de ${k.from}] ${k.title}: ${k.content}`)
  }
  if (action === 'document') lines.push(await executionContext(admin, req))
  if (action === 'design_tests' || action === 'test_data') {
    if (tests.length) lines.push(`\n# Testes que já existem no projeto\n${tests.map((t) => `- ${t.name}`).join('\n')}`)
    const tcs = (proposals ?? []).filter((p) => p.kind === 'test_case' && p.status !== 'rejected')
    if (tcs.length) lines.push(`\n# Testes já propostos\n${tcs.map((p) => `- ${p.title} (${p.status})`).join('\n')}`)
    if (action === 'test_data') {
      const ds = (proposals ?? []).filter((p) => p.kind === 'test_data' && p.status !== 'rejected')
      if (ds.length) lines.push(`\n# Conjuntos de dados já propostos\n${ds.map((p) => `- ${p.title} (${p.status})`).join('\n')}`)
      for (const p of tcs.slice(0, 30)) {
        const steps = (p.payload?.steps ?? []).map((s: any, i: number) => `   ${i + 1}. ${s.action}`).join('\n')
        lines.push(`\nTeste "${p.title}" · dados: ${p.payload?.test_data ?? '-'}\n${steps}`)
      }
    }
  }

  // Anexos: texto extraído entra no texto; PDF e imagens seguem como documentos
  const blocks: any[] = []
  let binary = 0
  let textChars = 0
  const skipped: string[] = []
  for (const a of action === 'document' ? [] : attachments ?? []) {
    const about = a.question_id && qById.get(a.question_id) ? ` (anexo à resposta: "${qById.get(a.question_id)!.question}")` : ''
    const mime = (a.mime_type ?? '').toLowerCase()
    if (a.extracted_text) {
      const text = a.extracted_text.slice(0, Math.max(0, MAX_TEXT_CHARS - textChars))
      textChars += text.length
      if (text) blocks.push({ type: 'text', text: `Anexo "${a.file_name}"${about}:\n${text}` })
      continue
    }
    const isPdf = mime === 'application/pdf'
    const isImage = /^image\/(png|jpeg|gif|webp)$/.test(mime)
    if ((!isPdf && !isImage) || binary + (a.size_bytes ?? 0) > MAX_BINARY_BYTES) {
      skipped.push(a.file_name)
      continue
    }
    const { data: file } = await admin.storage.from('aaas').download(a.storage_path)
    if (!file) { skipped.push(a.file_name); continue }
    const buf = await file.arrayBuffer()
    binary += buf.byteLength
    blocks.push({ type: 'text', text: `Anexo "${a.file_name}"${about}:` })
    blocks.push(isPdf
      ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: b64(buf) }, title: a.file_name }
      : { type: 'image', source: { type: 'base64', media_type: mime, data: b64(buf) } })
  }
  if (skipped.length) lines.push(`\nAnexos que não consegues ler (formato não suportado ou limite de tamanho): ${skipped.join(', ')}`)
  return { text: lines.join('\n'), blocks }
}

async function runAgent(admin: SupabaseClient, runId: string, req: Record<string, any>, action: Action, instructions: string | null, lang: string, callerId: string, token: string) {
  const model = Deno.env.get('AAAS_MODEL') ?? 'claude-opus-5-5'
  try {
    const ctx = await buildContext(admin, req, action)
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY')! })
    const language = lang === 'en' ? 'Write everything in English.' : 'Escreve tudo em português de Portugal.'
    const task = instructions ? `\n\nIndicações do utilizador para esta tarefa:\n${instructions}` : ''
    const params: Record<string, unknown> = {
      model,
      max_tokens: 32000,
      system: `${PRINCIPLES}\n\n${ROLE[action]}\n\n${language}`,
      output_config: { effort: Deno.env.get('AAAS_EFFORT') ?? 'medium', format: { type: 'json_schema', schema: SCHEMAS[action] } },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [{
        role: 'user',
        content: [...ctx.blocks, { type: 'text', text: `${ctx.text}${task}\n\nResponde com o JSON pedido.` }],
      }],
    }
    // deno-lint-ignore no-explicit-any
    let msg: any
    try {
      // deno-lint-ignore no-explicit-any
      msg = await (client.beta.messages as any).stream(params).finalMessage()
    } catch (e) {
      // Se o fallback do servidor não for aceite com estes parâmetros, repete sem ele
      if (!(e instanceof Anthropic.BadRequestError) || !/fallback|beta/i.test(e.message)) throw e
      const { betas: _b, fallbacks: _f, ...plain } = params
      // deno-lint-ignore no-explicit-any
      msg = await (client.messages as any).stream(plain).finalMessage()
    }
    if (msg.stop_reason === 'refusal') throw new Error('o modelo recusou o pedido')
    if (msg.stop_reason === 'max_tokens') throw new Error('a resposta ficou incompleta (limite de tamanho); tente com indicações mais restritas')
    const text = (msg.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('')
    const out = JSON.parse(text)

    let summary = ''
    const now = new Date().toISOString()
    if (action === 'questions') {
      const { data: last } = await admin.from('aaas_questions').select('round').eq('request_id', req.id).order('round', { ascending: false }).limit(1)
      const round = (last?.[0]?.round ?? 0) + 1
      const qs = (out.questions ?? []) as { topic: string; question: string; rationale: string }[]
      if (qs.length) {
        const { error } = await admin.from('aaas_questions').insert(qs.map((q, i) => ({
          org_id: req.org_id, request_id: req.id, round, position: i,
          topic: TOPICS.includes(q.topic) ? q.topic : 'other', question: q.question, rationale: q.rationale || null,
          published_at: null,   // rascunho: o gestor revê e publica
        })))
        if (error) throw new Error(error.message)
      }
      summary = qs.length ? `${qs.length} pergunta(s) em rascunho na ronda ${round}, à espera de revisão. ${out.summary ?? ''}` : `Sem perguntas novas. ${out.summary ?? ''}`
      if (out.enough_information && req.status === 'clarifying' && !qs.length) {
        await admin.from('aaas_requests').update({ status: 'ready' }).eq('id', req.id)
      }
      // Avisa o gestor que fez o pedido (se não foi ele a pedir as perguntas, já que está a ver o ecrã)
      if (qs.length && req.requested_by && req.requested_by !== callerId) {
        await admin.from('notifications').insert({
          org_id: req.org_id, user_id: req.requested_by, kind: 'aaas_review',
          title: `${qs.length} pergunta(s) do Analista para rever: ${req.title}`, link: `/aaas/${req.id}`,
        })
        await emailNotifications(token)
      }
    } else if (action === 'consolidate') {
      const items = (out.knowledge ?? []) as { kind: string; title: string; content: string }[]
      await admin.from('aaas_knowledge').delete().eq('request_id', req.id).eq('source', 'agent')
      if (items.length) {
        const { error } = await admin.from('aaas_knowledge').insert(items.map((k) => ({
          org_id: req.org_id, request_id: req.id, project_id: req.project_id,
          kind: KINDS.includes(k.kind) ? k.kind : 'other', title: k.title, content: k.content, source: 'agent', created_by: null,
          shared: !!(k as { shared?: boolean }).shared && !!req.client,
        })))
        if (error) throw new Error(error.message)
      }
      await admin.from('aaas_requests').update({
        scope_summary: out.scope_summary || req.scope_summary,
        status: req.status === 'clarifying' ? 'ready' : req.status,
      }).eq('id', req.id)
      summary = `Base de conhecimento atualizada com ${items.length} item(ns) e síntese do âmbito revista.`
    } else if (action === 'document') {
      const { error } = await admin.from('aaas_reports').insert({
        org_id: req.org_id, request_id: req.id, run_id: runId, content: out, created_by: callerId,
      })
      if (error) throw new Error(error.message)
      const rec: Record<string, string> = { go: 'avançar', go_with_risks: 'avançar com riscos', no_go: 'não avançar', not_enough_data: 'dados insuficientes' }
      summary = `Relatório escrito. Recomendação: ${rec[out.recommendation] ?? out.recommendation}.`
      if (req.requested_by && req.requested_by !== callerId) {
        await admin.from('notifications').insert({
          org_id: req.org_id, user_id: req.requested_by, kind: 'aaas_report',
          title: `Relatório de testes pronto: ${req.title}`, link: `/aaas/${req.id}`,
        })
        await emailNotifications(token)
      }
    } else {
      const isTests = action === 'design_tests'
      const list = (isTests ? out.tests : out.datasets) ?? []
      if (list.length) {
        const { error } = await admin.from('aaas_proposals').insert(list.map((p: any) => ({
          org_id: req.org_id, request_id: req.id, run_id: runId,
          kind: isTests ? 'test_case' : 'test_data', title: p.name, payload: p,
        })))
        if (error) throw new Error(error.message)
      }
      summary = `${list.length} ${isTests ? 'teste(s)' : 'conjunto(s) de dados'} proposto(s). ${out.summary ?? ''}`
      if (req.requested_by && req.requested_by !== callerId) {
        await admin.from('notifications').insert({
          org_id: req.org_id, user_id: req.requested_by, kind: 'aaas_proposals',
          title: `${isTests ? 'Testes' : 'Massa de dados'} propostos para aprovação: ${req.title}`, link: `/aaas/${req.id}`,
        })
        await emailNotifications(token)
      }
    }
    await admin.from('aaas_agent_runs').update({
      status: 'done', summary: summary.trim(), model: msg.model ?? model, finished_at: now,
      input_tokens: msg.usage?.input_tokens ?? null, output_tokens: msg.usage?.output_tokens ?? null,
    }).eq('id', runId)
  } catch (e) {
    console.error('aaas-agent', action, e)
    const message = e instanceof Anthropic.APIError ? `API Claude ${e.status ?? ''}: ${e.message}` : String(e instanceof Error ? e.message : e)
    await admin.from('aaas_agent_runs').update({ status: 'error', error: message.slice(0, 2000), model, finished_at: new Date().toISOString() }).eq('id', runId)
  }
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: caller } = await admin.auth.getUser(token)
    if (!caller.user) return json({ error: 'não autenticado' }, 401)

    const body = await req.json().catch(() => ({}))
    const action = body.action as Action
    if (!AGENT[action]) return json({ error: 'ação desconhecida' }, 400)
    const { data: request } = await admin.from('aaas_requests').select('*').eq('id', body.request_id).maybeSingle()
    if (!request) return json({ error: 'pedido não encontrado' }, 404)

    const { data: member } = await admin.from('organization_members').select('role')
      .eq('org_id', request.org_id).eq('user_id', caller.user.id).maybeSingle()
    const allowed = action === 'questions' || action === 'consolidate' ? ['org_admin', 'test_manager', 'tester'] : ['org_admin', 'test_manager']
    // Os respondentes escolhidos no pedido (ex.: utilizadores do cliente com perfil Leitor) também podem enviar as respostas ao Analista
    const responder = action === 'questions' && (request.assigned_to === caller.user.id || (request.responders ?? []).includes(caller.user.id))
    if (!member || (!allowed.includes(member.role) && !responder)) return json({ error: 'sem permissão' }, 403)

    if (!Deno.env.get('ANTHROPIC_API_KEY')) {
      return json({ error: 'Falta configurar o segredo ANTHROPIC_API_KEY nas Edge Functions do Supabase.' }, 400)
    }

    const recent = new Date(Date.now() - 6 * 60 * 1000).toISOString()
    const { data: busy } = await admin.from('aaas_agent_runs').select('id').eq('request_id', request.id)
      .eq('status', 'running').gte('created_at', recent).limit(1)
    if (busy?.length) return json({ error: 'já há um agente a trabalhar neste pedido; aguarde que termine' }, 409)

    const instructions = typeof body.instructions === 'string' && body.instructions.trim() ? body.instructions.trim().slice(0, 4000) : null
    const { data: run, error } = await admin.from('aaas_agent_runs').insert({
      org_id: request.org_id, request_id: request.id, agent: AGENT[action], action, instructions, created_by: caller.user.id,
    }).select('id').single()
    if (error || !run) return json({ error: error?.message ?? 'erro ao registar a tarefa' }, 500)

    EdgeRuntime.waitUntil(runAgent(admin, run.id, request, action, instructions, body.lang === 'en' ? 'en' : 'pt', caller.user.id, token))
    return json({ run_id: run.id })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
