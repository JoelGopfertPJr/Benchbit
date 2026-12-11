// Convida um utilizador (por email) para a empresa, com um perfil.
// Só um Administrador da empresa pode convidar.
import { createClient } from 'npm:@supabase/supabase-js@2'
const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
}

const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } })

const ROLES = ['org_admin', 'test_manager', 'tester', 'viewer']

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders })
  try {
    const url = Deno.env.get('SUPABASE_URL')!
    const admin = createClient(url, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
    const token = (req.headers.get('Authorization') ?? '').replace('Bearer ', '')
    const { data: caller } = await admin.auth.getUser(token)
    if (!caller.user) return json({ error: 'não autenticado' }, 401)

    const { org_id, email, role, redirect_to } = await req.json()
    const cleanEmail = String(email ?? '').trim().toLowerCase()
    if (!org_id || !/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(cleanEmail) || !ROLES.includes(role)) {
      return json({ error: 'dados inválidos' }, 400)
    }

    const { data: me } = await admin
      .from('organization_members').select('role').eq('org_id', org_id).eq('user_id', caller.user.id).maybeSingle()
    if (me?.role !== 'org_admin') return json({ error: 'só administradores podem convidar' }, 403)

    // Utilizador já existe?
    const { data: existing } = await admin.from('profiles').select('id').eq('email', cleanEmail).maybeSingle()
    let userId = existing?.id as string | undefined
    let invited = false
    if (!userId) {
      const { data, error } = await admin.auth.admin.inviteUserByEmail(cleanEmail, {
        redirectTo: redirect_to,
        data: { locale: 'pt' },
      })
      if (error) return json({ error: error.message }, 400)
      userId = data.user.id
      invited = true
    }

    const { error: memberError } = await admin
      .from('organization_members')
      .upsert({ org_id, user_id: userId, role }, { onConflict: 'org_id,user_id' })
    if (memberError) return json({ error: memberError.message }, 400)

    return json({ user_id: userId, invited })
  } catch (e) {
    return json({ error: String(e) }, 500)
  }
})
