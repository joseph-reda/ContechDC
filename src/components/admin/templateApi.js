// Requests of the Word template admin (WordTemplatesSection, ChecklistManagementSection).
import { API_URL } from "../../config";

async function readJson(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw Object.assign(new Error(data.error || `Request failed (${response.status})`), { data, status: response.status });
  return data;
}

export async function getJson(path) {
  return readJson(await fetch(`${API_URL}${path}`, { credentials: "include" }));
}

export async function sendJson(path, method = "POST", body) {
  return readJson(await fetch(`${API_URL}${path}`, {
    method,
    credentials: "include",
    headers: body ? { "Content-Type": "application/json" } : {},
    body: body ? JSON.stringify(body) : undefined,
  }));
}

/** Sends a Word file as the raw request body; the original name travels in X-File-Name. */
export async function sendFile(path, file) {
  return readJson(await fetch(`${API_URL}${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) },
    body: file,
  }));
}

export function versionDownloadUrl(versionId) {
  return `${API_URL}/admin/word-templates/versions/${encodeURIComponent(versionId)}/download`;
}

/** Builds a test export of one version with sample data and saves it. */
export async function downloadSampleExport(versionId) {
  const response = await fetch(`${API_URL}/admin/word-templates/versions/${encodeURIComponent(versionId)}/sample`, {
    method: "POST",
    credentials: "include",
  });
  if (!response.ok) await readJson(response);
  const blob = await response.blob();
  const disposition = response.headers.get("content-disposition") || "";
  const name = /filename="([^"]+)"/.exec(disposition)?.[1] || "template-test.docx";
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  return name;
}

export const DEPARTMENT_LABELS = {
  "": "General (all departments)",
  ARCH: "ARCH",
  ST: "ST (Civil)",
  ELECT: "ELECT",
  MECH: "MECH",
  SURV: "SURV",
  MEP: "MEP",
  ELEC: "ELEC",
};

export function describeTemplate(template) {
  if (!template) return "";
  if (template.part === "checklist") return `Checklist ${template.checklistNumber} · ${template.label}`;
  return [
    template.docType,
    template.department ? DEPARTMENT_LABELS[template.department] || template.department : "general",
    template.project || "all projects",
  ].join(" · ");
}

export function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "—";
  return date.toLocaleString(undefined, { year: "numeric", month: "short", day: "2-digit", hour: "2-digit", minute: "2-digit" });
}

export function formatSize(bytes) {
  const value = Number(bytes) || 0;
  if (value < 1024) return `${value} B`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(0)} KB`;
  return `${(value / (1024 * 1024)).toFixed(1)} MB`;
}
