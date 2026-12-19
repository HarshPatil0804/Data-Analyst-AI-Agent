import { lazy, Suspense, useState } from "react";
import { BrowserRouter, Routes, Route } from "react-router-dom";
import { HomePage } from "./pages/HomePage";
import { ToolPage } from "./pages/ToolPage";
import { HistoryPage } from "./pages/HistoryPage";
import { SplashScreen } from "./components/SplashScreen";
import { ErrorBoundary } from "./components/ErrorBoundary";
import { AuthProvider } from "./contexts/AuthContext";
import { DashboardProvider } from "./contexts/DashboardContext";

const DashboardPage = lazy(() => import("./pages/DashboardPage"));

function App() {
  const [showSplash, setShowSplash] = useState(true);

  return (
    <AuthProvider>
      <DashboardProvider>
        <BrowserRouter>
          {showSplash && <SplashScreen onDone={() => setShowSplash(false)} />}
          <ErrorBoundary>
            <Suspense fallback={<p className="p-6 text-sm">Loading dashboard…</p>}>
              <Routes>
                <Route path="/" element={<HomePage />} />
                <Route path="/app" element={<ToolPage />} />
                <Route path="/dashboard" element={<DashboardPage />} />
                <Route path="/history" element={<HistoryPage />} />
              </Routes>
            </Suspense>
          </ErrorBoundary>
        </BrowserRouter>
      </DashboardProvider>
    </AuthProvider>
  );
}

export default App;
