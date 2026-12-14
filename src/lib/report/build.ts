import type { TFunction } from 'i18next'
import { supabase } from '../supabase'
import {
  memberLabel, type CycleTest, type Defect, type DefectStatus, type Evidence, type Member, type RunStatus, type RunStep,
  type StepStatus, type TestCycle, type TestProject, type TestRun, type TestScenario,
} from '../types'
import { loadImg, slug, type Cell, type Img, type ReportDoc, type TestSection, type Tone } from './model'

export const APP_VERSION = '1.1.1'

export interface ReportCtx {
  t: TFunction
  lang: string
  org: { id: string; name: string; logo_url: string | null }
  members: Member[]
  me: string
  projects: TestProject[]
  cycles: TestCycle[]
  scenarios: TestScenario[]
  onProgress?: (msg: string) => void
}

const RUN_TONE: Record<RunStatus | StepStatus, Tone> = { passed: 'ok', failed: 'bad', blocked: 'warn', in_progress: 'info', not_run: 'muted' }
const DEF_TONE: Record<DefectStatus, Tone> = { open: 'bad', in_progress: 'info', fixed: 'info', retest: 'warn', closed: 'ok', rejected: 'muted' }

const fmt = (ctx: ReportCtx, d: string | null | undefined) => (d ? new Date(d).toLocaleString(ctx.lang.startsWith('pt') ? 'pt-PT' : 'en-GB') : '—')
const who = (ctx: ReportCtx, id: string | null | undefined) => (id ? memberLabel(ctx.members.find((m) => m.user_id === id)) : '—')
const runCell = (ctx: ReportCtx, s: RunStatus | StepStatus): Cell => ({ text: ctx.t(`status.${s}`), tone: RUN_TONE[s] })

function where(ctx: ReportCtx, ct: { project_id: string; cycle_id: string | null; scenario_id: string | null }) {
  return [
    ctx.projects.find((p) => p.id === ct.project_id)?.name,
    ctx.cycles.find((c) => c.id === ct.cycle_id)?.name,
    ctx.scenarios.find((s) => s.id === ct.scenario_id)?.name,
  ].filter(Boolean).join(' / ')
}

async function logo(ctx: ReportCtx) {
  return ctx.org.logo_url ? loadImg(ctx.org.logo_url, 600, true) : null
}

function base(ctx: ReportCtx, l: Img | null, docTitle: string, title: string, subtitle: string, fileName: string): ReportDoc {
  return {
    fileName, docTitle, title, subtitle, orgName: ctx.org.name, logo: l,
    footer: ctx.t('report.footer', { version: APP_VERSION, date: fmt(ctx, new Date().toISOString()) }),
    meta: [], kpis: [], tables: [], sections: [], sectionsTitle: ctx.t('report.evidenceTitle'), signOff: null,
  }
}

