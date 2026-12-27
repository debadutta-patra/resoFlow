import React from 'react';
import { BrowserRouter, Routes, Route, Navigate } from 'react-router-dom';
import { AuthProvider, useAuth } from './context/AuthContext';
import { RunsProvider } from './context/RunsContext';
import Login from './pages/Login';

import Register from './pages/Register';
import Dashboard from './pages/Dashboard';
import { AdminRoute } from './components/AdminRoute';
import Layout from './components/Layout';
import { SignInAgain } from './components/SignInAgain';
import { lazyPage } from './lib/lazyPage';

const AdminDashboard = lazyPage(() => import('./pages/AdminDashboard'));
const ProjectDetails = lazyPage(() => import('./pages/ProjectDetails'));
const SpectraAnalysis = lazyPage(() => import('./pages/SpectraAnalysis'));
const AnalysisDetails = lazyPage(() => import('./pages/AnalysisDetails'));
const AnalysisReport = lazyPage(() => import('./pages/AnalysisReport'));
const StructureViewerPage = lazyPage(() => import('./pages/StructureViewer'));
const ProcessingRuns = lazyPage(() => import('./pages/ProcessingRuns'));
const ProcessingRunPage = lazyPage(() => import('./pages/ProcessingRun'));

const ProtectedRoute = ({ children }: { children: React.ReactNode }) => {
  const { isAuthenticated, isLoading } = useAuth();
  
  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center">Loading...</div>;
  }
  
  if (!isAuthenticated) {
    return <Navigate to="/login" replace />;
  }

  return <>{children}</>;
};

const PublicRoute = ({ children }: { children: React.ReactNode }) => {
  const { isAuthenticated, isLoading } = useAuth();
  
  if (isLoading) {
    return <div className="min-h-screen flex items-center justify-center">Loading...</div>;
  }
  
  if (isAuthenticated) {
    return <Navigate to="/dashboard" replace />;
  }

  return <>{children}</>;
};

const AppRoutes = () => {
  return (
    <Routes>
      <Route path="/" element={<Navigate to="/dashboard" replace />} />
      <Route path="/login" element={
        <PublicRoute>
          <Login />
        </PublicRoute>
      } />
      <Route path="/register" element={
        <PublicRoute>
          <Register />
        </PublicRoute>
      } />
      <Route path="/dashboard" element={
        <ProtectedRoute>
          <Layout>
            <Dashboard />
          </Layout>
        </ProtectedRoute>
      } />
      <Route path="/projects/:projectUuid" element={
        <ProtectedRoute>
          <Layout>
            <ProjectDetails />
          </Layout>
        </ProtectedRoute>
      } />
      <Route path="/projects/:projectUuid/spectra/:spectrumUuid" element={
        <ProtectedRoute>
          <Layout>
            <SpectraAnalysis />
          </Layout>
        </ProtectedRoute>
      } />
      <Route path="/projects/:projectUuid/analysis/:analysisUuid" element={
        <ProtectedRoute>
          <Layout>
            <AnalysisDetails />
          </Layout>
        </ProtectedRoute>
      } />
      <Route path="/projects/:projectUuid/analysis/:analysisUuid/report" element={
        <ProtectedRoute>
          <AnalysisReport />
        </ProtectedRoute>
      } />
      <Route path="/projects/:projectUuid/structure" element={
        <ProtectedRoute>
          <Layout>
            <StructureViewerPage />
          </Layout>
        </ProtectedRoute>
      } />
      <Route path="/projects/:projectUuid/processing" element={
        <ProtectedRoute>
          <Layout>
            <ProcessingRuns />
          </Layout>
        </ProtectedRoute>
      } />
      <Route path="/projects/:projectUuid/processing/:runUuid" element={
        <ProtectedRoute>
          <Layout>
            <ProcessingRunPage />
          </Layout>
        </ProtectedRoute>
      } />
      <Route path="/admin" element={
        <AdminRoute>
          <Layout>
            <AdminDashboard />
          </Layout>
        </AdminRoute>
      } />
    </Routes>
  );
};

function App() {

  return (
    <AuthProvider>
      <RunsProvider>
        <BrowserRouter>
          <AppRoutes />
        </BrowserRouter>
      </RunsProvider>
      <SignInAgain />
    </AuthProvider>
  );
}


export default App;
