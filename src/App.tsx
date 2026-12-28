import { lazy } from 'react';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import { AuthProvider } from './contexts/AuthContext';
import { DataProvider } from './contexts/DataContext';
import { ToastProvider } from './components/ui';
import ProtectedRoute from './components/ProtectedRoute';
import Shell from './components/Shell';
import Login from './pages/Login';
import CommandCenter from './pages/CommandCenter';

const Explorer = lazy(() => import('./pages/Explorer'));
const Inspector = lazy(() => import('./pages/Inspector'));
const ReviewStudio = lazy(() => import('./pages/ReviewStudio'));
const Report = lazy(() => import('./pages/Report'));
const Submit = lazy(() => import('./pages/Submit'));
const Settings = lazy(() => import('./pages/Settings'));
const Audit = lazy(() => import('./pages/Audit'));

export default function App() {
  return (
    <BrowserRouter>
      <AuthProvider>
        <DataProvider>
          <ToastProvider>
            <Routes>
              <Route path="/login" element={<Login />} />
              <Route element={<ProtectedRoute><Shell /></ProtectedRoute>}>
                <Route index element={<CommandCenter />} />
                <Route path="explorer" element={<Explorer />} />
                <Route path="inspect" element={<Inspector />} />
                <Route path="inspect/:id" element={<Inspector />} />
                <Route path="review" element={<ReviewStudio />} />
                <Route path="report" element={<Report />} />
                <Route path="submit" element={<Submit />} />
                <Route path="settings" element={<Settings />} />
                <Route path="audit" element={<Audit />} />
              </Route>
              <Route path="*" element={<Navigate to="/" replace />} />
            </Routes>
          </ToastProvider>
        </DataProvider>
      </AuthProvider>
    </BrowserRouter>
  );
}
