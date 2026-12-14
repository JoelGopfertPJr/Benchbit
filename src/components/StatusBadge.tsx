import { useTranslation } from 'react-i18next'
import type { DefectSeverity, DefectStatus, RunStatus } from '../lib/types'

export function StatusBadge({ status }: { status: RunStatus }) {
  const { t } = useTranslation()
  return <span className={`status s-${status}`}>{t(`status.${status}`)}</span>
}

export function DefectStatusBadge({ status }: { status: DefectStatus }) {
  const { t } = useTranslation()
  return <span className={`status d-${status}`}>{t(`defectStatus.${status}`)}</span>
}

export function SeverityBadge({ severity }: { severity: DefectSeverity }) {
  const { t } = useTranslation()
  return <span className={`sev sev-${severity}`}>{t(`severity.${severity}`)}</span>
}
