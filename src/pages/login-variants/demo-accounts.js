// Accounts that exist only in the public demo database (synthetic data).
// Shown on the sign-in page when the build sets VITE_DEMO. A link to
// /login?as=<key> signs straight in as that account.
export const DEMO_PASSWORD = "Demo@2026";

export const DEMO_ACCOUNTS = [
  { key: "admin", role: "Administrator", username: "admin.demo" },
  { key: "dc", role: "Document controller", username: "dc.demo" },
  { key: "engineer", role: "Engineer", username: "engineer.demo" },
];
