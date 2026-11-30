import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import DashboardTab from "../components/admin/DashboardTab";
import UsersManagementTab from "../components/admin/UsersManagementTab";
import ProjectsManagementTab from "../components/admin/ProjectsManagementTab";
import DataManagementTab from "../components/admin/DataManagementTab";
import DCModeTab from "../components/admin/DCModeTab";
import { API_URL } from "../config";
import AppLoading from "../components/AppLoading";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "../components/dc/dc-workspace-c.css";
import "./admin-c.css";

const TABS = [
  { id: "dashboard", label: "Dashboard", description: "Priority work and operational status", component: DashboardTab },
  { id: "users", label: "Users", description: "Accounts, roles, and access", component: UsersManagementTab },
  { id: "projects", label: "Projects", description: "Project definitions and counters", component: ProjectsManagementTab },
  { id: "data", label: "Data Setup", description: "Locations, templates, and drawing data", component: DataManagementTab },
  { id: "dc", label: "DC Workspace", description: "Document-control operations", component: DCModeTab },
];

function Toast({ toast, onClose }) {
  if (!toast.show) return null;
  const tone = toast.type === "error" ? "error" : toast.type === "warning" ? "warning" : "success";
  return (
    <div
      role={toast.type === "error" ? "alert" : "status"}
      aria-live={toast.type === "error" ? "assertive" : "polite"}
      aria-atomic="true"
      className={`admin-c__toast admin-c__toast--${tone}`}
    >
      <span aria-hidden="true">{tone === "error" ? "!" : "✓"}</span>
      <span className="admin-c__toastmsg">{toast.message}</span>
      <button type="button" onClick={onClose} aria-label="Close notification">×</button>
    </div>
  );
}

export default function SuperAdminPanel({ onLogout }) {
  const navigate = useNavigate();
  const location = useLocation();
  const requestedTab = location.hash.replace("#", "");
  const activeTab = TABS.some((tab) => tab.id === requestedTab) ? requestedTab : "dashboard";
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [systemInfo, setSystemInfo] = useState(null);
  const [toast, setToast] = useState({ show: false, message: "", type: "" });

  const activeItem = useMemo(() => TABS.find((tab) => tab.id === activeTab) || TABS[0], [activeTab]);
  const ActiveComponent = activeItem.component;

  useEffect(() => {
    const storedUser = JSON.parse(localStorage.getItem("user") || "null");
    if (!storedUser) {
      navigate("/login");
      return;
    }
    if (storedUser.role !== "admin") {
      navigate(storedUser.role === "dc" ? "/dc/all" : "/engineer");
      return;
    }
    setUser(storedUser);

    fetch(`${API_URL}/admin/system-info`, { credentials: "include" })
      .then(async (response) => {
        if (response.status === 401) {
          localStorage.removeItem("user");
          onLogout?.();
          navigate("/login");
          return null;
        }
        if (!response.ok) throw new Error("Failed to load system information");
        return response.json();
      })
      .then((data) => data && setSystemInfo(data))
      .catch((error) => setToast({ show: true, message: error.message, type: "error" }))
      .finally(() => setLoading(false));
  }, [navigate]);

  const selectTab = (tabId) => navigate({ pathname: "/admin", hash: `#${tabId}` });

  async function handleLogout() {
    if (!window.confirm("Are you sure you want to log out?")) return;
    if (onLogout) onLogout();
    else {
      await fetch(`${API_URL}/logout`, { method: "POST", credentials: "include" }).catch(() => {});
      localStorage.removeItem("user");
    }
    navigate("/login");
  }

  if (loading) return <AppLoading />;

  return (
    <main className="dwc admin-c admin-shell">
      <Toast toast={toast} onClose={() => setToast({ show: false, message: "", type: "" })} />

      <header className="dwc__head">
        <a className="dwc__brand" href="/admin" aria-label="Contech administration">
          <svg className="dwc__mark" viewBox="0 0 28 28" aria-hidden="true">
            <rect x="2.5" y="2.5" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M9.5 18.5v-9l9 9v-9" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
          <span>Contech</span>
        </a>

        <nav className="dwc__nav" aria-label="Admin sections">
          {TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              className={`dwc__navlink admin-c__tab ${activeTab === tab.id ? "is-current" : ""}`}
              aria-current={activeTab === tab.id ? "page" : undefined}
              onClick={() => selectTab(tab.id)}
            >
              {tab.label}
            </button>
          ))}
        </nav>

        <span className="dwc__user">
          <span className="dwc__avatar" aria-hidden="true">
            {String(user?.username || "A").slice(0, 1).toUpperCase()}
          </span>
          <span className="dwc__who">
            <strong>{user?.username}</strong>
            <small>Administrator</small>
          </span>
          <button type="button" className="dwc__logout" onClick={() => navigate("/dc/all")} aria-label="Open DC view">
            DC view
          </button>
          <button type="button" className="dwc__logout" onClick={handleLogout}>
            Logout
          </button>
        </span>
      </header>

      <div className="dwc__shell">
        <div className="dwc__intro admin-c__intro">
          <div>
            <h1 className="dwc__title">{activeItem.label}</h1>
            <p className="dwc__sub">{activeItem.description}</p>
          </div>
          <p className="admin-c__meta">
            <span className="admin-c__dot" aria-hidden="true" />
            {systemInfo
              ? `v${systemInfo.version || "—"} · ${systemInfo.environment || "—"} · ${systemInfo.database || "—"}`
              : "System information unavailable"}
          </p>
        </div>

        <section className="admin-content admin-c__content" aria-label={activeItem.label}>
          <ActiveComponent />
        </section>
      </div>
    </main>
  );
}
