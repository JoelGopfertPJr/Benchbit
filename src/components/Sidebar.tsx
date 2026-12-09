import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, useNavigate } from 'react-router-dom'
import { useOrg } from '../context/OrgContext'
import { useTree } from '../context/TreeContext'
import { createProject } from '../lib/api'
import { canEditStructure, type TestScenario } from '../lib/types'
import { EntityForm } from './EntityForm'

function Caret({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`caret ${open ? 'open' : ''}`} onClick={onClick} aria-label={open ? 'collapse' : 'expand'}>
      ▸
    </button>
  )
}

function ScenarioLink({ s }: { s: TestScenario }) {
  return (
    <li>
      <NavLink to={`/projects/${s.project_id}/scenarios/${s.id}`} className="tree-link level-3">
        <span className="tree-icon scenario" aria-hidden>◆</span>
        {s.name}
      </NavLink>
    </li>
  )
}

export function Sidebar() {
  const { t } = useTranslation()
  const { org, role } = useOrg()
  const { projects, cycles, scenarios, loading, reload } = useTree()
  const navigate = useNavigate()
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [creating, setCreating] = useState(false)
  const toggle = (id: string) => setOpen((o) => ({ ...o, [id]: !(o[id] ?? true) }))
  const isOpen = (id: string) => open[id] ?? true

  return (
    <aside className="sidebar">
      <nav>
        <NavLink to="/" end className="nav-link">{t('nav.home')}</NavLink>
        {role !== 'viewer' && <NavLink to="/my-tests" className="nav-link">{t('nav.myTests')}</NavLink>}
        <NavLink to="/defects" className="nav-link">{t('nav.defects')}</NavLink>

        <div className="nav-section">
          <span>{t('nav.projects')}</span>
          {canEditStructure(role) && (
            <button type="button" className="icon-btn" title={t('nav.newProject')} onClick={() => setCreating(true)}>＋</button>
          )}
        </div>

        {loading ? (
          <p className="muted small pad">{t('common.loading')}</p>
        ) : projects.length === 0 ? (
          <p className="muted small pad">{t('nav.noProjects')}</p>
        ) : (
          <ul className="tree">
            {projects.map((p) => {
              const pCycles = cycles.filter((c) => c.project_id === p.id)
              const loose = scenarios.filter((s) => s.project_id === p.id && !s.cycle_id)
              const hasChildren = pCycles.length > 0 || loose.length > 0
              return (
                <li key={p.id}>
                  <div className="tree-row">
                    {hasChildren ? <Caret open={isOpen(p.id)} onClick={() => toggle(p.id)} /> : <span className="caret-space" />}
                    <NavLink to={`/projects/${p.id}`} end className="tree-link level-1">
                      <span className="tree-icon project" aria-hidden>■</span>
                      {p.name}
                    </NavLink>
                  </div>
                  {hasChildren && isOpen(p.id) && (
                    <ul>
                      {pCycles.map((c) => {
                        const cScen = scenarios.filter((s) => s.cycle_id === c.id)
                        return (
                          <li key={c.id}>
                            <div className="tree-row">
                              {cScen.length ? <Caret open={isOpen(c.id)} onClick={() => toggle(c.id)} /> : <span className="caret-space" />}
                              <NavLink to={`/projects/${p.id}/cycles/${c.id}`} className="tree-link level-2">
                                <span className="tree-icon cycle" aria-hidden>●</span>
                                {c.name}
                              </NavLink>
                            </div>
                            {cScen.length > 0 && isOpen(c.id) && <ul>{cScen.map((s) => <ScenarioLink key={s.id} s={s} />)}</ul>}
                          </li>
                        )
                      })}
                      {loose.map((s) => <ScenarioLink key={s.id} s={s} />)}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        )}

        <div className="nav-divider" />
        <NavLink to="/library" className="nav-link">{t('nav.library')}</NavLink>
        <NavLink to="/members" className="nav-link">{t('nav.members')}</NavLink>
      </nav>

      {creating && org && (
        <EntityForm
          title={t('nav.newProject')}
          onClose={() => setCreating(false)}
          onSubmit={async (v) => {
            const { id, error } = await createProject(org.id, v)
            if (error) return error
            await reload()
            if (id) navigate(`/projects/${id}`)
            return null
          }}
        />
      )}
    </aside>
  )
}
