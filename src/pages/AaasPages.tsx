import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Modal } from '../components/Modal'
import { useAuth } from '../context/AuthContext'
import { useMembers } from '../context/MembersContext'
import { useOrg } from '../context/OrgContext'
import { useTree } from '../context/TreeContext'
import {
  AAAS_KINDS, AAAS_STATUSES, AAAS_TEST_TYPES, AAAS_TOPICS, agentCanRead, callAgent, canAnswer, datasetCsv, downloadText, isStale, openAttachment,
  uploadAttachment, type AaasAction, type AaasAttachment, type AaasKnowledge, type AaasProposal, type AaasQuestion,
  type AaasRequest, type AaasRun, type AaasStatus, type DatasetPayload, type TestCasePayload,
} from '../lib/aaas'
import { supabase } from '../lib/supabase'
import { canEditStructure, canExecute, memberLabel } from '../lib/types'
import { ExecutionTab, ReportTab } from './AaasExecution'

function AaasStatusBadge({ status }: { status: AaasStatus }) {
  const { t } = useTranslation()
  return <span className={`status aaas-${status}`}>{t(`aaas.status.${status}`)}</span>
}

// ---------------------------------------------------------------- Lista de pedidos

export function AaasListPage() {
  const { t } = useTranslation()
  const { org, role } = useOrg()
  const { byId } = useMembers()
  const { projects } = useTree()
  const [rows, setRows] = useState<AaasRequest[] | null>(null)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    if (!org) return
    const { data } = await supabase.from('aaas_requests').select('*').eq('org_id', org.id).order('created_at', { ascending: false })
    setRows((data ?? []) as AaasRequest[])
  }, [org])
  useEffect(() => { void load() }, [load])

  return (
    <div className="page">
      <div className="title-row">
        <h1>{t('aaas.title')}</h1>
        {canEditStructure(role) && (
          <button type="button" className="btn primary small title-actions" onClick={() => setCreating(true)}>＋ {t('aaas.newRequest')}</button>
        )}
      </div>
      <p className="muted lead">{t('aaas.intro')}</p>
      <ol className="aaas-flow">
        <li><strong>{t('aaas.flow.request')}</strong><span>{t('aaas.flow.requestText')}</span></li>
        <li><strong>{t('aaas.flow.questions')}</strong><span>{t('aaas.flow.questionsText')}</span></li>
        <li><strong>{t('aaas.flow.knowledge')}</strong><span>{t('aaas.flow.knowledgeText')}</span></li>
        <li><strong>{t('aaas.flow.proposals')}</strong><span>{t('aaas.flow.proposalsText')}</span></li>
        <li><strong>{t('aaas.flow.execution')}</strong><span>{t('aaas.flow.executionText')}</span></li>
      </ol>
      {!rows ? <p className="muted">{t('common.loading')}</p> : rows.length === 0 ? (
        <div className="placeholder">{t('aaas.empty')}</div>
      ) : (
        <table className="table">
          <thead><tr><th>#</th><th>{t('aaas.request')}</th><th>{t('aaas.client')}</th><th>{t('aaas.statusLabel')}</th><th>{t('entity.project')}</th><th>{t('aaas.tester')}</th><th>{t('aaas.dueDate')}</th></tr></thead>
          <tbody>
            {rows.map((r) => (
              <tr key={r.id}>
                <td className="muted">{r.number}</td>
                <td><Link to={`/aaas/${r.id}`}><strong>{r.title}</strong></Link>{r.system_name && <div className="muted small">{r.system_name}</div>}</td>
                <td className="small">{r.client ?? '—'}</td>
                <td><AaasStatusBadge status={r.status} /></td>
                <td>{r.project_id ? <Link to={`/projects/${r.project_id}`}>{projects.find((p) => p.id === r.project_id)?.name ?? '—'}</Link> : '—'}</td>
                <td>{memberLabel(byId(r.assigned_to))}</td>
                <td className="muted small">{r.due_date ?? '—'}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {creating && <NewRequestModal clients={clientsOf(rows ?? [])} onClose={() => setCreating(false)} />}
    </div>
  )
}

const clientsOf = (rows: Pick<AaasRequest, 'client'>[]) =>
  [...new Set(rows.map((r) => r.client?.trim()).filter(Boolean) as string[])].sort((a, b) => a.localeCompare(b))

/** Escolha de quem responde às perguntas: membros da equipa e/ou utilizadores do cliente com acesso à plataforma */
function ResponderPicker({ value, onChange, exclude }: { value: string[]; onChange: (v: string[]) => void; exclude?: string | null }) {
  const { t } = useTranslation()
  const { members } = useMembers()
  const list = members.filter((m) => m.user_id !== exclude)
  if (!list.length) return null
  return (
    <fieldset className="check-grid">
      <legend>{t('aaas.responders')} <span className="muted">({t('common.optional')})</span></legend>
      {list.map((m) => (
        <label key={m.user_id} className="check-row">
          <input type="checkbox" checked={value.includes(m.user_id)}
            onChange={() => onChange(value.includes(m.user_id) ? value.filter((x) => x !== m.user_id) : [...value, m.user_id])} />
          {memberLabel(m)} <span className="muted small">· {t(`roles.${m.role}`)}</span>
        </label>
      ))}
      <span className="muted small span-all">{t('aaas.respondersHint')}</span>
    </fieldset>
  )
}

function NewRequestModal({ onClose, clients }: { onClose: () => void; clients: string[] }) {
  const { t, i18n } = useTranslation()
  const { org } = useOrg()
  const { members } = useMembers()
  const { session } = useAuth()
  const { reload } = useTree()
  const navigate = useNavigate()
  const [v, setV] = useState({ title: '', request: '', objective: '', system_name: '', system_url: '', due_date: '', assigned_to: '', client: '' })
  const [responders, setResponders] = useState<string[]>([])
  const [types, setTypes] = useState<string[]>(['functional'])
  const [files, setFiles] = useState<File[]>([])
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState<string | null>(null)
  const testers = members.filter((m) => m.role !== 'viewer')

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!org) return
    setError(null)
    setBusy(t('aaas.creatingProject'))
    const title = v.title.trim()
    const proj = await supabase.from('test_projects').insert({
      org_id: org.id, name: title, description: v.request.trim().slice(0, 2000) || null, app_url: v.system_url.trim() || null,
    }).select('id').single()
    if (proj.error) { setBusy(null); return setError(proj.error.message) }
    const req = await supabase.from('aaas_requests').insert({
      org_id: org.id, project_id: proj.data.id, title, request: v.request.trim(), objective: v.objective.trim() || null,
      system_name: v.system_name.trim() || null, system_url: v.system_url.trim() || null, test_types: types,
      due_date: v.due_date || null, assigned_to: v.assigned_to || session?.user.id || null,
      client: v.client.trim() || null, responders: responders.filter((x) => x !== (v.assigned_to || session?.user.id)),
    }).select('id').single()
    if (req.error) { setBusy(null); return setError(req.error.message) }
    for (const f of files) {
      setBusy(t('aaas.uploading', { name: f.name }))
      const err = await uploadAttachment(org.id, req.data.id, f)
      if (err) setError(`${f.name}: ${err}`)
    }
    setBusy(t('aaas.askingAnalyst'))
    const agentErr = await callAgent(req.data.id, 'questions', i18n.resolvedLanguage ?? 'pt')
    void reload()
    navigate(`/aaas/${req.data.id}`, { state: agentErr ? { agentError: agentErr } : undefined })
  }

  const toggle = (x: string) => setTypes((s) => (s.includes(x) ? s.filter((y) => y !== x) : [...s, x]))

  return (
    <Modal title={t('aaas.newRequest')} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>{t('aaas.client')} <span className="muted">({t('common.optional')})</span>
          <input list="aaas-clients" value={v.client} onChange={(e) => setV({ ...v, client: e.target.value })} placeholder="WA FENIX" />
          <datalist id="aaas-clients">{clients.map((c) => <option key={c} value={c} />)}</datalist>
          <span className="muted small">{t('aaas.clientHint')}</span>
        </label>
        <label>{t('aaas.requestTitle')}<input autoFocus required maxLength={200} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} placeholder={t('aaas.requestTitleHint')} /></label>
        <label>{t('aaas.requestText')}
          <textarea required rows={5} value={v.request} onChange={(e) => setV({ ...v, request: e.target.value })} placeholder={t('aaas.requestTextHint')} />
        </label>
        <label>{t('aaas.objective')} <span className="muted">({t('common.optional')})</span>
          <textarea rows={2} value={v.objective} onChange={(e) => setV({ ...v, objective: e.target.value })} /></label>
        <div className="row">
          <label>{t('aaas.systemName')} <span className="muted">({t('common.optional')})</span>
            <input value={v.system_name} onChange={(e) => setV({ ...v, system_name: e.target.value })} placeholder="NEXUS CRM" /></label>
          <label>{t('aaas.systemUrl')} <span className="muted">({t('common.optional')})</span>
            <input type="url" placeholder="https://" value={v.system_url} onChange={(e) => setV({ ...v, system_url: e.target.value })} /></label>
        </div>
        <fieldset className="check-grid">
          <legend>{t('aaas.testTypes')}</legend>
          {AAAS_TEST_TYPES.map((x) => (
            <label key={x} className="check-row"><input type="checkbox" checked={types.includes(x)} onChange={() => toggle(x)} />{t(`aaas.types.${x}`)}</label>
          ))}
        </fieldset>
        <div className="row">
          <label>{t('aaas.tester')}
            <select value={v.assigned_to} onChange={(e) => setV({ ...v, assigned_to: e.target.value })}>
              <option value="">{t('aaas.me')}</option>
              {testers.map((m) => <option key={m.user_id} value={m.user_id}>{memberLabel(m)} · {t(`roles.${m.role}`)}</option>)}
            </select>
          </label>
          <label>{t('aaas.dueDate')} <span className="muted">({t('common.optional')})</span>
            <input type="date" value={v.due_date} onChange={(e) => setV({ ...v, due_date: e.target.value })} /></label>
        </div>
        <ResponderPicker value={responders} onChange={setResponders} exclude={v.assigned_to || session?.user.id} />
        <label>{t('aaas.attachments')} <span className="muted">({t('common.optional')})</span>
          <input type="file" multiple onChange={(e) => setFiles(Array.from(e.target.files ?? []))} />
          <span className="muted small">{t('aaas.attachHint')}</span>
        </label>
        <p className="muted small">{t('aaas.createHint')}</p>
        {error && <p className="error">{error}</p>}
        {busy && <p className="info">{busy}</p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn primary" disabled={!!busy || types.length === 0}>{t('aaas.createAndAsk')}</button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------- Pedido

type Tab = 'conversation' | 'knowledge' | 'tests' | 'data' | 'execution' | 'report' | 'activity'
const TABS: Tab[] = ['conversation', 'knowledge', 'tests', 'data', 'execution', 'report', 'activity'] 
export type SharedItem = AaasKnowledge & { from: string }

export function AaasRequestPage() {
  const { requestId } = useParams()
  const { t, i18n } = useTranslation()
  const { org, role } = useOrg()
  const { byId } = useMembers()
  const { session } = useAuth()
  const { projects } = useTree()
  const [req, setReq] = useState<AaasRequest | null>(null)
  const [shared, setShared] = useState<SharedItem[]>([])
  const [editing, setEditing] = useState(false)
  const [questions, setQuestions] = useState<AaasQuestion[]>([])
  const [attachments, setAttachments] = useState<AaasAttachment[]>([])
  const [knowledge, setKnowledge] = useState<AaasKnowledge[]>([])
  const [runs, setRuns] = useState<AaasRun[]>([])
  const [proposals, setProposals] = useState<AaasProposal[]>([])
  const [notFound, setNotFound] = useState(false)
  const [tab, setTab] = useState<Tab>('conversation')
  const location = useLocation()
  const [agentError, setAgentError] = useState<string | null>(() => (location.state as { agentError?: string } | null)?.agentError ?? null)
  const [instructions, setInstructions] = useState('')

  const load = useCallback(async () => {
    if (!requestId) return
    const [r, q, a, k, ru, p] = await Promise.all([
      supabase.from('aaas_requests').select('*').eq('id', requestId).maybeSingle(),
      supabase.from('aaas_questions').select('*').eq('request_id', requestId).order('round').order('position'),
      supabase.from('aaas_attachments').select('*').eq('request_id', requestId).order('created_at'),
      supabase.from('aaas_knowledge').select('*').eq('request_id', requestId).order('kind').order('created_at'),
      supabase.from('aaas_agent_runs').select('*').eq('request_id', requestId).order('created_at', { ascending: false }),
      supabase.from('aaas_proposals').select('*').eq('request_id', requestId).order('created_at'),
    ])
    if (!r.data) return setNotFound(true)
    const rq = r.data as AaasRequest
    setReq(rq)
    // Conhecimento partilhado pelos outros pedidos do mesmo cliente
    if (rq.client?.trim()) {
      const { data: sibs } = await supabase.from('aaas_requests').select('id, number, title')
        .eq('org_id', rq.org_id).ilike('client', rq.client.trim()).neq('id', rq.id)
      const ids = (sibs ?? []).map((x) => x.id)
      const { data: sk } = ids.length ? await supabase.from('aaas_knowledge').select('*').in('request_id', ids).eq('shared', true).order('kind') : { data: [] }
      const name = new Map((sibs ?? []).map((x) => [x.id, `${x.number} · ${x.title}`]))
      setShared(((sk ?? []) as AaasKnowledge[]).map((k) => ({ ...k, from: name.get(k.request_id) ?? '' })))
    } else setShared([])
    setQuestions((q.data ?? []) as AaasQuestion[])
    setAttachments((a.data ?? []) as AaasAttachment[])
    setKnowledge((k.data ?? []) as AaasKnowledge[])
    setRuns((ru.data ?? []) as AaasRun[])
    setProposals((p.data ?? []) as AaasProposal[])
  }, [requestId])

  useEffect(() => { void load() }, [load])

  const running = runs.find((r) => r.status === 'running' && !isStale(r))
  // Enquanto um agente trabalha, atualiza a página de 4 em 4 segundos
  useEffect(() => {
    if (!running) return
    const id = setInterval(() => { void load() }, 4000)
    return () => clearInterval(id)
  }, [running, load])

  // Quando uma tarefa termina, leva o utilizador ao separador onde está o resultado
  const lastRunning = useRef<string | null>(null)
  useEffect(() => {
    if (running) { lastRunning.current = running.id; return }
    if (!lastRunning.current) return
    const done = runs.find((r) => r.id === lastRunning.current)
    lastRunning.current = null
    if (!done) return
    if (done.status === 'error') setAgentError(done.error)
    else setTab(done.action === 'design_tests' ? 'tests' : done.action === 'test_data' ? 'data' : done.action === 'consolidate' ? 'knowledge'
      : done.action === 'document' ? 'report' : done.action === 'execute' ? 'execution' : 'conversation')
  }, [running, runs])

  const run = async (action: AaasAction) => {
    if (!req) return
    setAgentError(null)
    const err = await callAgent(req.id, action, i18n.resolvedLanguage ?? 'pt', instructions)
    if (err) setAgentError(err)
    else setInstructions('')
    await load()
  }

  if (notFound) return <div className="page"><p className="muted">{t('aaas.notFound')}</p></div>
  if (!req || !org) return <div className="page"><p className="muted">{t('common.loading')}</p></div>

  const manager = canEditStructure(role)
  const executor = canExecute(role)
  const answerer = canAnswer(req, role, session?.user.id)
  const openQ = questions.filter((q) => q.published_at && q.status === 'open').length
  const drafts = questions.filter((q) => !q.published_at).length
  const testProps = proposals.filter((p) => p.kind === 'test_case') as AaasProposal<TestCasePayload>[]
  const dataProps = proposals.filter((p) => p.kind === 'test_data') as AaasProposal<DatasetPayload>[]
  const project = projects.find((p) => p.id === req.project_id)

  const setStatus = async (status: AaasStatus) => {
    await supabase.from('aaas_requests').update({ status }).eq('id', req.id)
    await load()
  }

  return (
    <div className="page aaas">
      <div className="crumbs"><Link to="/aaas">{t('aaas.title')}</Link> / {t('aaas.requestNo', { n: req.number })}</div>
      <div className="title-row">
        <h1>{req.title}</h1>
        <div className="title-actions">
          {manager && <button type="button" className="btn ghost small" onClick={() => setEditing(true)}>{t('common.edit')}</button>}
          {manager ? (
            <select value={req.status} onChange={(e) => setStatus(e.target.value as AaasStatus)} aria-label={t('aaas.statusLabel')}>
              {AAAS_STATUSES.map((s) => <option key={s} value={s}>{t(`aaas.status.${s}`)}</option>)}
            </select>
          ) : <AaasStatusBadge status={req.status} />}
        </div>
      </div>
      <div className="aaas-meta muted small">
        {project && <span>{t('entity.project')}: <Link to={`/projects/${project.id}`}>{project.name}</Link></span>}
        {req.client && <span>{t('aaas.client')}: <strong>{req.client}</strong></span>}
        <span>{t('aaas.tester')}: {memberLabel(byId(req.assigned_to))}</span>
        {req.responders.length > 0 && <span>{t('aaas.responders')}: {req.responders.map((u) => memberLabel(byId(u))).join(', ')}</span>}
        <span>{t('aaas.requestedBy')}: {memberLabel(byId(req.requested_by))}</span>
        {req.due_date && <span>{t('aaas.dueDate')}: {req.due_date}</span>}
        {req.system_url && <span><a href={req.system_url} target="_blank" rel="noreferrer">{req.system_name || req.system_url}</a></span>}
        {req.test_types.length > 0 && <span>{req.test_types.map((x) => t(`aaas.types.${x}`)).join(', ')}</span>}
      </div>

      <div className="panels aaas-top">
        <div className="panel">
          <h2>{t('aaas.theRequest')}</h2>
          <p className="pre">{req.request}</p>
          {req.objective && <p><strong>{t('aaas.objective')}:</strong> {req.objective}</p>}
          {req.scope_summary && <>
            <h2 className="mt">{t('aaas.scopeSummary')}</h2>
            <p className="pre">{req.scope_summary}</p>
          </>}
        </div>
        <AgentsPanel
          running={running ?? null}
          manager={manager}
          executor={executor}
          answerer={answerer}
          instructions={instructions}
          setInstructions={setInstructions}
          onRun={run}
          onOpen={setTab}
          answered={questions.filter((q) => q.status !== 'open').length}
        />
      </div>
      {agentError && <p className="error agent-error">{t('aaas.agentFailed')}: {agentError}</p>}

      <div className="tabs" role="tablist">
        {TABS.map((x) => (
          <button key={x} type="button" role="tab" aria-selected={tab === x} className={tab === x ? 'active' : ''} onClick={() => setTab(x)}>
            {t(`aaas.tabs.${x}`)}
            {x === 'conversation' && openQ > 0 && <span className="tab-count">{openQ}</span>}
            {x === 'conversation' && manager && drafts > 0 && <span className="tab-count draft-count" title={t('aaas.review.badge')}>✎ {drafts}</span>}
            {x === 'knowledge' && <span className="tab-count muted-count">{knowledge.length}</span>}
            {x === 'tests' && testProps.some((p) => p.status === 'proposed') && <span className="tab-count">{testProps.filter((p) => p.status === 'proposed').length}</span>}
            {x === 'data' && dataProps.some((p) => p.status === 'proposed') && <span className="tab-count">{dataProps.filter((p) => p.status === 'proposed').length}</span>}
          </button>
        ))}
      </div>

      {tab === 'conversation' && (
        <ConversationTab req={req} questions={questions} attachments={attachments} executor={answerer} manager={manager}
          busy={!!running} onChange={load} onAskMore={() => run('questions')} />
      )}
      {tab === 'knowledge' && (
        <KnowledgeTab req={req} knowledge={knowledge} shared={shared} attachments={attachments} executor={executor} manager={manager} onChange={load} />
      )}
      {tab === 'execution' && <ExecutionTab req={req} manager={manager} onChange={load} />}
      {tab === 'report' && (
        <ReportTab req={req} manager={manager} busy={!!running}
          reloadKey={runs.filter((r) => r.action === 'document' && r.status === 'done').map((r) => r.id).join()}
          onDocument={() => void run('document')} />
      )}
      {tab === 'tests' && <TestsTab req={req} proposals={testProps} manager={manager} onChange={load} />}
      {tab === 'data' && <DataTab proposals={dataProps} manager={manager} onChange={load} />}
      {tab === 'activity' && <ActivityTab runs={runs} />}
      {editing && <RequestSettingsModal req={req} clients={req.client ? [req.client] : []} onClose={() => setEditing(false)} onSaved={load} />}
    </div>
  )
}

function RequestSettingsModal({ req, clients, onClose, onSaved }: { req: AaasRequest; clients: string[]; onClose: () => void; onSaved: () => Promise<void> }) {
  const { t } = useTranslation()
  const { members } = useMembers()
  const [v, setV] = useState({ title: req.title, client: req.client ?? '', assigned_to: req.assigned_to ?? '', due_date: req.due_date ?? '', system_name: req.system_name ?? '', system_url: req.system_url ?? '' })
  const [responders, setResponders] = useState<string[]>(req.responders)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    const { error: err } = await supabase.from('aaas_requests').update({
      title: v.title.trim(), client: v.client.trim() || null, assigned_to: v.assigned_to || null, due_date: v.due_date || null,
      responders: responders.filter((x) => x !== v.assigned_to),
      system_name: v.system_name.trim() || null, system_url: v.system_url.trim() || null,
    }).eq('id', req.id)
    if (err) return setError(err.message)
    if (req.project_id && (v.system_url.trim() || null) !== req.system_url) {
      await supabase.from('test_projects').update({ app_url: v.system_url.trim() || null }).eq('id', req.project_id)
    }
    await onSaved()
    onClose()
  }
  return (
    <Modal title={t('aaas.editRequest')} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>{t('aaas.requestTitle')}<input required maxLength={200} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></label>
        <div className="row">
          <label>{t('aaas.client')}
            <input list="aaas-clients-edit" value={v.client} onChange={(e) => setV({ ...v, client: e.target.value })} />
            <datalist id="aaas-clients-edit">{clients.map((c) => <option key={c} value={c} />)}</datalist>
          </label>
          <label>{t('aaas.dueDate')}<input type="date" value={v.due_date} onChange={(e) => setV({ ...v, due_date: e.target.value })} /></label>
        </div>
        <div className="row">
          <label>{t('aaas.systemName')}<input value={v.system_name} onChange={(e) => setV({ ...v, system_name: e.target.value })} /></label>
          <label>{t('aaas.systemUrl')}<input type="url" placeholder="https://" value={v.system_url} onChange={(e) => setV({ ...v, system_url: e.target.value })} /></label>
        </div>
        <label>{t('aaas.tester')}
          <select value={v.assigned_to} onChange={(e) => setV({ ...v, assigned_to: e.target.value })}>
            <option value="">—</option>
            {members.map((m) => <option key={m.user_id} value={m.user_id}>{memberLabel(m)} · {t(`roles.${m.role}`)}</option>)}
          </select>
        </label>
        <ResponderPicker value={responders} onChange={setResponders} exclude={v.assigned_to} />
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn primary">{t('common.save')}</button>
        </div>
      </form>
    </Modal>
  )
}

function AgentsPanel({ running, manager, executor, answerer, instructions, setInstructions, onRun, onOpen, answered }: {
  running: AaasRun | null
  manager: boolean
  executor: boolean
  answerer: boolean
  onOpen: (tab: Tab) => void
  instructions: string
  setInstructions: (v: string) => void
  onRun: (a: AaasAction) => void
  answered: number
}) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const go = async (a: AaasAction) => {
    setBusy(true)
    await onRun(a)
    setBusy(false)
  }
  const disabled = busy || !!running
  return (
    <div className="panel agents">
      <h2>{t('aaas.agents')}</h2>
      {running && (
        <p className="info agent-running"><span className="rec-dot" /> {t('aaas.working', { agent: t(`aaas.agent.${running.agent}`), action: t(`aaas.action.${running.action}`) })}</p>
      )}
      <div className="agent-cards">
        <div className="agent-card">
          <strong>{t('aaas.agent.analyst')}</strong>
          <span className="muted small">{t('aaas.agentRole.analyst')}</span>
          <div className="row-actions">
            <button type="button" className="btn ghost small" disabled={disabled || !answerer} onClick={() => go('questions')}>{t('aaas.action.questions')}</button>
            <button type="button" className="btn ghost small" disabled={disabled || !executor || answered === 0} onClick={() => go('consolidate')}>{t('aaas.action.consolidate')}</button>
          </div>
        </div>
        <div className="agent-card">
          <strong>{t('aaas.agent.designer')}</strong>
          <span className="muted small">{t('aaas.agentRole.designer')}</span>
          <div className="row-actions">
            <button type="button" className="btn ghost small" disabled={disabled || !manager} onClick={() => go('design_tests')}>{t('aaas.action.design_tests')}</button>
          </div>
        </div>
        <div className="agent-card">
          <strong>{t('aaas.agent.data')}</strong>
          <span className="muted small">{t('aaas.agentRole.data')}</span>
          <div className="row-actions">
            <button type="button" className="btn ghost small" disabled={disabled || !manager} onClick={() => go('test_data')}>{t('aaas.action.test_data')}</button>
          </div>
        </div>
        <div className="agent-card">
          <strong>{t('aaas.agent.executor')}</strong>
          <span className="muted small">{t('aaas.agentRole.executor')}</span>
          <div className="row-actions">
            <button type="button" className="btn ghost small" onClick={() => onOpen('execution')}>{t('aaas.action.openExecution')}</button>
          </div>
        </div>
        <div className="agent-card">
          <strong>{t('aaas.agent.documenter')}</strong>
          <span className="muted small">{t('aaas.agentRole.documenter')}</span>
          <div className="row-actions">
            <button type="button" className="btn ghost small" disabled={disabled || !manager} onClick={() => go('document')}>{t('aaas.action.document')}</button>
          </div>
        </div>
      </div>
      {executor && (
        <label className="instructions">
          <span className="small">{t('aaas.instructions')}</span>
          <textarea rows={2} value={instructions} onChange={(e) => setInstructions(e.target.value)} placeholder={t('aaas.instructionsHint')} />
        </label>
      )}
    </div>
  )
}

// ---------------------------------------------------------------- Conversa agente-testador

function ConversationTab({ req, questions, attachments, executor, manager, busy, onChange, onAskMore }: {
  req: AaasRequest
  questions: AaasQuestion[]
  attachments: AaasAttachment[]
  executor: boolean
  manager: boolean
  busy: boolean
  onChange: () => Promise<void>
  onAskMore: () => void
}) {
  const { t } = useTranslation()
  const published = useMemo(() => questions.filter((q) => q.published_at), [questions])
  const drafts = questions.filter((q) => !q.published_at)
  const rounds = useMemo(() => [...new Set(published.map((q) => q.round))], [published])
  const open = published.filter((q) => q.status === 'open').length
  const general = attachments.filter((a) => !a.question_id)

  return (
    <div className="conversation">
      {manager && <DraftReview req={req} drafts={drafts} lastRound={Math.max(0, ...questions.map((q) => q.round))} busy={busy} onChange={onChange} />}
      {published.length === 0 && drafts.length === 0 && <div className="placeholder">{busy ? t('aaas.waitingQuestions') : t('aaas.noQuestions')}</div>}
      {published.length === 0 && drafts.length > 0 && !manager && <div className="placeholder">{t('aaas.review.waiting')}</div>}
      {rounds.map((round) => (
        <section key={round} className="round">
          <h3>{t('aaas.round', { n: round })}</h3>
          {published.filter((q) => q.round === round).map((q) => (
            <QuestionCard key={q.id} req={req} q={q} attachments={attachments.filter((a) => a.question_id === q.id)}
              executor={executor} manager={manager} onChange={onChange} />
          ))}
        </section>
      ))}
      <section className="panel">
        <h2>{t('aaas.generalAttachments')}</h2>
        <p className="muted small">{t('aaas.generalAttachmentsHint')}</p>
        <AttachmentList items={general} manager={manager} onChange={onChange} />
        {executor && <Uploader req={req} questionId={null} onDone={onChange} />}
      </section>
      {executor && published.length > 0 && (
        <div className="finish-bar">
          <span className="muted">{open > 0 ? t('aaas.openLeft', { count: open }) : t('aaas.allAnswered')}</span>
          <button type="button" className="btn primary" disabled={busy} onClick={onAskMore}>{t('aaas.sendAnswers')}</button>
        </div>
      )}
    </div>
  )
}

/** O gestor revê as perguntas do Analista (edita, apaga, acrescenta) antes de as publicar para quem responde */
function DraftReview({ req, drafts, lastRound, busy, onChange }: {
  req: AaasRequest
  drafts: AaasQuestion[]
  lastRound: number
  busy: boolean
  onChange: () => Promise<void>
}) {
  const { t } = useTranslation()
  const { byId } = useMembers()
  const [working, setWorking] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [published, setPublished] = useState<number | null>(null)
  if (!drafts.length && published == null) return null
  const who = [req.assigned_to, ...req.responders].filter(Boolean).map((u) => memberLabel(byId(u))).join(', ')

  const wrap = async (fn: () => Promise<string | null | undefined>) => {
    setWorking(true)
    setError(null)
    const err = await fn()
    if (err) setError(err)
    setWorking(false)
    await onChange()
  }
  const update = (q: AaasQuestion, patch: Partial<AaasQuestion>) =>
    wrap(async () => (await supabase.from('aaas_questions').update(patch).eq('id', q.id)).error?.message)
  const remove = (q: AaasQuestion) => wrap(async () => (await supabase.from('aaas_questions').delete().eq('id', q.id)).error?.message)
  const add = () => wrap(async () => (await supabase.from('aaas_questions').insert({
    org_id: req.org_id, request_id: req.id, round: Math.max(1, drafts[0]?.round ?? lastRound + 1),
    position: drafts.length, topic: 'other', question: t('aaas.review.newQuestion'),
  })).error?.message)
  const publish = () => wrap(async () => {
    const { data, error: err } = await supabase.rpc('aaas_publish_questions', { p_request: req.id })
    if (err) return err.message
    setPublished(Number(data ?? 0))
    void supabase.functions.invoke('notify').catch(() => undefined)
    return null
  })

  if (!drafts.length) {
    return <p className="info">{t('aaas.review.published', { count: published ?? 0, who: who || '—' })}</p>
  }
  return (
    <section className="panel draft-review">
      <h2>{t('aaas.review.title', { count: drafts.length })}</h2>
      <p className="muted small">{t('aaas.review.hint', { who: who || t('aaas.review.nobody') })}</p>
      {drafts.map((q) => (
        <article key={q.id} className="question q-draft">
          <div className="question-head">
            <select value={q.topic} disabled={working} onChange={(e) => void update(q, { topic: e.target.value })} aria-label={t('aaas.kindLabel')}>
              {AAAS_TOPICS.map((x) => <option key={x} value={x}>{t(`aaas.topic.${x}`)}</option>)}
            </select>
            <span className="spacer" />
            <button type="button" className="link small danger-link" disabled={working} onClick={() => void remove(q)}>{t('common.delete')}</button>
          </div>
          <textarea rows={2} defaultValue={q.question} disabled={working}
            onBlur={(e) => e.target.value.trim() && e.target.value.trim() !== q.question && void update(q, { question: e.target.value.trim() })} />
          {q.rationale && <p className="muted small why">{t('aaas.why')}: {q.rationale}</p>}
        </article>
      ))}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="button" className="btn ghost small" disabled={working} onClick={() => void add()}>＋ {t('aaas.review.add')}</button>
        <button type="button" className="btn primary small" disabled={working || busy} onClick={() => void publish()}>{t('aaas.review.publish', { count: drafts.length })}</button>
      </div>
    </section>
  )
}

function QuestionCard({ req, q, attachments, executor, manager, onChange }: {
  req: AaasRequest
  q: AaasQuestion
  attachments: AaasAttachment[]
  executor: boolean
  manager: boolean
  onChange: () => Promise<void>
}) {
  const { t } = useTranslation()
  const { session } = useAuth()
  const { byId } = useMembers()
  const [answer, setAnswer] = useState(q.answer ?? '')
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const dirty = answer.trim() !== (q.answer ?? '').trim()

  const save = async (status: 'answered' | 'skipped' | 'open') => {
    setSaving(true)
    setError(null)
    const { error: err } = await supabase.from('aaas_questions').update({
      answer: status === 'answered' ? answer.trim() : q.answer, status,
      answered_by: status === 'open' ? null : session?.user.id, answered_at: status === 'open' ? null : new Date().toISOString(),
    }).eq('id', q.id)
    setSaving(false)
    if (err) setError(err.message)
    else await onChange()
  }

  return (
    <article className={`question q-${q.status}`}>
      <div className="question-head">
        <span className="badge topic">{t(`aaas.topic.${q.topic}`)}</span>
        {q.status === 'answered' && <span className="muted small">✓ {memberLabel(byId(q.answered_by))}</span>}
        {q.status === 'skipped' && <span className="muted small">{t('aaas.skipped')}</span>}
      </div>
      <p className="question-text">{q.question}</p>
      {q.rationale && <p className="muted small why">{t('aaas.why')}: {q.rationale}</p>}
      {executor ? (
        <>
          <textarea rows={3} value={answer} onChange={(e) => setAnswer(e.target.value)} placeholder={t('aaas.answerHint')} />
          <div className="question-actions">
            <Uploader req={req} questionId={q.id} onDone={onChange} compact />
            <span className="spacer" />
            {q.status !== 'open' && !dirty && <button type="button" className="link small" onClick={() => save('open')} disabled={saving}>{t('aaas.reopen')}</button>}
            {q.status === 'open' && <button type="button" className="btn ghost small" onClick={() => save('skipped')} disabled={saving}>{t('aaas.skip')}</button>}
            <button type="button" className="btn primary small" disabled={saving || !answer.trim() || (!dirty && q.status === 'answered')} onClick={() => save('answered')}>
              {q.status === 'answered' ? t('common.save') : t('aaas.answer')}
            </button>
          </div>
        </>
      ) : (
        <p className="pre">{q.answer || <span className="muted">{t('aaas.noAnswer')}</span>}</p>
      )}
      {error && <p className="error">{error}</p>}
      <AttachmentList items={attachments} manager={manager} onChange={onChange} />
    </article>
  )
}

function Uploader({ req, questionId, onDone, compact }: { req: AaasRequest; questionId: string | null; onDone: () => Promise<void>; compact?: boolean }) {
  const { t } = useTranslation()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const pick = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true)
    setError(null)
    for (const f of Array.from(files)) {
      const err = await uploadAttachment(req.org_id, req.id, f, questionId)
      if (err) setError(`${f.name}: ${err}`)
    }
    setBusy(false)
    if (input.current) input.current.value = ''
    await onDone()
  }
  return (
    <span className={compact ? 'uploader compact' : 'uploader'}>
      <input ref={input} type="file" multiple hidden onChange={(e) => void pick(e.target.files)} />
      <button type="button" className="btn ghost small" disabled={busy} onClick={() => input.current?.click()}>
        📎 {busy ? t('aaas.uploadingShort') : t('aaas.attach')}
      </button>
      {!compact && <span className="muted small">{t('aaas.attachHint')}</span>}
      {error && <span className="error small">{error}</span>}
    </span>
  )
}

