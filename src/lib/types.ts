export type OrgRole = 'org_admin' | 'test_manager' | 'tester' | 'viewer'

export interface Organization {
  id: string
  name: string
  logo_url: string | null
}

export interface Membership {
  org_id: string
  role: OrgRole
  organizations: Organization
}

export interface TestProject {
  id: string
  org_id: string
  name: string
  description: string | null
  created_at: string
}

export interface TestCycle {
  id: string
  org_id: string
  project_id: string
  name: string
  description: string | null
  start_date: string | null
  end_date: string | null
  position: number
}

export interface TestScenario {
  id: string
  org_id: string
  project_id: string
  cycle_id: string | null
  name: string
  description: string | null
  position: number
}

export const canEditStructure = (role: OrgRole | null) => role === 'org_admin' || role === 'test_manager'
