// src/pages/DCShopDrawingsPage.jsx
// Document Control · Shop drawings (SD), direction C.
// Same shell as the IR / CPR / TR workspaces: Type > Project > Department,
// one table per group, Copy All / Archive All scoped to that one table.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { API_URL } from "../config";
import { copyRow } from "../excelClipboardService";
import { LoadingIndicator, useNotifications } from "../components/Feedback";
import DocumentReferences from "../components/dc/DocumentReferences";
import DcGroupedTables from "../components/dc/DcGroupedTables";
import AppHeader from "../components/AppHeader";
import useGroupActions from "../components/dc/useGroupActions";
import { displayTimestamp, revisionLabel } from "../utils/documentDisplay";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "../components/dc/dc-workspace-c.css";
import "./dc-sd.css";
import { readStoredUser } from "../utils/storage";

const DEPARTMENTS = [
  { value: "ARCH", label: "Architectural" },
  { value: "Civil", label: "Civil" },
  { value: "ELECT", label: "Electrical" },
  { value: "MECH", label: "Mechanical" },
  { value: "SURV", label: "Survey" },
];

const STATUS_FILTERS = [
  { value: "active", label: "Active only" },
  { value: "pending", label: "Pending" },
  { value: "completed", label: "Completed" },
  { value: "archived", label: "Archived" },
  { value: "all", label: "All records" },
];

const COLUMNS = ["SD number", "Revision", "Subject", "General type", "Sheets", "Submitted", "Status", "Actions"];

const idOf = (sd) => sd.uniqueId || sd.id;

// Mixed old and new data: the general type of a drawing.
function generalType(sd) {
  if (sd.protoTypesText) return sd.protoTypesText;
  if (Array.isArray(sd.protoTypes) && sd.protoTypes.length) {
    return sd.protoTypes.map((entry) => `${entry.type}${entry.level ? ` (${entry.level})` : ""}`).join(", ");
  }
  return sd.protoType || "—";
}

function statusOf(sd) {
  if (sd.isArchived) return { label: "Archived", tone: "archived" };
  if (sd.isDone) return { label: "Completed", tone: "done" };
  return { label: "Pending", tone: "pending" };
}

function Stat({ label, value, tone = "" }) {
  return (
    <div className="dsd__stat">
      <div className={`dsd__statvalue ${tone}`}>{value ?? 0}</div>
      <div className="dsd__statlabel">{label}</div>
    </div>
  );
}

