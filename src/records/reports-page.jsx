import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Combobox } from "./combobox";
import { API_URL } from "../config";
import { DC_HOME, dcNavItems } from "../utils/dcNav";
import { logout } from "../utils/session";
import { revisionLabel, revisionNumberName } from "../utils/documentDisplay";
import DocumentReferences from "../components/dc/DocumentReferences";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "./records-workspace.css";
import "./reports-page.css";

const PAGE_SIZE = 20;

const EMPTY_FILTERS = {
  scope: "",
  type: "",
  project: "",
  department: "",
  location: "",
  description: "",
  action: "",
  status: "",
  dateFrom: "",
  dateTo: "",
};

const TYPE_OPTIONS = ["IR", "CPR", "PPIR", "TR", "SD", "REVISION"];
const STATUS_OPTIONS = ["Pending", "Completed"];
const ACTION_OPTIONS = ["A", "B", "C", "D"];
const ACTION_LABEL = { A: "Approved", B: "Approved as noted", C: "Revise and resubmit", D: "Rejected" };

function shortDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value).slice(0, 10);
  return date.toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric" });
}

function serializeSvg(svg) {
  const clone = svg.cloneNode(true);
  clone.setAttribute("xmlns", "http://www.w3.org/2000/svg");
  return new XMLSerializer().serializeToString(clone);
}

