import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { API_URL } from "../../config";
import { LoadingIndicator, useNotifications } from "../Feedback";
import { copyRow, displayedDescription } from "../../excelClipboardService";
import { displayTimestamp } from "../../utils/documentDisplay";
import { documentFileBase, revisionOf } from "../../utils/documentNumber";
import { decodeTemplateHeader } from "../../utils/templateHeader";
import { isCompletedDocument, revisionNumberName } from "../../utils/documentDisplay";
import AppHeader from "../AppHeader";
import DcRequestForm from "./DcRequestForm";
import DcGroupedTables from "./DcGroupedTables";
import useGroupActions from "./useGroupActions";
import DocumentReferences from "./DocumentReferences";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "../completed-rows.css";
import "./dc-workspace-c.css";
import { readStoredUser } from "../../utils/storage";
import { useDocumentType, useFeature } from "../instanceContext";

const typeStyles = {
  IR: "border-blue-200 bg-blue-50 text-blue-700",
  CPR: "border-emerald-200 bg-emerald-50 text-emerald-700",
  PPIR: "border-orange-200 bg-orange-50 text-orange-700",
  TR: "border-cyan-200 bg-cyan-50 text-cyan-700",
  REVISION: "border-slate-200 bg-slate-50 text-slate-700",
};

// Yellow row: the record is a revision (revision number above 0, or a revision record). Revision 0 is a normal row.
const isRevisionRow = (item) => item.kind === "revision" || Boolean(item.isRevision) || revisionOf(item) > 0;

const EMPTY_FILTERS = { q: "", type: "all", project: "all", department: "all", status: "all", kind: "all", location: "", description: "", dateFrom: "", dateTo: "" };

function numberFor(item) {
  return item.irNo || item.revNo || item.sdNo || "—";
}

// A revision is listed with the type it revises (an IR revision shows IR).
function typeFor(item) {
  if (item.baseType) return String(item.baseType).toUpperCase();
  if (item.isRevision || item.requestType === "REVISION") return String(item.parentRequestType || "IR").toUpperCase();
  return String(item.requestType || (item.isCPR ? "CPR" : "IR")).toUpperCase();
}

function Pill({ children, className = "border-slate-200 bg-slate-50 text-slate-700" }) {
  return <span className={`inline-flex items-center rounded-md border px-2 py-1 text-[11px] font-bold ${className}`}>{children}</span>;
}

function Stat({ label, value, tone = "text-slate-900" }) {
  return (
    <div className="min-w-0 border-r border-slate-200 px-5 py-4 last:border-r-0">
      <div className={`text-2xl font-bold tracking-tight ${tone}`}>{value ?? 0}</div>
      <div className="mt-1 text-xs font-semibold uppercase tracking-wide text-slate-500">{label}</div>
    </div>
  );
}

