// Admin → Data Setup → Word checklists. Which checklist (a Word file) engineers
// may choose, per department and project, and in which order. The Word files
// themselves are managed like every other template (TemplateDialogs.jsx):
// new checklist, replace, versions, delete to the archive and restore.
import { useCallback, useEffect, useMemo, useState } from "react";

import { TemplateArchiveDialog, TemplateUploadDialog, TemplateVersionsDialog } from "./TemplateDialogs";
import { getJson, sendJson } from "./templateApi";
import { normalizeChecklistDepartmentList } from "../../utils/checklistDepartments";
import "./word-templates.css";

const DEPARTMENTS = [
  { id: "ARCH", label: "ARCH" },
  { id: "ST", label: "ST (Civil)" },
  { id: "MEP", label: "MEP (Mechanical)" },
  { id: "ELEC", label: "ELEC (Electrical)" },
];

function ProjectPicker({ checklistId, projects, selected, onChange }) {
  const summary = selected.length === 0 ? "All projects" : selected.length === 1 ? selected[0] : `${selected.length} projects`;
  const toggle = (project) => onChange(selected.includes(project) ? selected.filter((name) => name !== project) : [...selected, project]);
  return (
    <details className="ckm-projects">
      <summary aria-label={`Projects for ${checklistId}: ${summary}`}>{summary}</summary>
      <div className="ckm-projects__list">
        <label><input type="checkbox" checked={selected.length === 0} onChange={() => onChange([])} /> All projects</label>
        {projects.map((project) => (
          <label key={project}><input type="checkbox" checked={selected.includes(project)} onChange={() => toggle(project)} /> {project}</label>
        ))}
        {projects.length === 0 && <p className="wtm-muted">No projects defined yet.</p>}
      </div>
    </details>
  );
}

