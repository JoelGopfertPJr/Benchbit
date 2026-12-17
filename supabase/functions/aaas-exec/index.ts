// Executor do AaaS com IA: decide, passo a passo, o que fazer na aplicação em teste a partir do que a extensão
// BenchBit Recorder vê no ecrã (elementos interativos, texto visível e captura).
// POST { request_id, test: { name, description }, step: { position, action, expected_result }, total_steps,
//        history: [{ actions: [{kind, target, value}], results: [{ok, error}] }], snapshot: { url, title, text, elements, screenshot }, lang }
// Responde { actions: [{ kind, ref, value }], done, status, actual_result, note } de forma síncrona (uma decisão por pedido).
// Usa o segredo ANTHROPIC_API_KEY (opcional: AAAS_EXEC_MODEL, AAAS_EXEC_EFFORT).
import Anthropic from 'npm:@anthropic-ai/sdk'
import { createClient } from 'npm:@supabase/supabase-js@2'

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const str = { type: 'string' }
const SCHEMA = {
  type: 'object', additionalProperties: false, required: ['note', 'actions', 'done', 'status', 'actual_result'],
  properties: {
    note: str,
    actions: {
      type: 'array',
      items: {
        type: 'object', additionalProperties: false, required: ['kind', 'ref', 'value'],
        properties: {
          kind: { type: 'string', enum: ['click', 'fill', 'select', 'check', 'uncheck', 'press', 'goto', 'wait'] },
          ref: { type: 'integer' },
          value: str,
        },
      },
    },
    done: { type: 'boolean' },
    status: { type: 'string', enum: ['passed', 'failed', 'blocked', 'none'] },
    actual_result: str,
  },
}

const SYSTEM = `És o agente Executor da plataforma BenchBit. Executas testes manuais numa aplicação web real, um passo de cada vez,
através de uma extensão do browser que te mostra o ecrã atual (captura, texto visível e lista numerada de elementos
interativos) e executa as ações que devolves.

Para o passo atual:
1. Se ainda não fizeste o que o passo pede, devolve as ações necessárias (done = false). Cada ação usa o "ref" de um
   elemento da lista atual: click, fill (value = texto a escrever), select (value = valor ou texto da opção),
   check/uncheck, press (value = tecla, ex.: Enter). goto usa ref 0 e value = URL; wait usa ref 0 e value = milissegundos.
   Podes devolver várias ações seguidas quando todas usam elementos que já estão no ecrã (ex.: preencher um formulário).
   Se a próxima ação depende do resultado de outra (ex.: abrir um menu e depois escolher), devolve só até aí.
2. Depois de as ações serem executadas recebes o ecrã novo. Quando o passo estiver feito, verifica o resultado esperado
   no ecrã e devolve done = true com status passed (o resultado esperado verifica-se) ou failed (não se verifica:
   é um defeito), sem ações. Em actual_result descreve de forma concreta e curta o que se observa no ecrã.
3. Usa status blocked (done = true) quando não consegues executar o passo por motivo que não é defeito da aplicação:
   falta de dados, de credenciais, de permissões, elemento inexistente sem alternativa, ou passo ambíguo. Explica porquê.

Regras:
- Não inventes elementos: usa só refs da lista atual. Se o que precisas não está visível, navega (menus, separadores,
  scroll não é necessário) ou usa goto para um URL da própria aplicação.
- Dados: usa os dados indicados no teste, no passo ou na base de conhecimento. Se faltar um valor, usa um valor sintético
  realista (nunca dados pessoais reais) e diz qual usaste em note.
- Nunca saias da aplicação em teste nem faças ações destrutivas fora do que o passo pede.
- Em note explica numa frase o que vais fazer ou o que verificaste.`