export default function DcWorkspacePage({ fixedType = "", creationType = "", section = "", title = "Document control queue", subtitle = "Review, issue, copy and archive project records, one table per type, department and project." }) {
  // A type the office turned off keeps its existing records here (read, copy,
  // export, archive) but offers no creation form.
  const typeEnabled = useDocumentType(fixedType || "IR");
  const [items, setItems] = useState([]);
  const [summary, setSummary] = useState({ total: 0, pending: 0, completed: 0, downloaded: 0, byType: {} });
  const [filterOptions, setFilterOptions] = useState({ projects: [], departments: [], locations: [], descriptions: [] });
  const [filters, setFilters] = useState(() => ({ ...EMPTY_FILTERS, type: fixedType || "all" }));
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState({});
  const [editingId, setEditingId] = useState("");
  const [serialDraft, setSerialDraft] = useState("");
  const [referenceItem, setReferenceItem] = useState(null);
  const [referenceDraft, setReferenceDraft] = useState("");
  const [refreshToken, setRefreshToken] = useState(0);
  const archiveOperation = useRef("");
  const busyOperations = useRef(new Set());
  const { notify } = useNotifications();

  const user = useMemo(() => readStoredUser() || {}, []);
  // Word checklists are an instance feature (FEATURE_CHECKLIST): off hides every checklist detail and action.
  const checklistEnabled = useFeature("checklist");

  // Grouped tables hold whole groups, so the list is never paged.
  const { busyKey: groupBusyKey, copyAll, requestArchive, dialog: archiveDialog } = useGroupActions({
    notify,
    onArchived: () => setRefreshToken((value) => value + 1),
  });
  const archivingScope = groupBusyKey;

  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      setLoading(true);
      setError("");
      try {
        const params = new URLSearchParams({
          page: "1",
          pageSize: "all",
          ...filters,
          type: fixedType || filters.type,
        });
        const response = await fetch(`${API_URL}/dc/queue?${params}`, { signal: controller.signal, credentials: "include" });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Failed to load the document queue");
        setItems(data.items || []);
        setSummary(data.summary || {});
        setFilterOptions({ projects: [], departments: [], locations: [], descriptions: [], ...(data.filters || {}) });
        setTotal(data.total || 0);
      } catch (caught) {
        if (caught.name !== "AbortError") { setError(caught.message); setItems([]); }
      } finally {
        if (!controller.signal.aborted) setLoading(false);
      }
    }, filters.q ? 250 : 0);
    return () => {
      controller.abort();
      window.clearTimeout(timer);
    };
  }, [filters, fixedType, refreshToken]);

  const updateFilter = (key, value) => {
    setFilters((current) => ({ ...current, [key]: value }));
  };
  const resetFilters = () => setFilters({ ...EMPTY_FILTERS, type: fixedType || "all" });
  const activeFilters = Object.entries(filters).filter(([key, value]) => value !== EMPTY_FILTERS[key] && !(key === "type" && value === (fixedType || "all"))).length;

  const withBusy = async (id, task, operation = "working") => {
    if (busyOperations.current.has(id)) return;
    busyOperations.current.add(id);
    setBusy((current) => ({ ...current, [id]: operation }));
    try { await task(); } finally {
      busyOperations.current.delete(id);
      setBusy((current) => ({ ...current, [id]: "" }));
    }
  };

  const downloadWord = (item) => withBusy(item.uniqueId || item.id, async () => {
    try {
      const response = await fetch(`${API_URL}/dc/documents/${item.uniqueId || item.id}/word`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({}),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Word generation failed");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${documentFileBase(item) || numberFor(item)}.docx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);

      notify(`Word downloaded using ${decodeTemplateHeader(response.headers.get("x-contech-template")) || "the company template"}`);
      setRefreshToken((value) => value + 1);
    } catch (caught) {
      notify(caught.message, "error");
    }
  });

  const downloadRevisionChecklist = (item) => withBusy(item.uniqueId || item.id, async () => {
    try {
      const response = await fetch(`${API_URL}/dc/documents/${item.uniqueId || item.id}/checklist`, {
        method: "POST",
        credentials: "include",
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Checklist download failed");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = `${item.revNo || "revision"}-rev${revisionOf(item)}-checklist.docx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      setTimeout(() => URL.revokeObjectURL(url), 60_000);
      notify(`Revision checklist downloaded using ${decodeTemplateHeader(response.headers.get("x-contech-template")) || item.checklistName || "the selected template"}`);
      setRefreshToken((value) => value + 1);
    } catch (caught) {
      notify(caught.message, "error");
    }
  }, "checklist");

  const markDone = (item) => withBusy(item.uniqueId || item.id, async () => {
    try {
      const response = await fetch(`${API_URL}/${item.collection || item.sourceCollection || (item.isRevision ? "revs" : "irs")}/mark-done`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uniqueId: item.uniqueId || item.id, downloadedBy: user.username || "dc" }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Could not complete the record");
      notify("Record marked as completed");
      setRefreshToken((value) => value + 1);
    } catch (caught) {
      notify(caught.message, "error");
    }
  });

  const archive = (item) => {
    const id = item.uniqueId || item.id;
    if (archiveOperation.current || !window.confirm(`Archive 1 record (${numberFor(item)})?\n\nThe record will be hidden from active lists and remain available in the archive.`)) return;
    archiveOperation.current = `record:${id}`;
    withBusy(id, async () => {
      try {
        const response = await fetch(`${API_URL}/archive`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ uniqueId: id, collection: item.collection || item.sourceCollection || (item.isRevision ? "revs" : "irs") }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "Archive failed");
        notify("Record moved to archive");
        setRefreshToken((value) => value + 1);
      } catch (caught) {
        notify(caught.message, "error");
      } finally {
        archiveOperation.current = "";
      }
    });
  };

  const saveSerial = (item) => withBusy(item.uniqueId || item.id, async () => {
    const serial = Number(serialDraft.trim());
    if (!/^\d+$/.test(serialDraft.trim()) || !Number.isSafeInteger(serial) || serial < 1) {
      notify("Enter a valid serial number", "error");
      return;
    }
    try {
      const response = await fetch(`${API_URL}/irs/update-ir-number`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ uniqueId: item.uniqueId || item.id, newSerial: serial }),
      });
      const data = await response.json();
      if (!response.ok) throw new Error(data.error || "Serial update failed");
      setEditingId("");
      setSerialDraft("");
      const duplicates = data.duplicateSerialRequests || [];
      notify(duplicates.length
        ? `Number updated to ${data.irNo}. Warning: serial ${serial} is also associated with ${duplicates.map((other) => other.irNo).join(", ")}.`
        : `Number updated to ${data.irNo}`, duplicates.length ? "warning" : "success");
      setRefreshToken((value) => value + 1);
    } catch (caught) {
      notify(caught.message, "error");
    }
  });

  const editReferences = (item) => {
    const existing = item.refDrawings || item.refSD || item.SDAttatch || [];
    setReferenceItem(item);
    setReferenceDraft((Array.isArray(existing) ? existing : String(existing).split(/[\r\n,;]+/)).join("\n"));
  };

  const saveReferences = () => {
    if (!referenceItem) return;
    const id = referenceItem.uniqueId || referenceItem.id;
    withBusy(id, async () => {
      try {
        const response = await fetch(`${API_URL}/dc/documents/${id}/references`, {
          method: "POST",
          credentials: "include",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ refDrawings: referenceDraft.split(/[\r\n,;]+/) }),
        });
        const data = await response.json();
        if (!response.ok) throw new Error(data.error || "References could not be saved");
        setItems((current) => current.map((item) => (item.uniqueId || item.id) === id ? data.item : item));
        setReferenceItem(null);
        setReferenceDraft("");
        notify("Ref Drawings saved. You can now download the Word file.");
      } catch (caught) {
        notify(caught.message, "error");
      }
    });
  };

  const copyOne = (item) => withBusy(item.uniqueId || item.id, async () => {
    try {
      await copyRow(item);
      notify("One Excel row copied");
    } catch (caught) { notify(caught.message, "error"); }
  });

  const renderRecordRow = (item) => {
    const id = item.uniqueId || item.id;
    const type = typeFor(item);
    const busyOperation = busy[id];
    const isBusy = Boolean(busyOperation);
    const submitted = displayTimestamp(item.sentAt || item.createdAt || item.receivedDate);
    const completed = isCompletedDocument(item);
    return <tr key={id} className={`align-top ${isRevisionRow(item) ? "dc-row--revision" : "hover:bg-slate-50"}${completed ? " row-done" : ""}`} data-kind={isRevisionRow(item) ? "revision" : "normal"} data-complete={completed ? "true" : undefined}>
      <td className="px-4 py-4">
        {editingId === id ? <div className="flex items-center gap-2"><input autoFocus value={serialDraft} onChange={(event) => setSerialDraft(event.target.value)} aria-label={`Edit serial for ${numberFor(item)}`} className="w-24 rounded border px-2 py-1 font-mono text-xs" /><button type="button" onClick={() => saveSerial(item)} className="text-xs font-bold text-blue-700">Save</button><button type="button" onClick={() => setEditingId("")} className="text-xs text-slate-500">Cancel</button></div>
          : <div><div className="max-w-[260px] break-words font-mono text-xs font-bold text-slate-900">{numberFor(item)}</div><div className="mt-2 flex flex-wrap items-center gap-2"><span className="dc-revision" title={revisionNumberName(item)}>Rev {revisionOf(item)}</span>{!item.isRevision && <button onClick={() => { setEditingId(id); setSerialDraft(String(item.serialNumber || numberFor(item).match(/\d+$/)?.[0] || "")); }} className="text-xs font-semibold text-blue-700 hover:underline">Edit serial</button>}</div></div>}
      </td>
      <td className="max-w-[420px] px-4 py-4">{item.isRevision ? <div className="space-y-2"><div><span className="text-xs font-bold uppercase tracking-wide text-slate-500">{revisionNumberName(item)}</span><div className="font-semibold text-slate-900">{revisionOf(item)}</div></div>{item.revNote && <div><span className="text-xs font-bold uppercase tracking-wide text-slate-500">Notes</span><div className="font-medium text-slate-800">{item.revNote}</div></div>}</div> : <><div className="font-medium text-slate-800">{displayedDescription(item)}</div><div className="mt-1 text-xs text-slate-500">{item.location || item.floor || "No location"}</div></>}</td>
      <td className="dc-attach-cell px-4 py-4"><DocumentReferences item={item} /></td>
      <td className="px-4 py-4"><div>{item.user || "—"}</div><div className="mt-1 text-xs text-slate-500">{submitted.date}</div>{submitted.time && <div className="dc-record-time">{submitted.time}</div>}</td>
      <td className="px-4 py-4">{checklistEnabled && item.checklistName && <div className="mb-2 max-w-[190px] text-xs text-slate-500">{item.checklistNumber ? `${item.checklistNumber} — ` : ""}{item.checklistName}</div>}{item.wordDownloads?.document && <div className="mb-2 text-xs text-slate-500">{checklistEnabled ? "Combined Word ✓" : "Word ✓"}</div>}{checklistEnabled && item.wordDownloads?.checklist && <div className="mb-2 text-xs text-slate-500">Checklist downloaded ✓</div>}<Pill className={item.isDone ? "border-emerald-200 bg-emerald-50 text-emerald-700" : "border-amber-200 bg-amber-50 text-amber-700"}>{item.isDone ? "Completed" : "Pending"}</Pill>{item.downloadedBy && <div className="mt-2 text-xs text-slate-500">by {item.downloadedBy}</div>}</td>
      <td className="px-4 py-4"><div className="dc-row-actions"><button disabled={isBusy || item.isRevision || Boolean(archivingScope)} onClick={() => copyOne(item)} className="rounded border border-slate-300 px-3 py-1.5 text-xs font-semibold disabled:opacity-40">Copy</button>{!item.isRevision && type !== "CPR" && <button disabled={isBusy || Boolean(archivingScope)} onClick={() => editReferences(item)} className="rounded border border-blue-200 bg-blue-50 px-3 py-1.5 text-xs font-semibold text-blue-800 disabled:opacity-40">Edit Ref Drawings</button>}{!item.isRevision && <button disabled={isBusy || Boolean(archivingScope)} onClick={() => downloadWord(item)} className="rounded bg-blue-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{type === "CPR" && checklistEnabled ? "Combined Word" : "Word"}</button>}{checklistEnabled && item.isRevision && item.checklistId && <button disabled={isBusy || Boolean(archivingScope)} onClick={() => downloadRevisionChecklist(item)} className="rounded bg-slate-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">{busyOperation === "checklist" ? <LoadingIndicator label="Downloading…" compact inverse /> : "Download checklist"}</button>}{item.isRevision && !item.isDone && <button disabled={isBusy || Boolean(archivingScope)} onClick={() => markDone(item)} className="rounded bg-emerald-700 px-3 py-1.5 text-xs font-semibold text-white disabled:opacity-40">Complete</button>}<button disabled={isBusy || Boolean(archivingScope)} onClick={() => archive(item)} className="rounded border border-amber-300 bg-amber-50 px-3 py-1.5 text-xs font-semibold text-amber-800 disabled:opacity-40">Archive</button></div></td>
    </tr>;
  };

  return (
    <main className="dwc">
      <AppHeader current={section} />

      <div className="dwc__shell">
        <div className="dwc__intro">
          <h1 className="dwc__title">{title}</h1>
          <p className="dwc__sub">{subtitle}</p>
          <div className="dwc__toolbar">
            <button
              type="button"
              className="dwc__action"
              onClick={() => setRefreshToken((value) => value + 1)}
              disabled={Boolean(archivingScope)}
            >
              Refresh
            </button>
          </div>
        </div>

        <section className={`mb-5 grid grid-cols-2 overflow-hidden rounded-xl border border-slate-200 bg-white shadow-sm md:grid-cols-4 ${!fixedType ? "lg:grid-cols-8" : ""}`}>
          <Stat label="Matching records" value={summary.total} />
          <Stat label="Pending" value={summary.pending} tone="text-amber-700" />
          <Stat label="Completed" value={summary.completed} tone="text-emerald-700" />
          <Stat label="Downloaded" value={summary.downloaded} tone="text-blue-700" />
          {!fixedType && <><Stat label="IR" value={summary.byType?.IR} /><Stat label="CPR" value={summary.byType?.CPR} /><Stat label="TR" value={summary.byType?.TR} tone="text-cyan-700" /><Stat label="Revisions" value={summary.byType?.REVISION} tone="text-slate-700" /></>}
        </section>

        {fixedType && !typeEnabled && (
          <p role="status" className="mb-5 rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 text-sm text-amber-900">
            {fixedType} requests are turned off for this office. Existing {fixedType} records stay listed here, in the Archive and in Reports; no new ones can be created. An administrator can turn the type on again in Admin → Settings.
          </p>
        )}

        {fixedType === "TR" && creationType === "TR" && typeEnabled && <DcRequestForm onCreated={() => { setRefreshToken((value) => value + 1); }} />}

        <section className="rounded-xl border border-slate-200 bg-white shadow-sm">
          {creationType === "TR" && <div className="tr-register-heading"><div><span>02 · Project register</span><h2>Manage test reports</h2><p>Find a report, update its details, copy register rows or download its Word form.</p></div><strong>{total} matching reports</strong></div>}
          <div className="grid gap-3 border-b border-slate-200 p-4 md:grid-cols-2 xl:grid-cols-6">
            <input aria-label="Search documents" value={filters.q} onChange={(event) => updateFilter("q", event.target.value)} placeholder="Search number, project, description..." className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500 xl:col-span-2" />
            {!fixedType && (
              <select aria-label="Document type" value={filters.type} onChange={(event) => updateFilter("type", event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
                <option value="all">All types</option><option value="IR">IR</option><option value="CPR">CPR</option><option value="TR">TR</option><option value="REVISION">Revisions</option>
              </select>
            )}
            <select aria-label="Project" value={filters.project} onChange={(event) => updateFilter("project", event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="all">All projects</option>{filterOptions.projects.map((project) => <option key={project}>{project}</option>)}
            </select>
            <select aria-label="Discipline" value={filters.department} onChange={(event) => updateFilter("department", event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="all">All departments</option>{filterOptions.departments.map((department) => <option key={department}>{department}</option>)}
            </select>
            <select aria-label="Status" value={filters.status} onChange={(event) => updateFilter("status", event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="all">All statuses</option><option value="pending">Pending</option><option value="completed">Completed</option>
            </select>
            <select aria-label="Requests or revisions" value={filters.kind} onChange={(event) => updateFilter("kind", event.target.value)} className="rounded-lg border border-slate-300 px-3 py-2 text-sm">
              <option value="all">Requests and revisions</option><option value="normal">Requests only</option><option value="revision">Revisions only</option>
            </select>
            <input aria-label="Location" list="dwc-locations" value={filters.location} onChange={(event) => updateFilter("location", event.target.value)} placeholder="Location contains…" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500" />
            <datalist id="dwc-locations">{(filterOptions.locations || []).map((location) => <option key={location} value={location} />)}</datalist>
            <input aria-label="Description" list="dwc-descriptions" value={filters.description} onChange={(event) => updateFilter("description", event.target.value)} placeholder="Description contains…" className="rounded-lg border border-slate-300 px-3 py-2 text-sm outline-none focus:border-blue-500 xl:col-span-2" />
            <datalist id="dwc-descriptions">{(filterOptions.descriptions || []).slice(0, 200).map((description) => <option key={description} value={description} />)}</datalist>
            <label className="flex items-center gap-2 text-xs font-bold text-slate-600">From<input type="date" aria-label="From date" value={filters.dateFrom} max={filters.dateTo || undefined} onChange={(event) => updateFilter("dateFrom", event.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-sm font-normal" /></label>
            <label className="flex items-center gap-2 text-xs font-bold text-slate-600">To<input type="date" aria-label="To date" value={filters.dateTo} min={filters.dateFrom || undefined} onChange={(event) => updateFilter("dateTo", event.target.value)} className="w-full rounded-lg border border-slate-300 px-2 py-2 text-sm font-normal" /></label>
            <button type="button" onClick={resetFilters} disabled={!activeFilters} className="rounded-lg border border-slate-300 px-3 py-2 text-sm font-semibold disabled:opacity-40">Reset filters{activeFilters ? ` (${activeFilters})` : ""}</button>
          </div>

          {error && <div className="m-4 rounded-lg border border-red-200 bg-red-50 p-4 text-sm font-semibold text-red-800">{error}</div>}
          <DcGroupedTables
            items={items}
            columns={["Document number", "Description and location", "Attachments", "Submitted", "Status", "Actions"]}
            renderRow={renderRecordRow}
            tableClassName="w-full min-w-[1000px] text-left text-sm"
            scrollClassName="dc-table-scroll"
            headerCellClassName="px-4 py-3"
            onCopyAll={copyAll}
            onArchiveAll={requestArchive}
            busyKey={groupBusyKey}
            disabled={loading}
          />
          {archiveDialog}
          {!loading && items.length === 0 && <div className="px-6 py-16 text-center"><div className="text-lg font-bold">No matching records</div><div className="mt-2 text-sm text-slate-500">Change the filters or refresh the queue.</div></div>}
          {loading && <div className="px-6 py-12 text-center" aria-busy="true"><LoadingIndicator label="Loading document records…" /></div>}
          <div className="border-t border-slate-200 px-4 py-3 text-sm text-slate-500">{total} {total === 1 ? "record" : "records"} · sorted by serial number inside each table</div>
        </section>
        {referenceItem && <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/60 p-4" role="dialog" aria-modal="true" aria-label="Edit Ref Drawings">
          <div className="w-full max-w-xl rounded-xl bg-white p-6 shadow-xl">
            <h2 className="text-lg font-bold">Edit Ref Drawings / SD Attach</h2>
            <p className="mt-1 text-sm text-slate-600">{numberFor(referenceItem)} · Enter one reference per line. The Word export adds this request’s project and discipline.</p>
            <textarea value={referenceDraft} onChange={(event) => setReferenceDraft(event.target.value)} rows={7} className="mt-4 w-full rounded-lg border border-slate-300 p-3 font-mono text-sm" placeholder="One drawing reference per line" />
            <div className="mt-4 flex justify-end gap-2"><button type="button" onClick={() => setReferenceItem(null)} className="rounded-lg border px-4 py-2 text-sm font-semibold">Cancel</button><button type="button" disabled={busy[referenceItem.uniqueId || referenceItem.id]} onClick={saveReferences} className="rounded-lg bg-blue-700 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">Save references</button></div>
          </div>
        </div>}
      </div>
    </main>
  );
}