/** Sheet count that opens the list of sheets (number, title, revision). */
function SheetsCell({ sd }) {
  const [open, setOpen] = useState(false);
  const sheets = Array.isArray(sd.sheets) ? sd.sheets : [];
  if (!sheets.length) return <span className="dsd__muted">No sheets</span>;
  return (
    <div>
      <button type="button" className="dsd__sheetbtn" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        {sheets.length} {sheets.length === 1 ? "sheet" : "sheets"}
        <span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
      {open ? (
        <ul className="dsd__sheets">
          {sheets.map((sheet, index) => (
            <li key={`${sheet.sheetNumber || sheet.sheetTitle || "sheet"}-${index}`}>
              <strong>{sheet.sheetNumber || sheet.sheetAbbr || `Sheet ${index + 1}`}</strong>
              <span>{sheet.sheetTitle || "Untitled"}</span>
              <em>Rev {String(sheet.sheetRevision ?? "0")}</em>
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

export default function DCShopDrawingsPage() {
  const { notify } = useNotifications();
  const user = useMemo(() => readStoredUser(), []);
  const [shopDrawings, setShopDrawings] = useState([]);
  const [projects, setProjects] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [filters, setFilters] = useState({ q: "", project: "all", department: "all", status: "active" });
  const rowLock = useRef(false);

  const loadShopDrawings = useCallback(async () => {
    const response = await fetch(`${API_URL}/shopdrawings/all`, { credentials: "include" });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || "Shop drawings could not be loaded");
    setShopDrawings(data.shopdrawings || []);
  }, []);

  const loadAll = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const projectsRequest = fetch(`${API_URL}/projects`, { credentials: "include" })
        .then((response) => (response.ok ? response.json() : { projects: {} }))
        .then((data) => setProjects(Object.keys(data.projects || {}).sort()))
        .catch(() => {});
      await Promise.all([loadShopDrawings(), projectsRequest]);
    } catch (caught) {
      setError(caught.message || "Shop drawings could not be loaded");
    } finally {
      setLoading(false);
    }
  }, [loadShopDrawings]);

  useEffect(() => { loadAll(); }, [loadAll]);

  const refreshList = useCallback(() => loadShopDrawings().catch((caught) => notify(caught.message, "error")), [loadShopDrawings, notify]);
  const { busyKey: groupBusyKey, copyAll, requestArchive, dialog: archiveDialog } = useGroupActions({ notify, onArchived: refreshList });

  const setFilter = (key, value) => setFilters((current) => ({ ...current, [key]: value }));

  const filtered = useMemo(() => {
    const term = filters.q.trim().toLowerCase();
    return shopDrawings.filter((sd) => {
      if (term && ![sd.sdNo, sd.subject, sd.project, sd.user].some((value) => String(value || "").toLowerCase().includes(term))) return false;
      if (filters.project !== "all" && sd.project !== filters.project) return false;
      if (filters.department !== "all" && sd.department !== filters.department && sd.deptAbbr !== filters.department) return false;
      if (filters.status === "active") return !sd.isArchived;
      if (filters.status === "pending") return !sd.isDone && !sd.isArchived;
      if (filters.status === "completed") return sd.isDone && !sd.isArchived;
      if (filters.status === "archived") return Boolean(sd.isArchived);
      return true;
    });
  }, [shopDrawings, filters]);

  const summary = useMemo(() => ({
    total: shopDrawings.length,
    pending: shopDrawings.filter((sd) => !sd.isDone && !sd.isArchived).length,
    completed: shopDrawings.filter((sd) => sd.isDone && !sd.isArchived).length,
    archived: shopDrawings.filter((sd) => sd.isArchived).length,
  }), [shopDrawings]);

  const filtersActive = filters.q || filters.project !== "all" || filters.department !== "all" || filters.status !== "active";

  // One record at a time; the buttons of that row wait for it to finish.
  const runRow = async (sd, task) => {
    if (rowLock.current) return;
    rowLock.current = true;
    setBusy(idOf(sd));
    try { await task(); } finally { rowLock.current = false; setBusy(""); }
  };

  const post = async (path, body, failure) => {
    const response = await fetch(`${API_URL}${path}`, {
      method: "POST",
      credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json().catch(() => ({}));
    if (!response.ok) throw new Error(data.error || failure);
    return data;
  };

  const copyOne = (sd) => runRow(sd, async () => {
    try {
      await copyRow({ ...sd, locationType: generalType(sd) });
      notify("Copied 1 item — description, location, type and date");
    } catch (caught) {
      notify(caught.message || "Copy failed", "error");
    }
  });

  const downloadWord = (sd) => runRow(sd, async () => {
    try {
      const response = await fetch(`${API_URL}/shopdrawings/generate-word`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uniqueId: idOf(sd), downloadedBy: user?.username || "dc" }),
      });
      if (!response.ok) throw new Error("The Word document could not be generated");
      const blob = await response.blob();
      const url = window.URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${sd.sdNo || "shopdrawing"}.docx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => window.URL.revokeObjectURL(url), 60_000);
      notify("Word document downloaded");
      if (!sd.isDone && !sd.isArchived) {
        await post("/shopdrawings/mark-done", { uniqueId: idOf(sd), downloadedBy: user?.username }, "Could not mark as done");
      }
      await refreshList();
    } catch (caught) {
      notify(caught.message || "Download failed", "error");
    }
  });

  const archiveOne = (sd) => {
    if (!window.confirm(`Archive 1 record (${sd.sdNo})?\n\nThe record will be hidden from active lists and remain available in the archive.`)) return;
    runRow(sd, async () => {
      try {
        await post("/archive", { uniqueId: idOf(sd), collection: "shopdrawings" }, "Archive failed");
        notify("Record moved to archive");
        await refreshList();
      } catch (caught) { notify(caught.message, "error"); }
    });
  };

  const restoreOne = (sd) => {
    if (!window.confirm(`Restore ${sd.sdNo} to the active list?`)) return;
    runRow(sd, async () => {
      try {
        await post("/unarchive", { uniqueId: idOf(sd), collection: "shopdrawings" }, "Restore failed");
        notify("Record restored");
        await refreshList();
      } catch (caught) { notify(caught.message, "error"); }
    });
  };

  const deleteOne = (sd) => {
    if (!window.confirm(`Permanently delete ${sd.sdNo}?\nThis cannot be undone.`)) return;
    runRow(sd, async () => {
      try {
        await post("/shopdrawings/delete", { uniqueId: idOf(sd) }, "Delete failed");
        notify("Record deleted");
        await refreshList();
      } catch (caught) { notify(caught.message, "error"); }
    });
  };

  const setAction = (sd, action) => runRow(sd, async () => {
    try {
      await post("/update-action", { uniqueId: idOf(sd), collection: "shopdrawings", action, updatedBy: user?.username }, "Action could not be saved");
      notify(`Action set to ${action}`);
      await refreshList();
    } catch (caught) { notify(caught.message, "error"); }
  });

  const renderRow = (sd) => {
    const id = idOf(sd);
    const status = statusOf(sd);
    const isBusy = busy === id;
    const submitted = displayTimestamp(sd.sentAt || sd.createdAt);
    return (
      <tr key={id}>
        <td className="px-4 py-4"><span className="dsd__number">{sd.sdNo || "—"}</span></td>
        <td className="px-4 py-4"><span className="dc-revision" title="Revision of the sheets">{revisionLabel(sd)}</span></td>
        <td className="px-4 py-4 dsd__subject">{sd.subject || <span className="dsd__muted">No subject</span>}<DocumentReferences item={sd} /></td>
        <td className="px-4 py-4">{generalType(sd)}</td>
        <td className="px-4 py-4"><SheetsCell sd={sd} /></td>
        <td className="px-4 py-4">
          <div>{sd.user || "—"}</div>
          <div className="dsd__muted">{submitted.date}</div>
          {submitted.time ? <div className="dc-record-time">{submitted.time}</div> : null}
        </td>
        <td className="px-4 py-4"><span className={`dsd__status dsd__status--${status.tone}`}>{status.label}</span></td>
        <td className="px-4 py-4">
          <div className="dc-row-actions">
            <button type="button" className="dsd__primary" disabled={isBusy} onClick={() => downloadWord(sd)}>Word</button>
            <button type="button" disabled={isBusy} onClick={() => copyOne(sd)}>Copy</button>
            {sd.isArchived
              ? <button type="button" disabled={isBusy} onClick={() => restoreOne(sd)}>Restore</button>
              : <button type="button" className="dsd__warn" disabled={isBusy} onClick={() => archiveOne(sd)}>Archive</button>}
            <button type="button" className="dsd__danger" disabled={isBusy} onClick={() => deleteOne(sd)}>Delete</button>
            {!sd.isArchived ? (
              <label className="dsd__action">
                <span className="dsd__sr">Action for {sd.sdNo}</span>
                <select disabled={isBusy} value={sd.action || ""} onChange={(event) => setAction(sd, event.target.value)}>
                  <option value="" disabled>Action</option>
                  {["A", "B", "C", "D"].map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </label>
            ) : null}
          </div>
        </td>
      </tr>
    );
  };

  return (
    <main className="dwc dsd">
      <AppHeader current="sd" />

      <div className="dwc__shell">
        <div className="dwc__intro">
          <h1 className="dwc__title">Shop drawings</h1>
          <p className="dwc__sub">One table per project and department. Copy All and Archive All act on one table at a time.</p>
          <div className="dwc__toolbar">
            <button type="button" className="dwc__action" onClick={loadAll} disabled={loading || Boolean(groupBusyKey)}>Refresh</button>
          </div>
        </div>

        <section className="dsd__stats" aria-label="Summary">
          <Stat label="Total" value={summary.total} />
          <Stat label="Pending" value={summary.pending} tone="dsd__tone--pending" />
          <Stat label="Completed" value={summary.completed} tone="dsd__tone--done" />
          <Stat label="Archived" value={summary.archived} />
        </section>

        <section className="dsd__panel" aria-label="Shop drawing register">
          <div className="dsd__filters">
            <label className="dsd__field dsd__field--wide">
              <span>Search</span>
              <input type="search" value={filters.q} onChange={(event) => setFilter("q", event.target.value)} placeholder="Number, subject, project or person" />
            </label>
            <label className="dsd__field">
              <span>Project</span>
              <select value={filters.project} onChange={(event) => setFilter("project", event.target.value)}>
                <option value="all">All projects</option>
                {projects.map((project) => <option key={project} value={project}>{project}</option>)}
              </select>
            </label>
            <label className="dsd__field">
              <span>Department</span>
              <select value={filters.department} onChange={(event) => setFilter("department", event.target.value)}>
                <option value="all">All departments</option>
                {DEPARTMENTS.map((department) => <option key={department.value} value={department.value}>{department.label}</option>)}
              </select>
            </label>
            <label className="dsd__field">
              <span>Status</span>
              <select value={filters.status} onChange={(event) => setFilter("status", event.target.value)}>
                {STATUS_FILTERS.map((status) => <option key={status.value} value={status.value}>{status.label}</option>)}
              </select>
            </label>
            <button type="button" className="dsd__clear" disabled={!filtersActive} onClick={() => setFilters({ q: "", project: "all", department: "all", status: "active" })}>Reset filters</button>
          </div>

          {error ? (
            <div className="dsd__notice dsd__notice--error" role="alert">
              <p>{error}</p>
              <button type="button" onClick={loadAll}>Try again</button>
            </div>
          ) : null}

          {loading && shopDrawings.length === 0 ? (
            <div className="dsd__loading" aria-busy="true"><LoadingIndicator label="Loading shop drawings…" /></div>
          ) : (
            <DcGroupedTables
              items={filtered}
              columns={COLUMNS}
              renderRow={renderRow}
              tableClassName="w-full min-w-[1100px] text-left text-sm"
              scrollClassName="dc-table-scroll"
              headerCellClassName="px-4 py-3"
              allowArchive={filters.status !== "archived"}
              onCopyAll={copyAll}
              onArchiveAll={requestArchive}
              busyKey={groupBusyKey}
              disabled={loading}
            />
          )}

          {!loading && !error && filtered.length === 0 ? (
            <div className="dsd__empty">
              <h2>{shopDrawings.length ? "No shop drawings match these filters" : "No shop drawings yet"}</h2>
              <p>{shopDrawings.length ? "Loosen a filter, or reset them all." : "Requests raised by engineers appear here, grouped by project and department."}</p>
              {filtersActive ? <button type="button" onClick={() => setFilters({ q: "", project: "all", department: "all", status: "active" })}>Reset filters</button> : null}
            </div>
          ) : null}

          <p className="dsd__foot">{filtered.length} of {shopDrawings.length} {shopDrawings.length === 1 ? "record" : "records"} · sorted by serial number inside each table</p>
        </section>
        {archiveDialog}
      </div>
    </main>
  );
}
