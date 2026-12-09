import { useCallback, useEffect, useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '../context/AuthContext'
import { supabase } from '../lib/supabase'
import type { AppNotification } from '../lib/types'

export function NotificationsBell() {
  const { t } = useTranslation()
  const { session } = useAuth()
  const navigate = useNavigate()
  const [items, setItems] = useState<AppNotification[]>([])
  const [open, setOpen] = useState(false)

  const load = useCallback(async () => {
    if (!session) return
    const { data } = await supabase.from('notifications').select('*').eq('user_id', session.user.id).order('created_at', { ascending: false }).limit(15)
    setItems((data ?? []) as AppNotification[])
  }, [session])

  useEffect(() => {
    void load()
    const id = setInterval(load, 60_000)
    return () => clearInterval(id)
  }, [load])

  const unread = items.filter((n) => !n.read_at).length

  return (
    <div className="bell">
      <button type="button" className="btn ghost small" onClick={() => { setOpen(!open); void load() }} aria-label={t('notifications.title')}>
        🔔{unread > 0 && <span className="dot">{unread}</span>}
      </button>
      {open && (
        <div className="bell-menu" onMouseLeave={() => setOpen(false)}>
          <strong>{t('notifications.title')}</strong>
          {items.length === 0 && <p className="muted small">{t('notifications.empty')}</p>}
          {items.map((n) => (
            <button key={n.id} type="button" className={`bell-item ${n.read_at ? '' : 'unread'}`} onClick={async () => {
              await supabase.from('notifications').update({ read_at: new Date().toISOString() }).eq('id', n.id)
              setOpen(false)
              await load()
              if (n.link) navigate(n.link)
            }}>
              <span>{t(`notifications.${n.kind}`, { name: n.title })}</span>
              <span className="muted tiny">{new Date(n.created_at).toLocaleString()}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  )
}
