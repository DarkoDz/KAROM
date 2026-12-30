import React from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider, useAuth } from './contexts/AuthContext.tsx';
import { LanguageProvider } from './contexts/LanguageContext.tsx';
import { ThemeProvider } from './contexts/ThemeContext.tsx';
import { Layout } from './components/Layout.tsx';
import { LoginPage } from './pages/LoginPage.tsx';
import { OverviewPage } from './pages/OverviewPage.tsx';
import { RulesPage } from './pages/RulesPage.tsx';
import { PunishmentsPage } from './pages/PunishmentsPage.tsx';
import { CasesPage } from './pages/CasesPage.tsx';
import { ReportsPage } from './pages/ReportsPage.tsx';
import { DiscordConfigPage } from './pages/DiscordConfigPage.tsx';
import { EmbedEditorPage } from './pages/EmbedEditorPage.tsx';
import { SettingsPage } from './pages/SettingsPage.tsx';
import { AiConfigPage } from './pages/AiConfigPage.tsx';
import { AiAdminPage } from './pages/AiAdminPage.tsx';
import { AiFeedbackPage } from './pages/AiFeedbackPage.tsx';
import { CommunityPage } from './pages/CommunityPage.tsx';
import { MembersPage } from './pages/MembersPage.tsx';
import { SecurityPage } from './pages/SecurityPage.tsx';

function ProtectedRoute({ children }: { children: React.ReactNode }) {
  const { admin, loading } = useAuth();
  if (loading) {
    return (
      <div className="min-h-screen bg-[#07080a] flex items-center justify-center text-sm text-zinc-400">
        Verifying session...
      </div>
    );
  }
  if (!admin) {
    return <Navigate to="/login" replace />;
  }
  return <>{children}</>;
}

export function App() {
  return (
    <AuthProvider>
      <ThemeProvider>
        <LanguageProvider>
          <BrowserRouter>
        <Routes>
          <Route path="/login" element={<LoginPage />} />
          <Route
            path="/"
            element={
              <ProtectedRoute>
                <Layout />
              </ProtectedRoute>
            }
          >
            <Route index element={<OverviewPage />} />
            <Route path="ai-admin" element={<AiAdminPage />} />
            <Route path="members" element={<MembersPage />} />
            <Route path="feedback" element={<AiFeedbackPage />} />
            <Route path="community" element={<CommunityPage />} />
            <Route path="rules" element={<RulesPage />} />
            <Route path="punishments" element={<PunishmentsPage />} />
            <Route path="cases" element={<CasesPage />} />
            <Route path="reports" element={<ReportsPage />} />
            <Route path="discord-config" element={<DiscordConfigPage />} />
            <Route path="embed-editor" element={<EmbedEditorPage />} />
            <Route path="ai-config" element={<AiConfigPage />} />
            <Route path="settings" element={<SettingsPage />} />
            <Route path="security" element={<SecurityPage />} />
          </Route>
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
          </BrowserRouter>
        </LanguageProvider>
      </ThemeProvider>
    </AuthProvider>
  );
}
export default App;
