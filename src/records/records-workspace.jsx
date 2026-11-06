import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Combobox } from "./combobox";
import { API_URL } from "../config";
import { copyAllRows, copyRow } from "../excelClipboardService";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "./records-workspace.css";

const PAGE_SIZE = 25;

const ACTION_MEANINGS = {
  A: "Approved",
  B: "Approved as noted",
  C: "Revise and resubmit",
  D: "Rejected",
};

const MODES = {
  mine: {
    title: "My records",
    subtitle: "Every record in your discipline, not only the ones you raised yourself.",
    endpoint: "/engineer/records/page",
    dataKey: "records",
    dateLabel: "Submitted",
    withAction: false,
    readonlyAction: true,
    withRowActions: false,
    withRestore: false,
    showPeople: true,
    emptyScope: "discipline",
  },
  queue: {
    title: "Document control queue",
    subtitle: "Every active document awaiting control, across disciplines.",
    endpoint: "/dc/queue",
    dataKey: "items",
    dateLabel: "Submitted",
    withAction: false,
    readonlyAction: false,
    withRowActions: true,
    withRestore: false,
    showPeople: false,
    emptyScope: "queue",
  },
  archive: {
    title: "Archived records",
    subtitle: "Controlled records taken out of the active queue. Restore or re-grade an action here.",
    endpoint: "/archive/dc",
    dataKey: "archive",
    dateLabel: "Archived",
    withAction: true,
    readonlyAction: false,
    withRowActions: true,
    withRestore: true,
    showPeople: true,
    emptyScope: "archive",
  },
};

const EMPTY_FILTERS = {
  q: "",
  type: "",
  project: "",
  department: "",
  location: "",
  status: "",
  action: "",
  description: "",
  dateFrom: "",
  dateTo: "",
};

const TYPE_OPTIONS = ["IR", "CPR", "PPIR", "TR", "SD", "REVISION"];
const STATUS_OPTIONS = ["Pending", "Completed"];
const ACTION_OPTIONS = ["A", "B", "C", "D"];

function statusOf(item) {
  if (item.isArchived) return { label: "Archived", tone: "muted" };
  if (item.isDone) return { label: "Completed", tone: "done" };
  return { label: "Pending", tone: "pending" };
}

function typeOf(item) {
  if (item.isRevision) return "REVISION";
  if (item.sdNo) return "SD";
  return String(item.requestType || (item.isCPR ? "CPR" : "IR")).toUpperCase();
}

function numberFor(item) {
  return item.irNo || item.revNo || item.sdNo || item.displayNumber || item.uniqueId || item.id || "—";
}

function dateFor(item, mode) {
  if (mode === "archive") return item.archivedAt || item.sentAt || item.createdAt || "";
  return item.sentAt || item.createdAt || item.receivedDate || "";
}

function shortDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

/** Attachments live in the record tags (IR attachment chips) plus older arrays. */
function attachmentsOf(item) {
  const fromTags = item.tags && typeof item.tags === "object" ? Object.values(item.tags).flat() : [];
  const legacy = Array.isArray(item.attachments) ? item.attachments : [];
  return [...new Set([...fromTags, ...legacy].filter(Boolean).map(String))];
}

/** Drawing references attached to the document (refSD in the Word template). */
function referencesOf(item) {
  return Array.isArray(item.refDrawings) ? item.refDrawings.filter(Boolean).map(String) : [];
}