function shortElements(elements: any[]) {
  return (elements ?? []).slice(0, 200).map((e) => {
    const bits = [`[${e.ref}] ${e.tag}${e.type ? `:${e.type}` : ''}${e.role ? ` role=${e.role}` : ''}`]
    if (e.label) bits.push(`label="${e.label}"`)
    if (e.text) bits.push(`"${e.text}"`)
    if (e.placeholder) bits.push(`placeholder="${e.placeholder}"`)
    if (e.value) bits.push(`value="${e.value}"`)
    if (e.checked != null) bits.push(e.checked ? 'checked' : 'unchecked')
    if (e.disabled) bits.push('disabled')
    if (e.href) bits.push(`href=${e.href}`)
    if (e.options) bits.push(`options: ${e.options.join(' | ')}`)
    return bits.join(' ')
  }).join('\n')
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: caller } = await admin.auth.getUser(token)
    if (!caller.user) return json({ error: 'não autenticado' }, 401)
    if (!Deno.env.get('ANTHROPIC_API_KEY')) return json({ error: 'Falta configurar o segredo ANTHROPIC_API_KEY nas Edge Functions do Supabase.' }, 400)

    const body = await req.json().catch(() => ({}))
    const { data: request } = await admin.from('aaas_requests').select('*').eq('id', body.request_id).maybeSingle()
    if (!request) return json({ error: 'pedido não encontrado' }, 404)
    const { data: member } = await admin.from('organization_members').select('role')
      .eq('org_id', request.org_id).eq('user_id', caller.user.id).maybeSingle()
    if (!member || !['org_admin', 'test_manager', 'tester'].includes(member.role)) return json({ error: 'sem permissão' }, 403)

    // Contexto curto: sistema, conhecimento (do pedido e partilhado do cliente) e massa de dados aprovada
    const [{ data: kb }, { data: datasets }] = await Promise.all([
      admin.from('aaas_knowledge').select('kind, title, content').eq('request_id', request.id).in('kind', ['system', 'process', 'data', 'rule', 'environment', 'glossary']).limit(60),
      admin.from('aaas_proposals').select('title, payload').eq('request_id', request.id).eq('kind', 'test_data').eq('status', 'approved').limit(10),
    ])
    const lines: string[] = []
    lines.push(`Aplicação em teste: ${request.system_name ?? ''} ${request.system_url ?? ''}`.trim())
    if (kb?.length) {
      lines.push('\n# Base de conhecimento (resumo)')
      for (const k of kb) lines.push(`- [${k.kind}] ${k.title}: ${String(k.content).slice(0, 600)}`)
    }
    for (const d of datasets ?? []) {
      const p = d.payload ?? {}
      const rows = (p.rows ?? []).slice(0, 15).map((r: string[]) => r.join(' ; ')).join('\n')
      lines.push(`\n# Massa de dados aprovada "${d.title}"\n${(p.columns ?? []).join(' ; ')}\n${rows}`)
    }
    const t = body.test ?? {}
    const s = body.step ?? {}
    lines.push(`\n# Teste: ${t.name ?? ''}`)
    if (t.description) lines.push(String(t.description).slice(0, 3000))
    lines.push(`\n# Passo atual (${s.position ?? '?'} de ${body.total_steps ?? '?'})\nAção: ${s.action ?? ''}\nResultado esperado: ${s.expected_result ?? '(não indicado: verifica que a ação foi feita sem erros)'}`)
    const history = (body.history ?? []) as { actions: any[]; results: any[] }[]
    if (history.length) {
      lines.push('\n# O que já fizeste neste passo')
      history.forEach((h, i) => {
        const acts = (h.actions ?? []).map((a: any, j: number) => `${a.kind} ${a.target ?? ''}${a.value ? ` = "${a.value}"` : ''} → ${h.results?.[j]?.ok ? 'ok' : `erro: ${h.results?.[j]?.error ?? '?'}`}`)
        lines.push(`Ronda ${i + 1}: ${acts.join('; ')}`)
      })
    }
    const snap = body.snapshot ?? {}
    lines.push(`\n# Ecrã atual\nURL: ${snap.url ?? ''}\nTítulo: ${snap.title ?? ''}\n\nElementos interativos:\n${shortElements(snap.elements)}\n\nTexto visível:\n${String(snap.text ?? '').slice(0, 8000)}`)

    const content: any[] = []
    const shot = typeof snap.screenshot === 'string' ? snap.screenshot.match(/^data:(image\/(?:jpeg|png));base64,(.+)$/) : null
    if (shot) content.push({ type: 'image', source: { type: 'base64', media_type: shot[1], data: shot[2] } })
    content.push({ type: 'text', text: `${lines.join('\n')}\n\nResponde com o JSON pedido.` })

    const model = Deno.env.get('AAAS_EXEC_MODEL') ?? Deno.env.get('AAAS_MODEL') ?? 'claude-opus-5-5'
    const client = new Anthropic({ apiKey: Deno.env.get('ANTHROPIC_API_KEY')! })
    const language = body.lang === 'en' ? 'Write note and actual_result in English.' : 'Escreve note e actual_result em português de Portugal.'
    const params: Record<string, unknown> = {
      model,
      max_tokens: 8000,
      system: `${SYSTEM}\n\n${language}`,
      output_config: { effort: Deno.env.get('AAAS_EXEC_EFFORT') ?? 'low', format: { type: 'json_schema', schema: SCHEMA } },
      betas: ['server-side-fallback-2026-07-01'],
      fallbacks: 'default',
      messages: [{ role: 'user', content }],
    }
    let msg: any
    try {
      msg = await (client.beta.messages as any).stream(params).finalMessage()
    } catch (e) {
      if (!(e instanceof Anthropic.BadRequestError) || !/fallback|beta/i.test(e.message)) throw e
      const { betas: _b, fallbacks: _f, ...plain } = params
      msg = await (client.messages as any).stream(plain).finalMessage()
    }
    if (msg.stop_reason === 'refusal') return json({ error: 'o modelo recusou o pedido' }, 502)
    if (msg.stop_reason === 'max_tokens') return json({ error: 'resposta incompleta do modelo' }, 502)
    const text = (msg.content ?? []).filter((b: any) => b.type === 'text').map((b: any) => b.text).join('')
    const out = JSON.parse(text)
    return json({ ...out, usage: { input: msg.usage?.input_tokens ?? 0, output: msg.usage?.output_tokens ?? 0 } })
  } catch (e) {
    const message = e instanceof Anthropic.APIError ? `API Claude ${e.status ?? ''}: ${e.message}` : String(e instanceof Error ? e.message : e)
    return json({ error: message }, 500)
  }
})
