import { useTranslation } from 'react-i18next'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { Sidebar } from './components/Sidebar'
import { Topbar } from './components/Topbar'
import { AuthProvider, useAuth } from './context/AuthContext'
import { OrgProvider, useOrg } from './context/OrgContext'
import { TreeProvider } from './context/TreeContext'
import { HomePage } from './pages/HomePage'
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
      <div className="shell">
        <Topbar />
        <div className="body">
          <Sidebar />
          <main className="main">
            <Routes>
              <Route path="/" element={<HomePage />} />
              <Route path="/projects/:projectId" element={<ProjectPage />} />
              <Route path="/projects/:projectId/cycles/:cycleId" element={<CyclePage />} />
              <Route path="/projects/:projectId/scenarios/:scenarioId" element={<ScenarioPage />} />
              <Route path="/library" element={<LibraryPage />} />
              <Route path="/members" element={<MembersPage />} />
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </main>
        </div>
      </div>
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