/** Secção de evidências de uma execução: cada step com resultado e imagens */
async function runSection(ctx: ReportCtx, ct: CycleTest, run: TestRun): Promise<{ section: TestSection; steps: RunStep[]; defects: Defect[] }> {
  const t = ctx.t
  const [{ data: s }, { data: d }] = await Promise.all([
    supabase.from('run_steps').select('*').eq('run_id', run.id).order('position'),
    supabase.from('defects').select('*').eq('run_id', run.id).order('number'),
  ])
  const steps = (s ?? []) as RunStep[]
  const defects = (d ?? []) as Defect[]
  const ids = steps.map((x) => x.id)
  const { data: e } = ids.length ? await supabase.from('evidence').select('*').in('run_step_id', ids).order('created_at') : { data: [] }
  const ev = (e ?? []) as Evidence[]
  // Steps sem capturas próprias usam a captura da gravação (documentação do teste)
  const noPic = steps.filter((st) => st.step_id && !ev.some((x) => x.run_step_id === st.id && x.kind === 'screenshot'))
  const { data: rec } = noPic.length
    ? await supabase.from('test_steps').select('id, screenshot_path').in('id', noPic.map((x) => x.step_id!)).not('screenshot_path', 'is', null)
    : { data: [] }
  const recPath: Record<string, string> = {}
  for (const st of noPic) {
    const p = (rec ?? []).find((x) => x.id === st.step_id)?.screenshot_path
    if (p) recPath[st.id] = p
  }
  const pics = [
    ...ev.filter((x) => x.kind === 'screenshot').map((x) => ({ key: x.id, path: x.storage_path })),
    ...Object.entries(recPath).map(([id, path]) => ({ key: `rec:${id}`, path })),
  ]
  const urls: Record<string, string> = {}
  if (pics.length) {
    const { data: signed } = await supabase.storage.from('evidence').createSignedUrls(pics.map((x) => x.path), 600)
    signed?.forEach((x, i) => { if (x.signedUrl) urls[pics[i].key] = x.signedUrl })
  }
  const imgs: Record<string, Img | null> = {}
  let n = 0
  for (const p of pics) {
    ctx.onProgress?.(t('report.loadingImages', { n: ++n, total: pics.length }))
    imgs[p.key] = urls[p.key] ? await loadImg(urls[p.key]) : null
  }
  const section: TestSection = {
    title: ct.tests?.name ?? '',
    status: runCell(ctx, run.status),
    meta: [
      [t('report.where'), where(ctx, ct)],
      [t('plan.tester'), who(ctx, ct.assigned_to)],
      [t('run.executedBy'), who(ctx, run.executed_by)],
      [t('report.started'), fmt(ctx, run.started_at)],
      [t('report.finished'), fmt(ctx, run.finished_at)],
      ...(ct.tests?.app_url ? [[t('library.appUrl'), ct.tests.app_url] as [string, string]] : []),
    ],
    stepHead: { action: t('library.action'), expected: t('library.expected'), actual: t('run.actual'), status: t('plan.status'), evidence: t('report.evidence') },
    steps: steps.map((st) => {
      const mine = ev.filter((x) => x.run_step_id === st.id)
      const files = mine.filter((x) => x.kind !== 'screenshot').map((x) => x.file_name).filter(Boolean)
      const df = defects.filter((x) => x.run_step_id === st.id).map((x) => `#${x.number} ${x.title}`)
      return {
        position: st.position,
        action: st.action,
        expected: st.expected_result ?? '',
        actual: st.actual_result ?? '',
        status: runCell(ctx, st.status),
        meta: [
          st.assigned_to ? `${t('plan.tester')}: ${who(ctx, st.assigned_to)}` : '',
          st.executed_at ? `${t('report.executedAt')}: ${fmt(ctx, st.executed_at)}` : '',
          files.length ? `${t('report.attachments')}: ${files.join(', ')}` : '',
          df.length ? `${t('nav.defects')}: ${df.join('; ')}` : '',
        ].filter(Boolean).join('  ·  '),
        images: imgs[`rec:${st.id}`]
          ? [{ caption: t('run.recording'), img: imgs[`rec:${st.id}`]! }]
          : mine.filter((x) => imgs[x.id]).map((x) => ({ caption: x.file_name ?? '', img: imgs[x.id]! })),
      }
    }),
  }
  return { section, steps, defects }
}

const defectsTable = (ctx: ReportCtx, defects: Defect[]) => ({
  title: ctx.t('nav.defects'),
  head: ['#', ctx.t('defects.title'), ctx.t('defects.severity'), ctx.t('plan.status'), ctx.t('defects.assignee')],
  widths: [1, 7, 2, 2, 3],
  rows: defects.map((d) => [
    { text: `#${d.number}` }, { text: d.title }, { text: ctx.t(`severity.${d.severity}`) },
    { text: ctx.t(`defectStatus.${d.status}`), tone: DEF_TONE[d.status] }, { text: who(ctx, d.assigned_to) },
  ] as Cell[]),
})

