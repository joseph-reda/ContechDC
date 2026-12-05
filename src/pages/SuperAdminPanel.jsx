import { useEffect, useMemo, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import DashboardTab from "../components/admin/DashboardTab";
import UsersManagementTab from "../components/admin/UsersManagementTab";
import ProjectsManagementTab from "../components/admin/ProjectsManagementTab";
import DataManagementTab from "../components/admin/DataManagementTab";
import DCModeTab from "../components/admin/DCModeTab";
import OfficeSettingsTab from "../components/admin/OfficeSettingsTab";
import InstancePanel from "../components/admin/InstancePanel";
import { API_URL } from "../config";
import AppLoading from "../components/AppLoading";
import AppHeader from "../components/AppHeader";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "../components/dc/dc-workspace-c.css";
import "./admin-c.css";
import { readStoredUser, removeStored } from "../utils/storage";

const TABS = [
  { id: "dashboard", label: "Dashboard", description: "Priority work and operational status", component: DashboardTab },
  { id: "users", label: "Users", description: "Accounts, roles, and access", component: UsersManagementTab },
  { id: "projects", label: "Projects", description: "Project definitions and counters", component: ProjectsManagementTab },
  { id: "data", label: "Data Setup", description: "Locations, templates, and drawing data", component: DataManagementTab },
  { id: "settings", label: "Settings", description: "Office name, prefixes, logo, features and document types", component: OfficeSettingsTab },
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
  const [loading, setLoading] = useState(true);
  const [systemInfo, setSystemInfo] = useState(null);
  const [toast, setToast] = useState({ show: false, message: "", type: "" });

  const activeItem = useMemo(() => TABS.find((tab) => tab.id === activeTab) || TABS[0], [activeTab]);
  const ActiveComponent = activeItem.component;

  useEffect(() => {
    const storedUser = readStoredUser();
    if (!storedUser) {
      navigate("/login");
      return;
    }
    if (storedUser.role !== "admin") {
      navigate(storedUser.role === "dc" ? "/dc/all" : "/engineer");
      return;
    }

    fetch(`${API_URL}/admin/system-info`, { credentials: "include" })
      .then(async (response) => {
        if (response.status === 401) {
          removeStored("user");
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
      removeStored("user");
    }
    navigate("/login");
  }

  if (loading) return <AppLoading />;

  return (
    <main className="dwc admin-c admin-shell">
      <Toast toast={toast} onClose={() => setToast({ show: false, message: "", type: "" })} />

      <AppHeader
        navLabel="Admin sections"
        items={TABS.map((tab) => ({ key: tab.id, label: tab.label, current: activeTab === tab.id, onClick: () => selectTab(tab.id) }))}
        actions={[{ label: "DC view", ariaLabel: "Open DC view", onClick: () => navigate("/dc/all") }]}
        onLogout={handleLogout}
      />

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

        {activeTab === "dashboard" && <InstancePanel info={systemInfo?.instance} />}

        <section className="admin-content admin-c__content" aria-label={activeItem.label}>
          <ActiveComponent />
        </section>
      </div>
    </main>
  );
}
