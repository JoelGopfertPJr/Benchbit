import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { CycleTestsPanel } from '../components/CycleTestsPanel'
import { EntityForm } from '../components/EntityForm'
import { useOrg } from '../context/OrgContext'
import { useTree } from '../context/TreeContext'
import { createCycle, createScenario, deleteRow, updateCycle, updateProject, updateScenario } from '../lib/api'
import { canEditStructure, type TestScenario } from '../lib/types'

type Dialog = null | 'edit' | 'newCycle' | 'newScenario'

function Header({ kind, name, description, onEdit, onDelete, crumbs }: {
  kind: string
  name: string
  description: string | null
  onEdit?: () => void
  onDelete?: () => void
  crumbs: { label: string; to: string }[]
}) {
  const { t } = useTranslation()
  return (
    <div className="page-head">
      <div className="crumbs">
        {crumbs.map((c) => (
          <span key={c.to}><Link to={c.to}>{c.label}</Link> / </span>
        ))}
        <span className="kind">{kind}</span>
      </div>
      <div className="title-row">
        <h1>{name}</h1>
        {onEdit && (
          <div className="title-actions">
            <button type="button" className="btn ghost small" onClick={onEdit}>{t('common.edit')}</button>
            <button type="button" className="btn danger small" onClick={onDelete}>{t('common.delete')}</button>
          </div>
        )}
      </div>
      <p className="muted">{description || t('common.noDescription')}</p>
    </div>
  )
}

function ScenarioList({ items }: { items: TestScenario[] }) {
  const { t } = useTranslation()
  if (!items.length) return <p className="muted small">{t('entity.noScenarios')}</p>
  return (
    <div className="card-list">
      {items.map((s) => (
        <Link key={s.id} to={`/projects/${s.project_id}/scenarios/${s.id}`} className="card">
          <span><span className="tree-icon scenario">◆</span> <strong>{s.name}</strong></span>
          {s.description && <span className="muted small">{s.description}</span>}
        </Link>
      ))}
    </div>
  )
}

const fmt = (d: string | null) => (d ? new Date(d + 'T00:00:00').toLocaleDateString() : '—')

export function ProjectPage() {
  const { t } = useTranslation()
  const { projectId } = useParams()
  const navigate = useNavigate()
  const { org, role } = useOrg()
  const { projects, cycles, scenarios, reload, loading } = useTree()
  const [dialog, setDialog] = useState<Dialog>(null)
  const project = projects.find((p) => p.id === projectId)
  if (loading) return <div className="page muted">{t('common.loading')}</div>
  if (!project || !org) return <div className="page muted">404</div>

  const pCycles = cycles.filter((c) => c.project_id === project.id)
  const pScen = scenarios.filter((s) => s.project_id === project.id)
  const editable = canEditStructure(role)

  return (
    <div className="page">
      <Header
        kind={t('entity.project')}
        name={project.name}
        description={project.description}
        crumbs={[]}
        onEdit={editable ? () => setDialog('edit') : undefined}
        onDelete={async () => {
          if (!confirm(t('common.confirmDelete', { name: project.name }))) return
          const err = await deleteRow('test_projects', project.id)
          if (err) return alert(err)
          await reload()
          navigate('/')
        }}
      />

      {project.app_url && <p className="small">{t('entity.appUrl')}: <a href={project.app_url} target="_blank" rel="noreferrer">{project.app_url}</a></p>}

      <section>
        <div className="section-head">
          <h2>{t('entity.cycles')}</h2>
          {editable && <button type="button" className="btn primary small" onClick={() => setDialog('newCycle')}>＋ {t('entity.newCycle')}</button>}
        </div>
        {pCycles.length === 0 ? (
          <p className="muted small">{t('entity.noCycles')}</p>
        ) : (
          <div className="card-list">
            {pCycles.map((c) => (
              <Link key={c.id} to={`/projects/${project.id}/cycles/${c.id}`} className="card">
                <span><span className="tree-icon cycle">●</span> <strong>{c.name}</strong></span>
                <span className="muted small">
                  {fmt(c.start_date)} → {fmt(c.end_date)} · {pScen.filter((s) => s.cycle_id === c.id).length} {t('entity.scenarios').toLowerCase()}
                </span>
              </Link>
            ))}
          </div>
        )}
      </section>

      <section>
        <div className="section-head">
          <h2>{t('nav.unassignedScenarios')}</h2>
          {editable && <button type="button" className="btn ghost small" onClick={() => setDialog('newScenario')}>＋ {t('entity.newScenario')}</button>}
        </div>
        <ScenarioList items={pScen.filter((s) => !s.cycle_id)} />
      </section>

      {dialog === 'edit' && (
        <EntityForm title={t('entity.project')} withUrl initial={{ name: project.name, description: project.description ?? '', app_url: project.app_url }} onClose={() => setDialog(null)}
          onSubmit={async (v) => { const e = await updateProject(project.id, v); if (!e) await reload(); return e }} />
      )}
      {dialog === 'newCycle' && (
        <EntityForm title={t('entity.newCycle')} withDates onClose={() => setDialog(null)}
          onSubmit={async (v) => { const r = await createCycle(org.id, project.id, v, pCycles.length); if (!r.error) await reload(); return r.error }} />
      )}
      {dialog === 'newScenario' && (
        <EntityForm title={t('entity.newScenario')} cycles={pCycles} onClose={() => setDialog(null)}
          onSubmit={async (v) => { const r = await createScenario(org.id, project.id, v, pScen.length); if (!r.error) await reload(); return r.error }} />
      )}
    </div>
  )
}

