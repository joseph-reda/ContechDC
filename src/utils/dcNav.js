// The Document Control navigation, in display order. Every DC screen renders
// its header from this one list, so the entries never drift apart.
export const DC_NAV = [
  { key: "ir", label: "IR", href: "/dc/ir" },
  { key: "cpr", label: "CPR", href: "/dc/cpr" },
  { key: "tr", label: "TR", href: "/dc/tr" },
  // SD hidden per request. To restore: uncomment this line and the matching
  // route and import in src/App.jsx.
  // { key: "sd", label: "SD", href: "/dc/shopdrawings" },
  { key: "archive", label: "Archive", href: "/dc-archive" },
  { key: "revision", label: "Revision", href: "/dc/revision" },
  { key: "report", label: "Report", href: "/dc/reports" },
];

// The engineer navigation (also used for the head of department).
export const ENGINEER_NAV = [
  { key: "new", label: "New request", href: "/engineer" },
  { key: "records", label: "My records", href: "/engineer-records" },
  { key: "reports", label: "Reports", href: "/engineer/reports" },
];

// The combined IR + CPR + TR page. It is the DC home, reached from the logo.
export const DC_HOME = "/dc/all";
export const ENGINEER_HOME = "/engineer";
export const ADMIN_HOME = "/admin";

// Navigation entries that belong to one document type the office can turn off.
const TYPE_OF_NAV_KEY = { ir: "IR", cpr: "CPR", tr: "TR" };

/**
 * The DC navigation. `documentTypes` ({ IR, CPR, TR } → true/false, from the
 * office settings) hides the page of a type that is turned off, and Revision
 * when both IR and CPR are off (revisions exist only for those two).
 */
export function dcNavItems(currentKey = "", documentTypes = null) {
  const on = (type) => !documentTypes || documentTypes[type] !== false;
  return DC_NAV
    .filter((item) => !TYPE_OF_NAV_KEY[item.key] || on(TYPE_OF_NAV_KEY[item.key]))
    .filter((item) => item.key !== "revision" || on("IR") || on("CPR"))
    .map((item) => ({ ...item, current: item.key === currentKey }));
}

export function engineerNavItems(currentKey = "") {
  return ENGINEER_NAV.map((item) => ({ ...item, current: item.key === currentKey }));
}

export function isEngineerRole(role) {
  return role === "engineer" || role === "head";
}

export function homeFor(role) {
  if (role === "admin") return ADMIN_HOME;
  if (isEngineerRole(role)) return ENGINEER_HOME;
  return DC_HOME;
}
