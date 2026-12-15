// Envia por email as notificações pendentes: passagem ao testador seguinte (por teste ou por step) e avisos do AaaS
// (perguntas para responder ou rever, propostas para aprovar, relatório pronto).
// Precisa do segredo RESEND_API_KEY e, opcionalmente, NOTIFY_FROM ("BenchBit <noreply@dominio>")
// e APP_URL (ex.: https://benchbit.netlify.app). Sem RESEND_API_KEY, as notificações ficam só na app.
import { createClient } from 'npm:@supabase/supabase-js@2'
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const TEXT = {
  pt: {
    subject: (t: string) => `BenchBit: é a sua vez de testar "${t}"`,
    body: (t: string, link: string) =>
      `<p>Olá,</p><p>O testador anterior terminou e agora é a sua vez de executar <strong>${t}</strong>.</p>` +
      `<p><a href="${link}">Abrir o teste no BenchBit</a></p>`,
  },
  en: {
    subject: (t: string) => `BenchBit: it's your turn to test "${t}"`,
    body: (t: string, link: string) =>
      `<p>Hello,</p><p>The previous tester has finished and it's now your turn to run <strong>${t}</strong>.</p>` +
      `<p><a href="${link}">Open the test in BenchBit</a></p>`,
  },
}

// Avisos do AaaS: o título da notificação já diz o que aconteceu
const AAAS_KINDS = ['aaas_questions', 'aaas_review', 'aaas_proposals', 'aaas_report']
const AAAS_TEXT = {
  pt: {
    intro: {
      aaas_questions: 'O agente Analista tem perguntas para si sobre um pedido de testes. Pode responder por texto e anexar exemplos ou documentos.',
      aaas_review: 'O agente Analista preparou perguntas que precisam da sua revisão antes de seguirem para quem responde.',
      aaas_proposals: 'Os agentes têm propostas à espera da sua aprovação.',
      aaas_report: 'O agente Documentador terminou o relatório de testes.',
    } as Record<string, string>,
    open: 'Abrir no BenchBit',
  },
  en: {
    intro: {
      aaas_questions: 'The Analyst agent has questions for you about a test request. You can answer in text and attach examples or documents.',
      aaas_review: 'The Analyst agent drafted questions that need your review before they go to the responders.',
      aaas_proposals: 'The agents have proposals waiting for your approval.',
      aaas_report: 'The Documenter agent has finished the test report.',
    } as Record<string, string>,
    open: 'Open in BenchBit',
  },
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!)

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: caller } = await admin.auth.getUser(token)
    if (!caller.user) return json({ error: 'não autenticado' }, 401)

    const apiKey = Deno.env.get('RESEND_API_KEY')
    if (!apiKey) return json({ sent: 0, skipped: 'RESEND_API_KEY não configurada' })
    const from = Deno.env.get('NOTIFY_FROM') ?? 'BenchBit <onboarding@resend.dev>'
    const appUrl = (Deno.env.get('APP_URL') ?? 'https://benchbit.netlify.app').replace(/\/$/, '')

    // Só as notificações das empresas do utilizador que chamou
    const { data: orgs } = await admin.from('organization_members').select('org_id').eq('user_id', caller.user.id)
    const orgIds = (orgs ?? []).map((o) => o.org_id)
    if (!orgIds.length) return json({ sent: 0 })

    const { data: pending } = await admin
      .from('notifications').select('id, user_id, kind, title, link')
      .in('org_id', orgIds).is('emailed_at', null).in('kind', ['handoff', 'step_handoff', ...AAAS_KINDS])
      // Só as recentes e as mais novas primeiro, para que envios falhados antigos não bloqueiem a fila
      .gte('created_at', new Date(Date.now() - 2 * 86400_000).toISOString()).order('created_at', { ascending: false }).limit(20)

    let sent = 0
    for (const n of pending ?? []) {
      const { data: profile } = await admin.from('profiles').select('email, locale').eq('id', n.user_id).maybeSingle()
      if (!profile?.email) continue
      const lang = profile.locale === 'en' ? 'en' : 'pt'
      const title = esc(n.title)
      const res = await fetch('https://api.resend.com/emails', {
        method: 'POST',
        headers: { Authorization: `Bearer ${apiKey}`, 'Content-Type': 'application/json' },
        body: JSON.stringify({
          from,
          to: profile.email,
          subject: AAAS_KINDS.includes(n.kind) ? `BenchBit: ${n.title}` : TEXT[lang].subject(n.title),
          html: AAAS_KINDS.includes(n.kind)
            ? `<p>${lang === 'en' ? 'Hello' : 'Olá'},</p><p>${AAAS_TEXT[lang].intro[n.kind]}</p><p><strong>${title}</strong></p>` +
              `<p><a href="${appUrl}${n.link ?? '/'}">${AAAS_TEXT[lang].open}</a></p>`
            : TEXT[lang].body(title, `${appUrl}${n.link ?? '/'}`),
        }),
      })
      if (res.ok) {
        await admin.from('notifications').update({ emailed_at: new Date().toISOString() }).eq('id', n.id)
        sent++
      } else {
        console.error('resend', res.status, await res.text())
      }
    }
    return json({ sent })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
