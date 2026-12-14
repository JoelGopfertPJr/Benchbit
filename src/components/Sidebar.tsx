import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { NavLink, useNavigate } from 'react-router-dom'
import { useOrg } from '../context/OrgContext'
import { createProject } from '../lib/api'
import { canEditStructure, type TestScenario } from '../lib/types'
import { useTree as useTreeCtx, type TreeTest } from '../context/TreeContext'
import { CycleIcon, ProjectIcon, ScenarioIcon, TestIcon } from './TreeIcons'
import { EntityForm } from './EntityForm'

function Caret({ open, onClick }: { open: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`caret ${open ? 'open' : ''}`} onClick={onClick} aria-label={open ? 'collapse' : 'expand'} aria-expanded={open}>
      ▸
    </button>
  )
}

function TestLink({ x }: { x: TreeTest }) {
  return (
    <li>
      <div className="tree-row">
        <span className="caret-space" />
        <NavLink to={`/run/${x.id}`} className="tree-link test" title={x.name}>
          <TestIcon />
          <span className="tree-name">{x.name}</span>
          <span className={`tree-dot s-${x.status}`} />
        </NavLink>
      </div>
    </li>
  )
}

export function Sidebar() {
  const { t } = useTranslation()
  const { org, role } = useOrg()
  const { projects, cycles, scenarios, planned, loading, reload } = useTreeCtx()
  const navigate = useNavigate()
  const [open, setOpen] = useState<Record<string, boolean>>({})
  const [creating, setCreating] = useState(false)
  // Projetos e ciclos abertos por defeito; cenários fechados (mostram os testes ao abrir)
  const defaultOpen = (id: string) => !scenarios.some((x) => x.id === id)
  const isOpen = (id: string) => open[id] ?? defaultOpen(id)
  const toggle = (id: string) => setOpen((o) => ({ ...o, [id]: !(o[id] ?? defaultOpen(id)) }))
  const setAll = (v: boolean) => setOpen(Object.fromEntries([...projects, ...cycles, ...scenarios].map((x) => [x.id, v])))
  const testsOf = (scenarioId: string | null, cycleId: string | null) =>
    planned.filter((x) => (scenarioId ? x.scenario_id === scenarioId : x.cycle_id === cycleId && !x.scenario_id))

  const scenarioNode = (sc: TestScenario) => {
    const tests = testsOf(sc.id, null)
    return (
      <li key={sc.id}>
        <div className="tree-row">
          {tests.length ? <Caret open={isOpen(sc.id)} onClick={() => toggle(sc.id)} /> : <span className="caret-space" />}
          <NavLink to={`/projects/${sc.project_id}/scenarios/${sc.id}`} className="tree-link" title={sc.name}>
            <ScenarioIcon />
            <span className="tree-name">{sc.name}</span>
            {tests.length > 0 && <span className="tree-count">{tests.length}</span>}
          </NavLink>
        </div>
        {tests.length > 0 && isOpen(sc.id) && <ul>{tests.map((x) => <TestLink key={x.id} x={x} />)}</ul>}
      </li>
    )
  }

  return (
    <aside className="sidebar">
      <nav>
        {role !== 'viewer' && <NavLink to="/my-tests" className="nav-link">{t('nav.myTests')}</NavLink>}
        <NavLink to="/defects" className="nav-link">{t('nav.defects')}</NavLink>

        <div className="nav-section">
          <span>{t('nav.projects')}</span>
          <span className="tree-tools">
            <button type="button" className="icon-btn" title={t('nav.expandAll')} onClick={() => setAll(true)}>⊞</button>
            <button type="button" className="icon-btn" title={t('nav.collapseAll')} onClick={() => setAll(false)}>⊟</button>
          </span>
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
              const loose = scenarios.filter((x) => x.project_id === p.id && !x.cycle_id)
              const hasChildren = pCycles.length > 0 || loose.length > 0
              return (
                <li key={p.id}>
                  <div className="tree-row">
                    {hasChildren ? <Caret open={isOpen(p.id)} onClick={() => toggle(p.id)} /> : <span className="caret-space" />}
                    <NavLink to={`/projects/${p.id}`} end className="tree-link level-1" title={p.name}>
                      <ProjectIcon />
                      <span className="tree-name">{p.name}</span>
                    </NavLink>
                  </div>
                  {hasChildren && isOpen(p.id) && (
                    <ul>
                      {pCycles.map((c) => {
                        const cScen = scenarios.filter((x) => x.cycle_id === c.id)
                        const cTests = testsOf(null, c.id)
                        const has = cScen.length > 0 || cTests.length > 0
                        return (
                          <li key={c.id}>
                            <div className="tree-row">
                              {has ? <Caret open={isOpen(c.id)} onClick={() => toggle(c.id)} /> : <span className="caret-space" />}
                              <NavLink to={`/projects/${p.id}/cycles/${c.id}`} className="tree-link" title={c.name}>
                                <CycleIcon />
                                <span className="tree-name">{c.name}</span>
                              </NavLink>
                            </div>
                            {has && isOpen(c.id) && (
                              <ul>
                                {cScen.map(scenarioNode)}
                                {cTests.map((x) => <TestLink key={x.id} x={x} />)}
                              </ul>
                            )}
                          </li>
                        )
                      })}
                      {loose.map(scenarioNode)}
                    </ul>
                  )}
                </li>
              )
            })}
          </ul>
        )}
      </nav>

      {creating && org && (
        <EntityForm
          title={t('nav.newProject')}
          withUrl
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
