import { BrowserRouter, Routes, Route, useNavigate, useLocation, Navigate } from 'react-router-dom';
import AppLayout from '@cloudscape-design/components/app-layout';
import SideNavigation from '@cloudscape-design/components/side-navigation';
import Button from '@cloudscape-design/components/button';
import Box from '@cloudscape-design/components/box';
import SpaceBetween from '@cloudscape-design/components/space-between';
import Spinner from '@cloudscape-design/components/spinner';
import SnapshotsPage from './pages/SnapshotsPage';
import TablesPage from './pages/TablesPage';
import RestoreJobsPage from './pages/RestoreJobsPage';
import {
  isAuthenticated, getLoginUrl, getLogoutUrl,
  parseTokensFromHash, saveTokens, clearToken,
} from './auth';
import { useEffect } from 'react';

function CallbackPage() {
  const navigate = useNavigate();

  useEffect(() => {
    const tokens = parseTokensFromHash();
    if (tokens) {
      saveTokens(tokens.idToken, tokens.expiresIn);
      navigate('/', { replace: true });
    } else {
      navigate('/', { replace: true });
    }
  }, [navigate]);

  return (
    <Box textAlign="center" padding={{ top: 'xxxl' }}>
      <Spinner size="large" />
    </Box>
  );
}

function RequireAuth({ children }: { children: React.ReactNode }) {
  if (!isAuthenticated()) {
    window.location.href = getLoginUrl();
    return (
      <Box textAlign="center" padding={{ top: 'xxxl' }}>
        <Spinner size="large" />
      </Box>
    );
  }
  return <>{children}</>;
}

function Layout() {
  const navigate = useNavigate();
  const location = useLocation();

  const handleLogout = () => {
    clearToken();
    window.location.href = getLogoutUrl();
  };

  return (
    <AppLayout
      navigation={
        <SpaceBetween size="l">
          <SideNavigation
            header={{ text: 'Redshift Backup Manager', href: '/' }}
            activeHref={location.pathname}
            onFollow={e => { e.preventDefault(); navigate(e.detail.href); }}
            items={[
              { type: 'link', text: 'Snapshots', href: '/' },
              { type: 'link', text: 'Restore Jobs', href: '/restore-jobs' },
            ]}
          />
          <Box padding={{ horizontal: 'l' }}>
            <Button onClick={handleLogout} variant="link">Sign out</Button>
          </Box>
        </SpaceBetween>
      }
      content={
        <Routes>
          <Route path="/callback" element={<CallbackPage />} />
          <Route path="/" element={<RequireAuth><SnapshotsPage /></RequireAuth>} />
          <Route path="/snapshots/:snapshotId/tables" element={<RequireAuth><TablesPage /></RequireAuth>} />
          <Route path="/restore-jobs" element={<RequireAuth><RestoreJobsPage /></RequireAuth>} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      }
      toolsHide
    />
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <Layout />
    </BrowserRouter>
  );
}
