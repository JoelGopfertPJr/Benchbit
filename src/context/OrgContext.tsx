import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import type { Membership, Organization, OrgRole } from '../lib/types'
import { useAuth } from './AuthContext'

interface OrgState {
  loading: boolean
  memberships: Membership[]
  org: Organization | null
  role: OrgRole | null
  selectOrg: (id: string) => void
  reload: () => Promise<void>
}

const OrgContext = createContext<OrgState | null>(null)
const STORAGE_KEY = 'benchbit.org'

export function OrgProvider({ children }: { children: ReactNode }) {
  const { session } = useAuth()
  const [loading, setLoading] = useState(true)
  const [memberships, setMemberships] = useState<Membership[]>([])
  const [orgId, setOrgId] = useState<string | null>(() => localStorage.getItem(STORAGE_KEY))

  const reload = useCallback(async () => {
    if (!session) {
      setMemberships([])
      setLoading(false)
      return
    }
    setLoading(true)
    const { data, error } = await supabase
      .from('organization_members')
      .select('org_id, role, organizations(id, name, logo_url)')
      .eq('user_id', session.user.id)
      .order('created_at')
    if (error) console.error(error)
    setMemberships((data ?? []) as unknown as Membership[])
    setLoading(false)
  }, [session])

  useEffect(() => {
    void reload()
  }, [reload])

  const current = memberships.find((m) => m.org_id === orgId) ?? memberships[0] ?? null

  const selectOrg = (id: string) => {
    localStorage.setItem(STORAGE_KEY, id)
    setOrgId(id)
  }

  return (
    <OrgContext.Provider
      value={{ loading, memberships, org: current?.organizations ?? null, role: current?.role ?? null, selectOrg, reload }}
    >
      {children}
    </OrgContext.Provider>
  )
}

// eslint-disable-next-line react-refresh/only-export-components
export function useOrg() {
  const ctx = useContext(OrgContext)
  if (!ctx) throw new Error('useOrg fora do OrgProvider')
  return ctx
}
