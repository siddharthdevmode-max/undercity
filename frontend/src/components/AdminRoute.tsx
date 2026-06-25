import { Navigate } from 'react-router-dom';
import { useAuth } from '../hooks/useAuth';
import Shell from './Shell';
import '../styles/Admin.css';

interface Props {
  children: React.ReactNode;
}

export default function AdminRoute({ children }: Props) {
  const { user, loading } = useAuth();

  if (loading) {
    return (
      <div className="loading-screen" role="status" aria-live="polite">
        <div className="loading-text">Entering Undercity...</div>
      </div>
    );
  }

  if (!user) {
    return <Navigate to="/login" replace />;
  }

  if (!user.onboardingCompleted) {
    return <Navigate to="/onboarding" replace />;
  }

  const hasAccess = user.isAdmin === true || user.isDeveloper === true;

  if (!hasAccess) {
    return (
      <Shell>
        <div className="forbidden-page">
          <div className="forbidden-card">
            <div className="forbidden-code">403</div>
            <h1 className="forbidden-title">ACCESS DENIED</h1>
            <p className="forbidden-message">
              This area is restricted to administrators. If you believe this is
              an error, contact support.
            </p>
            <a href="/home" className="forbidden-link">← Back to Home</a>
          </div>
        </div>
      </Shell>
    );
  }

  return <>{children}</>;
}
