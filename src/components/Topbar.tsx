import { useTranslation } from 'react-i18next'
import { NavLink } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { useOrg } from '../context/OrgContext'
import { LANGUAGES } from '../i18n'
import { supabase } from '../lib/supabase'
import { NotificationsBell } from './NotificationsBell'

export function LanguageSwitch() {
  const { i18n, t } = useTranslation()
  const { session } = useAuth()
  const current = i18n.resolvedLanguage ?? 'pt'
  const change = async (lng: string) => {
    await i18n.changeLanguage(lng)
    if (session) await supabase.from('profiles').update({ locale: lng }).eq('id', session.user.id)
  }
  return (
    <div className="lang-switch" role="group" aria-label="Language">
      {LANGUAGES.map((l) => (
        <button key={l} type="button" className={l === current ? 'active' : ''} title={t(`lang.${l}`)} onClick={() => change(l)}>
          {l.toUpperCase()}
        </button>
      ))}
    </div>
  )
}

export function Topbar() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const { org, role, memberships, selectOrg } = useOrg()

  return (
    <header className="topbar">
      <div className="brand">
        <img src="/favicon.svg" alt="" width={26} height={26} />
        <span>BenchBit</span>
        <span className="version">1.4.0</span>
      </div>
      <div className="org">
        {memberships.length > 1 ? (
          <select value={org?.id} onChange={(e) => selectOrg(e.target.value)} aria-label="Empresa">
            {memberships.map((m) => (
              <option key={m.org_id} value={m.org_id}>{m.organizations.name}</option>
            ))}
          </select>
        ) : (
          <strong>{org?.name}</strong>
        )}
        {role && <span className="badge">{t(`roles.${role}`)}</span>}
      </div>
      <nav className="topnav" aria-label={t('nav.main')}>
        <NavLink to="/" end>{t('nav.dashboard')}</NavLink>
        <NavLink to="/aaas">{t('nav.aaas')}</NavLink>
        <NavLink to="/library">{t('nav.library')}</NavLink>
        <NavLink to="/reports">{t('nav.reports')}</NavLink>
        <NavLink to="/members">{t('nav.members')}</NavLink>
        <NavLink to="/admin">{t('nav.admin')}</NavLink>
        <NavLink to="/help">{t('nav.help')}</NavLink>
      </nav>
      <div className="spacer" />
      <NotificationsBell />
      <LanguageSwitch />
      <span className="muted small user">{session?.user.email}</span>
      <button type="button" className="btn ghost small" onClick={() => supabase.auth.signOut()}>{t('auth.signOut')}</button>
    </header>
  )
}
