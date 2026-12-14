import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitch } from '../components/Topbar'
import { useOrg } from '../context/OrgContext'
import { supabase } from '../lib/supabase'

export function OnboardingPage() {
  const { t } = useTranslation()
  const { reload, selectOrg } = useOrg()
  const [name, setName] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const { data, error } = await supabase.rpc('create_organization', { p_name: name })
    if (error) {
      setError(error.message)
      setBusy(false)
      return
    }
    selectOrg(data as string)
    await reload()
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-head">
          <h1>{t('onboarding.title')}</h1>
          <LanguageSwitch />
        </div>
        <p className="muted">{t('onboarding.text')}</p>
        <form className="form" onSubmit={submit}>
          <label>
            {t('onboarding.orgName')}
            <input autoFocus required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} />
          </label>
          {error && <p className="error">{error}</p>}
          <button className="btn primary block" disabled={busy}>{t('common.create')}</button>
        </form>
        <p className="small center">
          <button type="button" className="link" onClick={() => supabase.auth.signOut()}>{t('auth.signOut')}</button>
        </p>
      </div>
    </div>
  )
}
