import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import type { Member } from '../lib/types'
import { useOrg } from './OrgContext'

interface MembersState {
  members: Member[]
  byId: (id: string | null | undefined) => Member | undefined
  reload: () => Promise<void>
}

const MembersContext = createContext<MembersState | null>(null)

export function MembersProvider({ children }: { children: ReactNode }) {
  const { org } = useOrg()
  const [members, setMembers] = useState<Member[]>([])

  const reload = useCallback(async () => {
    if (!org) return
    const { data: rows } = await supabase.from('organization_members').select('user_id, role').eq('org_id', org.id)
    const ids = (rows ?? []).map((r) => r.user_id)
    const { data: profiles } = ids.length
      ? await supabase.from('profiles').select('id, full_name, email').in('id', ids)
      : { data: [] as { id: string; full_name: string | null; email: string | null }[] }
    setMembers(
      (rows ?? []).map((r) => {
        const p = profiles?.find((x) => x.id === r.user_id)
        return { user_id: r.user_id, role: r.role, full_name: p?.full_name ?? null, email: p?.email ?? null }
      }),
    )
  }, [org])

  useEffect(() => {
    void reload()
  }, [reload])

  const byId = (id: string | null | undefined) => members.find((m) => m.user_id === id)
  return <MembersContext.Provider value={{ members, byId, reload }}>{children}</MembersContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useMembers() {
  const ctx = useContext(MembersContext)
  if (!ctx) throw new Error('useMembers fora do MembersProvider')
  return ctx
}