function AttachmentList({ items, manager, onChange }: { items: AaasAttachment[]; manager: boolean; onChange: () => Promise<void> }) {
  const { t } = useTranslation()
  const { session } = useAuth()
  if (!items.length) return null
  const remove = async (a: AaasAttachment) => {
    if (!confirm(t('aaas.confirmDeleteFile', { name: a.file_name }))) return
    await supabase.storage.from('aaas').remove([a.storage_path])
    await supabase.from('aaas_attachments').delete().eq('id', a.id)
    await onChange()
  }
  return (
    <ul className="attachments">
      {items.map((a) => (
        <li key={a.id}>
          <button type="button" className="file-chip" onClick={() => void openAttachment(a)}>📄 {a.file_name}</button>
          {!agentCanRead(a) && <span className="muted tiny" title={t('aaas.unreadableHint')}>{t('aaas.unreadable')}</span>}
          {(manager || a.created_by === session?.user.id) && <button type="button" className="link small danger-link" onClick={() => void remove(a)}>✕</button>}
        </li>
      ))}
    </ul>
  )
}

// ---------------------------------------------------------------- Base de conhecimento

function KnowledgeTab({ req, knowledge, shared, attachments, executor, manager, onChange }: {
  req: AaasRequest
  knowledge: AaasKnowledge[]
  shared: SharedItem[]
  attachments: AaasAttachment[]
  executor: boolean
  manager: boolean
  onChange: () => Promise<void>
}) {
  const { t } = useTranslation()
  const { session } = useAuth()
  const [editing, setEditing] = useState<AaasKnowledge | 'new' | null>(null)
  const kinds = AAAS_KINDS.filter((k) => knowledge.some((x) => x.kind === k))

  const remove = async (k: AaasKnowledge) => {
    if (!confirm(t('aaas.confirmDeleteItem', { name: k.title }))) return
    await supabase.from('aaas_knowledge').delete().eq('id', k.id)
    await onChange()
  }
  const toggleShare = async (k: AaasKnowledge) => {
    await supabase.from('aaas_knowledge').update({ shared: !k.shared }).eq('id', k.id)
    await onChange()
  }
  const sharedKinds = AAAS_KINDS.filter((k) => shared.some((x) => x.kind === k))

  return (
    <div className="knowledge">
      <div className="section-head">
        <p className="muted small">{t('aaas.knowledgeHint')}</p>
        {executor && <button type="button" className="btn ghost small" onClick={() => setEditing('new')}>＋ {t('aaas.addKnowledge')}</button>}
      </div>
      {knowledge.length === 0 && <div className="placeholder">{t('aaas.noKnowledge')}</div>}
      {kinds.map((kind) => (
        <section key={kind} className="kb-group">
          <h3>{t(`aaas.kind.${kind}`)}</h3>
          {knowledge.filter((k) => k.kind === kind).map((k) => (
            <article key={k.id} className="kb-item">
              <div className="kb-head">
                <strong>{k.title}</strong>
                <span className={`badge src-${k.source}`}>{t(`aaas.source.${k.source}`)}</span>
                {k.shared && <span className="badge shared" title={t('aaas.sharedHint', { client: req.client })}>⇄ {t('aaas.sharedBadge')}</span>}
                <span className="spacer" />
                {executor && req.client && (
                  <button type="button" className="link small" onClick={() => void toggleShare(k)}>{k.shared ? t('aaas.unshare') : t('aaas.share')}</button>
                )}
                {executor && <button type="button" className="link small" onClick={() => setEditing(k)}>{t('common.edit')}</button>}
                {(manager || k.created_by === session?.user.id) && <button type="button" className="link small danger-link" onClick={() => void remove(k)}>{t('common.delete')}</button>}
              </div>
              <p className="pre">{k.content}</p>
            </article>
          ))}
        </section>
      ))}
      {req.client && (
        <section className="panel shared-kb">
          <h2>{t('aaas.sharedTitle', { client: req.client })}</h2>
          <p className="muted small">{t('aaas.sharedIntro', { client: req.client })}</p>
          {shared.length === 0 && <p className="muted small">{t('aaas.sharedNone')}</p>}
          {sharedKinds.map((kind) => (
            <div key={kind} className="kb-group">
              <h3>{t(`aaas.kind.${kind}`)}</h3>
              {shared.filter((k) => k.kind === kind).map((k) => (
                <article key={k.id} className="kb-item">
                  <div className="kb-head">
                    <strong>{k.title}</strong>
                    <span className="spacer" />
                    <Link className="small muted" to={`/aaas/${k.request_id}`}>{t('aaas.fromRequest', { name: k.from })}</Link>
                  </div>
                  <p className="pre">{k.content}</p>
                </article>
              ))}
            </div>
          ))}
        </section>
      )}
      <section className="panel">
        <h2>{t('aaas.allAttachments')}</h2>
        {attachments.length === 0 ? <p className="muted small">{t('aaas.noAttachments')}</p> : <AttachmentList items={attachments} manager={manager} onChange={onChange} />}
      </section>
      {editing && (
        <KnowledgeForm req={req} item={editing === 'new' ? null : editing} onClose={() => setEditing(null)} onSaved={onChange} />
      )}
    </div>
  )
}

