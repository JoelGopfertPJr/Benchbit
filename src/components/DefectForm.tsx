import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useMembers } from '../context/MembersContext'
import { DEFECT_SEVERITIES, memberLabel, type DefectSeverity } from '../lib/types'
import { Modal } from './Modal'

export interface DefectValues {
  title: string
  description: string
  steps_to_reproduce: string
  severity: DefectSeverity
  assigned_to: string | null
}

export function DefectForm({ initial, onSubmit, onClose }: {
  initial: Partial<DefectValues>
  onSubmit: (v: DefectValues) => Promise<string | null>
  onClose: () => void
}) {
  const { t } = useTranslation()
  const { members } = useMembers()
  const [v, setV] = useState<DefectValues>({
    title: initial.title ?? '', description: initial.description ?? '', steps_to_reproduce: initial.steps_to_reproduce ?? '',
    severity: initial.severity ?? 'medium', assigned_to: initial.assigned_to ?? null,
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const err = await onSubmit({ ...v, title: v.title.trim() })
    setBusy(false)
    if (err) setError(err)
    else onClose()
  }
  return (
    <Modal title={t('defects.new')} onClose={onClose}>
      <form className="form" onSubmit={submit}>
        <label>{t('defects.title')}<input autoFocus required maxLength={300} value={v.title} onChange={(e) => setV({ ...v, title: e.target.value })} /></label>
        <label>{t('common.description')}<textarea rows={3} value={v.description} onChange={(e) => setV({ ...v, description: e.target.value })} /></label>
        <label>{t('defects.steps')}<textarea rows={4} value={v.steps_to_reproduce} onChange={(e) => setV({ ...v, steps_to_reproduce: e.target.value })} /></label>
        <div className="row">
          <label>{t('defects.severity')}
            <select value={v.severity} onChange={(e) => setV({ ...v, severity: e.target.value as DefectSeverity })}>
              {DEFECT_SEVERITIES.map((s) => <option key={s} value={s}>{t(`severity.${s}`)}</option>)}
            </select>
          </label>
          <label>{t('defects.assignee')}
            <select value={v.assigned_to ?? ''} onChange={(e) => setV({ ...v, assigned_to: e.target.value || null })}>
              <option value="">{t('plan.unassigned')}</option>
              {members.filter((m) => m.role !== 'viewer').map((m) => <option key={m.user_id} value={m.user_id}>{memberLabel(m)}</option>)}
            </select>
          </label>
        </div>
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button className="btn primary" disabled={busy}>{t('common.create')}</button>
        </div>
      </form>
    </Modal>
  )
}
