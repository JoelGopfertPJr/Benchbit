import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../context/AuthContext'
import { useMembers } from '../context/MembersContext'
import { useOrg } from '../context/OrgContext'
import { supabase } from '../lib/supabase'
import type { OrgRole } from '../lib/types'

const ROLES: OrgRole[] = ['org_admin', 'test_manager', 'tester', 'viewer']

export function MembersPage() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const { org, role } = useOrg()
  const { members, reload } = useMembers()
  const isAdmin = role === 'org_admin'
  const [email, setEmail] = useState('')
  const [newRole, setNewRole] = useState<OrgRole>('tester')
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)

  const invite = async (e: FormEvent) => {
    e.preventDefault()
    if (!org) return
    setBusy(true)
    setMsg(null)
    const { data, error } = await supabase.functions.invoke('invite-member', {
      body: { org_id: org.id, email, role: newRole, redirect_to: `${window.location.origin}/set-password` },
    })
    setBusy(false)
    const errText = error ? ((await (error as { context?: Response }).context?.json?.().catch(() => null))?.error ?? error.message) : data?.error
    if (errText) return setMsg({ kind: 'error', text: errText })
    setMsg({ kind: 'info', text: data?.invited ? t('members.invited', { email }) : t('members.added', { email }) })
    setEmail('')
    await reload()
  }

  return (
    <div className="page">
      <h1>{t('members.title')}</h1>
      {isAdmin && (
        <form className="invite" onSubmit={invite}>
          <input type="email" required placeholder={t('auth.email')} value={email} onChange={(e) => setEmail(e.target.value)} />
          <select value={newRole} onChange={(e) => setNewRole(e.target.value as OrgRole)}>
            {ROLES.map((r) => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
          </select>
          <button className="btn primary" disabled={busy}>{t('members.invite')}</button>
        </form>
      )}
      {msg && <p className={msg.kind}>{msg.text}</p>}
      <table className="table">
        <thead><tr><th>{t('common.name')}</th><th>{t('auth.email')}</th><th>{t('members.role')}</th>{isAdmin && <th />}</tr></thead>
        <tbody>
          {members.map((m) => {
            const me = m.user_id === session?.user.id
            return (
              <tr key={m.user_id}>
                <td>{m.full_name ?? '—'} {me && <span className="muted">({t('members.you')})</span>}</td>
                <td className="muted">{m.email}</td>
                <td>
                  {isAdmin && !me ? (
                    <select value={m.role} onChange={async (e) => {
                      await supabase.from('organization_members').update({ role: e.target.value }).eq('org_id', org!.id).eq('user_id', m.user_id)
                      await reload()
                    }}>
                      {ROLES.map((r) => <option key={r} value={r}>{t(`roles.${r}`)}</option>)}
                    </select>
                  ) : <span className="badge">{t(`roles.${m.role}`)}</span>}
                </td>
                {isAdmin && (
                  <td className="row-actions">
                    {!me && <button type="button" className="icon-btn dark" title={t('members.remove')} onClick={async () => {
                      if (!confirm(t('members.confirmRemove', { name: m.full_name || m.email }))) return
                      await supabase.from('organization_members').delete().eq('org_id', org!.id).eq('user_id', m.user_id)
                      await reload()
                    }}>✕</button>}
                  </td>
                )}
              </tr>
            )
          })}
        </tbody>
      </table>
      <p className="muted small">{t('members.rolesHelp')}</p>
    </div>
  )
}