/** Documento de evidência de uma execução de teste */
export async function buildRunEvidence(ctx: ReportCtx, ct: CycleTest, run: TestRun): Promise<ReportDoc> {
  const t = ctx.t
  const [l, r] = await Promise.all([logo(ctx), runSection(ctx, ct, run)])
  const name = ct.tests?.name ?? ''
  const doc = base(ctx, l, t('report.runDocTitle'), t('report.runDocTitle'), name, `evidencia-${slug(name)}-${run.started_at.slice(0, 10)}`)
  const total = r.steps.length
  const count = (s: StepStatus) => r.steps.filter((x) => x.status === s).length
  doc.meta = [
    [t('report.company'), ctx.org.name],
    [t('report.where'), where(ctx, ct)],
    [t('report.result'), t(`status.${run.status}`)],
    [t('report.generatedBy'), who(ctx, ctx.me)],
    [t('report.generatedAt'), fmt(ctx, new Date().toISOString())],
  ]
  doc.kpis = [
    { label: t('report.steps'), value: String(total) },
    { label: t('status.passed'), value: String(count('passed')) },
    { label: t('status.failed'), value: String(count('failed')) },
    { label: t('status.blocked'), value: String(count('blocked')) },
    { label: t('nav.defects'), value: String(r.defects.length) },
  ]
  if (r.defects.length) doc.tables.push(defectsTable(ctx, r.defects))
  doc.sections = [r.section]
  doc.signOff = { title: t('report.signOff'), labels: [t('report.signTester'), t('report.signManager'), t('report.signBusiness')] }
  return doc
}

