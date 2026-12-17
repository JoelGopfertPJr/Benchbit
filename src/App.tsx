import { useTranslation } from 'react-i18next'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Sidebar } from './components/Sidebar'
import { Topbar } from './components/Topbar'
import { AuthProvider, useAuth } from './context/AuthContext'
import { OrgProvider, useOrg } from './context/OrgContext'
import { MembersProvider } from './context/MembersContext'
import { TreeProvider } from './context/TreeContext'
import { DefectPage, DefectsPage } from './pages/DefectsPage'
import { MyTestsPage } from './pages/MyTestsPage'
import { RunPage } from './pages/RunPage'
import { SetPasswordPage } from './pages/SetPasswordPage'
import { TestEditorPage } from './pages/TestEditorPage'
import { AaasListPage, AaasRequestPage } from './pages/AaasPages'
import { AdminPage } from './pages/AdminPage'
import { DashboardPage } from './pages/DashboardPage'
import { HelpPage } from './pages/HelpPage'
import { ReportsPage } from './pages/ReportsPage'
import { LibraryPage } from './pages/LibraryPage'
import { LoginPage } from './pages/LoginPage'
import { MembersPage } from './pages/MembersPage'
import { OnboardingPage } from './pages/OnboardingPage'
import { CyclePage, ProjectPage, ScenarioPage } from './pages/StructurePages'

function Gate() {
  const { t } = useTranslation()
  const { session, loading } = useAuth()
  const org = useOrg()
  if (loading || (session && org.loading)) return <div className="splash">{t('common.loading')}</div>
  if (!session) return <LoginPage />
  if (!org.org) return <OnboardingPage />
  return (
    <TreeProvider>
      <MembersProvider>
      <div className="shell">
        <Topbar />
        <div className="body">
          <Sidebar />
          <main className="main">
            <Routes>
              <Route path="/" element={<DashboardPage />} />
              <Route path="/projects/:projectId" element={<ProjectPage />} />
              <Route path="/projects/:projectId/cycles/:cycleId" element={<CyclePage />} />
              <Route path="/projects/:projectId/scenarios/:scenarioId" element={<ScenarioPage />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/library/:testId" element={<TestEditorPage />} />
              <Route path="/run/:cycleTestId" element={<RunPage />} />
              <Route path="/my-tests" element={<MyTestsPage />} />
              <Route path="/defects" element={<DefectsPage />} />
              <Route path="/defects/:defectId" element={<DefectPage />} />
              <Route path="/set-password" element={<SetPasswordPage />} />
              <Route path="/members" element={<MembersPage />} />
              <Route path="/admin" element={<AdminPage />} />
              <Route path="/reports" element={<ReportsPage />} />
              <Route path="/aaas" element={<AaasListPage />} />
              <Route path="/aaas/:requestId" element={<AaasRequestPage />} />
              <Route path="/help" element={<HelpPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </div>
      </MembersProvider>
    </TreeProvider>
  )
}

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <OrgProvider>
          <Gate />
        </OrgProvider>
      </AuthProvider>
    </BrowserRouter>
  )
}
