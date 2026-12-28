import { BrowserRouter, Link, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './context/AuthContext.tsx';
import { ToastProvider } from './context/ToastContext.tsx';
import AdminLayout from './components/AdminLayout.tsx';
import WelcomePage from './pages/WelcomePage.tsx';
import RegisterPage from './pages/RegisterPage.tsx';
import SuccessPage from './pages/SuccessPage.tsx';
import LoginPage from './pages/LoginPage.tsx';
import ResetPasswordPage from './pages/ResetPasswordPage.tsx';
import DashboardPage from './pages/admin/DashboardPage.tsx';
import RegistrationsPage from './pages/admin/RegistrationsPage.tsx';
import AddMemberPage from './pages/admin/AddMemberPage.tsx';
import MembersPage from './pages/admin/MembersPage.tsx';
import MemberDetailPage from './pages/admin/MemberDetailPage.tsx';
import AttendancePage from './pages/admin/AttendancePage.tsx';
import PlansPage from './pages/admin/PlansPage.tsx';
import PaymentsPage from './pages/admin/PaymentsPage.tsx';
import ExpiryPage from './pages/admin/ExpiryPage.tsx';
import ReportsPage from './pages/admin/ReportsPage.tsx';
import QrCodePage from './pages/admin/QrCodePage.tsx';
import SettingsPage from './pages/admin/SettingsPage.tsx';
import WhatsAppAutomationPage from './pages/admin/WhatsAppAutomationPage.tsx';

export default function App() {
  return (
    <ToastProvider>
      <AuthProvider>
        <BrowserRouter>
          <Routes>
            {/* Public Routes */}
            <Route path="/" element={<WelcomePage />} />
            <Route path="/register" element={<RegisterPage />} />
            <Route path="/success" element={<SuccessPage />} />
            <Route path="/login" element={<LoginPage />} />
            <Route path="/reset-password" element={<ResetPasswordPage />} />

            {/* Protected Admin Routes */}
            <Route path="/admin" element={<AdminLayout />}>
              <Route index element={<DashboardPage />} />
              <Route path="registrations" element={<RegistrationsPage />} />
              <Route path="add-member" element={<AddMemberPage />} />
              <Route path="members" element={<MembersPage />} />
              <Route path="members/:id" element={<MemberDetailPage />} />
              <Route path="attendance" element={<AttendancePage />} />
              <Route path="plans" element={<PlansPage />} />
              <Route path="payments" element={<PaymentsPage />} />
              <Route path="expiry" element={<ExpiryPage />} />
              <Route path="whatsapp" element={<WhatsAppAutomationPage />} />
              <Route path="reports" element={<ReportsPage />} />
              <Route path="qrcode" element={<QrCodePage />} />
              <Route path="settings" element={<SettingsPage />} />
            </Route>

            {/* Fallback */}
            <Route path="*" element={<Navigate to="/" replace />} />
          </Routes>
        </BrowserRouter>
      </AuthProvider>
    </ToastProvider>
  );
}
