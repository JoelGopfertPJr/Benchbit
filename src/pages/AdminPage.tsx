import { useState, type FormEvent } from 'react'
import { useTranslation } from 'react-i18next'
import { useOrg } from '../context/OrgContext'
import { supabase } from '../lib/supabase'

export function AdminPage() {
  const { t } = useTranslation()
  const { org, role, reload } = useOrg()
  const [name, setName] = useState(org?.name ?? '')
  const [msg, setMsg] = useState<{ kind: 'error' | 'info'; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  if (!org) return null
  const isAdmin = role === 'org_admin'

  const save = async (e: FormEvent) => {
    e.preventDefault()
    setBusy(true)
    const { error } = await supabase.from('organizations').update({ name: name.trim() }).eq('id', org.id)
    setBusy(false)
    setMsg(error ? { kind: 'error', text: error.message } : { kind: 'info', text: t('library.saved') })
    await reload()
  }

  const uploadLogo = async (file: File) => {
    setBusy(true)
    const ext = file.name.split('.').pop()?.toLowerCase() || 'png'
    const path = `${org.id}/logo-${Date.now()}.${ext}`
    const up = await supabase.storage.from('logos').upload(path, file, { contentType: file.type, upsert: true })
    if (up.error) {
      setBusy(false)
      return setMsg({ kind: 'error', text: up.error.message })
    }
    const url = supabase.storage.from('logos').getPublicUrl(path).data.publicUrl
    const { error } = await supabase.from('organizations').update({ logo_url: url }).eq('id', org.id)
    setBusy(false)
    setMsg(error ? { kind: 'error', text: error.message } : { kind: 'info', text: t('admin.logoSaved') })
    await reload()
  }

  return (
    <div className="page">
      <h1>{t('nav.admin')}</h1>
      {!isAdmin && <p className="muted">{t('admin.onlyAdmins')}</p>}
      <section className="panel">
        <h2>{t('admin.company')}</h2>
        <form className="form" onSubmit={save}>
          <label>{t('onboarding.orgName')}
            <input required minLength={2} maxLength={120} disabled={!isAdmin} value={name} onChange={(e) => setName(e.target.value)} /></label>
          {isAdmin && <div className="actions"><button className="btn primary" disabled={busy}>{t('common.save')}</button></div>}
        </form>
      </section>
      <section className="panel">
        <h2>{t('admin.logo')}</h2>
        <p className="muted small">{t('admin.logoHelp')}</p>
        <div className="logo-row">
          {org.logo_url ? <img className="org-logo" src={org.logo_url} alt="" /> : <div className="org-logo empty">{org.name.slice(0, 2).toUpperCase()}</div>}
          {isAdmin && (
            <label className="upload">
              {t('admin.uploadLogo')}
              <input type="file" accept="image/png,image/jpeg,image/svg+xml,image/webp" hidden onChange={(e) => e.target.files?.[0] && uploadLogo(e.target.files[0])} />
            </label>
          )}
        </div>
      </section>
      <section className="panel">
        <h2>{t('admin.recorder')}</h2>
        <p className="muted small">{t('admin.recorderHelp')}</p>
        <a className="btn ghost small" href="/benchbit-recorder.zip" download>{t('admin.downloadRecorder')}</a>
      </section>
      <section className="panel">
        <h2>{t('admin.sapGui')}</h2>
        <p className="muted small">{t('admin.sapGuiHelp')}</p>
        <a className="btn ghost small" href="/benchbit-sapgui.zip" download>{t('admin.downloadSapGui')}</a>
      </section>
      {msg && <p className={msg.kind}>{msg.text}</p>}
    </div>
  )
}