export default function ChecklistManagementSection({ showToast }) {
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [dirty, setDirty] = useState(false);
  const [selectedDepartment, setSelectedDepartment] = useState("ST");
  const [entries, setEntries] = useState([]);
  const [templates, setTemplates] = useState([]);
  const [projects, setProjects] = useState([]);
  const [invalidTemplates, setInvalidTemplates] = useState([]);
  const [templateMeta, setTemplateMeta] = useState(null);
  const [dialog, setDialog] = useState(null);

  // Applies loaded data: the checklist files always, the saved assignments unless there are unsaved edits.
  const apply = useCallback(([data, meta], { keepEntries = false } = {}) => {
    if (!keepEntries) {
      setEntries((Array.isArray(data.entries) ? data.entries : []).map((entry) => ({
        ...entry,
        departments: normalizeChecklistDepartmentList(entry.departments),
        projects: Array.isArray(entry.projects) ? entry.projects : [],
      })));
      setDirty(false);
    }
    setTemplates(Array.isArray(data.templates) ? data.templates : []);
    setProjects(Array.isArray(data.projects) ? data.projects : []);
    setInvalidTemplates(Array.isArray(data.invalidTemplates) ? data.invalidTemplates : []);
    setTemplateMeta(meta);
    setLoading(false);
  }, []);

  const fetchAll = () => Promise.all([getJson("/admin/checklists"), getJson("/admin/word-templates")]);

  const load = useCallback((options) => fetchAll()
    .then((loaded) => apply(loaded, options))
    .catch((error) => { showToast(error.message, "error"); setLoading(false); }), [apply, showToast]);

  useEffect(() => {
    let cancelled = false;
    fetchAll()
      .then((loaded) => { if (!cancelled) apply(loaded); })
      .catch((error) => { if (!cancelled) { showToast(error.message, "error"); setLoading(false); } });
    return () => { cancelled = true; };
  }, [apply, showToast]);

  const templateRecord = useCallback((template) => templateMeta?.templates.find((entry) => entry.id === template.templateId), [templateMeta]);

  const activeTemplates = useMemo(() => templates.filter((template) => !template.archived), [templates]);
  const archivedTemplates = useMemo(() => templates.filter((template) => template.archived), [templates]);

  // Assigned checklists in their saved order, then the eligible ones not yet assigned here.
  const rows = useMemo(() => {
    const eligible = activeTemplates.filter((template) => template.allowedDepartments?.includes(selectedDepartment));
    const byId = new Map(eligible.map((template) => [template.id, template]));
    const assigned = entries.filter((entry) => entry.departments.includes(selectedDepartment) && byId.has(entry.id)).map((entry) => byId.get(entry.id));
    const assignedIds = new Set(assigned.map((template) => template.id));
    return { assigned, unassigned: eligible.filter((template) => !assignedIds.has(template.id)) };
  }, [activeTemplates, entries, selectedDepartment]);

  const edit = (updater) => {
    setEntries(updater);
    setDirty(true);
  };

  const updateEntry = (template, updater) => edit((current) => {
    const existing = current.find((entry) => entry.id === template.id) || { id: template.id, name: template.defaultName, departments: [], projects: [] };
    const updated = updater(existing);
    return current.some((entry) => entry.id === template.id)
      ? current.map((entry) => (entry.id === template.id ? updated : entry))
      : [...current, updated];
  });

  const toggleAssignment = (template) => updateEntry(template, (entry) => ({
    ...entry,
    departments: entry.departments.includes(selectedDepartment)
      ? entry.departments.filter((department) => department !== selectedDepartment)
      : [...entry.departments, selectedDepartment],
  }));

  // Moves a checklist up or down among the ones assigned to this department.
  const move = (templateId, direction) => edit((current) => {
    const visible = rows.assigned.map((template) => template.id);
    const position = visible.indexOf(templateId);
    const neighbour = visible[position + direction];
    if (position < 0 || !neighbour) return current;
    const next = [...current];
    const from = next.findIndex((entry) => entry.id === templateId);
    const to = next.findIndex((entry) => entry.id === neighbour);
    [next[from], next[to]] = [next[to], next[from]];
    return next;
  });

  const save = async () => {
    setSaving(true);
    try {
      const canonicalEntries = entries.map((entry) => ({
        id: entry.id,
        name: entry.name,
        departments: normalizeChecklistDepartmentList(entry.departments),
        projects: entry.projects || [],
      }));
      await sendJson("/admin/checklists", "PUT", { entries: canonicalEntries });
      showToast("Checklist assignments saved");
      await load();
    } catch (error) {
      showToast(error.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const restore = async (template) => {
    try {
      await sendJson(`/admin/word-templates/${encodeURIComponent(template.templateId)}/restore`);
      showToast(`Checklist ${template.number} restored`);
      load({ keepEntries: dirty });
    } catch (error) {
      showToast(error.message, "error");
    }
  };

  const openTemplateDialog = (kind, template) => {
    const record = templateRecord(template);
    if (!record) {
      showToast("This checklist's template record could not be found. Reload the page.", "error");
      return;
    }
    setDialog({ kind, template: record });
  };

  const closeDialog = useCallback(() => setDialog(null), []);
  const afterTemplateChange = useCallback(() => {
    setDialog(null);
    load({ keepEntries: dirty });
  }, [load, dirty]);

  if (loading) return <div className="wtm-panel wtm-muted" role="status">Loading checklist configuration…</div>;

  const renderRow = (template, assignedIndex) => {
    const entry = entries.find((item) => item.id === template.id);
    const assigned = assignedIndex !== undefined;
    return (
      <li key={template.id} className={`ckm-row${assigned ? " ckm-row--assigned" : ""}`}>
        <div className="ckm-row__number">
          <span>{template.number}</span>
          {assigned && (
            <span className="ckm-order">
              <button type="button" className="wtm-link" aria-label={`Move checklist ${template.number} up`} disabled={assignedIndex === 0} onClick={() => move(template.id, -1)}>↑</button>
              <button type="button" className="wtm-link" aria-label={`Move checklist ${template.number} down`} disabled={assignedIndex === rows.assigned.length - 1} onClick={() => move(template.id, 1)}>↓</button>
            </span>
          )}
        </div>
        <div className="ckm-row__main">
          <input
            className="ckm-name"
            value={entry?.name ?? template.defaultName}
            onChange={(event) => updateEntry(template, (current) => ({ ...current, name: event.target.value }))}
            aria-label={`Checklist name for ${template.id}`}
            maxLength={150}
          />
          <div className="wtm-muted">{template.sourceName} · used by {template.records} record{template.records === 1 ? "" : "s"}</div>
        </div>
        <div className="ckm-row__projects">
          {assigned ? (
            <ProjectPicker checklistId={template.id} projects={projects} selected={entry?.projects || []}
              onChange={(value) => updateEntry(template, (current) => ({ ...current, projects: value }))} />
          ) : <span className="wtm-muted">Not offered</span>}
        </div>
        <div className="ckm-row__actions">
          <button type="button" className={`wtm-button${assigned ? " ckm-assigned" : ""}`} aria-pressed={assigned} aria-label={`Offer checklist ${template.number} to ${selectedDepartment}`} onClick={() => toggleAssignment(template)}>
            {assigned ? "Assigned" : "Assign"}
          </button>
          <button type="button" className="wtm-link" aria-label={`Replace the file of checklist ${template.number}`} onClick={() => openTemplateDialog("replace", template)}>Replace file</button>
          <button type="button" className="wtm-link" aria-label={`Versions of checklist ${template.number}`} onClick={() => openTemplateDialog("versions", template)}>Versions</button>
          <button type="button" className="wtm-link wtm-link--danger" aria-label={`Delete checklist ${template.number}`} onClick={() => openTemplateDialog("archive", template)}>Delete</button>
        </div>
      </li>
    );
  };

  return (
    <div className="wtm">
      <div className="wtm-panel wtm-head">
        <div>
          <h3>Word checklists</h3>
          <p>Engineers see the checklists assigned to their department and project, in this order. A checklist is a Word file: replace it to change its items. Records keep the checklist file they were created with.</p>
          {dirty && <p className="ckm-unsaved" role="status">Unsaved changes</p>}
        </div>
        <div className="ckm-head-actions">
          <button type="button" className="wtm-button" disabled={!templateMeta} onClick={() => setDialog({ kind: "create" })}>New checklist</button>
          <button type="button" className="wtm-button wtm-button--primary" onClick={save} disabled={saving || !dirty}>
            {saving ? "Saving…" : "Save checklists"}
          </button>
        </div>
      </div>

      <div className="ckm-tabs" role="tablist" aria-label="Department">
        {DEPARTMENTS.map((department) => (
          <button key={department.id} type="button" role="tab" aria-selected={selectedDepartment === department.id}
            className={`ckm-tab${selectedDepartment === department.id ? " ckm-tab--active" : ""}`}
            onClick={() => setSelectedDepartment(department.id)}>
            {department.label}
          </button>
        ))}
      </div>

      {invalidTemplates.length > 0 && (
        <div className="wtm-affects" role="status">
          <p><strong>Some checklist files are not selectable</strong></p>
          <ul className="wtm-fallbacks">{invalidTemplates.map((template) => <li key={template.sourceName}>{template.sourceName}: {template.error}</li>)}</ul>
        </div>
      )}

      <section className="wtm-panel" aria-labelledby="ckm-assigned-title">
        <h4 id="ckm-assigned-title" className="ckm-title">Offered to {selectedDepartment} ({rows.assigned.length})</h4>
        {rows.assigned.length === 0 ? (
          <p className="wtm-empty">No checklist is offered to {selectedDepartment} yet. Assign one below.</p>
        ) : (
          <ol className="ckm-list">{rows.assigned.map((template, index) => renderRow(template, index))}</ol>
        )}
        {rows.unassigned.length > 0 && (
          <>
            <h4 className="ckm-title ckm-title--sub">Available for {selectedDepartment}, not offered ({rows.unassigned.length})</h4>
            <ul className="ckm-list">{rows.unassigned.map((template) => renderRow(template))}</ul>
          </>
        )}
      </section>

      {archivedTemplates.length > 0 && (
        <details className="wtm-archive">
          <summary>Archived checklists ({archivedTemplates.length})</summary>
          <p className="wtm-muted">Engineers cannot choose these. Records that used them still export with their checklist.</p>
          <ul className="ckm-list">
            {archivedTemplates.map((template) => (
              <li key={template.id} className="ckm-row ckm-row--archived">
                <div className="ckm-row__number"><span>{template.number}</span></div>
                <div className="ckm-row__main">
                  <div>{template.defaultName}</div>
                  <div className="wtm-muted">{template.sourceName} · used by {template.records} record{template.records === 1 ? "" : "s"}</div>
                </div>
                <div className="ckm-row__projects" />
                <div className="ckm-row__actions">
                  <button type="button" className="wtm-button" aria-label={`Restore checklist ${template.number}`} onClick={() => restore(template)}>Restore</button>
                  <button type="button" className="wtm-link" aria-label={`Versions of checklist ${template.number}`} onClick={() => openTemplateDialog("versions", template)}>Versions</button>
                </div>
              </li>
            ))}
          </ul>
        </details>
      )}

      {dialog?.kind === "create" && (
        <TemplateUploadDialog mode="create" meta={templateMeta} preset={{ part: "checklist", departments: [selectedDepartment] }}
          onClose={closeDialog} onSaved={afterTemplateChange} showToast={showToast} />
      )}
      {dialog?.kind === "replace" && (
        <TemplateUploadDialog mode="replace" template={dialog.template} meta={templateMeta} onClose={closeDialog} onSaved={afterTemplateChange} showToast={showToast} />
      )}
      {dialog?.kind === "archive" && (
        <TemplateArchiveDialog template={dialog.template} onClose={closeDialog} onArchived={afterTemplateChange} showToast={showToast} />
      )}
      {dialog?.kind === "versions" && (
        <TemplateVersionsDialog template={dialog.template} onClose={closeDialog} showToast={showToast} />
      )}
    </div>
  );
}
