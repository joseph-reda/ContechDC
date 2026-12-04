// Dialogs shared by the Word templates and Word checklists sections:
// upload or replace a file, move a template to the archive, and see versions.
import { useCallback, useEffect, useRef, useState } from "react";

import {
  DEPARTMENT_LABELS,
  describeTemplate,
  downloadSampleExport,
  formatDate,
  formatSize,
  getJson,
  sendFile,
  sendJson,
  versionDownloadUrl,
} from "./templateApi";
import "./word-templates.css";

/** Modal dialog in the admin style (also used by the Settings tab). */
export function Dialog({ title, labelId, onClose, busy, children, wide = false, role = "dialog" }) {
  const panelRef = useRef(null);
  useEffect(() => {
    const previous = document.activeElement;
    panelRef.current?.querySelector("button, input, select")?.focus();
    const onKey = (event) => { if (event.key === "Escape" && !busy) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => {
      document.removeEventListener("keydown", onKey);
      previous?.focus?.();
    };
  }, [busy, onClose]);
  return (
    <div className="wtm-dialog" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
      <div ref={panelRef} className={`wtm-dialog__panel${wide ? " wtm-dialog__panel--wide" : ""}`} role={role} aria-modal="true" aria-labelledby={labelId}>
        <h2 id={labelId}>{title}</h2>
        {children}
      </div>
    </div>
  );
}

function PlaceholderReport({ report }) {
  if (!report) return null;
  const warnings = [];
  if (report.missingRequired.length) warnings.push(`Required placeholder missing: ${report.missingRequired.map((key) => `{{${key}}}`).join(", ")}. The export would leave the document number empty.`);
  if (report.unknown.length) warnings.push(`Not filled by the export (left as written): ${report.unknown.map((key) => `{{${key}}}`).join(", ")}.`);
  if (report.missingFromCurrent.length) warnings.push(`In ${report.comparedWith} but not in this file: ${report.missingFromCurrent.map((key) => `{{${key}}}`).join(", ")}.`);
  return (
    <div className="wtm-report" aria-live="polite">
      <p className="wtm-report__title">
        {report.placeholders.length} placeholder{report.placeholders.length === 1 ? "" : "s"} found in {report.fileName} ({formatSize(report.size)})
      </p>
      {report.placeholders.length > 0 && (
        <ul className="wtm-chips">
          {report.placeholders.map((placeholder) => (
            <li key={placeholder.key} className={placeholder.known ? "wtm-chip" : "wtm-chip wtm-chip--warn"}>{`{{${placeholder.written}}}`}</li>
          ))}
        </ul>
      )}
      {warnings.length > 0 ? (
        <ul className="wtm-warnings">{warnings.map((warning) => <li key={warning}>{warning}</li>)}</ul>
      ) : (
        <p className="wtm-report__ok">Every placeholder is filled by the export{report.comparedWith ? `, and nothing in ${report.comparedWith} is lost` : ""}.</p>
      )}
    </div>
  );
}

/**
 * Upload a new template (mode "create") or a new version of one ("replace").
 * The file is checked on the server first; the report is shown before saving.
 */
export function TemplateUploadDialog({ mode, template, meta, preset = {}, onClose, onSaved, showToast }) {
  const replacing = mode === "replace";
  const [part, setPart] = useState(replacing ? template.part : preset.part || "cover");
  const [docType, setDocType] = useState(preset.docType || "IR");
  const [department, setDepartment] = useState(preset.department ?? "ARCH");
  const [project, setProject] = useState("");
  const [checklistNumber, setChecklistNumber] = useState(preset.checklistNumber || "");
  const [label, setLabel] = useState("");
  const [checklistDepartments, setChecklistDepartments] = useState(preset.departments || []);
  const [file, setFile] = useState(null);
  // The server's check of the chosen file, tagged with the request it answers.
  const [check, setCheck] = useState({ key: "", report: null, error: "" });
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const slotQuery = useCallback(() => {
    if (replacing) return `templateId=${encodeURIComponent(template.id)}`;
    const params = new URLSearchParams({ part });
    if (part === "cover") {
      params.set("docType", docType);
      params.set("department", department);
      params.set("project", project);
    } else {
      params.set("checklistNumber", checklistNumber);
      params.set("label", label);
      params.set("departments", checklistDepartments.join(","));
    }
    return params.toString();
  }, [replacing, template, part, docType, department, project, checklistNumber, label, checklistDepartments]);

  // Check the chosen file whenever it, or the slot it is compared with, changes.
  const inspectQuery = replacing || part === "cover" ? slotQuery() : "part=checklist";
  const localError = !file ? ""
    : !/\.docx$/i.test(file.name) ? (/\.(docm|dotm)$/i.test(file.name) ? "Macro-enabled Word files are not accepted." : "Only Word documents (.docx) are accepted.")
      : file.size > meta.maxBytes ? `The file is larger than ${Math.round(meta.maxBytes / (1024 * 1024))} MB.` : "";
  const checkKey = file && !localError ? `${file.name}|${file.size}|${file.lastModified}|${inspectQuery}` : "";
  useEffect(() => {
    if (!checkKey) return undefined;
    let cancelled = false;
    sendFile(`/admin/word-templates/inspect?${inspectQuery}`, file)
      .then((data) => { if (!cancelled) setCheck({ key: checkKey, report: data, error: "" }); })
      .catch((caught) => { if (!cancelled) setCheck({ key: checkKey, report: null, error: caught.message }); });
    return () => { cancelled = true; };
  }, [checkKey, file, inspectQuery]);
  const current = check.key === checkKey;
  const report = checkKey && current ? check.report : null;
  const checkError = localError || (checkKey && current ? check.error : "");
  const checking = Boolean(checkKey) && !current;

  const missingFields = !replacing && part === "checklist"
    && (!checklistNumber || !label.trim() || checklistDepartments.length === 0);
  const canSave = file && report && !checkError && !checking && !saving && !missingFields;

  const save = async () => {
    setSaving(true);
    setError("");
    try {
      const path = replacing ? `/admin/word-templates/${encodeURIComponent(template.id)}/replace` : `/admin/word-templates?${slotQuery()}`;
      const data = await sendFile(path, file);
      showToast(replacing ? `New version of ${describeTemplate(template)} saved` : `${describeTemplate(data.template)} uploaded`);
      onSaved(data.template);
    } catch (caught) {
      setError(caught.message);
    } finally {
      setSaving(false);
    }
  };

  const toggleChecklistDepartment = (value) => setChecklistDepartments((current) => (
    current.includes(value) ? current.filter((entry) => entry !== value) : [...current, value]
  ));

  const title = replacing ? `Replace ${describeTemplate(template)}` : part === "checklist" ? "New checklist" : "Upload template";
  return (
    <Dialog title={title} labelId="wtm-upload-title" onClose={onClose} busy={saving}>
      {replacing ? (
        <div className="wtm-affects">
          <p><strong>Affected exports:</strong> {template.part === "checklist"
            ? `new requests that choose checklist ${template.checklistNumber}. Records created before keep the checklist file they were created with.`
            : `every ${describeTemplate(template)} export that uses this template (${template.records} record${template.records === 1 ? "" : "s"} today).`}</p>
          <p>The current file, {template.activeVersion?.fileName} (version {template.versionCount}), stays as an older version and can be downloaded.</p>
        </div>
      ) : (
        <div className="wtm-form">
          {meta.checklistEnabled && !preset.part && (
            <fieldset className="wtm-segment">
              <legend>Part</legend>
              <label><input type="radio" name="wtm-part" checked={part === "cover"} onChange={() => setPart("cover")} /> Cover</label>
              <label><input type="radio" name="wtm-part" checked={part === "checklist"} onChange={() => setPart("checklist")} /> Checklist</label>
            </fieldset>
          )}
          {part === "cover" ? (
            <div className="wtm-grid">
              <label className="wtm-field">
                <span>Document type</span>
                <select value={docType} onChange={(event) => setDocType(event.target.value)}>
                  {meta.docTypes.filter((type) => type !== "PPIR").map((type) => <option key={type} value={type}>{type}</option>)}
                </select>
              </label>
              <label className="wtm-field">
                <span>Department</span>
                <select value={department} onChange={(event) => setDepartment(event.target.value)}>
                  <option value="">{DEPARTMENT_LABELS[""]}</option>
                  {meta.departments.map((value) => <option key={value} value={value}>{DEPARTMENT_LABELS[value] || value}</option>)}
                </select>
              </label>
              <label className="wtm-field">
                <span>Project</span>
                <select value={project} onChange={(event) => setProject(event.target.value)}>
                  <option value="">All projects</option>
                  {meta.projects.map((value) => <option key={value} value={value}>{value}</option>)}
                </select>
              </label>
            </div>
          ) : (
            <div className="wtm-grid">
              <label className="wtm-field">
                <span>Checklist number</span>
                <input type="number" min="1" max="99" value={checklistNumber} onChange={(event) => setChecklistNumber(event.target.value)} />
              </label>
              <label className="wtm-field wtm-field--wide">
                <span>Name engineers see</span>
                <input value={label} maxLength={150} onChange={(event) => setLabel(event.target.value)} placeholder="Checklist for …" />
              </label>
              <fieldset className="wtm-field wtm-field--wide wtm-checks">
                <legend>Departments that may use it</legend>
                {meta.checklistDepartments.map((value) => (
                  <label key={value}><input type="checkbox" checked={checklistDepartments.includes(value)} onChange={() => toggleChecklistDepartment(value)} /> {DEPARTMENT_LABELS[value] || value}</label>
                ))}
              </fieldset>
            </div>
          )}
        </div>
      )}

      <label className="wtm-file">
        <span>Word file (.docx, at most {Math.round(meta.maxBytes / (1024 * 1024))} MB)</span>
        <input type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document" disabled={saving}
          onChange={(event) => setFile(event.target.files?.[0] || null)} />
      </label>
      {checking && <p className="wtm-muted" role="status">Checking the file…</p>}
      {checkError && <p className="wtm-error" role="alert">{checkError}</p>}
      <PlaceholderReport report={report} />
      {error && <p className="wtm-error" role="alert">{error}</p>}

      <div className="wtm-dialog__buttons">
        <button type="button" className="wtm-button" disabled={saving} onClick={onClose}>Cancel</button>
        <button type="button" className="wtm-button wtm-button--primary" disabled={!canSave} onClick={save}>
          {saving ? "Uploading…" : replacing ? "Replace template" : "Upload template"}
        </button>
      </div>
    </Dialog>
  );
}

/** Moves a template to the archive after showing exactly what changes. */
export function TemplateArchiveDialog({ template, onClose, onArchived, showToast }) {
  const [impact, setImpact] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    getJson(`/admin/word-templates/${encodeURIComponent(template.id)}/impact`)
      .then((data) => setImpact(data.impact))
      .catch((caught) => setLoadError(caught.message));
  }, [template.id]);

  const archive = async () => {
    setBusy(true);
    setError("");
    try {
      await sendJson(`/admin/word-templates/${encodeURIComponent(template.id)}`, "DELETE");
      showToast(`${describeTemplate(template)} moved to the archive`);
      onArchived();
    } catch (caught) {
      setError(caught.message);
      if (caught.data?.impact) setImpact(caught.data.impact);
    } finally {
      setBusy(false);
    }
  };

  const isChecklist = template.part === "checklist";
  return (
    <Dialog title={`Delete ${describeTemplate(template)}?`} labelId="wtm-archive-title" onClose={onClose} busy={busy} role="alertdialog">
      {!impact && !loadError && <p className="wtm-muted" role="status">Checking which exports use this template…</p>}
      {loadError && <p className="wtm-error" role="alert">{loadError}</p>}
      {impact && isChecklist && (
        <div className="wtm-affects">
          <p><strong>{impact.records}</strong> record{impact.records === 1 ? "" : "s"} use this checklist. They keep the checklist file they were created with.</p>
          <p>Engineers can no longer choose it for new requests{impact.assignments?.departments?.length
            ? ` in ${impact.assignments.departments.join(", ")}${impact.assignments.projects?.length ? ` (projects ${impact.assignments.projects.join(", ")})` : " (all projects)"}`
            : ""}.</p>
        </div>
      )}
      {impact && !isChecklist && (
        <div className="wtm-affects">
          <p>Used by <strong>{impact.records}</strong> record{impact.records === 1 ? "" : "s"} today.</p>
          {impact.fallbacks.length > 0 && (
            <ul className="wtm-fallbacks">
              {impact.fallbacks.map((fallback) => (
                <li key={fallback.label}>
                  {fallback.records} record{fallback.records === 1 ? "" : "s"}{fallback.projects.length ? ` (${fallback.projects.join(", ")})` : ""} will use <strong>{fallback.label}</strong>{fallback.fileName ? ` (${fallback.fileName})` : ""}
                </li>
              ))}
            </ul>
          )}
          <p>New {template.docType}{template.department ? ` ${template.department}` : ""} exports{template.project ? ` for ${template.project}` : ""} will use{" "}
            <strong>{impact.ownFallback ? `${impact.ownFallback.label} (${impact.ownFallback.fileName})` : "no template"}</strong>.</p>
          {impact.blocked && <p className="wtm-error" role="alert">{impact.blockedReason}</p>}
        </div>
      )}
      <p className="wtm-muted">The file is not deleted. The template moves to the archive and can be restored.</p>
      {error && <p className="wtm-error" role="alert">{error}</p>}
      <div className="wtm-dialog__buttons">
        <button type="button" className="wtm-button" disabled={busy} onClick={onClose}>Cancel</button>
        <button type="button" className="wtm-button wtm-button--danger" disabled={busy || !impact || impact.blocked} onClick={archive}>
          {busy ? "Moving…" : "Move to archive"}
        </button>
      </div>
    </Dialog>
  );
}

