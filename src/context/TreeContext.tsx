import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react'
import { supabase } from '../lib/supabase'
import type { TestCycle, TestProject, TestScenario } from '../lib/types'
import { useOrg } from './OrgContext'

interface TreeState {
  loading: boolean
  projects: TestProject[]
  cycles: TestCycle[]
  scenarios: TestScenario[]
  reload: () => Promise<void>
}

const TreeContext = createContext<TreeState | null>(null)

/** Carrega a árvore Projeto > Ciclo > Cenário da empresa atual. */
export function TreeProvider({ children }: { children: ReactNode }) {
  const { org } = useOrg()
  const [state, setState] = useState<Omit<TreeState, 'reload'>>({ loading: true, projects: [], cycles: [], scenarios: [] })

  const reload = useCallback(async () => {
    if (!org) return
    const [p, c, s] = await Promise.all([
      supabase.from('test_projects').select('*').eq('org_id', org.id).order('created_at'),
      supabase.from('test_cycles').select('*').eq('org_id', org.id).order('position').order('created_at'),
      supabase.from('test_scenarios').select('*').eq('org_id', org.id).order('position').order('created_at'),
    ])
    for (const r of [p, c, s]) if (r.error) console.error(r.error)
    setState({
      loading: false,
      projects: (p.data ?? []) as TestProject[],
      cycles: (c.data ?? []) as TestCycle[],
      scenarios: (s.data ?? []) as TestScenario[],
    })
  }, [org])

  useEffect(() => {
    void reload()
  }, [reload])

  return <TreeContext.Provider value={{ ...state, reload }}>{children}</TreeContext.Provider>
}

// eslint-disable-next-line react-refresh/only-export-components
export function useTree() {
  const ctx = useContext(TreeContext)
  if (!ctx) throw new Error('useTree fora do TreeProvider')
  return ctx
}
