import { useEffect, useMemo, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useSearchParams } from 'react-router-dom'
import { useMembers } from '../context/MembersContext'
import { useOrg } from '../context/OrgContext'
import { useTree } from '../context/TreeContext'
import { supabase } from '../lib/supabase'
import { DEFECT_STATUSES, memberLabel, type CycleTest, type DefectStatus, type RunStatus, type StepStatus } from '../lib/types'

const RUN_ORDER: RunStatus[] = ['passed', 'failed', 'blocked', 'in_progress', 'not_run']
const STEP_ORDER: StepStatus[] = ['passed', 'failed', 'blocked', 'not_run']

interface Data {
  cts: CycleTest[]
  stepsPerTest: Record<string, number>
  runSteps: { run_id: string; status: StepStatus }[]
  defects: { project_id: string; cycle_test_id: string | null; status: DefectStatus }[]
}

function StackBar<K extends string>({ counts, order, prefix, label }: { counts: Record<string, number>; order: K[]; prefix: string; label: (k: K) => string }) {
  const total = order.reduce((a, k) => a + (counts[k] ?? 0), 0)
  return (
    <div>
      <div className="progress-bar tall">
        {total === 0 ? <span className="seg s-not_run" style={{ flex: 1 }} /> :
          order.map((k) => counts[k] ? <span key={k} className={`seg ${prefix}${k}`} style={{ flex: counts[k] }} title={`${label(k)}: ${counts[k]}`} /> : null)}
      </div>
      <ul className="legend">
        {order.map((k) => (
          <li key={k}><span className={`swatch ${prefix}${k}`} />{label(k)} <strong>{counts[k] ?? 0}</strong></li>
        ))}
      </ul>
    </div>
  )
}

