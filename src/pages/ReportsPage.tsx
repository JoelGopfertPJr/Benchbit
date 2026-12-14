import { useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { StatusBadge } from '../components/StatusBadge'
import { useMembers } from '../context/MembersContext'
import { useOrg } from '../context/OrgContext'
import { useTree } from '../context/TreeContext'
import { buildRunEvidence, buildScopeReport } from '../lib/report/build'
import { useReport } from '../lib/report/useReport'
import { supabase } from '../lib/supabase'
import { memberLabel, type CycleTest, type TestRun } from '../lib/types'

export function DocButtons({ onWord, onPdf, busy }: { onWord: () => void; onPdf: () => void; busy: boolean }) {
  const { t } = useTranslation()
  return (
    <span className="doc-buttons">
      <button type="button" className="btn ghost small" disabled={busy} onClick={onWord}>⬇ {t('report.word')}</button>
      <button type="button" className="btn ghost small" disabled={busy} onClick={onPdf}>⬇ {t('report.pdf')}</button>
    </span>
  )
}

export function ReportsPage() {
  const { t } = useTranslation()
  const { org } = useOrg()
  const { projects, cycles, scenarios } = useTree()
  const { byId } = useMembers()
  const [params, setParams] = useSearchParams()
  const projectId = params.get('project') ?? projects[0]?.id ?? ''
  const cycleId = params.get('cycle') ?? ''
  const scenarioId = params.get('scenario') ?? ''
  const [withEvidence, setWithEvidence] = useState(true)
  const [rows, setRows] = useState<(CycleTest & { run?: TestRun })[] | null>(null)
  const { run, progress, error } = useReport()

  useEffect(() => {
    if (!projectId) return
    void (async () => {
      let q = supabase.from('cycle_tests').select('*, tests(name, app_type, app_url)').eq('project_id', projectId)
      if (cycleId) q = q.eq('cycle_id', cycleId)
      if (scenarioId) q = q.eq('scenario_id', scenarioId)
      const { data } = await q.order('position')
      const cts = (data ?? []) as CycleTest[]
      const ids = cts.map((c) => c.last_run_id).filter(Boolean) as string[]
      const { data: runs } = ids.length ? await supabase.from('test_runs').select('*').in('id', ids) : { data: [] }
      setRows(cts.map((c) => ({ ...c, run: (runs ?? []).find((r) => r.id === c.last_run_id) as TestRun | undefined })))
    })()
  }, [projectId, cycleId, scenarioId])

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params)
    if (v) n.set(k, v)
    else n.delete(k)
    if (k === 'project') { n.delete('cycle'); n.delete('scenario') }
    if (k === 'cycle') n.delete('scenario')
    setParams(n)
  }
  const scope = { projectId, cycleId: cycleId || undefined, scenarioId: scenarioId || undefined }
  const busy = !!progress

  return (
    <div className="page wide">
      <div className="title-row"><h1>{t('report.title')}</h1></div>
      <p className="muted">{t('report.intro')}</p>
      {org && !org.logo_url && <p className="small warn-note">{t('report.noLogo')} <Link to="/admin">{t('nav.admin')}</Link></p>}

      <section className="panel">
        <h2>{t('report.scopeDocTitle')}</h2>
        <div className="toolbar">
          <label className="inline">{t('entity.project')}
            <select value={projectId} onChange={(e) => set('project', e.target.value)}>
              {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
            </select>
          </label>
          <label className="inline">{t('entity.cycle')}
            <select value={cycleId} onChange={(e) => set('cycle', e.target.value)}>
              <option value="">{t('common.all')}</option>
              {cycles.filter((c) => c.project_id === projectId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
          </label>
          <label className="inline">{t('entity.scenario')}
            <select value={scenarioId} onChange={(e) => set('scenario', e.target.value)}>
              <option value="">{t('common.all')}</option>
              {scenarios.filter((s) => s.project_id === projectId && (!cycleId || s.cycle_id === cycleId)).map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
            </select>
          </label>
        </div>
        <label className="check-row"><input type="checkbox" checked={withEvidence} onChange={(e) => setWithEvidence(e.target.checked)} /> {t('report.includeEvidence')}</label>
        <div className="title-actions">
          {projectId ? (
            <DocButtons busy={busy}
              onWord={() => run((ctx) => buildScopeReport(ctx, scope, withEvidence), 'docx')}
              onPdf={() => run((ctx) => buildScopeReport(ctx, scope, withEvidence), 'pdf')} />
          ) : <span className="muted small">{t('report.pickProject')}</span>}
          {progress && <span className="small muted">{progress}</span>}
        </div>
        {error && <p className="error small">{error}</p>}
      </section>

      <section>
        <h2>{t('report.runsTitle')}</h2>
        {!rows ? <p className="muted">{t('common.loading')}</p> : rows.filter((r) => r.run).length === 0 ? <div className="placeholder">{t('report.noRuns')}</div> : (
          <table className="table">
            <thead><tr><th>{t('library.test')}</th><th>{t('plan.tester')}</th><th>{t('plan.status')}</th><th>{t('report.lastRun')}</th><th /></tr></thead>
            <tbody>
              {rows.filter((r) => r.run).map((r) => (
                <tr key={r.id}>
                  <td><Link to={`/run/${r.id}`}>{r.tests?.name}</Link></td>
                  <td>{memberLabel(byId(r.assigned_to))}</td>
                  <td><StatusBadge status={r.status} /></td>
                  <td className="small muted">{new Date(r.run!.finished_at ?? r.run!.started_at).toLocaleString()}</td>
                  <td className="row-actions">
                    <DocButtons busy={busy}
                      onWord={() => run((ctx) => buildRunEvidence(ctx, r, r.run!), 'docx')}
                      onPdf={() => run((ctx) => buildRunEvidence(ctx, r, r.run!), 'pdf')} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>
    </div>
  )
}
