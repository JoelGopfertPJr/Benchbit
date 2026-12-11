import { useCallback, useEffect, useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { Modal } from '../components/Modal'
import { useOrg } from '../context/OrgContext'
import { useTree } from '../context/TreeContext'
import { supabase } from '../lib/supabase'
import { APP_TYPES, canEditStructure, type AppType, type Test } from '../lib/types'

export function LibraryPage() {
  const { t } = useTranslation()
  const { org, role } = useOrg()
  const { projects } = useTree()
  const [params, setParams] = useSearchParams()
  const navigate = useNavigate()
  const projectId = params.get('project') ?? projects[0]?.id ?? ''
  const [tests, setTests] = useState<(Test & { test_steps: { count: number }[] })[] | null>(null)
  const [query, setQuery] = useState('')
  const [creating, setCreating] = useState(false)

  const load = useCallback(async () => {
    if (!projectId) return setTests([])
    const { data } = await supabase
      .from('tests').select('*, test_steps(count)').eq('project_id', projectId).order('name')
    setTests((data ?? []) as never)
  }, [projectId])

  useEffect(() => {
    void load()
  }, [load])

  const visible = (tests ?? []).filter((x) => x.name.toLowerCase().includes(query.toLowerCase()))

  return (
    <div className="page">
      <div className="title-row">
        <h1>{t('nav.library')}</h1>
        {canEditStructure(role) && projectId && (
          <button type="button" className="btn primary small title-actions" onClick={() => setCreating(true)}>＋ {t('library.newTest')}</button>
        )}
      </div>
      {projects.length === 0 ? (
        <p className="muted">{t('nav.noProjects')}</p>
      ) : (
        <>
          <div className="toolbar">
            <label className="inline">
              {t('entity.project')}
              <select value={projectId} onChange={(e) => setParams({ project: e.target.value })}>
                {projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
              </select>
            </label>
            <input className="search" placeholder={t('library.search')} value={query} onChange={(e) => setQuery(e.target.value)} />
          </div>
          {!tests ? (
            <p className="muted">{t('common.loading')}</p>
          ) : visible.length === 0 ? (
            <div className="placeholder">{t('library.empty')}</div>
          ) : (
            <table className="table">
              <thead><tr><th>{t('common.name')}</th><th>{t('library.appType')}</th><th>{t('library.steps')}</th></tr></thead>
              <tbody>
                {visible.map((x) => (
                  <tr key={x.id}>
                    <td><Link to={`/library/${x.id}`}><strong>{x.name}</strong></Link>{x.description && <div className="muted small">{x.description}</div>}</td>
                    <td>{t(`appType.${x.app_type}`)}</td>
                    <td>{x.test_steps?.[0]?.count ?? 0}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </>
      )}
      {creating && org && (
        <TestForm
          defaultUrl={defaultTestUrl(projects.find((p) => p.id === projectId)?.app_url, tests)}
          onClose={() => setCreating(false)}
          onSubmit={async (v) => {
            const { data, error } = await supabase.from('tests').insert({ org_id: org.id, project_id: projectId, ...v }).select('id').single()
            if (error) return error.message
            navigate(`/library/${data.id}`)
            return null
          }}
        />
      )}
    </div>
  )
}

/** RF-BIB-05: URL por defeito de um teste novo = URL do projeto, senão o do teste mais recente com URL */
export function defaultTestUrl(projectUrl: string | null | undefined, tests: Pick<Test, 'app_url' | 'updated_at'>[] | null) {
  if (projectUrl) return projectUrl
  const last = [...(tests ?? [])].filter((x) => x.app_url).sort((a, b) => (b.updated_at ?? '').localeCompare(a.updated_at ?? ''))[0]
  return last?.app_url ?? ''
}

export interface TestValues { name: string; description: string | null; app_type: AppType; app_url: string | null }

export function TestForm({ initial, defaultUrl, onSubmit, onClose }: {
  initial?: TestValues
  /** URL do sistema em teste sugerido para um teste novo (do projeto ou do último teste) */
  defaultUrl?: string | null
  onSubmit: (v: TestValues) => Promise<string | null>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const [v, setV] = useState<TestValues>(initial ?? { name: '', description: '', app_type: 'web', app_url: defaultUrl ?? '' })
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const err = await onSubmit({ ...v, name: v.name.trim(), description: v.description?.trim() || null, app_url: v.app_url?.trim() || null })
    setBusy(false)
    if (err) setError(err)
    else onClose()
  }
  return (
    <Modal title={initial ? t('common.edit') : t('library.newTest')} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>{t('common.name')}<input autoFocus required maxLength={200} value={v.name} onChange={(e) => setV({ ...v, name: e.target.value })} /></label>
        <label>{t('common.description')} <span className="muted">({t('common.optional')})</span>
          <textarea rows={3} value={v.description ?? ''} onChange={(e) => setV({ ...v, description: e.target.value })} /></label>
        <div className="row">
          <label>{t('library.appType')}
            <select value={v.app_type} onChange={(e) => setV({ ...v, app_type: e.target.value as AppType })}>
              {APP_TYPES.map((a) => <option key={a} value={a}>{t(`appType.${a}`)}</option>)}
            </select>
          </label>
          <label>{t('library.appUrl')} <span className="muted">({t('common.optional')})</span>
            <input type="url" placeholder="https://" value={v.app_url ?? ''} onChange={(e) => setV({ ...v, app_url: e.target.value })} /></label>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn primary" disabled={busy}>{initial ? t('common.save') : t('common.create')}</button>
        </div>
      </form>
    </Modal>
  )
}
