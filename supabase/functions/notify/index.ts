// Envia por email as notificações pendentes (passagem ao testador seguinte, por teste ou por step).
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
      .from('notifications').select('id, user_id, title, link')
      .in('org_id', orgIds).is('emailed_at', null).in('kind', ['handoff', 'step_handoff']).limit(20)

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
          subject: TEXT[lang].subject(n.title),
          html: TEXT[lang].body(title, `${appUrl}${n.link ?? '/'}`),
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
