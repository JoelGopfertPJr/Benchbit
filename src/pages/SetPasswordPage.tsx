import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { supabase } from '../lib/supabase'

/** Para utilizadores convidados (ou recuperação): definir a palavra-passe. */
export function SetPasswordPage() {
  const { t } = useTranslation()
  const navigate = useNavigate()
  const [name, setName] = useState('')
  const [password, setPassword] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const { data, error } = await supabase.auth.updateUser({ password, data: name ? { full_name: name } : undefined })
    if (!error && name && data.user) await supabase.from('profiles').update({ full_name: name }).eq('id', data.user.id)
    setBusy(false)
    if (error) return setError(error.message)
    navigate('/', { replace: true })
  }
  return (
    <div className="page narrow">
      <h1>{t('auth.setPassword')}</h1>
      <p className="muted">{t('auth.setPasswordText')}</p>
      <form className="form" onSubmit={submit}>
        <label>{t('auth.fullName')} <span className="muted">({t('common.optional')})</span><input value={name} onChange={(e) => setName(e.target.value)} autoComplete="name" /></label>
        <label>{t('auth.password')}<input type="password" required minLength={6} value={password} onChange={(e) => setPassword(e.target.value)} autoComplete="new-password" /></label>
        {error && <p className="error">{error}</p>}
        <button className="btn primary" disabled={busy}>{t('common.save')}</button>
      </form>
    </div>
  )
}
