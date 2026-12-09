import { useTranslation } from 'react-i18next'

export function LibraryPage() {
  const { t } = useTranslation()
  return (
    <div className="page">
      <h1>{t('nav.library')}</h1>
      <div className="placeholder">{t('entity.testsComing')}</div>
    </div>
  )
}
