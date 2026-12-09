import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { StatusBadge } from '../components/StatusBadge'
import { useAuth } from '../context/AuthContext'
import { useOrg } from '../context/OrgContext'
import { useTree } from '../context/TreeContext'
import { supabase } from '../lib/supabase'
import type { CycleTest } from '../lib/types'

export function MyTestsPage() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const { org } = useOrg()
  const { projects, cycles, scenarios } = useTree()
  const [rows, setRows] = useState<CycleTest[] | null>(null)

  useEffect(() => {
    if (!org || !session) return
    void (async () => {
      const uid = session.user.id
      // Testes atribuídos ao utilizador ou com steps atribuídos a ele
      const { data: own } = await supabase.from('test_steps').select('test_id').eq('assigned_to', uid)
      const testIds = [...new Set((own ?? []).map((x) => x.test_id as string))]
      let q = supabase.from('cycle_tests').select('*, tests(name, app_type, app_url)').eq('org_id', org.id)
      q = testIds.length ? q.or(`assigned_to.eq.${uid},test_id.in.(${testIds.join(',')})`) : q.eq('assigned_to', uid)
      const { data } = await q.order('created_at')
      setRows((data ?? []) as CycleTest[])
    })()
  }, [org, session])

  const order = { in_progress: 0, not_run: 1, failed: 2, blocked: 3, passed: 4 }
  const sorted = [...(rows ?? [])].sort((a, b) => order[a.status] - order[b.status])

  return (
    <div className="page">
      <h1>{t('nav.myTests')}</h1>
      {!rows ? <p className="muted">{t('common.loading')}</p> : rows.length === 0 ? <div className="placeholder">{t('myTests.empty')}</div> : (
        <table className="table">
          <thead><tr><th>{t('library.test')}</th><th>{t('myTests.where')}</th><th>{t('plan.status')}</th><th /></tr></thead>
          <tbody>
            {sorted.map((r) => (
              <tr key={r.id}>
                <td><strong>{r.tests?.name}</strong></td>
                <td className="muted small">
                  {[projects.find((p) => p.id === r.project_id)?.name, cycles.find((c) => c.id === r.cycle_id)?.name, scenarios.find((s) => s.id === r.scenario_id)?.name].filter(Boolean).join(' / ')}
                </td>
                <td><StatusBadge status={r.status} /></td>
                <td className="row-actions"><Link className="btn primary small" to={`/run/${r.id}`}>{r.status === 'not_run' ? t('run.execute') : t('run.open')}</Link></td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </div>
  )
}
