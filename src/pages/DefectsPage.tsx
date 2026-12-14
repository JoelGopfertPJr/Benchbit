import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import { DefectForm } from '../components/DefectForm'
import { DefectStatusBadge, SeverityBadge } from '../components/StatusBadge'
import { useAuth } from '../context/AuthContext'
import { useMembers } from '../context/MembersContext'
import { useOrg } from '../context/OrgContext'
import { useTree } from '../context/TreeContext'
import { supabase } from '../lib/supabase'
import {
  canEditStructure, DEFECT_SEVERITIES, DEFECT_STATUSES, memberLabel, type Defect, type DefectSeverity, type DefectStatus,
} from '../lib/types'

export function DefectsPage() {
  const { t } = useTranslation()
  const { org, role } = useOrg()
  const { projects } = useTree()
  const { byId } = useMembers()
  const [params, setParams] = useSearchParams()
  const project = params.get('project') ?? ''
  const status = params.get('status') ?? 'active'
  const [rows, setRows] = useState<Defect[] | null>(null)
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    if (!org) return
    let q = supabase.from('defects').select('*').eq('org_id', org.id).order('created_at', { ascending: false })
    if (project) q = q.eq('project_id', project)
    if (status === 'active') q = q.not('status', 'in', '(closed,rejected)')
    else if (status) q = q.eq('status', status)
    const { data } = await q
    setRows((data ?? []) as Defect[])
  }, [org, project, status])

  useEffect(() => { void load() }, [load])

  const set = (k: string, v: string) => {
    const n = new URLSearchParams(params)
    if (v) n.set(k, v)
    else n.delete(k)
    setParams(n)
  }

  return (
    <div className="page">
      <div className="title-row">
        <h1>{t('nav.defects')}</h1>
        {role !== 'viewer' && projects.length > 0 && (
          <button type="button" className="btn primary small title-actions" onClick={() => setCreating(true)}>＋ {t('defects.new')}</button>
        )}
      </div>
      <div className="toolbar">
        <label className="inline">{t('entity.project')}
          <select value={project} onChange={(e) => set('project', e.target.value)}>
            <option value="">{t('common.all')}</option>
            {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
          </select>
        </label>
        <label className="inline">{t('plan.status')}
          <select value={status} onChange={(e) => set('status', e.target.value)}>
            <option value="active">{t('defects.active')}</option>
            <option value="">{t('common.all')}</option>
            {DEFECT_STATUSES.map((s) => <option key={s} value={s}>{t(`defectStatus.${s}`)}</option>)}
          </select>
        </label>
      </div>
      {!rows ? <p className="muted">{t('common.loading')}</p> : rows.length === 0 ? <div className="placeholder">{t('defects.empty')}</div> : (
        <table className="table">
          <thead><tr><th>#</th><th>{t('defects.title')}</th><th>{t('defects.severity')}</th><th>{t('plan.status')}</th><th>{t('defects.assignee')}</th><th>{t('entity.project')}</th></tr></thead>
          <tbody>
            {rows.map((d) => (
              <tr key={d.id}>
                <td className="muted">{d.number}</td>
                <td><Link to={`/defects/${d.id}`}><strong>{d.title}</strong></Link></td>
                <td><SeverityBadge severity={d.severity} /></td>
                <td><DefectStatusBadge status={d.status} /></td>
                <td>{memberLabel(byId(d.assigned_to))}</td>
                <td className="muted small">{projects.find((p) => p.id === d.project_id)?.name}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
      {creating && org && (
        <DefectForm
          initial={{}}
          onClose={() => setCreating(false)}
          onSubmit={async (v) => {
            const { error } = await supabase.from('defects').insert({
              org_id: org.id, project_id: project || projects[0].id, title: v.title, description: v.description || null,
              steps_to_reproduce: v.steps_to_reproduce || null, severity: v.severity, assigned_to: v.assigned_to,
            })
            if (!error) await load()
            return error?.message ?? null
          }}
        />
      )}
    </div>
  )
}

interface Comment { id: string; author_id: string | null; body: string; created_at: string }

export function DefectPage() {
  const { t } = useTranslation()
  const { defectId } = useParams()
  const navigate = useNavigate()
  const { session } = useAuth()
  const { org, role } = useOrg()
  const { members, byId } = useMembers()
  const { projects } = useTree()
  const [d, setD] = useState<Defect | null>(null)
  const [comments, setComments] = useState<Comment[]>([])
  const [body, setBody] = useState('')
  const [error, setError] = useState<string | null>(null)

  const load = useCallback(async () => {
    const [{ data }, { data: c }] = await Promise.all([
      supabase.from('defects').select('*').eq('id', defectId).single(),
      supabase.from('defect_comments').select('*').eq('defect_id', defectId).order('created_at'),
    ])
    setD(data as Defect)
    setComments((c ?? []) as Comment[])
  }, [defectId])
  useEffect(() => { void load() }, [load])

  if (!d || !org) return <div className="page muted">{t('common.loading')}</div>
  const canEdit = canEditStructure(role) || (role === 'tester' && (d.reported_by === session?.user.id || d.assigned_to === session?.user.id))

  const update = async (patch: Partial<Defect>) => {
    setError(null)
    const { error } = await supabase.from('defects').update(patch).eq('id', d.id)
    if (error) setError(error.message)
    await load()
  }

  return (
    <div className="page">
      <div className="page-head">
        <div className="crumbs"><Link to="/defects">{t('nav.defects')}</Link> / {projects.find((p) => p.id === d.project_id)?.name} / <span className="kind">#{d.number}</span></div>
        <div className="title-row">
          <h1>{d.title}</h1>
          <div className="title-actions">
            {d.cycle_test_id && role !== 'viewer' && (
              <button type="button" className="btn primary small" onClick={async () => {
                if (d.status !== 'retest') await update({ status: 'retest' })
                navigate(`/run/${d.cycle_test_id}`)
              }}>{t('defects.retest')}</button>
            )}
            {canEditStructure(role) && (
              <button type="button" className="btn danger small" onClick={async () => {
                if (!confirm(t('common.confirmDelete', { name: `#${d.number}` }))) return
                await supabase.from('defects').delete().eq('id', d.id)
                navigate('/defects')
              }}>{t('common.delete')}</button>
            )}
          </div>
        </div>
        <p className="small muted">{t('defects.reportedBy')}: {memberLabel(byId(d.reported_by))} · {new Date(d.created_at).toLocaleString()}
          {d.cycle_test_id && <> · <Link to={`/run/${d.cycle_test_id}`}>{t('defects.viewRun')}</Link></>}</p>
      </div>
      {error && <p className="error">{error}</p>}
      <div className="fields">
        <label>{t('plan.status')}
          <select disabled={!canEdit} value={d.status} onChange={(e) => update({ status: e.target.value as DefectStatus })}>
            {DEFECT_STATUSES.map((s) => <option key={s} value={s}>{t(`defectStatus.${s}`)}</option>)}
          </select>
        </label>
        <label>{t('defects.severity')}
          <select disabled={!canEdit} value={d.severity} onChange={(e) => update({ severity: e.target.value as DefectSeverity })}>
            {DEFECT_SEVERITIES.map((s) => <option key={s} value={s}>{t(`severity.${s}`)}</option>)}
          </select>
        </label>
        <label>{t('defects.assignee')}
          <select disabled={!canEdit} value={d.assigned_to ?? ''} onChange={(e) => update({ assigned_to: e.target.value || null })}>
            <option value="">{t('plan.unassigned')}</option>
            {members.filter((m) => m.role !== 'viewer').map((m) => <option key={m.user_id} value={m.user_id}>{memberLabel(m)}</option>)}
          </select>
        </label>
      </div>
      <section><h2>{t('common.description')}</h2><p className="pre">{d.description || t('common.noDescription')}</p></section>
      {d.steps_to_reproduce && <section><h2>{t('defects.steps')}</h2><p className="pre">{d.steps_to_reproduce}</p></section>}
      <section>
        <h2>{t('defects.comments')}</h2>
        <ul className="comments">
          {comments.map((c) => (
            <li key={c.id}><strong>{memberLabel(byId(c.author_id))}</strong> <span className="muted small">{new Date(c.created_at).toLocaleString()}</span><p className="pre">{c.body}</p></li>
          ))}
        </ul>
        {role !== 'viewer' && (
          <form className="comment-form" onSubmit={async (e) => {
            e.preventDefault()
            if (!body.trim()) return
            const { error } = await supabase.from('defect_comments').insert({ org_id: org.id, defect_id: d.id, author_id: session!.user.id, body: body.trim() })
            if (error) return setError(error.message)
            setBody('')
            await load()
          }}>
            <textarea rows={2} value={body} onChange={(e) => setBody(e.target.value)} placeholder={t('defects.commentPh')} />
            <button className="btn primary small">{t('defects.comment')}</button>
          </form>
        )}
      </section>
    </div>
  )
}
