// The Document Control navigation, in display order. Every DC screen renders
// its header from this one list, so the entries never drift apart.
export const DC_NAV = [
  { key: "ir", label: "IR", href: "/dc/ir" },
  { key: "cpr", label: "CPR", href: "/dc/cpr" },
  { key: "tr", label: "TR", href: "/dc/tr" },
  { key: "sd", label: "SD", href: "/dc/shopdrawings" },
  { key: "archive", label: "Archive", href: "/dc-archive" },
  { key: "revision", label: "Revision", href: "/dc/revision" },
  { key: "report", label: "Report", href: "/dc/reports" },
];

// The combined IR + CPR + TR page. It is the DC home, reached from the logo.
export const DC_HOME = "/dc/all";

export function dcNavItems(currentKey = "") {
  return DC_NAV.map((item) => ({ ...item, current: item.key === currentKey }));
}
