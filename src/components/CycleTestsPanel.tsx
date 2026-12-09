import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useMembers } from '../context/MembersContext'
import { useOrg } from '../context/OrgContext'
import { supabase } from '../lib/supabase'
import { canEditStructure, memberLabel, type CycleTest, type Test } from '../lib/types'
import { Modal } from './Modal'
import { StatusBadge } from './StatusBadge'

/** Testes colocados num ciclo (sem cenário) ou num cenário, com testador e ordem. */
export function CycleTestsPanel({ projectId, cycleId, scenarioId }: { projectId: string; cycleId: string | null; scenarioId: string | null }) {
  const { t } = useTranslation()
  const { org, role } = useOrg()
  const { session } = useAuth()
  const { members } = useMembers()
  const editable = canEditStructure(role)
  const [rows, setRows] = useState<CycleTest[] | null>(null)
  const [adding, setAdding] = useState(false)

  const load = useCallback(async () => {
    let q = supabase.from('cycle_tests').select('*, tests(name, app_type, app_url)').order('position').order('created_at')
    q = scenarioId ? q.eq('scenario_id', scenarioId) : q.eq('cycle_id', cycleId!).is('scenario_id', null)
    const { data, error } = await q
    if (error) console.error(error)
    setRows((data ?? []) as CycleTest[])
  }, [cycleId, scenarioId])

  useEffect(() => {
    void load()
  }, [load])

  const update = async (id: string, patch: Partial<CycleTest>) => {
    const { error } = await supabase.from('cycle_tests').update(patch).eq('id', id)
    if (error) alert(error.message)
    await load()
  }

  const move = async (i: number, d: -1 | 1) => {
    if (!rows) return
    const j = i + d
    if (j < 0 || j >= rows.length) return
    const n = [...rows]
    ;[n[i], n[j]] = [n[j], n[i]]
    await Promise.all(n.map((r, k) => supabase.from('cycle_tests').update({ position: k + 1 }).eq('id', r.id)))
    await load()
  }

  const counts = (rows ?? []).reduce<Record<string, number>>((a, r) => ({ ...a, [r.status]: (a[r.status] ?? 0) + 1 }), {})

  return (
    <section>
      <div className="section-head">
        <h2>{t('entity.tests')} {rows && <span className="muted small">({rows.length})</span>}</h2>
        {editable && <button type="button" className="btn primary small" onClick={() => setAdding(true)}>＋ {t('plan.addTests')}</button>}
      </div>
      {rows && rows.length > 0 && (
        <div className="progress-bar" title={Object.entries(counts).map(([k, v]) => `${t(`status.${k}`)}: ${v}`).join(' · ')}>
          {(['passed', 'failed', 'blocked', 'in_progress', 'not_run'] as const).map((s) =>
            counts[s] ? <span key={s} className={`seg s-${s}`} style={{ flex: counts[s] }} /> : null,
          )}
        </div>
      )}
      {!rows ? (
        <p className="muted small">{t('common.loading')}</p>
      ) : rows.length === 0 ? (
        <div className="placeholder">{t('plan.noTests')}</div>
      ) : (
        <table className="table">
          <thead>
            <tr><th style={{ width: 36 }}>#</th><th>{t('library.test')}</th><th>{t('plan.tester')}</th><th>{t('plan.status')}</th><th style={{ width: 210 }} /></tr>
          </thead>
          <tbody>
            {rows.map((r, i) => {
              const mine = r.assigned_to === session?.user.id
              const canRun = editable || (mine && role === 'tester')
              return (
                <tr key={r.id}>
                  <td className="muted">{i + 1}</td>
                  <td><Link to={`/library/${r.test_id}`}>{r.tests?.name}</Link></td>
                  <td>
                    {editable ? (
                      <select value={r.assigned_to ?? ''} onChange={(e) => update(r.id, { assigned_to: e.target.value || null })}>
                        <option value="">{t('plan.unassigned')}</option>
                        {members.filter((m) => m.role !== 'viewer').map((m) => <option key={m.user_id} value={m.user_id}>{memberLabel(m)}</option>)}
                      </select>
                    ) : (
                      memberLabel(members.find((m) => m.user_id === r.assigned_to))
                    )}
                  </td>
                  <td><StatusBadge status={r.status} /></td>
                  <td className="row-actions">
                    {canRun && <Link className="btn primary small" to={`/run/${r.id}`}>{r.status === 'not_run' ? t('run.execute') : t('run.open')}</Link>}
                    {!canRun && r.last_run_id && <Link className="btn ghost small" to={`/run/${r.id}`}>{t('run.open')}</Link>}
                    {editable && (
                      <>
                        <button type="button" className="icon-btn dark" onClick={() => move(i, -1)}>↑</button>
                        <button type="button" className="icon-btn dark" onClick={() => move(i, 1)}>↓</button>
                        <button type="button" className="icon-btn dark" title={t('plan.remove')} onClick={async () => {
                          if (!confirm(t('plan.confirmRemove'))) return
                          await supabase.from('cycle_tests').delete().eq('id', r.id)
                          await load()
                        }}>✕</button>
                      </>
                    )}
                  </td>
                </tr>
              )
            })}
          </tbody>
        </table>
      )}
      {adding && org && (
        <AddTestsModal
          projectId={projectId}
          onClose={() => setAdding(false)}
          onAdd={async (ids) => {
            const start = rows?.length ?? 0
            const { error } = await supabase.from('cycle_tests').insert(
              ids.map((test_id, k) => ({ org_id: org.id, project_id: projectId, cycle_id: cycleId, scenario_id: scenarioId, test_id, position: start + k + 1 })),
            )
            if (error) return error.message
            await load()
            return null
          }}
        />
      )}
    </section>
  )
}

function AddTestsModal({ projectId, onAdd, onClose }: { projectId: string; onAdd: (ids: string[]) => Promise<string | null>; onClose: () => void }) {
  const { t } = useTranslation()
  const [tests, setTests] = useState<Test[] | null>(null)
  const [picked, setPicked] = useState<string[]>([])
  const [error, setError] = useState<string | null>(null)
  useEffect(() => {
    void supabase.from('tests').select('*').eq('project_id', projectId).order('name').then(({ data }) => setTests((data ?? []) as Test[]))
  }, [projectId])
  return (
    <Modal title={t('plan.addTests')} onClose={onClose}>
      {!tests ? (
        <p className="muted">{t('common.loading')}</p>
      ) : tests.length === 0 ? (
        <p className="muted">{t('plan.libraryEmpty')} <Link to={`/library?project=${projectId}`}>{t('nav.library')}</Link></p>
      ) : (
        <div className="pick-list">
          {tests.map((x) => (
            <label key={x.id} className="pick">
              <input type="checkbox" checked={picked.includes(x.id)} onChange={(e) => setPicked((p) => (e.target.checked ? [...p, x.id] : p.filter((i) => i !== x.id)))} />
              <span>{x.name}</span>
            </label>
          ))}
        </div>
      )}
      {error && <p className="error">{error}</p>}
      <div className="actions">
        <button type="button" className="btn ghost" onClick={onClose}>{t('common.cancel')}</button>
        <button type="button" className="btn primary" disabled={!picked.length} onClick={async () => {
          const err = await onAdd(picked)
          if (err) setError(err)
          else onClose()
        }}>{t('plan.addN', { count: picked.length })}</button>
      </div>
    </Modal>
  )
}
