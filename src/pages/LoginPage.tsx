import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { LanguageSwitch } from '../components/Topbar'
import { supabase } from '../lib/supabase'

export function LoginPage() {
  const { t, i18n } = useTranslation()
  const [mode, setMode] = useState<'signIn' | 'signUp'>('signIn')
  const [email, setEmail] = useState('')
  const [password, setPassword] = useState('')
  const [fullName, setFullName] = useState('')
  const [busy, setBusy] = useState(false)
  const [message, setMessage] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)

  const submit = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    setMessage(null)
    if (mode === 'signIn') {
      const { error } = await supabase.auth.signInWithPassword({ email, password })
      if (error) setMessage({ kind: 'error', text: error.message === 'Invalid login credentials' ? t('auth.invalid') : error.message })
    } else {
      const { data, error } = await supabase.auth.signUp({
        email,
        password,
        options: { data: { full_name: fullName, locale: i18n.resolvedLanguage }, emailRedirectTo: window.location.origin },
      })
      if (error) setMessage({ kind: 'error', text: error.message })
      else if (!data.session) setMessage({ kind: 'info', text: t('auth.checkEmail') })
    }
    setBusy(false)
  }

  return (
    <div className="auth-page">
      <div className="auth-card">
        <div className="auth-head">
          <div className="brand big">
            <img src="/favicon.svg" alt="" width={36} height={36} />
            <span>BenchBit</span>
          </div>
          <LanguageSwitch />
        </div>
        <p className="muted">{t('app.tagline')}</p>
        <form className="form" onSubmit={submit}>
          {mode === 'signUp' && (
            <label>
              {t('auth.fullName')}
              <input required value={fullName} onChange={(e) => setFullName(e.target.value)} autoComplete="name" />
            </label>
          )}
          <label>
            {t('auth.email')}
            <input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} autoComplete="email" />
          </label>
          <label>
            {t('auth.password')}
            <input
              type="password"
              required
              minLength={6}
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete={mode === 'signIn' ? 'current-password' : 'new-password'}
            />
          </label>
          {message && <p className={message.kind}>{message.text}</p>}
          <button className="btn primary block" disabled={busy}>{t(`auth.${mode}`)}</button>
        </form>
        {mode === 'signIn' && (
          <p className="small center">
            <button type="button" className="link" onClick={async () => {
              if (!email) return setMessage({ kind: 'error', text: t('auth.email') + '?' })
              const { error } = await supabase.auth.resetPasswordForEmail(email, { redirectTo: `${window.location.origin}/set-password` })
              setMessage(error ? { kind: 'error', text: error.message } : { kind: 'info', text: t('auth.resetSent') })
            }}>{t('auth.forgot')}</button>
          </p>
        )}
        <p className="small center">
          {mode === 'signIn' ? t('auth.noAccount') : t('auth.haveAccount')}{' '}
          <button type="button" className="link" onClick={() => { setMode(mode === 'signIn' ? 'signUp' : 'signIn'); setMessage(null) }}>
            {t(mode === 'signIn' ? 'auth.signUp' : 'auth.signIn')}
          </button>
        </p>
      </div>
    </div>
  )
}