/** Relatório de um projeto, ciclo ou cenário, com evidências opcionais de cada teste */
export async function buildScopeReport(ctx: ReportCtx, scope: { projectId: string; cycleId?: string; scenarioId?: string }, includeEvidence: boolean): Promise<ReportDoc> {
  const t = ctx.t
  let q = supabase.from('cycle_tests').select('*, tests(name, app_type, app_url)').eq('project_id', scope.projectId)
  if (scope.cycleId) q = q.eq('cycle_id', scope.cycleId)
  if (scope.scenarioId) q = q.eq('scenario_id', scope.scenarioId)
  const { data: c } = await q.order('position')
  const cts = (c ?? []) as CycleTest[]
  const ids = cts.map((x) => x.id)
  const runIds = cts.map((x) => x.last_run_id).filter(Boolean) as string[]
  const [{ data: d }, { data: rs }, { data: runs }] = await Promise.all([
    ids.length ? supabase.from('defects').select('*').in('cycle_test_id', ids).order('number') : Promise.resolve({ data: [] }),
    runIds.length ? supabase.from('run_steps').select('run_id, status').in('run_id', runIds) : Promise.resolve({ data: [] }),
    runIds.length ? supabase.from('test_runs').select('*').in('id', runIds) : Promise.resolve({ data: [] }),
  ])
  const defects = (d ?? []) as Defect[]
  const runSteps = (rs ?? []) as { run_id: string; status: StepStatus }[]
  const runList = (runs ?? []) as TestRun[]
  const project = ctx.projects.find((p) => p.id === scope.projectId)
  const cycle = ctx.cycles.find((x) => x.id === scope.cycleId)
  const scenario = ctx.scenarios.find((x) => x.id === scope.scenarioId)
  const scopeName = [project?.name, cycle?.name, scenario?.name].filter(Boolean).join(' / ')
  const l = await logo(ctx)
  const doc = base(ctx, l, t('report.scopeDocTitle'), t('report.scopeDocTitle'), scopeName, `relatorio-${slug(scopeName)}-${new Date().toISOString().slice(0, 10)}`)
  const exec = cts.filter((x) => ['passed', 'failed', 'blocked'].includes(x.status)).length
  const passed = cts.filter((x) => x.status === 'passed').length
  const open = defects.filter((x) => !['closed', 'rejected'].includes(x.status)).length
  doc.meta = [
    [t('report.company'), ctx.org.name],
    [t('entity.project'), project?.name ?? '—'],
    ...(cycle ? [[t('entity.cycle'), `${cycle.name}${cycle.start_date ? ` (${cycle.start_date} → ${cycle.end_date ?? '…'})` : ''}`] as [string, string]] : []),
    ...(scenario ? [[t('entity.scenario'), scenario.name] as [string, string]] : []),
    [t('report.generatedBy'), who(ctx, ctx.me)],
    [t('report.generatedAt'), fmt(ctx, new Date().toISOString())],
  ]
  doc.kpis = [
    { label: t('dashboard.testsPlanned'), value: String(cts.length) },
    { label: t('dashboard.testsExecuted'), value: `${exec} (${cts.length ? Math.round((exec / cts.length) * 100) : 0}%)` },
    { label: t('report.passRate'), value: `${exec ? Math.round((passed / exec) * 100) : 0}%` },
    { label: t('dashboard.stepsExecuted'), value: `${runSteps.filter((x) => x.status !== 'not_run').length}/${runSteps.length}` },
    { label: t('dashboard.defectsOpen'), value: String(open) },
  ]
  doc.tables.push({
    title: t('report.testsTable'),
    head: ['#', t('library.test'), t('report.where'), t('plan.tester'), t('plan.status'), t('report.lastRun')],
    widths: [1, 6, 5, 3, 2, 3],
    rows: cts.map((x, i) => {
      const r = runList.find((y) => y.id === x.last_run_id)
      return [
        { text: String(i + 1) }, { text: x.tests?.name ?? '' }, { text: where(ctx, x) }, { text: who(ctx, x.assigned_to) },
        runCell(ctx, x.status), { text: r ? fmt(ctx, r.finished_at ?? r.started_at) : '—' },
      ] as Cell[]
    }),
  })
  // Por testador
  const byTester = new Map<string, CycleTest[]>()
  for (const x of cts) byTester.set(x.assigned_to ?? '', [...(byTester.get(x.assigned_to ?? '') ?? []), x])
  doc.tables.push({
    title: t('dashboard.byTester'),
    head: [t('plan.tester'), t('dashboard.planned'), t('dashboard.passed'), t('dashboard.withDefect'), t('status.blocked'), t('dashboard.remaining')],
    widths: [5, 2, 2, 2, 2, 2],
    rows: [...byTester.entries()].map(([u, list]) => [
      { text: u ? who(ctx, u) : t('plan.unassigned') }, { text: String(list.length) },
      { text: String(list.filter((x) => x.status === 'passed').length), tone: 'ok' },
      { text: String(list.filter((x) => x.status === 'failed').length), tone: list.some((x) => x.status === 'failed') ? 'bad' : undefined },
      { text: String(list.filter((x) => x.status === 'blocked').length) },
      { text: String(list.filter((x) => x.status === 'not_run' || x.status === 'in_progress').length) },
    ] as Cell[]),
  })
  if (defects.length) doc.tables.push(defectsTable(ctx, defects))
  if (includeEvidence) {
    for (const x of cts) {
      const r = runList.find((y) => y.id === x.last_run_id)
      if (!r) continue
      ctx.onProgress?.(t('report.loadingTest', { name: x.tests?.name ?? '' }))
      doc.sections.push((await runSection(ctx, x, r)).section)
    }
  }
  doc.signOff = { title: t('report.signOff'), labels: [t('report.signManager'), t('report.signBusiness'), t('report.signQuality')] }
  return doc
}

export async function exportDoc(doc: ReportDoc, format: 'docx' | 'pdf') {
  const { download } = await import('./model')
  if (format === 'pdf') {
    const { renderPdf } = await import('./pdf')
    download(renderPdf(doc), `${doc.fileName}.pdf`)
  } else {
    const { renderDocx } = await import('./docx')
    download(await renderDocx(doc), `${doc.fileName}.docx`)
  }
}
