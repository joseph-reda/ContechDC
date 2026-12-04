// Admin → Data Setup → Word templates. One table of every template an export
// can use (covers by type, department and project; checklist files), with
// Upload, Replace, Download, Versions and Delete (to the archive, restorable).
import { useCallback, useEffect, useMemo, useState } from "react";

import { TemplateArchiveDialog, TemplateUploadDialog, TemplateVersionsDialog } from "./TemplateDialogs";
import { DEPARTMENT_LABELS, describeTemplate, formatDate, getJson, sendJson, versionDownloadUrl } from "./templateApi";
import "./word-templates.css";

const SCOPE_LABELS = {
  specific: "Specific",
  general: "General fallback",
  checklist: "Checklist",
};

function typeOf(template) {
  return template.part === "checklist" ? "CHECKLIST" : template.docType;
}

function TemplateRow({ template, onAction }) {
  const file = template.activeVersion;
  const name = describeTemplate(template);
  const isChecklist = template.part === "checklist";
  return (
    <tr className={template.archived ? "wtm-row--archived" : undefined}>
      <th scope="row">
        <span className="wtm-type">{isChecklist ? `Checklist ${template.checklistNumber}` : template.docType}</span>
        <span className={`wtm-badge wtm-badge--${template.scope}`}>{SCOPE_LABELS[template.scope]}</span>
      </th>
      <td>
        {isChecklist
          ? template.allowedDepartments.map((value) => DEPARTMENT_LABELS[value] || value).join(", ")
          : DEPARTMENT_LABELS[template.department] || template.department}
        {!isChecklist && <div className="wtm-muted">{template.project || "All projects"}</div>}
        {isChecklist && <div className="wtm-muted">{template.label}</div>}
      </td>
      <td>
        <div className="wtm-file-name">{file?.fileName || "—"}</div>
        <div className="wtm-muted">
          v{file?.number || 1} of {template.versionCount} · {file?.storage === "folder" ? "template folder" : "uploaded"}
        </div>
        {file && !file.available && <div className="wtm-error">File missing: exports fall back to the next template</div>}
      </td>
      <td>{template.records} record{template.records === 1 ? "" : "s"}</td>
      <td>
        {formatDate(template.archived ? template.archivedAt : template.updatedAt)}
        <div className="wtm-muted">{template.archived ? `archived by ${template.archivedBy}` : template.updatedBy}</div>
      </td>
      <td className="wtm-actions">
        {template.archived ? (
          <button type="button" className="wtm-link" aria-label={`Restore ${name}`} onClick={() => onAction("restore", template)}>Restore</button>
        ) : (
          <button type="button" className="wtm-link" aria-label={`Replace ${name}`} onClick={() => onAction("replace", template)}>Replace</button>
        )}
        {file?.available && <a className="wtm-link" aria-label={`Download ${name}`} href={versionDownloadUrl(file.id)}>Download</a>}
        <button type="button" className="wtm-link" aria-label={`Versions of ${name}`} onClick={() => onAction("versions", template)}>Versions</button>
        {!template.archived && (
          <button type="button" className="wtm-link wtm-link--danger" aria-label={`Delete ${name}`} onClick={() => onAction("archive", template)}>Delete</button>
        )}
      </td>
    </tr>
  );
}

function TemplateTable({ templates, onAction, caption }) {
  return (
    <div className="wtm-tablewrap">
      <table className="wtm-table">
        <caption className="wtm-sr">{caption}</caption>
        <thead>
          <tr>
            <th scope="col">Type</th>
            <th scope="col">Department · project</th>
            <th scope="col">File in use</th>
            <th scope="col">Used by</th>
            <th scope="col">Last updated</th>
            <th scope="col"><span className="wtm-sr">Actions</span></th>
          </tr>
        </thead>
        <tbody>
          {templates.map((template) => <TemplateRow key={template.id} template={template} onAction={onAction} />)}
        </tbody>
      </table>
    </div>
  );
}