function downloadBlob(blob, filename) {
  const url = URL.createObjectURL(blob);
  const anchor = document.createElement("a");
  anchor.href = url;
  anchor.download = filename;
  document.body.appendChild(anchor);
  anchor.click();
  anchor.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

function BarChart({ title, rows, tone = "forest", filename }) {
  const svgRef = useRef(null);
  const data = rows.slice(0, 8);
  const max = Math.max(1, ...data.map((row) => row.value));
  const barHeight = 20;
  const gap = 12;
  const height = Math.max(90, data.length * (barHeight + gap) + 24);
  const labelWidth = 132;
  const chartWidth = 320;

  const colors = { forest: "#24382c", ochre: "#a96a1c", muted: "#3d5344" };

  const exportSvg = () => {
    if (!svgRef.current) return;
    downloadBlob(new Blob([serializeSvg(svgRef.current)], { type: "image/svg+xml" }), `${filename}.svg`);
  };

  const exportPng = () => {
    if (!svgRef.current) return;
    const source = serializeSvg(svgRef.current);
    const image = new Image();
    image.onload = () => {
      const canvas = document.createElement("canvas");
      const scale = 2;
      canvas.width = chartWidth * scale;
      canvas.height = height * scale;
      const context = canvas.getContext("2d");
      context.fillStyle = "#f7f0e1";
      context.fillRect(0, 0, canvas.width, canvas.height);
      context.drawImage(image, 0, 0, canvas.width, canvas.height);
      canvas.toBlob((blob) => blob && downloadBlob(blob, `${filename}.png`), "image/png");
    };
    image.src = `data:image/svg+xml;base64,${window.btoa(unescape(encodeURIComponent(source)))}`;
  };

  return (
    <section className="rp__chart" aria-labelledby={`rp-${filename}`}>
      <div className="rp__charthead">
        <h2 id={`rp-${filename}`}>{title}</h2>
        <div className="rp__charttools">
          <button type="button" onClick={exportPng} disabled={!data.length}>
            PNG
          </button>
          <button type="button" onClick={exportSvg} disabled={!data.length}>
            SVG
          </button>
        </div>
      </div>

      {data.length === 0 ? (
        <p className="rp__chartempty">No records for this filter.</p>
      ) : (
        <svg ref={svgRef} className="rp__svg" viewBox={`0 0 ${chartWidth} ${height}`} role="img" aria-label={title}>
          <rect x="0" y="0" width={chartWidth} height={height} fill="#f7f0e1" />
          {data.map((row, index) => {
            const y = index * (barHeight + gap) + 6;
            const width = Math.max(3, (row.value / max) * (chartWidth - labelWidth - 34));
            return (
              <g key={`${row.label}-${index}`}>
                <text x="0" y={y + barHeight - 6} fontSize="11" fill="#5b5344" fontFamily="Karla, sans-serif">
                  {row.label.length > 18 ? `${row.label.slice(0, 17)}…` : row.label}
                </text>
                <rect x={labelWidth} y={y + 2} width={width} height={barHeight - 6} fill={colors[tone]} rx="1" />
                <text
                  x={labelWidth + width + 6}
                  y={y + barHeight - 6}
                  fontSize="11"
                  fill="#22302a"
                  fontFamily="Karla, sans-serif"
                >
                  {row.value}
                </text>
              </g>
            );
          })}
        </svg>
      )}
    </section>
  );
}

export default function ReportsPage() {
  const [filters, setFilters] = useState(EMPTY_FILTERS);
  const [page, setPage] = useState(1);
  const [summary, setSummary] = useState(null);
  const [options, setOptions] = useState({});
  const [rows, setRows] = useState([]);
  const [meta, setMeta] = useState({ total: 0, totalPages: 1 });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [authError, setAuthError] = useState(false);
  const [user, setUser] = useState(null);
  const abortRef = useRef(null);

  useEffect(() => {
    fetch(`${API_URL}/session`, { credentials: "include" })
      .then((response) => (response.ok ? response.json() : null))
      .then((data) => data && setUser(data.user))
      .catch(() => {});
  }, []);

  const queryString = useMemo(() => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(filters)) {
      if (String(value).trim()) params.set(key, String(value).trim());
    }
    return params.toString();
  }, [filters]);

  const load = useCallback(async () => {
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    setError("");
    setAuthError(false);

    try {
      const [summaryResponse, recordsResponse] = await Promise.all([
        fetch(`${API_URL}/reports/summary?${queryString}`, { credentials: "include", signal: controller.signal }),
        fetch(`${API_URL}/reports/records?${queryString}&page=${page}&pageSize=${PAGE_SIZE}`, {
          credentials: "include",
          signal: controller.signal,
        }),
      ]);

      if (summaryResponse.status === 401 || summaryResponse.status === 403) {
        setAuthError(true);
        setLoading(false);
        return;
      }
      if (!summaryResponse.ok || !recordsResponse.ok) throw new Error("The report could not be loaded.");

      const summaryData = await summaryResponse.json();
      const recordsData = await recordsResponse.json();
      setSummary(summaryData);
      setOptions(summaryData.filters || {});
      setRows(recordsData.items || []);
      setMeta({ total: recordsData.total || 0, totalPages: recordsData.totalPages || 1 });
    } catch (requestError) {
      if (requestError.name === "AbortError") return;
      setError(requestError.message || "Could not load the report.");
    } finally {
      setLoading(false);
    }
  }, [page, queryString]);

  useEffect(() => {
    const timer = window.setTimeout(load, 260);
    return () => window.clearTimeout(timer);
  }, [load]);

  const setFilter = (key) => (value) => {
    setPage(1);
    setFilters((current) => ({ ...current, [key]: value }));
  };

  const filtered = summary?.filtered || {};
  const activeCount = Object.values(filters).filter((value) => String(value).trim() !== "").length;

  const chartRows = (map) =>
    Object.entries(map || {})
      .map(([label, value]) => ({ label, value }))
      .sort((a, b) => b.value - a.value);

  const isEngineer = user?.role === "engineer" || user?.role === "head";

  const nav = isEngineer
    ? [
        { label: "New request", href: "/engineer" },
        { label: "My records", href: "/engineer-records" },
        { label: "Reports", href: "/engineer/reports", current: true },
      ]
    : dcNavItems("report");

  const homeHref = isEngineer ? "/engineer" : user?.role === "admin" ? "/admin" : DC_HOME;

  return (
    <main className="rc">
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
            <strong>{user?.username || "—"}</strong>
            <small>{user?.department || ""}</small>
          </span>
          <button type="button" className="rc__logout" onClick={logout}>
            Logout
          </button>
        </span>
      </header>

      <div className="rc__page">
        <div className="rc__intro">
          <h1 className="rc__title">Reports</h1>
          <p className="rc__sub">
            {isEngineer
              ? `Records, action and activity for the ${user?.department || ""} discipline.`
              : "Project records, consultant actions and activity across the controlled register."}
          </p>
        </div>

        <section className="rc__stats" aria-label="Summary">
          {[
            ["Records", filtered.total ?? 0],
            ["Active", summary?.active?.total ?? 0],
            ["Archived", summary?.archived?.total ?? 0],
            ["Pending", filtered.pending ?? 0],
            ["Completed", filtered.completed ?? 0],
            ["Downloaded", filtered.downloaded ?? 0],
          ].map(([label, value]) => (
            <div key={label} className="rc__stat">
              <span className="rc__statvalue">{value}</span>
              <span className="rc__statlabel">{label}</span>
            </div>
          ))}
        </section>

        <section className="rc__filters" aria-label="Filters">
          <div className="rc__filtertop">
            <div className="rc__filtermeta rc__filtermeta--start">
              <span className="rc__count">{loading ? "Loading…" : `${meta.total} matching records`}</span>
            </div>
            <div className="rp__exports">
              <a className="rp__export" href={`${API_URL}/reports/export.xlsx?${queryString}`} download>
                Excel (.xlsx)
              </a>
              <a className="rp__export" href={`${API_URL}/reports/export.csv?${queryString}`} download>
                CSV
              </a>
              <button type="button" className="rc__reset" onClick={() => { setPage(1); setFilters(EMPTY_FILTERS); }} disabled={!activeCount}>
                Reset filters
              </button>
            </div>
          </div>

          <div className="rc__grid">
            <Combobox label="Records" value={filters.scope === "active" ? "Active" : filters.scope === "archived" ? "Archived" : ""} options={["Active", "Archived"]} onChange={(value) => setFilter("scope")(value.toLowerCase())} placeholder="Active and archived" />
            <Combobox label="Document type" value={filters.type} options={TYPE_OPTIONS} onChange={setFilter("type")} placeholder="All types" />
            <Combobox label="Project" value={filters.project} options={options.projects || []} onChange={setFilter("project")} placeholder="All projects" />
            <Combobox label="Discipline" value={filters.department} options={options.departments || []} onChange={setFilter("department")} placeholder="All disciplines" />
            <Combobox label="Location" value={filters.location} options={options.locations || []} onChange={setFilter("location")} placeholder="Any location" allowCustom customLabel="Contains" />
            <Combobox label="Description" value={filters.description} options={options.descriptions || []} onChange={setFilter("description")} placeholder="Any description" allowCustom customLabel="Contains" />
            <Combobox label="Action" value={filters.action} options={ACTION_OPTIONS} onChange={setFilter("action")} placeholder="All actions" />
            <Combobox label="Status" value={filters.status} options={STATUS_OPTIONS} onChange={setFilter("status")} placeholder="All statuses" />
            <div className="rc__dates">
              <div className="rc__datefield">
                <label htmlFor="rp-from">From date</label>
                <input id="rp-from" onChange={(event) => setFilter("dateFrom")(event.target.value)} type="date" value={filters.dateFrom} />
              </div>
              <div className="rc__datefield">
                <label htmlFor="rp-to">To date</label>
                <input id="rp-to" onChange={(event) => setFilter("dateTo")(event.target.value)} type="date" value={filters.dateTo} />
              </div>
            </div>
          </div>
        </section>

        {authError ? (
          <div className="rc__notice" role="alert">
            <p>Reports need a signed-in session with the right role.</p>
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
          <>
            <div className="rp__charts">
              <BarChart title="Documents by project" rows={chartRows(filtered.byProject)} filename="by-project" />
              <BarChart title="Documents by type" rows={chartRows(filtered.byType)} filename="by-type" tone="muted" />
              <BarChart title="Consultant action" rows={chartRows(filtered.byAction)} filename="by-action" tone="ochre" />
              <BarChart
                title="Records by date"
                rows={chartRows(filtered.byDate).sort((a, b) => a.label.localeCompare(b.label)).slice(-8)}
                filename="by-date"
                tone="muted"
              />
            </div>

            <div className="rc__tablecard">
              <div className="rc__scroll">
                <table className="rc__table rp__table">
                  <thead>
                    <tr>
                      <th scope="col">Document</th>
                      <th scope="col">Revision</th>
                      <th scope="col">Type</th>
                      <th scope="col">Project</th>
                      <th scope="col">Discipline</th>
                      <th scope="col">Description</th>
                      <th scope="col">Location</th>
                      <th scope="col">Engineer</th>
                      <th scope="col">Status</th>
                      <th scope="col">Action</th>
                      <th scope="col">Date</th>
                    </tr>
                  </thead>
                  <tbody>
                    {loading && rows.length === 0
                      ? Array.from({ length: 4 }).map((_, index) => (
                          <tr key={`sk-${index}`} className="rc__skeletonrow" aria-hidden="true">
                            {Array.from({ length: 11 }).map((__, cell) => (
                              <td key={cell}>
                                <span className="rc__bone" />
                              </td>
                            ))}
                          </tr>
                        ))
                      : rows.map((item) => (
                          <tr key={item.uniqueId || item.id}>
                            <td data-label="Document">
                              <span className="rc__docnum">{item.irNo || item.revNo || item.sdNo || "—"}</span>
                            </td>
                            <td data-label="Revision" className="rc__revision" title={revisionNumberName(item)}>{revisionLabel(item)}</td>
                            <td data-label="Type">
                              <span className={`rc__type rc__type--${String(item.requestType || "").toLowerCase()}`}>
                                {item.requestType || "IR"}
                              </span>
                            </td>
                            <td data-label="Project">{item.project || "—"}</td>
                            <td data-label="Discipline">{item.department || "—"}</td>
                            <td
                              data-label="Description"
                              className="rc__desccell"
                              title={item.desc || item.revNote || item.subject || "No description"}
                            >
                              <span className="rc__desc">{item.desc || item.revNote || item.subject || "No description"}</span>
                              {item.isRevision ? null : <DocumentReferences item={item} />}
                            </td>
                            <td data-label="Location" className="rc__cell--muted">{item.location || item.floor || "—"}</td>
                            <td data-label="Engineer" className="rc__person">{item.user || "—"}</td>
                            <td data-label="Status">
                              <span className={`rc__status rc__status--${item.isDone ? "done" : "pending"}`}>
                                {item.isDone ? "Completed" : "Pending"}
                              </span>
                            </td>
                            <td data-label="Action">
                              {item.action ? (
                                <span className="rc__actionread" title={ACTION_LABEL[item.action] || ""}>
                                  {item.action}
                                  <span className="rc__actionmeaning">{ACTION_LABEL[item.action] || ""}</span>
                                </span>
                              ) : (
                                <span className="rc__cell--muted">—</span>
                              )}
                            </td>
                            <td data-label="Date" className="rc__cell--muted">
                              {shortDate(item.receivedDate || item.sentAt || item.createdAt || item.archivedAt)}
                            </td>
                          </tr>
                        ))}
                  </tbody>
                </table>
              </div>

              {!loading && rows.length === 0 ? (
                <div className="rc__empty">
                  <h2>No records match these filters</h2>
                  <p>Loosen one filter, or reset them and start again.</p>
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
                  <button type="button" disabled={page >= (meta.totalPages || 1) || loading} onClick={() => setPage((value) => value + 1)}>
                    Next
                  </button>
                </div>
              </div>
            </div>
          </>
        )}

        <p className="rc__foot">Local workspace · Contech · reports</p>
      </div>
    </main>
  );
}
