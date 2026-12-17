// AaaS · agente Executor (corre no browser com a extensão de gravação) e agente Documentador (relatório Word/PDF)
import { useCallback, useEffect, useRef, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { StatusBadge } from '../components/StatusBadge'
import { useAuth } from '../context/AuthContext'
import { useMembers } from '../context/MembersContext'
import { useOrg } from '../context/OrgContext'
import { useTree } from '../context/TreeContext'
import type { AaasReport, AaasRequest, Recommendation } from '../lib/aaas'
import { uploadEvidence } from '../lib/evidence'
import {
  closeSession, dataUrlToFile, detectRecorder, openSession, pageAct, pageSnapshot, replay, supportsAi,
  type Automation, type PageSnapshot,
} from '../lib/recorder'
import { buildScopeReport } from '../lib/report/build'
import type { Tone } from '../lib/report/model'
import { slug } from '../lib/report/model'
import { useReport } from '../lib/report/useReport'
import { supabase } from '../lib/supabase'
import { memberLabel, type RunStatus } from '../lib/types'
import { DocButtons } from './ReportsPage'

interface Row {
  id: string
  test_id: string
  status: RunStatus
  assigned_to: string | null
  tests: { name: string; app_url: string | null } | null
  scripted: number
  manual: number
}

// ---------------------------------------------------------------- Executor

interface AiDecision {
  note: string
  actions: { kind: 'click' | 'fill' | 'select' | 'check' | 'uncheck' | 'press' | 'goto' | 'wait'; ref: number; value: string }[]
  done: boolean
  status: 'passed' | 'failed' | 'blocked' | 'none'
  actual_result: string
  error?: string
}

async function askExecutor(body: Record<string, unknown>): Promise<AiDecision> {
  const { data, error } = await supabase.functions.invoke('aaas-exec', { body })
  if (error) {
    const ctx = (error as { context?: Response }).context
    let msg = error.message
    try { const b = ctx ? await ctx.json() : null; if (b?.error) msg = b.error } catch { /* sem corpo */ }
    throw new Error(msg)
  }
  if ((data as AiDecision)?.error) throw new Error((data as AiDecision).error)
  return data as AiDecision
}

/** Cartão "Aplicação em teste": o URL oficial que o Executor usa (guardado no pedido e no projeto) */
function AppTarget({ req, manager, recorder, onChange }: { req: AaasRequest; manager: boolean; recorder: string | null; onChange: () => Promise<void> }) {
  const { t } = useTranslation()
  const [url, setUrl] = useState(req.system_url ?? '')
  const [saving, setSaving] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const dirty = url.trim() !== (req.system_url ?? '')
  const save = async () => {
    setSaving(true)
    setMsg(null)
    const v = url.trim() || null
    const a = await supabase.from('aaas_requests').update({ system_url: v }).eq('id', req.id)
    if (!a.error && req.project_id) await supabase.from('test_projects').update({ app_url: v }).eq('id', req.project_id)
    setSaving(false)
    setMsg(a.error?.message ?? t('aaas.exec.urlSaved'))
    await onChange()
  }
  return (
    <section className="panel app-target">
      <h2>{t('aaas.exec.appTitle')}</h2>
      <div className="app-target-row">
        <input type="url" value={url} disabled={!manager} onChange={(e) => setUrl(e.target.value)} placeholder="https://" aria-label={t('aaas.systemUrl')} />
        {manager && <button type="button" className="btn small" disabled={!dirty || saving} onClick={() => void save()}>{t('common.save')}</button>}
        {req.system_url && <a className="btn ghost small" href={req.system_url} target="_blank" rel="noreferrer">{t('aaas.exec.openApp')} ↗</a>}
      </div>
      <p className="muted small">{t('aaas.exec.appHint')}</p>
      <p className="small">
        {recorder
          ? supportsAi(recorder)
            ? <span className="ok-text">✓ {t('recorder.installed', { version: recorder })}</span>
            : <span className="error">{t('aaas.exec.updateExtension', { version: recorder })}</span>
          : <Link to="/admin">{t('recorder.notInstalled')} · {t('recorder.install')}</Link>}
      </p>
      {msg && <p className="muted small">{msg}</p>}
    </section>
  )
}

export function ExecutionTab({ req, manager, onChange }: { req: AaasRequest; manager: boolean; onChange: () => Promise<void> }) {
  const { t } = useTranslation()
  const { org } = useOrg()
  const { session } = useAuth()
  const { byId } = useMembers()
  const { reload: reloadTree } = useTree()
  const [rows, setRows] = useState<Row[] | null>(null)
  const [projectTests, setProjectTests] = useState<{ id: string; name: string }[]>([])
  const [recorder, setRecorder] = useState<string | null>(null)
  const [progress, setProgress] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [result, setResult] = useState<string | null>(null)
  const [live, setLive] = useState<string[]>([])
  const stopRef = useRef(false)

  const load = useCallback(async () => {
    if (!req.project_id) return setRows([])
    const { data: tests } = await supabase.from('tests').select('id, name').eq('project_id', req.project_id).order('name')
    setProjectTests(tests ?? [])
    if (!req.cycle_id) return setRows([])
    const { data: cts } = await supabase.from('cycle_tests').select('id, test_id, status, assigned_to, tests(name, app_url)')
      .eq('cycle_id', req.cycle_id).order('position')
    const ids = (cts ?? []).map((c) => c.test_id)
    const { data: steps } = ids.length
      ? await supabase.from('test_steps').select('test_id, automation').in('test_id', ids)
      : { data: [] as { test_id: string; automation: unknown }[] }
    setRows(((cts ?? []) as unknown as Omit<Row, 'scripted' | 'manual'>[]).map((c) => {
      const own = (steps ?? []).filter((s) => s.test_id === c.test_id)
      return { ...c, scripted: own.filter((s) => s.automation).length, manual: own.filter((s) => !s.automation).length }
    }))
  }, [req.project_id, req.cycle_id])

  useEffect(() => { void load() }, [load])
  useEffect(() => { void detectRecorder().then(setRecorder) }, [])

  if (!org || !rows) return <p className="muted">{t('common.loading')}</p>
  if (!req.project_id) return <div className="placeholder">{t('aaas.noProject')}</div>

  const missing = projectTests.filter((x) => !rows.some((r) => r.test_id === x.id))
  const automated = rows.filter((r) => r.scripted > 0)
  const aiReady = supportsAi(recorder) && !!req.system_url
  const pendingAi = rows.filter((r) => r.status !== 'passed')
  const say = (line: string) => setLive((l) => [...l.slice(-40), line])

  // Prepara (ou completa) o ciclo do AaaS com os testes do projeto
  const prepare = async () => {
    setError(null)
    setProgress(t('aaas.exec.preparing'))
    let cycleId = req.cycle_id
    if (!cycleId) {
      const c = await supabase.from('test_cycles').insert({
        org_id: org.id, project_id: req.project_id, name: `AaaS ${req.number} · ${req.title}`.slice(0, 200),
        description: t('aaas.exec.cycleDescription'), start_date: new Date().toISOString().slice(0, 10), end_date: req.due_date,
      }).select('id').single()
      if (c.error) { setProgress(null); return setError(c.error.message) }
      cycleId = c.data.id
      const u = await supabase.from('aaas_requests').update({ cycle_id: cycleId, status: req.status === 'done' ? req.status : 'in_progress' }).eq('id', req.id)
      if (u.error) { setProgress(null); return setError(u.error.message) }
    }
    if (missing.length) {
      const ins = await supabase.from('cycle_tests').insert(missing.map((x, k) => ({
        org_id: org.id, project_id: req.project_id, cycle_id: cycleId, test_id: x.id, assigned_to: req.assigned_to, position: rows.length + k + 1,
      })))
      if (ins.error) setError(ins.error.message)
    }
    setProgress(null)
    void reloadTree()
    await onChange()
    await load()
  }

  // O Executor: corre na extensão os steps gravados de cada teste e guarda as capturas como evidência
  const execute = async () => {
    if (!session) return
    setError(null)
    setResult(null)
    const log = await supabase.from('aaas_agent_runs').insert({
      org_id: org.id, request_id: req.id, agent: 'executor', action: 'execute', created_by: session.user.id,
    }).select('id').single()
    const logId = log.data?.id
    let passed = 0, failed = 0, pending = 0
    try {
      for (const [i, row] of automated.entries()) {
        setProgress(t('aaas.exec.running', { n: i + 1, total: automated.length, name: row.tests?.name ?? '' }))
        const { data: open } = await supabase.from('test_runs').select('id').eq('cycle_test_id', row.id).is('finished_at', null).limit(1)
        let runId = open?.[0]?.id as string | undefined
        if (!runId) {
          const s = await supabase.rpc('start_run', { p_cycle_test: row.id })
          if (s.error) throw new Error(`${row.tests?.name}: ${s.error.message}`)
          runId = s.data as string
        } else {
          await supabase.rpc('sync_run_steps', { p_run: runId })
        }
        const { data: steps } = await supabase.from('run_steps').select('id, position, automation, status').eq('run_id', runId).order('position')
        const scripted = (steps ?? []).filter((s) => s.automation)
        const auto = scripted.map((s) => s.automation as Automation)
        const startUrl = auto[0]?.kind === 'goto' ? null : (row.tests?.app_url ?? req.system_url ?? null)
        const r = await replay(startUrl, auto)
        let ok = true
        for (const [k, s] of scripted.entries()) {
          const res = r.results?.[k]
          if (res) {
            for (const [tag, img] of [['antes', res.before], ['depois', res.after]] as const) {
              if (img) await uploadEvidence(org.id, runId, s.id, dataUrlToFile(img, `step${s.position}-${tag}.jpg`))
            }
          }
          const patch = !res
            ? { status: 'blocked', actual_result: r.error ?? t('aaas.exec.notReached') }
            : res.ok ? { status: 'passed', actual_result: t('run.autoOk') } : { status: 'failed', actual_result: res.error ?? t('run.autoFail') }
          if (patch.status !== 'passed') ok = false
          await supabase.from('run_steps').update({ ...patch, executed_at: new Date().toISOString() }).eq('id', s.id)
        }
        const left = (steps ?? []).filter((s) => !s.automation && s.status === 'not_run').length
        if (left) pending++
        else {
          const f = await supabase.rpc('finish_run', { p_run: runId })
          if (f.error) pending++
        }
        if (ok) passed++
        else failed++
      }
      const summary = t('aaas.exec.summary', { total: automated.length, passed, failed, pending })
      setResult(summary)
      if (logId) await supabase.from('aaas_agent_runs').update({ status: 'done', summary, finished_at: new Date().toISOString() }).eq('id', logId)
      void supabase.functions.invoke('notify').catch(() => undefined)
    } catch (e) {
      const msg = String((e as Error).message ?? e)
      setError(msg)
      if (logId) await supabase.from('aaas_agent_runs').update({ status: 'error', error: msg.slice(0, 2000), finished_at: new Date().toISOString() }).eq('id', logId)
    } finally {
      setProgress(null)
      await onChange()
      await load()
    }
  }

  // Executor com IA: lê o ecrã pela extensão e decide as ações de cada step (os steps gravados são reexecutados tal como estão)
  const executeAi = async (targets: Row[]) => {
    if (!session || !req.system_url || !targets.length) return
    setError(null)
    setResult(null)
    setLive([])
    stopRef.current = false
    const lang = (document.documentElement.lang || 'pt').startsWith('en') ? 'en' : 'pt'
    const log = await supabase.from('aaas_agent_runs').insert({
      org_id: org.id, request_id: req.id, agent: 'executor', action: 'execute', created_by: session.user.id,
      instructions: t('aaas.exec.aiLogInstr', { count: targets.length }),
    }).select('id').single()
    const logId = log.data?.id
    let passed = 0, failed = 0, blocked = 0, tokens = 0
    try {
      for (const [i, row] of targets.entries()) {
        if (stopRef.current) break
        setProgress(t('aaas.exec.running', { n: i + 1, total: targets.length, name: row.tests?.name ?? '' }))
        say(`▶ ${row.tests?.name}`)
        const open = await openSession(req.system_url, true)
        if (!open.ok) throw new Error(open.error ?? 'extensão')
        // Execução do teste (reutiliza a que estiver aberta)
        const { data: openRun } = await supabase.from('test_runs').select('id').eq('cycle_test_id', row.id).is('finished_at', null).limit(1)
        let runId = openRun?.[0]?.id as string | undefined
        if (!runId) {
          const s = await supabase.rpc('start_run', { p_cycle_test: row.id })
          if (s.error) throw new Error(`${row.tests?.name}: ${s.error.message}`)
          runId = s.data as string
        } else await supabase.rpc('sync_run_steps', { p_run: runId })
        const { data: test } = await supabase.from('tests').select('name, description').eq('id', row.test_id).single()
        const { data: steps } = await supabase.from('run_steps').select('id, position, action, expected_result, automation, status').eq('run_id', runId).order('position')
        let broken = false
        let testOk = true
        for (const s of steps ?? []) {
          if (stopRef.current) break
          if (broken) {
            await supabase.from('run_steps').update({ status: 'blocked', actual_result: t('aaas.exec.notReached'), executed_at: new Date().toISOString() }).eq('id', s.id)
            continue
          }
          say(`  ${s.position}. ${s.action}`)
          let snap: PageSnapshot = await pageSnapshot()
          const before = snap.screenshot
          let status: 'passed' | 'failed' | 'blocked' = 'blocked'
          let actual = ''
          if (s.automation) {
            const res = await pageAct(s.automation as Automation)
            status = res.ok ? 'passed' : 'failed'
            actual = res.ok ? t('run.autoOk') : (res.error ?? t('run.autoFail'))
          } else {
            const history: { actions: { kind: string; target: string; value: string }[]; results: { ok: boolean; error?: string }[] }[] = []
            for (let round = 0; round < 6; round++) {
              const d = await askExecutor({
                request_id: req.id, lang, total_steps: steps?.length ?? 0,
                test: { name: test?.name ?? row.tests?.name, description: test?.description ?? '' },
                step: { position: s.position, action: s.action, expected_result: s.expected_result }, history, snapshot: snap,
              })
              tokens += ((d as unknown as { usage?: { input: number; output: number } }).usage?.input ?? 0) + ((d as unknown as { usage?: { input: number; output: number } }).usage?.output ?? 0)
              if (d.note) say(`     · ${d.note}`)
              if (d.done || !d.actions.length) {
                status = d.status === 'passed' || d.status === 'failed' ? d.status : 'blocked'
                actual = d.actual_result || d.note
                break
              }
              const acts: { kind: string; target: string; value: string }[] = []
              const results: { ok: boolean; error?: string }[] = []
              for (const a of d.actions) {
                const el = snap.elements.find((e) => e.ref === a.ref)
                const target = el ? (el.label || el.text || el.placeholder || el.selector) : a.value
                if (a.kind !== 'goto' && a.kind !== 'wait' && !el) {
                  acts.push({ kind: a.kind, target: `ref ${a.ref}`, value: a.value })
                  results.push({ ok: false, error: 'ref inexistente' })
                  break
                }
                const step = a.kind === 'goto' ? { kind: 'goto' as const, value: a.value }
                  : a.kind === 'wait' ? { kind: 'wait' as const, value: a.value }
                  : a.kind === 'uncheck' || a.kind === 'check' ? { kind: 'check' as const, selector: el!.selector, checked: a.kind === 'check' }
                  : { kind: a.kind, selector: el!.selector, value: a.value }
                const r = await pageAct(step)
                acts.push({ kind: a.kind, target, value: a.kind === 'fill' && el?.type === 'password' ? '••••' : a.value })
                results.push(r)
                say(`     ${r.ok ? '✓' : '✗'} ${a.kind} ${target}${a.value && a.kind !== 'click' ? ` = ${a.kind === 'fill' && el?.type === 'password' ? '••••' : a.value}` : ''}`)
                if (!r.ok) break
              }
              history.push({ actions: acts, results })
              snap = await pageSnapshot()
              if (round === 5) actual = t('aaas.exec.tooManyRounds')
            }
          }
          const after = (await pageSnapshot().catch(() => null))?.screenshot ?? snap.screenshot
          for (const [tag, img] of [['antes', before], ['depois', after]] as const) {
            if (img) await uploadEvidence(org.id, runId, s.id, dataUrlToFile(img, `step${s.position}-${tag}.jpg`))
          }
          await supabase.from('run_steps').update({ status, actual_result: actual.slice(0, 4000) || null, executed_at: new Date().toISOString() }).eq('id', s.id)
          say(`     → ${t(`stepStatus.${status}`)}: ${actual}`)
          if (status !== 'passed') { testOk = false; broken = true }
        }
        if (stopRef.current) break
        const f = await supabase.rpc('finish_run', { p_run: runId })
        if (f.error) say(`  ! ${f.error.message}`)
        if (testOk) passed++
        else if (broken) {
          const { data: st } = await supabase.from('run_steps').select('status').eq('run_id', runId)
          if ((st ?? []).some((x) => x.status === 'failed')) failed++
          else blocked++
        }
      }
      const summary = t('aaas.exec.aiSummary', { total: targets.length, passed, failed, blocked, tokens: tokens.toLocaleString() })
      setResult(stopRef.current ? `${t('aaas.exec.stopped')} ${summary}` : summary)
      if (logId) await supabase.from('aaas_agent_runs').update({ status: 'done', summary, input_tokens: tokens, finished_at: new Date().toISOString() }).eq('id', logId)
      void supabase.functions.invoke('notify').catch(() => undefined)
    } catch (e) {
      const msg = String((e as Error).message ?? e)
      setError(msg)
      if (logId) await supabase.from('aaas_agent_runs').update({ status: 'error', error: msg.slice(0, 2000), finished_at: new Date().toISOString() }).eq('id', logId)
    } finally {
      await closeSession()
      setProgress(null)
      await onChange()
      await load()
    }
  }

  return (
    <div className="execution">
      <AppTarget req={req} manager={manager} recorder={recorder} onChange={onChange} />
      <p className="muted small">{t('aaas.exec.hint')}</p>
      {error && <p className="error">{error}</p>}
      {progress && <p className="info agent-running"><span className="rec-dot" /> {progress}</p>}
      {result && <p className="info">{result}</p>}

      {!req.cycle_id ? (
        <div className="placeholder">
          <p>{projectTests.length ? t('aaas.exec.noCycle', { count: projectTests.length }) : t('aaas.exec.noTests')}</p>
          {manager && projectTests.length > 0 && <button type="button" className="btn primary" disabled={!!progress} onClick={prepare}>{t('aaas.exec.prepare')}</button>}
        </div>
      ) : (
        <>
          <div className="section-head">
            <span className="small">
              <Link to={`/projects/${req.project_id}/cycles/${req.cycle_id}`}>{t('aaas.exec.openCycle')}</Link>
              {' · '}{t('aaas.exec.counts', { total: rows.length, auto: automated.length })}
            </span>
            <span className="row-actions">
              {manager && missing.length > 0 && <button type="button" className="btn ghost small" disabled={!!progress} onClick={prepare}>{t('aaas.exec.addMissing', { count: missing.length })}</button>}
              {manager && pendingAi.length > 0 && (
                <button type="button" className="btn primary small" disabled={!!progress || !aiReady} title={aiReady ? '' : t('aaas.exec.aiNeeds')}
                  onClick={() => void executeAi(pendingAi)}>🤖 {t('aaas.exec.runAi', { count: pendingAi.length })}</button>
              )}
              {progress && <button type="button" className="btn ghost small" onClick={() => { stopRef.current = true }}>{t('aaas.exec.stop')}</button>}
              {manager && automated.length > 0 && (recorder ? (
                <button type="button" className="btn ghost small" disabled={!!progress} onClick={execute}>▶ {t('aaas.exec.run', { count: automated.length })}</button>
              ) : <Link className="small" to="/admin">{t('recorder.notInstalled')} · {t('recorder.install')}</Link>)}
            </span>
          </div>
          {rows.length === 0 ? <div className="placeholder">{t('aaas.exec.empty')}</div> : (
            <table className="table">
              <thead><tr><th>{t('library.test')}</th><th>{t('aaas.exec.type')}</th><th>{t('plan.tester')}</th><th>{t('plan.status')}</th><th></th></tr></thead>
              <tbody>
                {rows.map((r) => (
                  <tr key={r.id}>
                    <td><Link to={`/run/${r.id}`}>{r.tests?.name}</Link></td>
                    <td className="small">
                      {r.scripted > 0 && r.manual === 0 && <span className="badge">⚙ {t('aaas.exec.automated')}</span>}
                      {r.scripted > 0 && r.manual > 0 && <span className="badge">⚙ {t('aaas.exec.mixed', { auto: r.scripted, manual: r.manual })}</span>}
                      {r.scripted === 0 && <span className="muted">{t('aaas.exec.manual')}</span>}
                    </td>
                    <td className="small">{memberLabel(byId(r.assigned_to))}</td>
                    <td><StatusBadge status={r.status} /></td>
                    <td>{manager && <button type="button" className="link small" disabled={!!progress || !aiReady} onClick={() => void executeAi([r])}>🤖 {t('aaas.exec.runOne')}</button>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
          {live.length > 0 && <pre className="exec-log">{live.join('\n')}</pre>}
        </>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Documentador

const REC_TONE: Record<Recommendation, Tone> = { go: 'ok', go_with_risks: 'warn', no_go: 'bad', not_enough_data: 'muted' }

export function ReportTab({ req, manager, busy, reloadKey, onDocument }: {
  req: AaasRequest
  manager: boolean
  busy: boolean
  reloadKey: string
  onDocument: () => void
}) {
  const { t } = useTranslation()
  const { byId } = useMembers()
  const report = useReport()
  const [reports, setReports] = useState<AaasReport[] | null>(null)
  const [sel, setSel] = useState(0)
  const [withEvidence, setWithEvidence] = useState(false)

  useEffect(() => {
    void supabase.from('aaas_reports').select('*').eq('request_id', req.id).order('created_at', { ascending: false })
      .then(({ data }) => { setReports((data ?? []) as AaasReport[]); setSel(0) })
  }, [req.id, reloadKey])

  if (!reports) return <p className="muted">{t('common.loading')}</p>
  const r = reports[sel]
  const c = r?.content

  const make = (format: 'docx' | 'pdf') => report.run(async (ctx) => {
    if (!req.project_id) throw new Error(t('aaas.noProject'))
    const doc = await buildScopeReport(ctx, { projectId: req.project_id, cycleId: req.cycle_id ?? undefined }, withEvidence)
    doc.title = req.title
    doc.docTitle = t('aaas.report.docTitle')
    doc.subtitle = [req.client, t('aaas.requestNo', { n: req.number })].filter(Boolean).join(' · ')
    doc.fileName = `relatorio-aaas-${req.number}-${slug(req.title)}-${new Date().toISOString().slice(0, 10)}`
    if (req.client) doc.meta.splice(1, 0, [t('aaas.client'), req.client])
    if (c) {
      doc.narrative = [
        { title: t('aaas.report.executiveSummary'), text: c.executive_summary },
        { title: `${t('aaas.report.recommendation')}: ${t(`aaas.report.rec.${c.recommendation}`)}`, text: c.recommendation_text, tone: REC_TONE[c.recommendation] },
        ...c.sections.map((s) => ({ title: s.title, text: s.body })),
        ...(c.risks.length ? [{ title: t('aaas.report.risks'), text: c.risks.map((x) => `- ${x}`).join('\n') }] : []),
        ...(c.next_steps.length ? [{ title: t('aaas.report.nextSteps'), text: c.next_steps.map((x) => `- ${x}`).join('\n') }] : []),
      ]
    }
    return doc
  }, format)

  return (
    <div className="aaas-report">
      <div className="section-head">
        <p className="muted small">{t('aaas.report.hint')}</p>
        <span className="row-actions">
          {manager && <button type="button" className="btn primary small" disabled={busy} onClick={onDocument}>{reports.length ? t('aaas.report.rewrite') : t('aaas.report.write')}</button>}
        </span>
      </div>
      {reports.length > 1 && (
        <select value={sel} onChange={(e) => setSel(Number(e.target.value))} aria-label={t('aaas.report.version')}>
          {reports.map((x, i) => <option key={x.id} value={i}>{t('aaas.report.versionN', { n: reports.length - i })} · {new Date(x.created_at).toLocaleString()}</option>)}
        </select>
      )}
      {!c ? (
        <div className="placeholder">{busy ? t('aaas.report.writing') : t('aaas.report.none')}</div>
      ) : (
        <article className="panel report-body">
          <div className="kb-head">
            <span className={`badge rec-${c.recommendation}`}>{t('aaas.report.recommendation')}: {t(`aaas.report.rec.${c.recommendation}`)}</span>
            <span className="spacer" />
            <span className="muted small">{new Date(r.created_at).toLocaleString()} · {memberLabel(byId(r.created_by))}</span>
          </div>
          <h3>{t('aaas.report.executiveSummary')}</h3>
          <p className="pre">{c.executive_summary}</p>
          <p className="pre"><strong>{c.recommendation_text}</strong></p>
          {c.sections.map((s, i) => <section key={i}><h3>{s.title}</h3><p className="pre">{s.body}</p></section>)}
          {c.risks.length > 0 && <><h3>{t('aaas.report.risks')}</h3><ul>{c.risks.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
          {c.next_steps.length > 0 && <><h3>{t('aaas.report.nextSteps')}</h3><ul>{c.next_steps.map((x, i) => <li key={i}>{x}</li>)}</ul></>}
        </article>
      )}
      <div className="finish-bar">
        <label className="check-row small"><input type="checkbox" checked={withEvidence} onChange={(e) => setWithEvidence(e.target.checked)} />{t('aaas.report.withEvidence')}</label>
        <DocButtons busy={!!report.progress} onWord={() => void make('docx')} onPdf={() => void make('pdf')} />
      </div>
      {(report.progress || report.error) && <p className={report.error ? 'error small' : 'muted small'}>{report.error ?? report.progress}</p>}
    </div>
  )
}
