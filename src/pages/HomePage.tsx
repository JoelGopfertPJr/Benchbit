import { useTranslation } from 'react-i18next'
import { Link } from 'react-router-dom'
import { useTree } from '../context/TreeContext'

export function HomePage() {
  const { t } = useTranslation()
  const { projects, cycles, scenarios } = useTree()
  return (
    <div className="page">
      <h1>{t('home.welcome')}</h1>
      <p className="muted lead">{t('home.intro')}</p>
      <div className="stats">
        <div className="stat"><span className="num">{projects.length}</span><span>{t('home.projects')}</span></div>
        <div className="stat"><span className="num">{cycles.length}</span><span>{t('home.cycles')}</span></div>
        <div className="stat"><span className="num">{scenarios.length}</span><span>{t('home.scenarios')}</span></div>
      </div>
      {projects.length > 0 && (
        <div className="card-list">
          {projects.map((p) => (
            <Link key={p.id} to={`/projects/${p.id}`} className="card">
              <strong>{p.name}</strong>
              <span className="muted small">
                {cycles.filter((c) => c.project_id === p.id).length} {t('entity.cycles').toLowerCase()} ·{' '}
                {scenarios.filter((s) => s.project_id === p.id).length} {t('entity.scenarios').toLowerCase()}
              </span>
            </Link>
          ))}
        </div>
      )}
    </div>
  )
}
