/** Sample content for the admin layout concepts (mirrors the live user record shape). */

export const ROLES = ["admin", "dc", "engineer", "head"];
export const DEPARTMENTS = ["ARCH", "Civil", "ELECT", "MECH", "SURV"];
export const REQUEST_TYPES = ["IR", "CPR", "PPIR", "TR", "SD"];

export const ROLE_LABEL = {
  admin: "Administrator",
  dc: "Document controller",
  engineer: "Engineer",
  head: "Department head",
};

/** Short forms that fit inside the form selects. */
export const ROLE_SHORT = {
  admin: "Administrator",
  dc: "Controller",
  engineer: "Engineer",
  head: "Department head",
};

export const DEMO_USERS = [
  { username: "admin", fullname: "System Administrator", role: "admin", department: "ADMIN", types: ["ir", "cpr", "sd"], phone: "" },
  { username: "nehru", fullname: "Nehru Gamal", role: "dc", department: "Civil", types: ["ir", "cpr", "sd"], phone: "+20 10 1234 5678" },
  { username: "civil", fullname: "Civil engineer", role: "engineer", department: "CIVIL", types: ["ir", "cpr"], phone: "" },
  { username: "arch", fullname: "Architect", role: "engineer", department: "ARCH", types: ["ir"], phone: "" },
  { username: "elec", fullname: "Electrical engineer", role: "engineer", department: "ELECT", types: ["ir", "tr"], phone: "" },
  { username: "mep", fullname: "Mechanical engineer", role: "engineer", department: "MECH", types: ["ir", "ppir"], phone: "" },
];

export const DEMO_STATS = [
  { label: "Accounts", value: DEMO_USERS.length, note: "5 engineers · 1 controller" },
  { label: "Projects", value: 2, note: "D6-A6 · D6-A7" },
  { label: "Records", value: 20, note: "12 archived" },
  { label: "Departments", value: 4, note: "ARCH · CIVIL · ELECT · MECH" },
];