export function CyclePage() {
  const { t } = useTranslation()
  const { projectId, cycleId } = useParams()
  const navigate = useNavigate()
  const { org, role } = useOrg()
  const { projects, cycles, scenarios, reload, loading } = useTree()
  const [dialog, setDialog] = useState<Dialog>(null)
  const project = projects.find((p) => p.id === projectId)
  const cycle = cycles.find((c) => c.id === cycleId)
  if (loading) return <div className="page muted">{t('common.loading')}</div>
  if (!project || !cycle || !org) return <div className="page muted">404</div>
  const cScen = scenarios.filter((s) => s.cycle_id === cycle.id)
  const editable = canEditStructure(role)

  return (
    <div className="page">
      <Header
        kind={t('entity.cycle')}
        name={cycle.name}
        description={cycle.description}
        crumbs={[{ label: project.name, to: `/projects/${project.id}` }]}
        onEdit={editable ? () => setDialog('edit') : undefined}
        onDelete={async () => {
          if (!confirm(t('common.confirmDelete', { name: cycle.name }))) return
          const err = await deleteRow('test_cycles', cycle.id)
          if (err) return alert(err)
          await reload()
          navigate(`/projects/${project.id}`)
        }}
      />
      <p className="small">{t('common.startDate')}: <strong>{fmt(cycle.start_date)}</strong> · {t('common.endDate')}: <strong>{fmt(cycle.end_date)}</strong></p>
      <section>
        <div className="section-head">
          <h2>{t('entity.scenarios')}</h2>
          {editable && <button type="button" className="btn ghost small" onClick={() => setDialog('newScenario')}>＋ {t('entity.newScenario')}</button>}
        </div>
        <ScenarioList items={cScen} />
      </section>
      <CycleTestsPanel key={cycle.id} projectId={project.id} cycleId={cycle.id} scenarioId={null} />

      {dialog === 'edit' && (
        <EntityForm title={t('entity.cycle')} withDates
          initial={{ name: cycle.name, description: cycle.description ?? '', start_date: cycle.start_date, end_date: cycle.end_date }}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => { const e = await updateCycle(cycle.id, v); if (!e) await reload(); return e }} />
      )}
      {dialog === 'newScenario' && (
        <EntityForm title={t('entity.newScenario')} onClose={() => setDialog(null)}
          onSubmit={async (v) => {
            const r = await createScenario(org.id, project.id, { ...v, cycle_id: cycle.id }, cScen.length)
            if (!r.error) await reload()
            return r.error
          }} />
      )}
    </div>
  )
}

export function ScenarioPage() {
  const { t } = useTranslation()
  const { projectId, scenarioId } = useParams()
  const navigate = useNavigate()
  const { role } = useOrg()
  const { projects, cycles, scenarios, reload, loading } = useTree()
  const [dialog, setDialog] = useState<Dialog>(null)
  const project = projects.find((p) => p.id === projectId)
  const scenario = scenarios.find((s) => s.id === scenarioId)
  if (loading) return <div className="page muted">{t('common.loading')}</div>
  if (!project || !scenario) return <div className="page muted">404</div>
  const cycle = cycles.find((c) => c.id === scenario.cycle_id)
  const pCycles = cycles.filter((c) => c.project_id === project.id)
  const crumbs = [{ label: project.name, to: `/projects/${project.id}` }]
  if (cycle) crumbs.push({ label: cycle.name, to: `/projects/${project.id}/cycles/${cycle.id}` })

  return (
    <div className="page">
      <Header
        kind={t('entity.scenario')}
        name={scenario.name}
        description={scenario.description}
        crumbs={crumbs}
        onEdit={canEditStructure(role) ? () => setDialog('edit') : undefined}
        onDelete={async () => {
          if (!confirm(t('common.confirmDelete', { name: scenario.name }))) return
          const err = await deleteRow('test_scenarios', scenario.id)
          if (err) return alert(err)
          await reload()
          navigate(cycle ? `/projects/${project.id}/cycles/${cycle.id}` : `/projects/${project.id}`)
        }}
      />
      <CycleTestsPanel key={scenario.id} projectId={project.id} cycleId={scenario.cycle_id} scenarioId={scenario.id} />
      {dialog === 'edit' && (
        <EntityForm title={t('entity.scenario')} cycles={pCycles}
          initial={{ name: scenario.name, description: scenario.description ?? '', cycle_id: scenario.cycle_id }}
          onClose={() => setDialog(null)}
          onSubmit={async (v) => { const e = await updateScenario(scenario.id, v); if (!e) await reload(); return e }} />
      )}
    </div>
  )
}
