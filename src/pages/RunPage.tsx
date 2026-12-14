import { useCallback, useEffect, useState, type ClipboardEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { DefectForm } from '../components/DefectForm'
import { DefectStatusBadge, StatusBadge } from '../components/StatusBadge'
import { useAuth } from '../context/AuthContext'
import { useMembers } from '../context/MembersContext'
import { useOrg } from '../context/OrgContext'
import { useTree } from '../context/TreeContext'
import { signedUrls, uploadEvidence } from '../lib/evidence'
import { dataUrlToFile, detectRecorder, replay, type Automation } from '../lib/recorder'
import { buildRunEvidence } from '../lib/report/build'
import { useReport } from '../lib/report/useReport'
import { DocButtons } from './ReportsPage'
import { supabase } from '../lib/supabase'
import {
  canEditStructure, memberLabel, type CycleTest, type Defect, type Evidence, type RunStatus, type RunStep, type StepStatus, type TestRun,
} from '../lib/types'

const STEP_BUTTONS: StepStatus[] = ['passed', 'failed', 'blocked']
const TEST_STATUSES: RunStatus[] = ['not_run', 'in_progress', 'passed', 'failed', 'blocked']

/** Remonta a página ao mudar de teste (ex.: pela árvore lateral) para não reaproveitar a execução do teste anterior */
export function RunPage() {
  const { cycleTestId } = useParams()
  return <RunView key={cycleTestId} cycleTestId={cycleTestId!} />
}

function RunView({ cycleTestId }: { cycleTestId: string }) {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const { session } = useAuth()
  const { org, role } = useOrg()
  const { byId } = useMembers()
  const { projects, cycles, scenarios, reload: reloadTree } = useTree()
  const [ct, setCt] = useState<CycleTest | null>(null)
  const [runs, setRuns] = useState<TestRun[]>([])
  const [runId, setRunId] = useState<string | null>(null)
  const [steps, setSteps] = useState<RunStep[]>([])
  const [evidence, setEvidence] = useState<Evidence[]>([])
  const [urls, setUrls] = useState<Record<string, string>>({})
  const [defects, setDefects] = useState<Defect[]>([])
  const [defectFor, setDefectFor] = useState<RunStep | null>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [preview, setPreview] = useState<string | null>(null)
  const [ownsSteps, setOwnsSteps] = useState(false)
  const [recorder, setRecorder] = useState<string | null>(null)
  const [replaying, setReplaying] = useState(false)
  const report = useReport()

  const loadHeader = useCallback(async () => {
    const [{ data: c }, { data: r }, { data: d }] = await Promise.all([
      supabase.from('cycle_tests').select('*, tests(name, app_type, app_url)').eq('id', cycleTestId).single(),
      supabase.from('test_runs').select('*').eq('cycle_test_id', cycleTestId).order('started_at', { ascending: false }),
      supabase.from('defects').select('*').eq('cycle_test_id', cycleTestId).order('number'),
    ])
    setCt(c as CycleTest)
    void reloadTree()
    setRuns((r ?? []) as TestRun[])
    setDefects((d ?? []) as Defect[])
    setRunId((cur) => cur ?? (r?.[0]?.id ?? null))
  }, [cycleTestId, reloadTree])

  const loadRun = useCallback(async () => {
    if (!runId) return setSteps([])
    // Execução ativa: acrescenta os steps gravados/criados depois de a execução começar
    const { data: r } = await supabase.from('test_runs').select('finished_at').eq('id', runId).single()
    if (r && !r.finished_at) await supabase.rpc('sync_run_steps', { p_run: runId })
    const { data: s } = await supabase.from('run_steps').select('*').eq('run_id', runId).order('position')
    const stepIds = (s ?? []).map((x) => x.id)
    const { data: e } = stepIds.length ? await supabase.from('evidence').select('*').in('run_step_id', stepIds).order('created_at') : { data: [] }
    setSteps((s ?? []) as RunStep[])
    setEvidence((e ?? []) as Evidence[])
    setUrls(await signedUrls((e ?? []) as Evidence[]))
  }, [runId])

  useEffect(() => { void loadHeader() }, [loadHeader])
  useEffect(() => { void detectRecorder().then(setRecorder) }, [])
  useEffect(() => {
    if (!ct || !session) return
    void supabase.from('test_steps').select('id', { count: 'exact', head: true }).eq('test_id', ct.test_id).eq('assigned_to', session.user.id)
      .then(({ count }) => setOwnsSteps((count ?? 0) > 0))
  }, [ct, session])
  useEffect(() => { void loadRun() }, [loadRun])

  if (!ct || !org) return <div className="page muted">{t('common.loading')}</div>

  const run = runs.find((r) => r.id === runId) ?? null
  const active = run && !run.finished_at
  const me = session?.user.id
  const runOwner = !!active && (run.executed_by === me || canEditStructure(role))
  const canWriteStep = (s: RunStep) => runOwner || (!!active && s.assigned_to === me)
  const canWrite = runOwner || steps.some(canWriteStep)
  const canStart = canEditStructure(role) || (role === 'tester' && (ct.assigned_to === me || ownsSteps))
  const canSetStatus = canEditStructure(role) || (role === 'tester' && (ct.assigned_to === me || run?.executed_by === me))
  const canReopen = !!run && !!run.finished_at && run.id === runs[0]?.id && (canEditStructure(role) || run.executed_by === me)
  const scripted = steps.filter((s) => s.automation && canWriteStep(s))
  const project = projects.find((p) => p.id === ct.project_id)
  const cycle = cycles.find((c) => c.id === ct.cycle_id)
  const scenario = scenarios.find((s) => s.id === ct.scenario_id)
  const backTo = scenario ? `/projects/${ct.project_id}/scenarios/${scenario.id}` : cycle ? `/projects/${ct.project_id}/cycles/${cycle.id}` : '/'
  const done = steps.filter((s) => s.status !== 'not_run').length

  const start = async () => {
    setBusy(true)
    setError(null)
    const { data, error } = await supabase.rpc('start_run', { p_cycle_test: ct.id })
    setBusy(false)
    if (error) return setError(error.message)
    setRunId(data as string)
    await loadHeader()
  }

  const setStep = async (s: RunStep, patch: Partial<RunStep>) => {
    setSteps((all) => all.map((x) => (x.id === s.id ? { ...x, ...patch } : x)))
    const { error } = await supabase.from('run_steps').update({ ...patch, executed_at: new Date().toISOString() }).eq('id', s.id)
    if (error) return setError(error.message)
    // Se o step seguinte é de outro testador, o servidor cria a notificação; aqui pede o envio do email
    const next = steps.find((x) => x.position > s.position)
    if (patch.status && patch.status !== 'not_run' && s.status === 'not_run' && next?.assigned_to && next.assigned_to !== s.assigned_to) {
      void supabase.functions.invoke('notify').catch(() => undefined)
    }
  }

  const addFiles = async (s: RunStep, files: FileList | File[]) => {
    if (!run) return
    for (const f of Array.from(files)) {
      const err = await uploadEvidence(org.id, run.id, s.id, f)
      if (err) setError(err)
    }
    await loadRun()
  }

  const onPaste = (s: RunStep) => (e: ClipboardEvent) => {
    const files = Array.from(e.clipboardData.files)
    if (files.length && canWriteStep(s)) {
      e.preventDefault()
      void addFiles(s, files)
    }
  }

  // Reexecução automática pela extensão: marca cada step e guarda as capturas antes/depois como evidência
  const autoRun = async () => {
    if (!run) return
    setReplaying(true)
    setError(null)
    try {
      const auto = scripted.map((s) => s.automation as Automation)
      const startUrl = auto[0]?.kind === 'goto' ? null : (ct.tests?.app_url ?? null)
      const r = await replay(startUrl, auto)
      for (const [i, res] of r.results.entries()) {
        const s = scripted[i]
        for (const [tag, img] of [['antes', res.before], ['depois', res.after]] as const) {
          if (img) await uploadEvidence(org.id, run.id, s.id, dataUrlToFile(img, `step${s.position}-${tag}.jpg`))
        }
        await setStep(s, res.ok ? { status: 'passed', actual_result: t('run.autoOk') } : { status: 'failed', actual_result: res.error ?? t('run.autoFail') })
      }
      await loadRun()
    } catch (e) {
      setError(String((e as Error).message))
    } finally {
      setReplaying(false)
    }
  }

  const changeStatus = async (status: RunStatus) => {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('set_test_status', { p_cycle_test: ct.id, p_status: status })
    setBusy(false)
    if (error) return setError(error.message)
    await loadHeader()
    await loadRun()
  }

  const reopen = async () => {
    if (!run) return
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('reopen_run', { p_run: run.id })
    setBusy(false)
    if (error) return setError(error.message)
    await loadHeader()
    await loadRun()
  }

  const finish = async () => {
    setBusy(true)
    setError(null)
    const { error } = await supabase.rpc('finish_run', { p_run: run!.id })
    if (error) {
      setBusy(false)
      return setError(error.message === 'há steps por executar' ? t('run.pendingSteps') : error.message)
    }
    await supabase.functions.invoke('notify').catch(() => undefined)
    setBusy(false)
    navigate(backTo)
  }

  return (
    <div className="page wide" onPaste={undefined}>
      <div className="page-head">
        <div className="crumbs">
          {project && <><Link to={`/projects/${project.id}`}>{project.name}</Link> / </>}
          {cycle && <><Link to={`/projects/${project?.id}/cycles/${cycle.id}`}>{cycle.name}</Link> / </>}
          {scenario && <><Link to={`/projects/${project?.id}/scenarios/${scenario.id}`}>{scenario.name}</Link> / </>}
          <span className="kind">{t('run.execution')}</span>
        </div>
        <div className="title-row">
          <h1>{ct.tests?.name}</h1>
          {canSetStatus ? (
            <select className="status-select" value={ct.status} disabled={busy} aria-label={t('run.testStatus')} title={t('run.testStatusHint')}
              onChange={(e) => changeStatus(e.target.value as RunStatus)}>
              {TEST_STATUSES.map((st) => <option key={st} value={st}>{t(`status.${st}`)}</option>)}
            </select>
          ) : <StatusBadge status={ct.status} />}
          <div className="title-actions">
            {runs.length > 0 && (
              <select value={runId ?? ''} onChange={(e) => setRunId(e.target.value)} aria-label={t('run.history')}>
                {runs.map((r, i) => (
                  <option key={r.id} value={r.id}>
                    {t('run.runN', { n: runs.length - i })} · {new Date(r.started_at).toLocaleString()} · {t(`status.${r.status}`)}
                  </option>
                ))}
              </select>
            )}
            {run && (
              <DocButtons busy={!!report.progress}
                onWord={() => report.run((c) => buildRunEvidence(c, ct, run), 'docx')}
                onPdf={() => report.run((c) => buildRunEvidence(c, ct, run), 'pdf')} />
            )}
            {canReopen && (
              <button type="button" className="btn small" disabled={busy} onClick={reopen}>{t('run.reopen')}</button>
            )}
            {canStart && !runs.some((r) => !r.finished_at) && (
              <button type="button" className="btn primary small" disabled={busy} onClick={start}>
                {runs.length ? t('run.retest') : t('run.start')}
              </button>
            )}
          </div>
        </div>
        <p className="small muted">
          {t('plan.tester')}: <strong>{memberLabel(byId(ct.assigned_to))}</strong>
          {run && <> · {t('run.executedBy')}: <strong>{memberLabel(byId(run.executed_by))}</strong></>}
          {ct.tests?.app_url && <> · <a href={ct.tests.app_url} target="_blank" rel="noreferrer">{t('run.openApp')} ↗</a></>}
        </p>
      </div>

      {error && <p className="error">{error}</p>}
      {(report.progress || report.error) && <p className={report.error ? 'error small' : 'muted small'}>{report.error ?? report.progress}</p>}

      {!run ? (
        <div className="placeholder">{canStart ? t('run.notStarted') : t('run.notStartedOther')}</div>
      ) : (
        <>
          <div className="run-progress">
            <span>{t('run.progress', { done, total: steps.length })}</span>
            <div className="progress-bar">
              {(['passed', 'failed', 'blocked', 'not_run'] as const).map((st) => {
                const n = steps.filter((x) => x.status === st).length
                return n ? <span key={st} className={`seg s-${st}`} style={{ flex: n }} /> : null
              })}
            </div>
          </div>
          {active && scripted.length > 0 && (
            <div className="auto-bar">
              <span className="small">{t('run.autoHint', { n: scripted.length })}</span>
              {recorder ? (
                <button type="button" className="btn primary small" disabled={replaying} onClick={autoRun}>▶ {replaying ? t('recorder.working') : t('run.autoRun')}</button>
              ) : <Link className="small" to="/admin">{t('recorder.notInstalled')} · {t('recorder.install')}</Link>}
            </div>
          )}
          {steps.length === 0 && <div className="placeholder">{t('run.noSteps')}</div>}
          <ol className="run-steps">
            {steps.map((s) => {
              const ev = evidence.filter((e) => e.run_step_id === s.id)
              const w = canWriteStep(s)
              return (
                <li key={s.id} className={`run-step st-${s.status} ${s.assigned_to && s.assigned_to === me ? 'mine' : ''}`} onPaste={onPaste(s)} tabIndex={-1}>
                  <div className="run-step-head">
                    <span className="num">{s.position}</span>
                    <div className="run-step-text">
                      <div><span className="label">{t('library.action')}</span>{s.action}</div>
                      {s.expected_result && <div><span className="label">{t('library.expected')}</span>{s.expected_result}</div>}
                      {s.assigned_to && <div className="small muted"><span className="label">{t('plan.tester')}</span>{memberLabel(byId(s.assigned_to))}</div>}
                      {s.automation && <div className="tiny muted">⚙ {t('run.scripted')}</div>}
                    </div>
                    <div className="step-buttons">
                      {STEP_BUTTONS.map((b) => (
                        <button key={b} type="button" disabled={!w} className={`step-btn b-${b} ${s.status === b ? 'on' : ''}`}
                          onClick={() => setStep(s, { status: s.status === b ? 'not_run' : b })}>
                          {t(`stepStatus.${b}`)}
                        </button>
                      ))}
                    </div>
                  </div>
                  <div className="run-step-body">
                    <textarea
                      rows={2}
                      disabled={!w}
                      placeholder={t('run.actualPh')}
                      defaultValue={s.actual_result ?? ''}
                      onBlur={(e) => e.target.value !== (s.actual_result ?? '') && setStep(s, { actual_result: e.target.value || null })}
                    />
                    <div className="evidence">
                      {ev.map((e) => (
                        e.kind === 'screenshot' && urls[e.id]
                          ? <button key={e.id} type="button" className="thumb" onClick={() => setPreview(urls[e.id])}><img src={urls[e.id]} alt={e.file_name ?? ''} /></button>
                          : <a key={e.id} className="file-chip" href={urls[e.id]} target="_blank" rel="noreferrer">{e.file_name}</a>
                      ))}
                      {w && (
                        <label className="upload">
                          ＋ {t('run.addEvidence')}
                          <input type="file" multiple accept="image/*,application/pdf,video/*" onChange={(e) => e.target.files && addFiles(s, e.target.files)} hidden />
                        </label>
                      )}
                    </div>
                    {w && <p className="muted tiny">{t('run.pasteHint')}</p>}
                    {s.status === 'failed' && role !== 'viewer' && (
                      <button type="button" className="btn danger small" onClick={() => setDefectFor(s)}>＋ {t('defects.fromStep')}</button>
                    )}
                  </div>
                </li>
              )
            })}
          </ol>
          {canWrite && steps.length > 0 && (
            <div className="finish-bar">
              <span className="muted small">{t('run.finishHint')}</span>
              <button type="button" className="btn primary" disabled={busy || done < steps.length} onClick={finish}>{t('run.finish')}</button>
            </div>
          )}
        </>
      )}

      {defects.length > 0 && (
        <section>
          <h2>{t('nav.defects')}</h2>
          <table className="table">
            <tbody>
              {defects.map((d) => (
                <tr key={d.id}><td style={{ width: 60 }}>#{d.number}</td><td><Link to={`/defects/${d.id}`}>{d.title}</Link></td><td><DefectStatusBadge status={d.status} /></td></tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      {preview && (
        <div className="modal-backdrop" onClick={() => setPreview(null)}><img className="preview" src={preview} alt="" /></div>
      )}

      {defectFor && run && (
        <DefectForm
          initial={{
            title: `${ct.tests?.name}: ${defectFor.action}`.slice(0, 300),
            description: [defectFor.expected_result && `${t('library.expected')}: ${defectFor.expected_result}`, defectFor.actual_result && `${t('run.actual')}: ${defectFor.actual_result}`].filter(Boolean).join('\n'),
            steps_to_reproduce: steps.filter((x) => x.position <= defectFor.position).map((x) => `${x.position}. ${x.action}`).join('\n'),
            severity: 'medium',
          }}
          onClose={() => setDefectFor(null)}
          onSubmit={async (v) => {
            const { error } = await supabase.from('defects').insert({
              org_id: org.id, project_id: ct.project_id, cycle_test_id: ct.id, run_id: run.id, run_step_id: defectFor.id,
              title: v.title, description: v.description || null, steps_to_reproduce: v.steps_to_reproduce || null,
              severity: v.severity, assigned_to: v.assigned_to,
            })
            if (!error) await loadHeader()
            return error?.message ?? null
          }}
        />
      )}
    </div>
  )
}