export default function WordTemplatesSection({ showToast }) {
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [typeFilter, setTypeFilter] = useState("all");
  const [departmentFilter, setDepartmentFilter] = useState("all");
  const [dialog, setDialog] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    let cancelled = false;
    getJson("/admin/word-templates")
      .then((loaded) => { if (!cancelled) { setData(loaded); setLoadError(""); } })
      .catch((error) => { if (!cancelled) setLoadError(error.message); });
    return () => { cancelled = true; };
  }, [reloadKey]);

  const load = useCallback(() => setReloadKey((key) => key + 1), []);

  const closeDialog = useCallback(() => setDialog(null), []);
  const afterChange = useCallback(() => { setDialog(null); load(); }, [load]);

  const onAction = useCallback(async (action, template) => {
    if (action !== "restore") {
      setDialog({ kind: action, template });
      return;
    }
    try {
      await sendJson(`/admin/word-templates/${encodeURIComponent(template.id)}/restore`);
      showToast(`${describeTemplate(template)} restored`);
      load();
    } catch (error) {
      showToast(error.message, "error");
    }
  }, [load, showToast]);

  const typeOptions = useMemo(() => {
    if (!data) return [];
    const present = new Set(data.templates.map(typeOf));
    return [...data.docTypes.filter((type) => type !== "PPIR" || present.has("PPIR")), ...(data.checklistEnabled ? ["CHECKLIST"] : [])];
  }, [data]);

  const matches = useCallback((template) => {
    if (typeFilter !== "all" && typeOf(template) !== typeFilter) return false;
    if (departmentFilter === "all") return true;
    if (template.part === "checklist") return false;
    return template.department === (departmentFilter === "general" ? "" : departmentFilter);
  }, [typeFilter, departmentFilter]);

  if (loadError && !data) {
    return (
      <div className="wtm-panel">
        <p className="wtm-error" role="alert">Word templates could not be loaded: {loadError}</p>
        <button type="button" className="wtm-button" onClick={load}>Try again</button>
      </div>
    );
  }
  if (!data) return <div className="wtm-panel wtm-muted" role="status">Loading Word templates…</div>;

  const active = data.templates.filter((template) => !template.archived && matches(template));
  const archived = data.templates.filter((template) => template.archived && matches(template));
  const filtered = typeFilter !== "all" || departmentFilter !== "all";

  return (
    <div className="wtm">
      <div className="wtm-panel wtm-head">
        <div>
          <h3>Word templates</h3>
          <p>
            The files exports are built from. A record uses the most specific active template:
            {" "}{data.fallbackOrder.join(" → ")}.
          </p>
          <p className="wtm-muted">Uploaded files are stored in {data.storageDirectory}</p>
        </div>
        <button type="button" className="wtm-button wtm-button--primary" onClick={() => setDialog({ kind: "upload" })}>Upload template</button>
      </div>

      <div className="wtm-filters" role="group" aria-label="Filter templates">
        <label className="wtm-field">
          <span>Type</span>
          <select value={typeFilter} onChange={(event) => setTypeFilter(event.target.value)}>
            <option value="all">All types</option>
            {typeOptions.map((type) => <option key={type} value={type}>{type === "CHECKLIST" ? "Checklists" : type}</option>)}
          </select>
        </label>
        <label className="wtm-field">
          <span>Department</span>
          <select value={departmentFilter} onChange={(event) => setDepartmentFilter(event.target.value)}>
            <option value="all">All departments</option>
            <option value="general">General (fallback)</option>
            {data.departments.map((value) => <option key={value} value={value}>{DEPARTMENT_LABELS[value] || value}</option>)}
          </select>
        </label>
        <p className="wtm-muted wtm-filters__count" aria-live="polite">{active.length} active · {archived.length} archived</p>
      </div>

      {active.length === 0 ? (
        <div className="wtm-empty">
          <p>{filtered ? "No active template matches these filters." : "No templates are registered yet."}</p>
          <p className="wtm-muted">
            {filtered
              ? "Records of this type and department use the general fallback of their type. Upload a specific template to change that."
              : "Upload one, or place the original files in the template folder and restart the server."}
          </p>
        </div>
      ) : (
        <TemplateTable templates={active} onAction={onAction} caption="Active Word templates" />
      )}

      {archived.length > 0 && (
        <details className="wtm-archive">
          <summary>Archive ({archived.length})</summary>
          <p className="wtm-muted">Archived templates are not used for new exports. Their files are kept; restore one to use it again.</p>
          <TemplateTable templates={archived} onAction={onAction} caption="Archived Word templates" />
        </details>
      )}

      {dialog?.kind === "upload" && (
        <TemplateUploadDialog mode="create" meta={data} onClose={closeDialog} onSaved={afterChange} showToast={showToast} />
      )}
      {dialog?.kind === "replace" && (
        <TemplateUploadDialog mode="replace" template={dialog.template} meta={data} onClose={closeDialog} onSaved={afterChange} showToast={showToast} />
      )}
      {dialog?.kind === "archive" && (
        <TemplateArchiveDialog template={dialog.template} onClose={closeDialog} onArchived={afterChange} showToast={showToast} />
      )}
      {dialog?.kind === "versions" && (
        <TemplateVersionsDialog template={dialog.template} onClose={closeDialog} showToast={showToast} />
      )}
    </div>
  );
}
