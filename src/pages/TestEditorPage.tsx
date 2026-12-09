import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { useMembers } from '../context/MembersContext'
import { useOrg } from '../context/OrgContext'
import { useTree } from '../context/TreeContext'
import { RecorderPanel, ScriptFields } from '../components/RecorderPanel'
import type { Automation } from '../lib/recorder'
import { supabase } from '../lib/supabase'
import { canEditStructure, memberLabel, type Test, type TestStep } from '../lib/types'
import { TestForm } from './LibraryPage'

export type Draft = { id?: string; action: string; expected_result: string; assigned_to: string | null; automation: Automation | null; screenshot_path: string | null }

export function TestEditorPage() {
  const { t } = useTranslation()
  const { testId } = useParams()
  const navigate = useNavigate()
  const { role } = useOrg()
  const { projects } = useTree()
  const { members } = useMembers()
  const editable = canEditStructure(role)
  const [test, setTest] = useState<Test | null>(null)
  const [steps, setSteps] = useState<Draft[]>([])
  const [saved, setSaved] = useState<TestStep[]>([])
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<string | null>(null)
  const [editing, setEditing] = useState(false)

  const load = useCallback(async () => {
    const [{ data: tt }, { data: ss }] = await Promise.all([
      supabase.from('tests').select('*').eq('id', testId).single(),
      supabase.from('test_steps').select('*').eq('test_id', testId).order('position'),
    ])
    setTest(tt as Test)
    setSaved((ss ?? []) as TestStep[])
    setSteps(((ss ?? []) as TestStep[]).map((s) => ({
      id: s.id, action: s.action, expected_result: s.expected_result ?? '', assigned_to: s.assigned_to, automation: s.automation, screenshot_path: s.screenshot_path,
    })))
    setDirty(false)
  }, [testId])

  useEffect(() => {
    void load()
  }, [load])

  if (!test) return <div className="page muted">{t('common.loading')}</div>
  const project = projects.find((p) => p.id === test.project_id)

  const change = (i: number, patch: Partial<Draft>) => {
    setSteps((s) => s.map((x, j) => (j === i ? { ...x, ...patch } : x)))
    setDirty(true)
  }
  const move = (i: number, d: -1 | 1) => {
    setSteps((s) => {
      const n = [...s]
      const j = i + d
      if (j < 0 || j >= n.length) return s
      ;[n[i], n[j]] = [n[j], n[i]]
      return n
    })
    setDirty(true)
  }

  const save = async () => {
    setBusy(true)
    setMessage(null)
    const valid = steps.filter((s) => s.action.trim())
    const keep = new Set(valid.filter((s) => s.id).map((s) => s.id))
    const removed = saved.filter((s) => !keep.has(s.id)).map((s) => s.id)
    if (removed.length) await supabase.from('test_steps').delete().in('id', removed)
    const rows = valid.map((s, i) => ({
      ...(s.id ? { id: s.id } : {}),
      org_id: test.org_id,
      test_id: test.id,
      position: i + 1,
      action: s.action.trim(),
      expected_result: s.expected_result.trim() || null,
      assigned_to: s.assigned_to,
      automation: s.automation,
      screenshot_path: s.screenshot_path,
    }))
    const existing = rows.filter((r) => 'id' in r)
    const fresh = rows.filter((r) => !('id' in r))
    const results = await Promise.all([
      existing.length ? supabase.from('test_steps').upsert(existing) : Promise.resolve({ error: null }),
      fresh.length ? supabase.from('test_steps').insert(fresh) : Promise.resolve({ error: null }),
    ])
    const err = results.find((r) => r.error)?.error
    setBusy(false)
    if (err) setMessage(err.message)
    else {
      setMessage(t('library.saved'))
      await load()
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div className="crumbs">
          <Link to={`/library?project=${test.project_id}`}>{t('nav.library')}</Link> / {project?.name} / <span className="kind">{t('library.test')}</span>
        </div>
        <div className="title-row">
          <h1>{test.name}</h1>
          {editable && (
            <div className="title-actions">
              <button type="button" className="btn ghost small" onClick={() => setEditing(true)}>{t('common.edit')}</button>
              <button type="button" className="btn danger small" onClick={async () => {
                if (!confirm(t('common.confirmDelete', { name: test.name }))) return
                const { error } = await supabase.from('tests').delete().eq('id', test.id)
                if (error) return alert(error.message)
                navigate(`/library?project=${test.project_id}`)
              }}>{t('common.delete')}</button>
            </div>
          )}
        </div>
        <p className="muted">{test.description || t('common.noDescription')}</p>
        <p className="small">{t('library.appType')}: <strong>{t(`appType.${test.app_type}`)}</strong>
          {test.app_url && <> · <a href={test.app_url} target="_blank" rel="noreferrer">{test.app_url}</a></>}</p>
      </div>

      <section>
        <div className="section-head">
          <h2>{t('library.steps')} ({steps.length})</h2>
          {editable && (
            <div className="title-actions">
              {message && <span className="small muted">{message}</span>}
              <button type="button" className="btn primary small" disabled={!dirty || busy} onClick={save}>{t('common.save')}</button>
            </div>
          )}
        </div>
        <table className="table steps-table">
          <thead><tr><th style={{ width: 40 }}>#</th><th>{t('library.action')}</th><th>{t('library.expected')}</th><th style={{ width: 170 }}>{t('plan.tester')}</th>{editable && <th style={{ width: 110 }} />}</tr></thead>
          <tbody>
            {steps.map((s, i) => (
              <tr key={s.id ?? `new-${i}`}>
                <td className="muted">{i + 1}</td>
                <td>
                  {editable ? <textarea rows={2} value={s.action} onChange={(e) => change(i, { action: e.target.value })} placeholder={t('library.actionPh')} /> : s.action}
                  {s.automation && <ScriptFields automation={s.automation} editable={editable} onChange={(a) => change(i, { automation: a })} />}
                </td>
                <td>{editable ? <textarea rows={2} value={s.expected_result} onChange={(e) => change(i, { expected_result: e.target.value })} placeholder={t('library.expectedPh')} /> : s.expected_result}</td>
                <td>
                  {editable ? (
                    <select className="cell-select" value={s.assigned_to ?? ''} onChange={(e) => change(i, { assigned_to: e.target.value || null })} aria-label={t('plan.tester')}>
                      <option value="">{t('library.testTester')}</option>
                      {members.filter((m) => m.role !== 'viewer').map((m) => <option key={m.user_id} value={m.user_id}>{memberLabel(m)}</option>)}
                    </select>
                  ) : s.assigned_to ? memberLabel(members.find((m) => m.user_id === s.assigned_to)) : <span className="muted">{t('library.testTester')}</span>}
                </td>
                {editable && (
                  <td className="row-actions">
                    <button type="button" className="icon-btn dark" title="↑" onClick={() => move(i, -1)}>↑</button>
                    <button type="button" className="icon-btn dark" title="↓" onClick={() => move(i, 1)}>↓</button>
                    <button type="button" className="icon-btn dark" title={t('common.delete')} onClick={() => { setSteps((x) => x.filter((_, j) => j !== i)); setDirty(true) }}>✕</button>
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
        {editable && (
          <button type="button" className="btn ghost small add-step" onClick={() => { setSteps((s) => [...s, { action: '', expected_result: '', assigned_to: null, automation: null, screenshot_path: null }]); setDirty(true) }}>
            ＋ {t('library.addStep')}
          </button>
        )}
      </section>

      {test.app_type !== 'sap_gui' && (
        <RecorderPanel
          test={test}
          steps={steps}
          editable={editable}
          dirty={dirty}
          onImport={(drafts) => { setSteps((s) => [...s, ...drafts]); setDirty(true) }}
        />
      )}

      {editing && (
        <TestForm
          initial={{ name: test.name, description: test.description, app_type: test.app_type, app_url: test.app_url }}
          onClose={() => setEditing(false)}
          onSubmit={async (v) => {
            const { error } = await supabase.from('tests').update(v).eq('id', test.id)
            if (!error) await load()
            return error?.message ?? null
          }}
        />
      )}
    </div>
  )
}
