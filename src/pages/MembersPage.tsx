import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useAuth } from '../context/AuthContext'
import { useOrg } from '../context/OrgContext'
import { supabase } from '../lib/supabase'
import type { OrgRole } from '../lib/types'

interface Row { user_id: string; role: OrgRole; full_name: string | null }

export function MembersPage() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const { org } = useOrg()
  const [rows, setRows] = useState<Row[] | null>(null)

  useEffect(() => {
    if (!org) return
    void (async () => {
      const { data: members } = await supabase.from('organization_members').select('user_id, role').eq('org_id', org.id)
      const ids = (members ?? []).map((m) => m.user_id)
      const { data: profiles } = ids.length ? await supabase.from('profiles').select('id, full_name').in('id', ids) : { data: [] }
      setRows((members ?? []).map((m) => ({ ...m, full_name: profiles?.find((p) => p.id === m.user_id)?.full_name ?? null })) as Row[])
    })()
  }, [org])

  return (
    <div className="page">
      <h1>{t('members.title')}</h1>
      {!rows ? (
        <p className="muted">{t('common.loading')}</p>
      ) : (
        <table className="table">
          <thead><tr><th>{t('common.name')}</th><th>{t('members.role')}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.user_id}>
                <td>{r.full_name ?? '—'} {r.user_id === session?.user.id && <span className="muted">({t('members.you')})</span>}</td>
                <td><span className="badge">{t(`roles.${r.role}`)}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      <p className="muted small">{t('members.inviteSoon')}</p>
    </div>
  )
}
