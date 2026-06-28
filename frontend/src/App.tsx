import { Suspense } from "react";
import { BrowserRouter } from "react-router-dom";

import ErrorBoundary from "./components/ErrorBoundary";
import SkipNav from "./components/SkipNav";
import { PageTransition } from "./components/ui/PageTransition";
import { Skeleton } from "./components/ui/Skeleton";
import { ToastContainer } from "./components/ui/Toast";
import { AuthProvider } from "./context/AuthContext";
import { useNotifications } from "./hooks/useSocket";
import AppRoutes from "./routes/AppRoutes";

import "./App.css";

function PageLoader() {
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        minHeight: "100vh",
        background: "var(--bg-primary)",
      }}
    >
      <Skeleton width={200} height={4} />
    </div>
  );
}

function NotificationBridge() {
  useNotifications();
  return null;
}

function App() {
  return (
    <ErrorBoundary>
      <AuthProvider>
        <BrowserRouter>
          <SkipNav />
          <NotificationBridge />
          <PageTransition>
            <Suspense fallback={<PageLoader />}>
              <AppRoutes />
            </Suspense>
          </PageTransition>
          <ToastContainer />
        </BrowserRouter>
      </AuthProvider>
    </ErrorBoundary>
  );
}

export default App;
