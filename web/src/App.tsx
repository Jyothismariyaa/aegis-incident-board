import { Navigate, Route, Routes } from 'react-router-dom';
import { useAuth } from './lib/auth';
import { Layout } from './components/Layout';
import { LoginPage } from './pages/LoginPage';
import { BoardPage } from './pages/BoardPage';
import { DashboardPage } from './pages/DashboardPage';
import { IncidentPage } from './pages/IncidentPage';
import { ReportPage } from './pages/ReportPage';
import { MetricsPage } from './pages/MetricsPage';
import { StatusPage } from './pages/StatusPage';
import { WebhooksPage } from './pages/WebhooksPage';

export function App() {
  const { user, loading } = useAuth();

  if (loading) return <div className="center-msg">Loading…</div>;
  if (!user) {
    return (
      <Routes>
        <Route path="*" element={<LoginPage />} />
      </Routes>
    );
  }

  return (
    <Routes>
      <Route element={<Layout />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/board" element={<BoardPage />} />
        <Route path="/incidents/:id" element={<IncidentPage />} />
        <Route path="/incidents/:id/report" element={<ReportPage />} />
        <Route path="/metrics" element={<MetricsPage />} />
        <Route path="/status" element={<StatusPage />} />
        {user.role === 'ADMIN' && <Route path="/settings/webhooks" element={<WebhooksPage />} />}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Route>
    </Routes>
  );
}