export default function RecordsWorkspace({ mode = "mine" }) {
  const config = MODES[mode] || MODES.mine;

  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1 });
  const [summary, setSummary] = useState(null);
  const [options, setOptions] = useState({});
  const [scope, setScope] = useState(null);
  const [user, setUser] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [authError, setAuthError] = useState(false);
  const [savingId, setSavingId] = useState("");
  const [toast, setToast] = useState({ show: false, message: "", tone: "ok" });
  const toastTimer = useRef(null);
  const abortRef = useRef(null);

  const activeCount = useMemo(
    () => Object.values(filters).filter((value) => String(value).trim() !== "").length,
    [filters],
  );

  useEffect(() => {
    fetch(`${API_URL}/session`, { credentials: "include" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => data && setUser(data.user))
      .catch(() => {});
  }, []);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError("");
    setAuthError(false);

    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (String(value).trim()) params.set(key, String(value).trim());
    }
    if (mode === "mine") params.set("includeArchived", "true");
    params.set("page", String(page));
    params.set("pageSize", String(PAGE_SIZE));

    try {
      const response = await fetch(`${API_URL}${config.endpoint}?${params}`, {
        credentials: "include",
        signal: controller.signal,
      });
      if (response.status === 401 || response.status === 403) {
        setAuthError(true);
        setRows([]);
        setLoading(false);
        return;
      }
      if (!response.ok) throw new Error(`The server answered ${response.status}.`);
      const data = await response.json();
      setRows(data[config.dataKey] || []);
      setMeta({ total: data.total ?? 0, totalPages: data.totalPages ?? 1, page: data.page ?? page });
      setSummary(data.summary || null);
      setOptions(data.filters || {});
      setScope(data.scope || null);
    } catch (requestError) {
      if (requestError.name === "AbortError") return;
      setError(requestError.message || "Could not load records.");
      setRows([]);
    } finally {
      setLoading(false);
    }
  }, [config.endpoint, config.dataKey, filters, mode, page]);

  useEffect(() => {
    const timer = window.setTimeout(load, 260);
    return () => window.clearTimeout(timer);
  }, [load]);

  useEffect(() => () => abortRef.current?.abort(), []);

  const setFilter = (key) => (value) => {
    setPage(1);
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const resetFilters = () => {
    setPage(1);
    setFilters(EMPTY_FILTERS);
  };

  const updateAction = async (item, action) => {
    const id = item.uniqueId || item.id;
    setSavingId(id);
    try {
      const response = await fetch(`${API_URL}/update-action`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ collection: item.collection, action, uniqueId: id }),
      });
      if (!response.ok) throw new Error("Action could not be saved.");
      setRows((current) => current.map((row) => ((row.uniqueId || row.id) === id ? { ...row, action } : row)));
    } catch (actionError) {
      setError(actionError.message);
    } finally {
      setSavingId("");
    }
  };

  const restore = async (item) => {
    const id = item.uniqueId || item.id;
    setSavingId(id);
    try {
      const response = await fetch(`${API_URL}/unarchive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ collection: item.collection, uniqueId: id }),
      });
      if (!response.ok) throw new Error("Record could not be restored.");
      setRows((current) => current.filter((row) => (row.uniqueId || row.id) !== id));
      setMeta((current) => ({ ...current, total: Math.max(current.total - 1, 0) }));
    } catch (restoreError) {
      setError(restoreError.message);
    } finally {
      setSavingId("");
    }
  };

  const notify = (message, tone = "ok") => {
    window.clearTimeout(toastTimer.current);
    setToast({ show: true, message, tone });
    toastTimer.current = window.setTimeout(() => setToast((current) => ({ ...current, show: false })), 4200);
  };

  const downloadWord = async (item, part = "main") => {
    const id = item.uniqueId || item.id;
    setSavingId(id);
    try {
      const response = await fetch(`${API_URL}/dc/documents/${id}/word`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ part }),
      });
      if (!response.ok) {
        const data = await response.json().catch(() => ({}));
        throw new Error(data.error || "Word generation failed.");
      }
      const blob = await response.blob();
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      const type = typeOf(item);
      anchor.href = url;
      anchor.download = `${numberFor(item)}${type === "CPR" ? `-${part}` : ""}.docx`;
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      notify(`Word downloaded with ${response.headers.get("x-contech-template") || "the company template"}.`);
      await load();
    } catch (wordError) {
      notify(wordError.message, "error");
    } finally {
      setSavingId("");
    }
  };

  const archiveItem = async (item) => {
    const id = item.uniqueId || item.id;
    setSavingId(id);
    try {
      const response = await fetch(`${API_URL}/archive`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ uniqueId: id, collection: item.collection, role: "dc" }),
      });
      if (!response.ok) throw new Error("Record could not be archived.");
      setRows((current) => current.filter((row) => (row.uniqueId || row.id) !== id));
      setMeta((current) => ({ ...current, total: Math.max(current.total - 1, 0) }));
      notify(`${numberFor(item)} moved to the archive.`);
    } catch (archiveError) {
      notify(archiveError.message, "error");
    } finally {
      setSavingId("");
    }
  };

  const completeItem = async (item) => {
    const id = item.uniqueId || item.id;
    setSavingId(id);
    try {
      const response = await fetch(`${API_URL}/${item.collection}/mark-done`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        credentials: "include",
        body: JSON.stringify({ uniqueId: id, downloadedBy: user?.username || "dc" }),
      });
      if (!response.ok) throw new Error("Record could not be completed.");
      setRows((current) => current.map((row) => ((row.uniqueId || row.id) === id ? { ...row, isDone: true } : row)));
      notify(`${numberFor(item)} marked as completed.`);
    } catch (completeError) {
      notify(completeError.message, "error");
    } finally {
      setSavingId("");
    }
  };

  const copyOne = async (item) => {
    try {
      await copyRow({ ...item, locationType: typeOf(item) });
      notify("One row copied for Excel.");
    } catch (copyError) {
      notify(copyError.message, "error");
    }
  };

  const copyVisible = async () => {
    const copyable = rows.filter((item) => !item.isRevision);
    if (!copyable.length) {
      notify("No copyable records on this page.", "error");
      return;
    }
    try {
      await copyAllRows(copyable.map((item) => ({ ...item, locationType: typeOf(item) })));
      notify(`${copyable.length} rows copied for Excel.`);
    } catch (copyError) {
      notify(copyError.message, "error");
    }
  };

  const columns = useMemo(() => {
    if (mode === "mine") {
      return [
        { key: "document", label: "Document" },
        { key: "location", label: "Location" },
        { key: "description", label: "Description" },
        { key: "attachments", label: "Attachments & References" },
        { key: "people", label: "Downloaded / Archived" },
        { key: "action", label: "Action" },
      ];
    }

    const list = [
      { key: "document", label: "Document" },
      { key: "type", label: "Type" },
      { key: "project", label: "Project" },
      { key: "department", label: "Discipline" },
      { key: "location", label: "Location" },
      { key: "description", label: "Description" },
      { key: "date", label: config.dateLabel },
      { key: "status", label: "Status" },
    ];
    if (config.showPeople) {
      list.push(
        { key: "raisedBy", label: "Raised by" },
        { key: "downloadedBy", label: "Downloaded by" },
        { key: "archivedBy", label: "Archived by" },
      );
    }
    if (config.withAction || config.readonlyAction) list.push({ key: "action", label: "Action" });
    if (config.withRowActions && !config.withAction) list.push({ key: "actions", label: "Actions" });
    return list;
  }, [config.dateLabel, config.readonlyAction, config.showPeople, config.withAction, config.withRowActions, mode]);

  const nav = mode === "mine"
    ? [
        { label: "New request", href: "/engineer" },
        { label: "My records", href: "/engineer-records", current: true },
        { label: "Reports", href: "/engineer/reports" },
      ]
    : [
        { label: "Queue", href: "/dc/all", current: mode === "queue" },
        { label: "Archive", href: "/dc-archive", current: mode === "archive" },
        { label: "Reports", href: "/dc/reports" },
      ];

  const homeHref = mode === "mine"
    ? "/engineer"
    : user?.role === "admin" ? "/admin" : "/dc/all";

  return (
    <main className="rc">
      {toast.show ? (
        <div className={`rc__toast rc__toast--${toast.tone}`} role="status">
          <span>{toast.message}</span>
          <button
            type="button"
            aria-label="Dismiss message"
            onClick={() => {
              window.clearTimeout(toastTimer.current);
              setToast((current) => ({ ...current, show: false }));
            }}
          >
            ×
          </button>
        </div>
      ) : null}

      <header className="rc__head">
        <a className="rc__brand" href={homeHref}>
          <svg className="rc__mark" viewBox="0 0 28 28" aria-hidden="true">
            <rect x="2.5" y="2.5" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M9.5 18.5v-9l9 9v-9" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
          <span>Contech</span>
        </a>

        <nav className="rc__nav" aria-label="Sections">
          {nav.map((item) =>
            item.current ? (
              <span key={item.label} className="rc__navlink is-current" aria-current="page">
                {item.label}
              </span>
            ) : (
              <a key={item.label} className="rc__navlink" href={item.href}>
                {item.label}
              </a>
            ),
          )}
        </nav>

        <span className="rc__user">
          <span className="rc__avatar" aria-hidden="true">
            {(user?.username || "C").slice(0, 1).toUpperCase()}
          </span>
          <span className="rc__who">
            <strong>{user?.username || "civil"}</strong>
            <small>{user?.department || "Civil"}</small>
          </span>
        </span>
      </header>

      <div className="rc__page">
        <div className="rc__intro">
          <h1 className="rc__title">{config.title}</h1>
          <p className="rc__sub">{config.subtitle}</p>
          {mode === "mine" && scope ? (
            <p className="rc__scope">
              Showing the whole <strong>{scope.department}</strong> discipline · {scope.records} records
            </p>
          ) : null}
        </div>

        <section className="rc__stats" aria-label="Summary">
          {[
            ["Records", summary?.total ?? meta.total],
            ["Pending", summary?.pending ?? 0],
            ["Completed", summary?.completed ?? 0],
            ["Archived", summary?.archived ?? 0],
          ].map(([label, value]) => (
            <div key={label} className="rc__stat">
              <span className="rc__statvalue">{value ?? 0}</span>
              <span className="rc__statlabel">{label}</span>
            </div>
          ))}
        </section>

        <section className="rc__filters" aria-label="Filters">
          <div className="rc__filtertop">
            <div className="rc__search">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <circle cx="7" cy="7" r="4.6" fill="none" stroke="currentColor" strokeWidth="1.5" />
                <path d="M10.4 10.4 14 14" stroke="currentColor" strokeWidth="1.5" />
              </svg>
              <input
                aria-label="Search records"
                onChange={(event) => setFilter("q")(event.target.value)}
                placeholder="Search number, description, project, location"
                type="search"
                value={filters.q}
              />
            </div>

            <div className="rc__filtermeta">
              <span className="rc__count">
                {loading ? "Loading…" : `${meta.total} record${meta.total === 1 ? "" : "s"}`}
                {activeCount ? ` · ${activeCount} filter${activeCount === 1 ? "" : "s"}` : ""}
              </span>
              {config.withRowActions ? (
                <button type="button" className="rc__copyvisible" onClick={copyVisible} disabled={loading || rows.length === 0}>
                  Copy visible rows
                </button>
              ) : null}
              <button type="button" className="rc__reset" onClick={resetFilters} disabled={!activeCount && !filters.q}>
                Reset filters
              </button>
            </div>
          </div>

          <div className="rc__grid">
            <Combobox label="Document type" value={filters.type} options={TYPE_OPTIONS} onChange={setFilter("type")} placeholder="All types" />
            <Combobox label="Project" value={filters.project} options={options.projects || []} onChange={setFilter("project")} placeholder="All projects" />
            <Combobox label="Discipline" value={filters.department} options={options.departments || []} onChange={setFilter("department")} placeholder="All disciplines" />
            <Combobox label="Location" value={filters.location} options={options.locations || []} onChange={setFilter("location")} placeholder="Any location" allowCustom customLabel="Filter by" />
            <Combobox label="Status" value={filters.status} options={STATUS_OPTIONS} onChange={setFilter("status")} placeholder="All statuses" />
            <Combobox
              label="Description"
              value={filters.description}
              options={options.descriptions || []}
              onChange={setFilter("description")}
              placeholder="Any description"
              allowCustom
              customLabel="Contains"
            />
            {config.withAction ? (
              <Combobox label="Action" value={filters.action} options={ACTION_OPTIONS} onChange={setFilter("action")} placeholder="All actions" />
            ) : null}
            <div className="rc__dates">
              <div className="rc__datefield">
                <label htmlFor="rc-from">From date</label>
                <input id="rc-from" onChange={(event) => setFilter("dateFrom")(event.target.value)} type="date" value={filters.dateFrom} />
              </div>
              <div className="rc__datefield">
                <label htmlFor="rc-to">To date</label>
                <input id="rc-to" onChange={(event) => setFilter("dateTo")(event.target.value)} type="date" value={filters.dateTo} />
              </div>
            </div>
          </div>
        </section>

        {authError ? (
          <div className="rc__notice" role="alert">
            <p>
              This screen reads live records, so it needs a signed-in session with the right role
              {mode === "mine" ? " (engineer or department head)." : " (document control or administrator)."}
            </p>
            <a href="/login">Sign in</a>
          </div>
        ) : error ? (
          <div className="rc__notice rc__notice--error" role="alert">
            <p>{error}</p>
            <button type="button" onClick={load}>
              Try again
            </button>
          </div>
        ) : (
          <div className="rc__tablecard">
            <div className="rc__scroll">
              <table className={`rc__table ${mode === "mine" ? "rc__table--mine" : ""}`}>
                <thead>
                  <tr>
                    {columns.map((column) => (
                      <th key={column.key} scope="col">
                        {column.label}
                      </th>
                    ))}
                  </tr>
                </thead>
                <tbody>
                  {loading && rows.length === 0
                    ? Array.from({ length: 5 }).map((_, index) => (
                        <tr key={`skeleton-${index}`} className="rc__skeletonrow" aria-hidden="true">
                          {columns.map((column) => (
                            <td key={column.key}>
                              <span className="rc__bone" />
                            </td>
                          ))}
                        </tr>
                      ))
                    : null}

                  {!loading && rows.length === 0
                    ? null
                    : rows.map((item) => {
                        const id = item.uniqueId || item.id || numberFor(item);
                        const status = statusOf(item);
                        return (
                          <tr key={id}>
                            {mode === "mine" ? (
                              <>
                                <td data-label="Document">
                                  <span className="rc__docnum">{numberFor(item)}</span>
                                  <span className="rc__docmeta">
                                    {item.isRevision ? `Revision of ${item.parentDocumentNumber || "parent"}` : null}
                                  </span>
                                </td>
                                <td data-label="Location" className="rc__cell--muted">
                                  {item.location || item.floor || "—"}
                                </td>
                                <td data-label="Description" className="rc__desccell rc__desccell--full">
                                  <span className="rc__desc rc__desc--full">
                                    {item.desc || item.subject || item.revNote || "No description"}
                                  </span>
                                </td>
                                <td data-label="Attachments & References" className="rc__attachcell">
                                  {(() => {
                                    const attachments = attachmentsOf(item);
                                    const references = referencesOf(item);
                                    if (attachments.length === 0 && references.length === 0) {
                                      return <span className="rc__cell--muted">—</span>;
                                    }
                                    return (
                                      <>
                                        {attachments.length > 0 ? (
                                          <span className="rc__attachrow">
                                            <span className="rc__attachlabel">Attach</span>
                                            {attachments.join(", ")}
                                          </span>
                                        ) : null}
                                        {references.length > 0 ? (
                                          <span className="rc__attachrow">
                                            <span className="rc__attachlabel">Ref</span>
                                            {references.join(", ")}
                                          </span>
                                        ) : null}
                                      </>
                                    );
                                  })()}
                                </td>
                                <td data-label="Downloaded / Archived" className="rc__person">
                                  <span className="rc__personline">
                                    <span className="rc__personlabel">Downloaded</span>
                                    {item.downloadedBy ? `${item.downloadedBy} · ${shortDate(item.downloadedAt || "")}` : "—"}
                                  </span>
                                  <span className="rc__personline">
                                    <span className="rc__personlabel">Archived</span>
                                    {item.archivedBy ? `${item.archivedBy} · ${shortDate(item.archivedAt || "")}` : "—"}
                                  </span>
                                </td>
                                <td data-label="Action">
                                  {item.action ? (
                                    <span className="rc__actionread" title={ACTION_MEANINGS[item.action] || item.action}>
                                      {item.action}
                                      <span className="rc__actionmeaning">{ACTION_MEANINGS[item.action] || ""}</span>
                                    </span>
                                  ) : (
                                    <span className="rc__cell--muted">No action yet</span>
                                  )}
                                </td>
                              </>
                            ) : (
                              <>
                            <td data-label="Document">
                              <span className="rc__docnum">{numberFor(item)}</span>
                              <span className="rc__docmeta">
                                {item.isRevision ? `Revision of ${item.parentDocumentNumber || "parent"}` : null}
                              </span>
                            </td>
                            <td data-label="Type">
                              <span className={`rc__type rc__type--${typeOf(item).toLowerCase()}`}>{typeOf(item)}</span>
                            </td>
                            <td data-label="Project">{item.project || "—"}</td>
                            <td data-label="Discipline">{item.department || "—"}</td>
                            <td data-label="Location" className="rc__cell--muted">{item.location || item.floor || "—"}</td>
                            <td
                              data-label="Description"
                              className="rc__desccell"
                              title={item.desc || item.subject || item.revNote || "No description"}
                            >
                              <span className="rc__desc">{item.desc || item.subject || item.revNote || "No description"}</span>
                            </td>
                            <td data-label={config.dateLabel} className="rc__cell--muted">{shortDate(dateFor(item, mode))}</td>
                            <td data-label="Status">
                              <span className={`rc__status rc__status--${status.tone}`}>{status.label}</span>
                            </td>

                            {config.showPeople ? (
                              <>
                                <td data-label="Raised by" className="rc__person">{item.user || "—"}</td>
                                <td data-label="Downloaded by" className="rc__person">
                                  {item.downloadedBy ? (
                                    <>
                                      {item.downloadedBy}
                                      <span className="rc__personwhen">{shortDate(item.downloadedAt || "")}</span>
                                    </>
                                  ) : (
                                    <span className="rc__cell--muted">Not downloaded</span>
                                  )}
                                </td>
                                <td data-label="Archived by" className="rc__person">
                                  {item.archivedBy ? (
                                    <>
                                      {item.archivedBy}
                                      <span className="rc__personwhen">{shortDate(item.archivedAt || "")}</span>
                                    </>
                                  ) : (
                                    <span className="rc__cell--muted">—</span>
                                  )}
                                </td>
                              </>
                            ) : null}

                            {config.readonlyAction ? (
                              <td data-label="Action">
                                {item.action ? (
                                  <span className="rc__actionread" title={ACTION_MEANINGS[item.action] || item.action}>
                                    {item.action}
                                    <span className="rc__actionmeaning">{ACTION_MEANINGS[item.action] || ""}</span>
                                  </span>
                                ) : (
                                  <span className="rc__cell--muted">No action yet</span>
                                )}
                              </td>
                            ) : null}

                            {config.withAction ? (
                              <td data-label="Action">
                                <div className="rc__actions">
                                  <div className="rc__actionrow">
                                    <label className="rc__sr" htmlFor={`action-${id}`}>
                                      Action for {numberFor(item)}
                                    </label>
                                    <select
                                      id={`action-${id}`}
                                      className="rc__actionselect"
                                      disabled={savingId === id}
                                      onChange={(event) => updateAction(item, event.target.value)}
                                      value={item.action || ""}
                                    >
                                      <option value="">No action</option>
                                      {ACTION_OPTIONS.map((option) => (
                                        <option key={option} value={option}>
                                          {option} · {ACTION_MEANINGS[option]}
                                        </option>
                                      ))}
                                    </select>
                                    {config.withRestore ? (
                                      <button
                                        type="button"
                                        className="rc__restore"
                                        disabled={savingId === id}
                                        onClick={() => restore(item)}
                                      >
                                        Restore
                                      </button>
                                    ) : null}
                                  </div>

                                  {config.withRowActions ? (
                                    <div className="rc__actionrow rc__actionrow--buttons">
                                      <button type="button" className="rc__docaction" disabled={savingId === id} onClick={() => copyOne(item)}>
                                        Copy
                                      </button>
                                      {!item.isRevision ? (
                                        <button type="button" className="rc__docaction" disabled={savingId === id} onClick={() => downloadWord(item)}>
                                          {typeOf(item) === "CPR" ? "Cover Word" : "Word"}
                                        </button>
                                      ) : null}
                                    </div>
                                  ) : null}
                                </div>
                              </td>
                            ) : null}

                            {config.withRowActions && !config.withAction ? (
                              <td data-label="Actions">
                                <div className="rc__actionrow rc__actionrow--buttons">
                                  <button type="button" className="rc__docaction" disabled={savingId === id} onClick={() => copyOne(item)}>
                                    Copy
                                  </button>
                                  {!item.isRevision ? (
                                    <button type="button" className="rc__docaction rc__docaction--primary" disabled={savingId === id} onClick={() => downloadWord(item)}>
                                      {typeOf(item) === "CPR" ? "Cover Word" : "Word"}
                                    </button>
                                  ) : null}
                                  {typeOf(item) === "CPR" ? (
                                    <button type="button" className="rc__docaction" disabled={savingId === id} onClick={() => downloadWord(item, "checklist")}>
                                      Checklist · 2 pages
                                    </button>
                                  ) : null}
                                  {item.isRevision && !item.isDone ? (
                                    <button type="button" className="rc__docaction" disabled={savingId === id} onClick={() => completeItem(item)}>
                                      Complete
                                    </button>
                                  ) : null}
                                  {mode === "queue" ? (
                                    <button type="button" className="rc__docaction rc__docaction--warn" disabled={savingId === id} onClick={() => archiveItem(item)}>
                                      Archive
                                    </button>
                                  ) : null}
                                </div>
                              </td>
                            ) : null}
                              </>
                            )}
                          </tr>
                        );
                      })}
                </tbody>
              </table>
            </div>

            {!loading && rows.length === 0 ? (
              <div className="rc__empty">
                <h2>No records match these filters</h2>
                <p>
                  {activeCount || filters.q
                    ? "Loosen one filter, or clear them all and start again."
                    : "This view is empty right now."}
                </p>
                {activeCount || filters.q ? (
                  <button type="button" onClick={resetFilters}>
                    Clear filters
                  </button>
                ) : null}
              </div>
            ) : null}

            <div className="rc__pager">
              <span className="rc__pages">
                Page {meta.page || page} of {meta.totalPages || 1} · {meta.total} records
              </span>
              <div className="rc__pagerbuttons">
                <button type="button" disabled={page <= 1 || loading} onClick={() => setPage((value) => Math.max(value - 1, 1))}>
                  Previous
                </button>
                <button
                  type="button"
                  disabled={page >= (meta.totalPages || 1) || loading}
                  onClick={() => setPage((value) => value + 1)}
                >
                  Next
                </button>
              </div>
            </div>
          </div>
        )}

        <p className="rc__foot">Local workspace · Contech · unified records view</p>
      </div>
    </main>
  );
}
