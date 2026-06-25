
import "./styles/global-polish.css";
import "./index.css";

import { StrictMode }              from "react";
import { createRoot }              from "react-dom/client";
import { QueryClientProvider }     from "@tanstack/react-query";
import { ReactQueryDevtools }      from "@tanstack/react-query-devtools";
import { ThemeProvider }           from "./context/ThemeContext";
import { queryClient }             from "./lib/queryClient";
import AgeGate                     from "./components/AgeGate";
import CookieBanner                from "./components/CookieBanner";
import App                         from "./App.tsx";

const SENTRY_DSN = import.meta.env.VITE_SENTRY_DSN as string | undefined;

if (SENTRY_DSN) {
  import("@sentry/react")
    .then((Sentry) => {
      Sentry.init({
        dsn:         SENTRY_DSN,
        environment: import.meta.env.MODE,
        release:     import.meta.env.VITE_SENTRY_RELEASE as string | undefined,
        tracesSampleRate: import.meta.env.PROD ? 0.1 : 1.0,
        sendDefaultPii: false,
        ignoreErrors: [
          "ResizeObserver loop limit exceeded",
          "Network request failed",
          "Load failed",
          "Failed to fetch",
          /^AbortError/,
        ],
        integrations: [
          Sentry.browserTracingIntegration(),
        ],
      });
    })
    .catch(() => {
    });
}


const container = document.getElementById("root");
if (!container) throw new Error("Root element #root not found in index.html");

createRoot(container).render(
  <StrictMode>
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AgeGate>
          <App />
          <CookieBanner />
        </AgeGate>
      </ThemeProvider>
      {import.meta.env.DEV && (
        <ReactQueryDevtools initialIsOpen={false} />
      )}
    </QueryClientProvider>
  </StrictMode>
);
