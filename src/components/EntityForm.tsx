import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import type { TestCycle } from '../lib/types'
import { Modal } from './Modal'

export interface EntityValues {
  name: string
  description: string
  cycle_id?: string | null
  start_date?: string | null
  end_date?: string | null
  app_url?: string | null
}

interface Props {
  title: string
  initial?: Partial<EntityValues>
  /** Mostra o seletor de ciclo (para cenários). */
  cycles?: TestCycle[]
  /** Mostra datas de início e fim (para ciclos). */
  withDates?: boolean
  /** Mostra o URL do sistema em teste (para projetos). */
  withUrl?: boolean
  onSubmit: (values: EntityValues) => Promise<string | null>
  onClose: () => void
}

export function EntityForm({ title, initial, cycles, withDates, withUrl, onSubmit, onClose }: Props) {
  const { t } = useTranslation()
  const [values, setValues] = useState<EntityValues>({
    name: initial?.name ?? '',
    description: initial?.description ?? '',
    cycle_id: initial?.cycle_id ?? null,
    start_date: initial?.start_date ?? null,
    end_date: initial?.end_date ?? null,
    app_url: initial?.app_url ?? '',
  })
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    if (!values.name.trim()) return
    setBusy(true)
    const err = await onSubmit({ ...values, name: values.name.trim() })
    setBusy(false)
    if (err) setError(err)
    else onClose()
  }

  return (
    <Modal title={title} onClose={onClose}>
      <form onSubmit={submit} className="form">
        <label>
          {t('common.name')}
          <input autoFocus required maxLength={200} value={values.name} onChange={(e) => setValues({ ...values, name: e.target.value })} />
        </label>
        <label>
          {t('common.description')} <span className="muted">({t('common.optional')})</span>
          <textarea rows={3} value={values.description} onChange={(e) => setValues({ ...values, description: e.target.value })} />
        </label>
        {cycles && (
          <label>
            {t('entity.cycleOptional')}
            <select value={values.cycle_id ?? ''} onChange={(e) => setValues({ ...values, cycle_id: e.target.value || null })}>
              <option value="">{t('entity.noCycle')}</option>
              {cycles.map((c) => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
          </label>
        )}
        {withUrl && (
          <label>
            {t('entity.appUrl')} <span className="muted">({t('common.optional')})</span>
            <input type="url" placeholder="https://" value={values.app_url ?? ''} onChange={(e) => setValues({ ...values, app_url: e.target.value })} />
            <span className="muted small">{t('entity.appUrlHelp')}</span>
          </label>
        )}
        {withDates && (
          <div className="row">
            <label>
              {t('common.startDate')}
              <input type="date" value={values.start_date ?? ''} onChange={(e) => setValues({ ...values, start_date: e.target.value || null })} />
            </label>
            <label>
              {t('common.endDate')}
              <input type="date" value={values.end_date ?? ''} onChange={(e) => setValues({ ...values, end_date: e.target.value || null })} />
            </label>
          </div>
        )}
        {error && <p className="error">{error}</p>}
        <div className="actions">
          <button type="button" className="btn ghost" onClick={onClose}>{t('common.cancel')}</button>
          <button type="submit" className="btn primary" disabled={busy}>{initial?.name ? t('common.save') : t('common.create')}</button>
        </div>
      </form>
    </Modal>
  )
}
