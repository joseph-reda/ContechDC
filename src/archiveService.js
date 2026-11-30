// ---------------------------------------------------------------------------
// Copy All / Archive All for ONE table of the Document Control pages.
// A table holds the records that share the same type, department and project.
// The ids of the records the table shows travel with that triple; the server
// rejects the whole request if any id belongs to another type, department or
// project, so a bulk action can never reach outside its table. A group has two
// tables: the normal requests and the revisions ("kind"), and they never mix.
// ---------------------------------------------------------------------------

export function groupActionPayload(table, extra = {}) {
  return {
    requestType: table.type,
    kind: table.kind || "normal",
    department: table.department,
    project: table.project,
    ids: table.items.map((item) => item.uniqueId || item.id).filter(Boolean),
    ...extra,
  };
}

async function postGroupAction(apiUrl, path, table, extra = {}) {
  const response = await fetch(`${apiUrl}${path}`, {
    method: "POST",
    credentials: "include",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(groupActionPayload(table, extra)),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The action failed");
  return data;
}

export const copyGroupRecords = (apiUrl, table) => postGroupAction(apiUrl, "/copy/group", table);
export const previewGroupArchive = (apiUrl, table) => postGroupAction(apiUrl, "/archive/group", table, { preview: true });
export const archiveGroup = (apiUrl, table) => postGroupAction(apiUrl, "/archive/group", table);

export function groupArchiveSummary({ type, department, project, count }) {
  const noun = count === 1 ? "record" : "records";
  return `Archive ${count} ${noun} — ${type} · ${department} · Project ${project}`;
}