const AUDIT_LABELS = {
  "template.register": "Registered from the folder",
  "template.upload": "Uploaded",
  "template.replace": "Replaced",
  "template.archive": "Moved to the archive",
  "template.restore": "Restored",
};

/** Every version of a template, with download and test export, and its audit trail. */
export function TemplateVersionsDialog({ template, onClose, showToast }) {
  const [history, setHistory] = useState(null);
  const [error, setError] = useState("");
  const [busyVersion, setBusyVersion] = useState("");

  useEffect(() => {
    getJson(`/admin/word-templates/${encodeURIComponent(template.id)}/history`)
      .then(setHistory)
      .catch((caught) => setError(caught.message));
  }, [template.id]);

  const testExport = async (version) => {
    setBusyVersion(version.id);
    try {
      const name = await downloadSampleExport(version.id);
      showToast(`Test export ${name} downloaded (sample data)`);
    } catch (caught) {
      showToast(caught.message, "error");
    } finally {
      setBusyVersion("");
    }
  };

  return (
    <Dialog title={`Versions · ${describeTemplate(template)}`} labelId="wtm-versions-title" onClose={onClose} busy={false} wide>
      {!history && !error && <p className="wtm-muted" role="status">Loading versions…</p>}
      {error && <p className="wtm-error" role="alert">{error}</p>}
      {history && (
        <>
          <div className="wtm-tablewrap">
            <table className="wtm-table wtm-table--compact">
              <thead><tr><th scope="col">Version</th><th scope="col">File</th><th scope="col">Uploaded</th><th scope="col"><span className="wtm-sr">Actions</span></th></tr></thead>
              <tbody>
                {history.versions.map((version) => (
                  <tr key={version.id}>
                    <td>v{version.number}{version.active && <span className="wtm-badge wtm-badge--active">In use</span>}</td>
                    <td>
                      <div>{version.fileName}</div>
                      <div className="wtm-muted">{version.storage === "folder" ? "Template folder" : "Uploaded"} · {formatSize(version.size)}{!version.available && " · file missing"}</div>
                    </td>
                    <td>{formatDate(version.uploadedAt)}<div className="wtm-muted">{version.uploadedBy}</div></td>
                    <td className="wtm-actions">
                      {version.available && <a className="wtm-link" href={versionDownloadUrl(version.id)}>Download</a>}
                      {version.available && (
                        <button type="button" className="wtm-link" disabled={busyVersion === version.id} onClick={() => testExport(version)}>
                          {busyVersion === version.id ? "Building…" : "Test export"}
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <h3 className="wtm-subhead">History</h3>
          {history.audit.length === 0 ? <p className="wtm-muted">No changes recorded yet.</p> : (
            <ol className="wtm-audit">
              {history.audit.map((entry) => (
                <li key={entry.id}><span>{formatDate(entry.at)}</span> <strong>{AUDIT_LABELS[entry.action] || entry.action}</strong> by {entry.actor}<div className="wtm-muted">{entry.summary}</div></li>
              ))}
            </ol>
          )}
        </>
      )}
      <div className="wtm-dialog__buttons">
        <button type="button" className="wtm-button" onClick={onClose}>Close</button>
      </div>
    </Dialog>
  );
}
