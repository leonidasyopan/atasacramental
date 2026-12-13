import { Routes, Route, Navigate } from 'react-router-dom';
import { useAuth } from './hooks/useAuth';
import LoginPage from './pages/LoginPage';
import DeniedPage from './pages/DeniedPage';
import DashboardPage from './pages/DashboardPage';
import AtaFormPage from './pages/AtaFormPage';
import AtaHistoryPage from './pages/AtaHistoryPage';
import SimpleAttendancePage from './pages/SimpleAttendancePage';
import DetailedAttendancePage from './pages/DetailedAttendancePage';
import AttendanceHistoryPage from './pages/AttendanceHistoryPage';
import AdminUsersPage from './pages/admin/AdminUsersPage';
import AdminUnitsPage from './pages/admin/AdminUnitsPage';
import AdminMembersPage from './pages/admin/AdminMembersPage';
import AdminAllUsersPage from './pages/admin/AdminAllUsersPage';
import SpeakersPage from './pages/SpeakersPage';
import ProtectedRoute from './components/layout/ProtectedRoute';
import AtaDigitalPage from './pages/AtaDigitalPage';
import McpPage from './pages/McpPage';

function LoadingScreen() {
  return (
    <div className="auth-screen">
      <div className="auth-card">
        <div className="auth-spinner-large" />
        <p className="auth-loading-text">Carregando...</p>
      </div>
    </div>
  );
}

export default function App() {
  const { authState, firebaseUser } = useAuth();

  if (authState === 'loading') return <LoadingScreen />;

  return (
    <Routes>
      <Route path="/login" element={<LoginPage />} />
      <Route path="/denied" element={<DeniedPage />} />

      <Route path="/p/:unitId/programa/:date" element={<AtaDigitalPage routeMode="programa" />} />
      <Route path="/p/:unitId/historico/:id" element={<AtaDigitalPage routeMode="historico" />} />

      <Route element={<ProtectedRoute />}>
        <Route path="/frequencia/simples" element={<SimpleAttendancePage />} />
        <Route path="/conectar-ia" element={<McpPage key={firebaseUser?.uid} />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['user', 'admin', 'superadmin']} />}>
        <Route path="/" element={<DashboardPage />} />
        <Route path="/programa/:date" element={<AtaFormPage routeMode="programa" />} />
        <Route path="/historico" element={<AtaHistoryPage />} />
        <Route path="/historico/:id" element={<Navigate to="editar" replace />} />
        <Route path="/historico/:id/editar" element={<AtaFormPage editMode />} />
        <Route path="/frequencia/detalhado" element={<DetailedAttendancePage />} />
        <Route path="/frequencia/historico" element={<AttendanceHistoryPage />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['user', 'music', 'admin', 'superadmin']} />}>
        <Route path="/discursantes" element={<SpeakersPage />} />
      </Route>

      <Route element={<ProtectedRoute allowedRoles={['admin', 'superadmin']} />}>
        <Route path="/admin/unit" element={<AdminUnitsPage />} />
        <Route path="/admin/members" element={<AdminMembersPage />} />
      </Route>

      <Route element={<ProtectedRoute requireSuperAdmin />}>
        <Route path="/admin/allowed-users" element={<AdminUsersPage />} />
        <Route path="/admin/users" element={<AdminAllUsersPage />} />
      </Route>

      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
