import { useTranslation } from 'react-i18next'
import { APP_VERSION } from '../lib/report/build'

export function HelpPage() {
  const { t } = useTranslation()
  const sections = t('help.sections', { returnObjects: true }) as { title: string; text: string }[]
  return (
    <div className="page">
      <div className="title-row"><h1>{t('help.title')}</h1><span className="badge">{t('help.version', { version: APP_VERSION })}</span></div>
      <ol className="help-list">
        {sections.map((s) => (
          <li key={s.title} className="panel"><h2>{s.title}</h2><p>{s.text}</p></li>
        ))}
      </ol>
    </div>
  )
}