function KnowledgeForm({ req, item, onClose, onSaved }: { req: AaasRequest; item: AaasKnowledge | null; onClose: () => void; onSaved: () => Promise<void> }) {
  const { t } = useTranslation()
  const [v, setV] = useState({ kind: item?.kind ?? 'system', title: item?.title ?? '', content: item?.content ?? '', shared: item?.shared ?? false })
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    // Um item editado por uma pessoa passa a "manual" para o Analista não o substituir na próxima consolidação
    const row = { kind: v.kind, title: v.title.trim(), content: v.content.trim(), source: 'manual' as const, shared: !!req.client && v.shared }
    const { error: err } = item
      ? await supabase.from('aaas_knowledge').update(row).eq('id', item.id)
      : await supabase.from('aaas_knowledge').insert({ ...row, org_id: req.org_id, request_id: req.id, project_id: req.project_id })
    if (err) return setError(err.message)
    await onSaved()
    onClose()
  }
  return (
    <Modal title={item ? t('common.edit') : t('aaas.addKnowledge')} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <div className="row">
          <label>{t('aaas.kindLabel')}
            <select value={v.kind} onChange={(e) => setV({ ...v, kind: e.target.value })}>
              {AAAS_KINDS.map((k) => <option key={k} value={k}>{t(`aaas.kind.${k}`)}</option>)}
            </select>
          </label>
          <label>{t('common.name')}<input required autoFocus value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></label>
        </div>
        <label>{t('aaas.content')}<textarea required rows={8} value={v.content} onChange={(e) => setV({ ...v, content: e.target.value })} /></label>
        {req.client && (
          <label className="check-row"><input type="checkbox" checked={v.shared} onChange={(e) => setV({ ...v, shared: e.target.checked })} />
            {t('aaas.shareWith', { client: req.client })}</label>
        )}
        {item?.source === 'agent' && <p className="muted small">{t('aaas.editAgentHint')}</p>}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn primary">{t('common.save')}</button>
        </div>
      </form>
    </Modal>
  )
}

