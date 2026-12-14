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
  app_url: string | null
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

export type AppType = 'web' | 'sap_fiori' | 'sap_gui'
export type RunStatus = 'not_run' | 'in_progress' | 'passed' | 'failed' | 'blocked'
export type StepStatus = 'not_run' | 'passed' | 'failed' | 'blocked'
export type DefectStatus = 'open' | 'in_progress' | 'fixed' | 'retest' | 'closed' | 'rejected'
export type DefectSeverity = 'low' | 'medium' | 'high' | 'critical'

export const DEFECT_STATUSES: DefectStatus[] = ['open', 'in_progress', 'fixed', 'retest', 'closed', 'rejected']
export const DEFECT_SEVERITIES: DefectSeverity[] = ['low', 'medium', 'high', 'critical']
export const APP_TYPES: AppType[] = ['web', 'sap_fiori', 'sap_gui']

export interface Test {
  id: string
  org_id: string
  project_id: string
  name: string
  description: string | null
  app_type: AppType
  app_url: string | null
  updated_at: string
}

export interface TestStep {
  id: string
  test_id: string
  position: number
  action: string
  expected_result: string | null
  assigned_to: string | null
  automation: import('./recorder').Automation | null
  screenshot_path: string | null
}

export interface CycleTest {
  id: string
  org_id: string
  project_id: string
  cycle_id: string | null
  scenario_id: string | null
  test_id: string
  assigned_to: string | null
  position: number
  status: RunStatus
  last_run_id: string | null
  tests?: { name: string; app_type: AppType; app_url: string | null }
}

export interface TestRun {
  id: string
  cycle_test_id: string
  executed_by: string | null
  status: RunStatus
  started_at: string
  finished_at: string | null
}

export interface RunStep {
  id: string
  run_id: string
  step_id: string | null
  position: number
  action: string
  expected_result: string | null
  status: StepStatus
  actual_result: string | null
  executed_at: string | null
  assigned_to: string | null
  automation: import('./recorder').Automation | null
}

export interface Evidence {
  id: string
  run_step_id: string
  storage_path: string
  file_name: string | null
  kind: string
}

export interface Defect {
  id: string
  org_id: string
  project_id: string
  number: number
  cycle_test_id: string | null
  run_id: string | null
  run_step_id: string | null
  title: string
  description: string | null
  steps_to_reproduce: string | null
  severity: DefectSeverity
  status: DefectStatus
  assigned_to: string | null
  reported_by: string | null
  created_at: string
}

export interface Member {
  user_id: string
  role: OrgRole
  full_name: string | null
  email: string | null
}

export interface AppNotification {
  id: string
  kind: string
  title: string
  link: string | null
  read_at: string | null
  created_at: string
}

export const canExecute = (role: OrgRole | null) => role === 'org_admin' || role === 'test_manager' || role === 'tester'
export const memberLabel = (m?: Member | null) => (m ? m.full_name || m.email || '—' : '—')