export function DashboardPage() {
  const { t } = useTranslation()
  const { org } = useOrg()
  const { projects, cycles } = useTree()
  const { members } = useMembers()
  const [params, setParams] = useSearchParams()
  const projectId = params.get('project') ?? ''
  const cycleId = params.get('cycle') ?? ''
  const [data, setData] = useState<Data | null>(null)

  useEffect(() => {
    if (!org) return
    void (async () => {
      let q = supabase.from('cycle_tests').select('*, tests(name, app_type, app_url)').eq('org_id', org.id)
      if (projectId) q = q.eq('project_id', projectId)
      if (cycleId) q = q.eq('cycle_id', cycleId)
      const { data: cts } = await q
      const list = (cts ?? []) as CycleTest[]
      const testIds = [...new Set(list.map((c) => c.test_id))]
      const runIds = list.map((c) => c.last_run_id).filter(Boolean) as string[]
      const [steps, rs, df] = await Promise.all([
        testIds.length ? supabase.from('test_steps').select('test_id').in('test_id', testIds) : Promise.resolve({ data: [] }),
        runIds.length ? supabase.from('run_steps').select('run_id, status').in('run_id', runIds) : Promise.resolve({ data: [] }),
        (projectId ? supabase.from('defects').select('project_id, cycle_test_id, status').eq('org_id', org.id).eq('project_id', projectId)
          : supabase.from('defects').select('project_id, cycle_test_id, status').eq('org_id', org.id)),
      ])
      const stepsPerTest: Record<string, number> = {}
      for (const s of (steps.data ?? []) as { test_id: string }[]) stepsPerTest[s.test_id] = (stepsPerTest[s.test_id] ?? 0) + 1
      let defects = (df.data ?? []) as Data['defects']
      if (cycleId) {
        const ids = new Set(list.map((c) => c.id))
        defects = defects.filter((d) => d.cycle_test_id && ids.has(d.cycle_test_id))
      }
      setData({ cts: list, stepsPerTest, runSteps: (rs.data ?? []) as Data['runSteps'], defects })
    })()
  }, [org, projectId, cycleId])

  const kpi = useMemo(() => {
    if (!data) return null
    const tests: Record<string, number> = {}
    for (const c of data.cts) tests[c.status] = (tests[c.status] ?? 0) + 1
    // Steps: os da última execução; testes ainda sem execução contam os steps da biblioteca como "por executar"
    const steps: Record<string, number> = {}
    for (const s of data.runSteps) steps[s.status] = (steps[s.status] ?? 0) + 1
    for (const c of data.cts) if (!c.last_run_id) steps.not_run = (steps.not_run ?? 0) + (data.stepsPerTest[c.test_id] ?? 0)
    const defects: Record<string, number> = {}
    for (const d of data.defects) defects[d.status] = (defects[d.status] ?? 0) + 1
    const stepsPlanned = Object.values(steps).reduce((a, b) => a + b, 0)
    const byTester = new Map<string, Record<RunStatus, number>>()
    for (const c of data.cts) {
      const k = c.assigned_to ?? ''
      const row = byTester.get(k) ?? { not_run: 0, in_progress: 0, passed: 0, failed: 0, blocked: 0 }
      row[c.status]++
      byTester.set(k, row)
    }
    return {
      tests, steps, defects, stepsPlanned,
      testsPlanned: data.cts.length,
      testsExecuted: data.cts.filter((c) => c.status !== 'not_run' && c.status !== 'in_progress').length,
      stepsExecuted: stepsPlanned - (steps.not_run ?? 0),
      defectsOpen: data.defects.filter((d) => d.status !== 'closed' && d.status !== 'rejected').length,
      byTester: [...byTester.entries()].sort((a, b) => memberLabel(members.find((m) => m.user_id === a[0])).localeCompare(memberLabel(members.find((m) => m.user_id === b[0])))),
    }
  }, [data, members])

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params)
    if (v) n.set(k, v)
    else n.delete(k)
    if (k === 'project') n.delete('cycle')
    setParams(n)
  }

  return (
    <div className="page wide">
      <div className="title-row"><h1>{t('dashboard.title')}</h1></div>
      <div className="toolbar">
        <label className="inline">{t('entity.project')}
          <select value={projectId} onChange={(e) => set('project', e.target.value)}>
            <option value="">{t('common.all')}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="inline">{t('entity.cycle')}
          <select value={cycleId} onChange={(e) => set('cycle', e.target.value)} disabled={!projectId}>
            <option value="">{t('common.all')}</option>
            {cycles.filter((c) => c.project_id === projectId).map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      </div>

      {!kpi ? <p className="muted">{t('common.loading')}</p> : (
        <>
          <div className="kpis">
            <div className="kpi"><span>{t('dashboard.testsPlanned')}</span><strong>{kpi.testsPlanned}</strong></div>
            <div className="kpi"><span>{t('dashboard.testsExecuted')}</span><strong>{kpi.testsExecuted}</strong>
              <em>{kpi.testsPlanned ? Math.round((kpi.testsExecuted / kpi.testsPlanned) * 100) : 0}%</em></div>
            <div className="kpi"><span>{t('dashboard.stepsPlanned')}</span><strong>{kpi.stepsPlanned}</strong></div>
            <div className="kpi"><span>{t('dashboard.stepsExecuted')}</span><strong>{kpi.stepsExecuted}</strong>
              <em>{kpi.stepsPlanned ? Math.round((kpi.stepsExecuted / kpi.stepsPlanned) * 100) : 0}%</em></div>
            <div className="kpi alert"><span>{t('dashboard.defectsOpen')}</span><strong>{kpi.defectsOpen}</strong></div>
          </div>

          <div className="panels">
            <div className="panel"><h2>{t('dashboard.testsByStatus')}</h2>
              <StackBar counts={kpi.tests} order={RUN_ORDER} prefix="s-" label={(k) => t(`status.${k}`)} /></div>
            <div className="panel"><h2>{t('dashboard.stepsByStatus')}</h2>
              <StackBar counts={kpi.steps} order={STEP_ORDER} prefix="s-" label={(k) => t(`status.${k}`)} /></div>
            <div className="panel"><h2>{t('dashboard.defectsByStatus')}</h2>
              <StackBar counts={kpi.defects} order={DEFECT_STATUSES} prefix="d-" label={(k) => t(`defectStatus.${k}`)} />
              <Link className="small" to={projectId ? `/defects?project=${projectId}` : '/defects'}>{t('dashboard.seeDefects')} →</Link></div>
          </div>

          <section>
            <h2>{t('dashboard.byTester')}</h2>
            {kpi.byTester.length === 0 ? <div className="placeholder">{t('dashboard.noTests')}</div> : (
              <table className="table numeric">
                <thead>
                  <tr>
                    <th>{t('plan.tester')}</th><th>{t('dashboard.planned')}</th><th>{t('dashboard.started')}</th>
                    <th>{t('dashboard.passed')}</th><th>{t('dashboard.withDefect')}</th><th>{t('status.blocked')}</th><th>{t('dashboard.remaining')}</th><th>{t('dashboard.progress')}</th>
                  </tr>
                </thead>
                <tbody>
                  {kpi.byTester.map(([uid, r]) => {
                    const planned = r.not_run + r.in_progress + r.passed + r.failed + r.blocked
                    const done = r.passed + r.failed + r.blocked
                    return (
                      <tr key={uid || 'none'}>
                        <td>{uid ? memberLabel(members.find((m) => m.user_id === uid)) : <span className="muted">{t('plan.unassigned')}</span>}</td>
                        <td>{planned}</td><td>{r.in_progress}</td><td className="ok">{r.passed}</td><td className="bad">{r.failed}</td>
                        <td className="warn">{r.blocked}</td><td>{r.not_run}</td>
                        <td><div className="mini-bar"><span style={{ width: `${planned ? (done / planned) * 100 : 0}%` }} /></div></td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            )}
          </section>
        </>
      )}
    </div>
  )
}