// ---------------------------------------------------------------- Propostas: testes

function TestsTab({ req, proposals, manager, onChange }: { req: AaasRequest; proposals: AaasProposal<TestCasePayload>[]; manager: boolean; onChange: () => Promise<void> }) {
  const { t } = useTranslation()
  const { session } = useAuth()
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const pending = proposals.filter((p) => p.status === 'proposed')

  const approve = async (p: AaasProposal<TestCasePayload>) => {
    if (!req.project_id) return t('aaas.noProject')
    const x = p.payload
    const description = [
      x.description,
      x.preconditions && `${t('aaas.preconditions')}: ${x.preconditions}`,
      x.test_data && `${t('aaas.testData')}: ${x.test_data}`,
      `${t('aaas.priority')}: ${t(`aaas.prio.${x.priority}`)} · ${t('aaas.technique')}: ${x.technique}`,
    ].filter(Boolean).join('\n\n')
    const test = await supabase.from('tests').insert({
      org_id: req.org_id, project_id: req.project_id, name: x.name.slice(0, 200), description,
      app_type: 'web', app_url: req.system_url,
    }).select('id').single()
    if (test.error) return test.error.message
    if (x.steps?.length) {
      const steps = await supabase.from('test_steps').insert(x.steps.map((s, i) => ({
        org_id: req.org_id, test_id: test.data.id, position: i, action: s.action, expected_result: s.expected_result || null,
      })))
      if (steps.error) return steps.error.message
    }
    const upd = await supabase.from('aaas_proposals').update({
      status: 'approved', applied_test_id: test.data.id, decided_by: session?.user.id, decided_at: new Date().toISOString(),
    }).eq('id', p.id)
    return upd.error?.message ?? null
  }

  const act = async (fn: () => Promise<string | null>) => {
    setBusy(true)
    setError(null)
    const err = await fn()
    if (err) setError(err)
    setBusy(false)
    await onChange()
  }
  const reject = async (p: AaasProposal) => {
    const r = await supabase.from('aaas_proposals')
      .update({ status: 'rejected', decided_by: session?.user.id, decided_at: new Date().toISOString() }).eq('id', p.id)
    return r.error?.message ?? null
  }
  const approveAll = async () => {
    for (const p of pending) {
      const err = await approve(p)
      if (err) return err
    }
    return null
  }

  return (
    <div className="proposals">
      <div className="section-head">
        <p className="muted small">{t('aaas.testsHint')}</p>
        {manager && pending.length > 1 && <button type="button" className="btn primary small" disabled={busy} onClick={() => act(approveAll)}>{t('aaas.approveAll', { count: pending.length })}</button>}
      </div>
      {error && <p className="error">{error}</p>}
      {proposals.length === 0 && <div className="placeholder">{t('aaas.noTests')}</div>}
      {proposals.map((p) => (
        <article key={p.id} className={`proposal p-${p.status}`}>
          <div className="kb-head">
            <strong>{p.payload.name}</strong>
            <span className={`sev prio-${p.payload.priority}`}>{t(`aaas.prio.${p.payload.priority}`)}</span>
            <span className="muted small">{p.payload.technique}</span>
            <span className="spacer" />
            {p.status !== 'proposed' && <span className={`badge st-${p.status}`}>{t(`aaas.proposal.${p.status}`)}</span>}
            {p.applied_test_id && <Link className="small" to={`/library/${p.applied_test_id}`}>{t('aaas.openTest')}</Link>}
          </div>
          {p.payload.description && <p>{p.payload.description}</p>}
          <div className="proposal-fields small">
            {p.payload.preconditions && <p><strong>{t('aaas.preconditions')}:</strong> {p.payload.preconditions}</p>}
            {p.payload.test_data && <p><strong>{t('aaas.testData')}:</strong> {p.payload.test_data}</p>}
          </div>
          <table className="table steps-table compact">
            <thead><tr><th>#</th><th>{t('aaas.stepAction')}</th><th>{t('aaas.stepExpected')}</th></tr></thead>
            <tbody>
              {(p.payload.steps ?? []).map((s, i) => <tr key={i}><td className="muted">{i + 1}</td><td>{s.action}</td><td>{s.expected_result}</td></tr>)}
            </tbody>
          </table>
          {manager && p.status === 'proposed' && (
            <div className="actions">
              <button type="button" className="btn ghost small" disabled={busy} onClick={() => act(() => reject(p))}>{t('aaas.reject')}</button>
              <button type="button" className="btn primary small" disabled={busy} onClick={() => act(() => approve(p))}>{t('aaas.approveTest')}</button>
            </div>
          )}
        </article>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- Propostas: massa de dados

function DataTab({ proposals, manager, onChange }: { proposals: AaasProposal<DatasetPayload>[]; manager: boolean; onChange: () => Promise<void> }) {
  const { t } = useTranslation()
  const { session } = useAuth()
  const decide = async (p: AaasProposal, status: 'approved' | 'rejected') => {
    await supabase.from('aaas_proposals').update({ status, decided_by: session?.user.id, decided_at: new Date().toISOString() }).eq('id', p.id)
    await onChange()
  }
  return (
    <div className="proposals">
      <p className="muted small">{t('aaas.dataHint')}</p>
      {proposals.length === 0 && <div className="placeholder">{t('aaas.noData')}</div>}
      {proposals.map((p) => (
        <article key={p.id} className={`proposal p-${p.status}`}>
          <div className="kb-head">
            <strong>{p.payload.name}</strong>
            <span className="muted small">{t('aaas.rows', { count: p.payload.rows?.length ?? 0 })}</span>
            <span className="spacer" />
            {p.status !== 'proposed' && <span className={`badge st-${p.status}`}>{t(`aaas.proposal.${p.status}`)}</span>}
            <button type="button" className="link small" onClick={() => downloadText(`${p.payload.name.replace(/[^\w-]+/g, '_')}.csv`, datasetCsv(p.payload))}>{t('aaas.downloadCsv')}</button>
          </div>
          <p>{p.payload.purpose}</p>
          {p.payload.linked_tests?.length > 0 && <p className="muted small">{t('aaas.linkedTests')}: {p.payload.linked_tests.join(' · ')}</p>}
          <div className="table-scroll">
            <table className="table compact">
              <thead><tr>{p.payload.columns.map((c, i) => <th key={i}>{c}</th>)}</tr></thead>
              <tbody>{p.payload.rows.map((r, i) => <tr key={i}>{r.map((c, j) => <td key={j}>{c}</td>)}</tr>)}</tbody>
            </table>
          </div>
          {manager && p.status === 'proposed' && (
            <div className="actions">
              <button type="button" className="btn ghost small" onClick={() => void decide(p, 'rejected')}>{t('aaas.reject')}</button>
              <button type="button" className="btn primary small" onClick={() => void decide(p, 'approved')}>{t('aaas.approveData')}</button>
            </div>
          )}
        </article>
      ))}
    </div>
  )
}

// ---------------------------------------------------------------- Atividade dos agentes

function ActivityTab({ runs }: { runs: AaasRun[] }) {
  const { t } = useTranslation()
  const { byId } = useMembers()
  if (!runs.length) return <div className="placeholder">{t('aaas.noActivity')}</div>
  return (
    <table className="table">
      <thead><tr><th>{t('aaas.when')}</th><th>{t('aaas.agentLabel')}</th><th>{t('aaas.task')}</th><th>{t('aaas.statusLabel')}</th><th>{t('aaas.result')}</th><th>{t('aaas.tokens')}</th></tr></thead>
      <tbody>
        {runs.map((r) => {
          const status = isStale(r) ? 'stale' : r.status
          return (
            <tr key={r.id}>
              <td className="muted small">{new Date(r.created_at).toLocaleString()}<div>{memberLabel(byId(r.created_by))}</div></td>
              <td>{t(`aaas.agent.${r.agent}`)}</td>
              <td>{t(`aaas.action.${r.action}`)}{r.instructions && <div className="muted small">“{r.instructions}”</div>}</td>
              <td><span className={`badge run-${status}`}>{t(`aaas.run.${status}`)}</span></td>
              <td className="small">{r.status === 'error' ? <span className="error">{r.error}</span> : r.summary}</td>
              <td className="muted small">{r.input_tokens != null ? `${r.input_tokens.toLocaleString()} / ${r.output_tokens?.toLocaleString()}` : '—'}</td>
            </tr>
          )
        })}
      </tbody>
    </table>
  )
}
