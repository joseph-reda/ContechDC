// Admin → Settings. The values that make this server one office's site: its
// name, document number prefix, drawing reference prefix, logo, features and
// document types. They are stored in this office's database; the environment
// file only gave their first values. Server values are shown read-only.
import { useCallback, useEffect, useMemo, useRef, useState } from "react";

import { API_URL } from "../../config";
import { coverName } from "../../utils/documentNumber";
import { logoSource } from "../../utils/instanceConfig";
import { useReloadInstanceConfig } from "../instanceContext";
import { Dialog } from "./TemplateDialogs";
import { formatDate, formatSize, getJson, sendFile, sendJson } from "./templateApi";
import "./word-templates.css";
import "./office-settings.css";

const TYPE_LABELS = {
  IR: "Inspection requests (IR)",
  CPR: "Concrete pouring requests (CPR)",
  TR: "Test reports (TR)",
};

const LOGO_TYPES = "image/png,image/jpeg,image/webp";

function formFrom(settings) {
  return {
    instanceName: settings.instanceName,
    docPrefix: settings.docPrefix,
    sdReferencePrefix: settings.sdReferencePrefix,
    features: { ...settings.features },
    documentTypes: { ...settings.documentTypes },
  };
}

function derivedSdPrefix(docPrefix) {
  const [first, ...rest] = String(docPrefix || "").toUpperCase().split("-");
  return first ? [first, "SD", ...rest].join("-") : "";
}

function previewCoverName(prefix) {
  const value = String(prefix || "").trim().toUpperCase();
  if (!/^[A-Z0-9]+(?:-[A-Z0-9]+)*$/.test(value)) return "";
  return coverName({ requestType: "IR", project: "PROJECT", department: "ARCH", serialNumber: 1 }, 0, value);
}

/** Only the fields that differ from the saved settings. */
function changedFields(form, settings) {
  const patch = {};
  for (const field of ["instanceName", "docPrefix", "sdReferencePrefix"]) {
    const value = field === "instanceName" ? form[field].trim() : form[field].trim().toUpperCase();
    if (value !== settings[field]) patch[field] = value;
  }
  for (const group of ["features", "documentTypes"]) {
    const changed = Object.fromEntries(Object.entries(form[group]).filter(([name, on]) => settings[group][name] !== on));
    if (Object.keys(changed).length) patch[group] = changed;
  }
  return patch;
}

/** The consequences an administrator confirms before saving. */
function consequences(patch, settings) {
  const items = [];
  if (patch.docPrefix) {
    items.push(`Every Word export and downloaded file name starts with ${patch.docPrefix} instead of ${settings.docPrefix}, also for existing records. Numbers already stored on records do not change.`);
  }
  if (patch.instanceName) items.push(`The site shows the name "${patch.instanceName}" in the header, the sign-in page and the browser tab.`);
  for (const [name, on] of Object.entries(patch.features || {})) {
    const label = settings.featureDefinitions[name]?.label || name;
    items.push(on
      ? `${label} are turned on: checklist choices, pages and the checklist section of Word exports come back as they were.`
      : `${label} are turned off: checklist choices and pages are hidden and Word exports contain the cover twice. No checklist data is deleted.`);
  }
  for (const [type, on] of Object.entries(patch.documentTypes || {})) {
    items.push(on
      ? `${type} requests can be created again.`
      : `No new ${type} requests can be created. Existing ${type} records stay in the Document Control pages, the Archive and Reports.`);
  }
  return items;
}

function needsConfirmation(patch) {
  return Boolean(patch.docPrefix
    || Object.values(patch.features || {}).some((on) => !on)
    || Object.values(patch.documentTypes || {}).some((on) => !on));
}

function Switch({ id, label, help, checked, onChange, disabled }) {
  return (
    <div className="ofs-switch">
      <input id={id} type="checkbox" role="switch" checked={checked} onChange={(event) => onChange(event.target.checked)} disabled={disabled} aria-describedby={help ? `${id}-help` : undefined} />
      <label htmlFor={id}>
        <span className="ofs-switch__label">{label}</span>
        <span className={`ofs-switch__state ${checked ? "is-on" : "is-off"}`}>{checked ? "On" : "Off"}</span>
      </label>
      {help && <p id={`${id}-help`} className="wtm-muted">{help}</p>}
    </div>
  );
}

function ChangeValue({ value }) {
  if (value === true) return <span className="ofs-state is-on">On</span>;
  if (value === false) return <span className="ofs-state is-off">Off</span>;
  if (value === null || value === undefined || value === "") return <span className="wtm-muted">(none)</span>;
  return <code>{String(value)}</code>;
}

function History({ entries }) {
  if (!entries.length) return <p className="wtm-muted">No change recorded yet.</p>;
  return (
    <ol className="ofs-history">
      {entries.map((entry) => (
        <li key={entry.id}>
          <div className="ofs-history__head">
            <strong>{entry.summary}</strong>
            <span className="wtm-muted">{formatDate(entry.at)} · {entry.actor}</span>
          </div>
          {Array.isArray(entry.details?.changes) && entry.details.changes.length > 0 && (
            <ul className="ofs-history__changes">
              {entry.details.changes.map((change) => (
                <li key={change.field}>
                  <span>{change.label}</span>
                  <ChangeValue value={change.before} />
                  <span aria-hidden="true">→</span>
                  <span className="wtm-sr">changed to</span>
                  <ChangeValue value={change.after} />
                </li>
              ))}
            </ul>
          )}
        </li>
      ))}
    </ol>
  );
}

function Paths({ values }) {
  // The same folder can appear twice in the search order (WORD_TEMPLATE_DIR set to the repository's Files/).
  const list = [...new Set((Array.isArray(values) ? values : [values]).filter(Boolean))];
  if (!list.length) return "—";
  return list.map((value, index) => <code key={value}>{index ? `then ${value}` : value}</code>);
}

export default function OfficeSettingsTab() {
  const reloadConfig = useReloadInstanceConfig();
  const [data, setData] = useState(null);
  const [loadError, setLoadError] = useState("");
  const [form, setForm] = useState(null);
  const [reloadKey, setReloadKey] = useState(0);
  const [saving, setSaving] = useState(false);
  const [confirming, setConfirming] = useState(null);
  const [message, setMessage] = useState(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const fileInput = useRef(null);

  const applyResponse = useCallback((loaded) => {
    setData(loaded);
    setForm(formFrom(loaded.settings));
    setLoadError("");
  }, []);

  useEffect(() => {
    let cancelled = false;
    getJson("/admin/office-settings")
      .then((loaded) => { if (!cancelled) applyResponse(loaded); })
      .catch((error) => { if (!cancelled) setLoadError(error.message); });
    return () => { cancelled = true; };
  }, [reloadKey, applyResponse]);

  const settings = data?.settings;
  const patch = useMemo(() => (form && settings ? changedFields(form, settings) : {}), [form, settings]);
  const dirty = Object.keys(patch).length > 0;
  const allTypesOff = form ? settings.documentTypeList.every((type) => !form.documentTypes[type]) : false;

  const afterSave = useCallback(async (loaded, text) => {
    applyResponse(loaded);
    setMessage({ tone: "success", text });
    // The header, page title, cover-name prefix and navigation follow the new values at once.
    await reloadConfig().catch(() => setMessage({ tone: "warning", text: `${text} Reload the page to see the new values everywhere.` }));
  }, [applyResponse, reloadConfig]);

  const save = useCallback(async () => {
    setSaving(true);
    setMessage(null);
    try {
      const loaded = await sendJson("/admin/office-settings", "PUT", patch);
      setConfirming(null);
      await afterSave(loaded, loaded.changes?.length ? `Saved: ${loaded.changes.map((change) => change.label).join(", ")}.` : "Nothing changed.");
    } catch (error) {
      setConfirming(null);
      setMessage({ tone: "error", text: error.message });
    } finally {
      setSaving(false);
    }
  }, [patch, afterSave]);

  const onSubmit = (event) => {
    event.preventDefault();
    if (!dirty || allTypesOff) return;
    if (needsConfirmation(patch)) setConfirming(consequences(patch, settings));
    else save();
  };

  const uploadLogo = async (event) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    if (file.size > settings.maxLogoBytes) {
      setMessage({ tone: "error", text: `The logo must be at most ${formatSize(settings.maxLogoBytes)}; this file is ${formatSize(file.size)}.` });
      return;
    }
    setLogoBusy(true);
    setMessage(null);
    try {
      const loaded = await sendFile("/admin/office-settings/logo", file, "PUT");
      await afterSave(loaded, `Logo ${settings.logo ? "replaced" : "uploaded"}: ${file.name}.`);
    } catch (error) {
      setMessage({ tone: "error", text: error.message });
    } finally {
      setLogoBusy(false);
    }
  };

  const removeLogo = async () => {
    if (!window.confirm("Remove the logo? The site shows the built-in Contech mark instead.")) return;
    setLogoBusy(true);
    setMessage(null);
    try {
      const loaded = await sendJson("/admin/office-settings/logo", "DELETE");
      await afterSave(loaded, "Logo removed: the built-in mark is shown.");
    } catch (error) {
      setMessage({ tone: "error", text: error.message });
    } finally {
      setLogoBusy(false);
    }
  };

  if (loadError && !data) {
    return (
      <div className="wtm-panel">
        <p className="wtm-error" role="alert">Office settings could not be loaded: {loadError}</p>
        <button type="button" className="wtm-button" onClick={() => setReloadKey((key) => key + 1)}>Try again</button>
      </div>
    );
  }
  if (!data || !form) return <div className="wtm-panel wtm-muted" role="status">Loading office settings…</div>;

  const preview = previewCoverName(form.docPrefix);
  const logoUrl = logoSource(data.config, API_URL);
  const deployment = data.deployment;
  const set = (field) => (event) => setForm((current) => ({ ...current, [field]: event.target.value }));
  const setSwitch = (group, name) => (on) => setForm((current) => ({ ...current, [group]: { ...current[group], [name]: on } }));

  return (
    <div className="wtm ofs">
      <div className="wtm-panel wtm-head">
        <div>
          <h3>Office settings</h3>
          <p>
            What makes this site this office&apos;s own. Changes apply at once to every page and Word export, and each
            one is recorded under Change history. Last saved {formatDate(settings.updatedAt)}{settings.updatedBy ? ` by ${settings.updatedBy}` : ""}.
          </p>
        </div>
      </div>

      {message && (
        <p className={`ofs-message ofs-message--${message.tone}`} role={message.tone === "error" ? "alert" : "status"}>{message.text}</p>
      )}

      <form className="ofs-form" onSubmit={onSubmit} noValidate>
        <section className="wtm-panel" aria-labelledby="ofs-identity">
          <h4 id="ofs-identity" className="ofs-title">Identity</h4>
          <div className="ofs-fields">
            <label className="wtm-field">
              <span>Office name</span>
              <input value={form.instanceName} onChange={set("instanceName")} maxLength={40} required aria-describedby="ofs-name-help" />
              <small id="ofs-name-help" className="wtm-muted">Shown in the header, on the sign-in page and in the browser tab.</small>
            </label>
            <label className="wtm-field">
              <span>Document number prefix</span>
              <input value={form.docPrefix} onChange={set("docPrefix")} maxLength={40} required spellCheck={false} autoCapitalize="characters" aria-describedby="ofs-prefix-help" />
              <small id="ofs-prefix-help" className={preview ? "wtm-muted" : "wtm-error"}>
                {preview ? <>Cover name: <code>{preview}</code></> : "Letters, digits and single dashes, for example BADYA-CON."}
              </small>
            </label>
            <label className="wtm-field">
              <span>Drawing reference prefix <span className="wtm-muted">(optional)</span></span>
              <input value={form.sdReferencePrefix} onChange={set("sdReferencePrefix")} maxLength={40} spellCheck={false} placeholder={derivedSdPrefix(form.docPrefix)} aria-describedby="ofs-sd-help" />
              <small id="ofs-sd-help" className="wtm-muted">Written before drawing references on the Word cover. Empty uses {derivedSdPrefix(form.docPrefix) || "the document prefix with SD"}.</small>
            </label>
          </div>
        </section>

        <section className="wtm-panel" aria-labelledby="ofs-features">
          <h4 id="ofs-features" className="ofs-title">Features</h4>
          {Object.entries(settings.featureDefinitions).map(([name, definition]) => (
            <Switch
              key={name}
              id={`ofs-feature-${name}`}
              label={definition.label}
              checked={Boolean(form.features[name])}
              onChange={setSwitch("features", name)}
              help={name === "checklist"
                ? "Off: checklist choices and pages are hidden and Word exports contain the cover twice. Checklist data is kept."
                : undefined}
            />
          ))}
        </section>

        <section className="wtm-panel" aria-labelledby="ofs-types">
          <h4 id="ofs-types" className="ofs-title">Document types</h4>
          <p className="wtm-muted">A type that is off cannot be created; its existing records stay in the Document Control pages, the Archive and Reports.</p>
          {settings.documentTypeList.map((type) => (
            <Switch key={type} id={`ofs-type-${type}`} label={TYPE_LABELS[type] || type} checked={Boolean(form.documentTypes[type])} onChange={setSwitch("documentTypes", type)} />
          ))}
          {allTypesOff && <p className="wtm-error" role="alert">At least one document type must stay on.</p>}
        </section>

        <div className="ofs-savebar">
          {dirty && <span className="ofs-dirty">Unsaved changes</span>}
          <button type="button" className="wtm-button" onClick={() => setForm(formFrom(settings))} disabled={!dirty || saving}>Discard</button>
          <button type="submit" className="wtm-button wtm-button--primary" disabled={!dirty || saving || allTypesOff || !preview || !form.instanceName.trim()}>
            {saving ? "Saving…" : "Save changes"}
          </button>
        </div>
      </form>

      <section className="wtm-panel" aria-labelledby="ofs-logo">
        <h4 id="ofs-logo" className="ofs-title">Logo</h4>
        <div className="ofs-logo">
          <div className="ofs-logo__preview">
            {logoUrl ? <img src={logoUrl} alt={`${settings.instanceName} logo`} /> : <span className="wtm-muted">Built-in Contech mark</span>}
          </div>
          <div>
            <p className="wtm-muted">
              {settings.logo
                ? `${settings.logo.fileName} · ${formatSize(settings.logo.size)} · ${formatDate(settings.logo.updatedAt)}`
                : "No logo uploaded: the site shows the built-in mark."}
              {" "}PNG, JPEG or WebP, at most {formatSize(settings.maxLogoBytes)}.
            </p>
            <div className="ofs-logo__buttons">
              <input ref={fileInput} type="file" accept={LOGO_TYPES} className="wtm-sr" tabIndex={-1} aria-hidden="true" onChange={uploadLogo} />
              <button type="button" className="wtm-button" onClick={() => fileInput.current?.click()} disabled={logoBusy}>
                {logoBusy ? "Working…" : settings.logo ? "Replace logo" : "Upload logo"}
              </button>
              {settings.logo && <button type="button" className="wtm-button wtm-button--danger" onClick={removeLogo} disabled={logoBusy}>Remove logo</button>}
            </div>
          </div>
        </div>
      </section>

      <section className="wtm-panel" aria-labelledby="ofs-server">
        <h4 id="ofs-server" className="ofs-title">Server values <span className="wtm-muted">(read-only)</span></h4>
        <p className="wtm-muted">These belong to this server, not to the office. They are set in the environment file and apply after a restart.</p>
        <dl className="ofs-values">
          <div><dt>Environment file</dt><dd>{deployment.environmentFile ? <code>{deployment.environmentFile}</code> : "None (built-in defaults)"}</dd></div>
          <div><dt>Database</dt><dd><code>{deployment.databaseFile}</code></dd></div>
          <div><dt>Session cookie</dt><dd><code>{deployment.sessionCookieName}</code></dd></div>
          <div><dt>Strict data folders</dt><dd>{deployment.strictPaths ? "On: only the folders named here" : "Off: original fallback folders allowed"}</dd></div>
          <div><dt>Word templates</dt><dd><Paths values={deployment.wordTemplateDirectories} /></dd></div>
          <div><dt>Uploaded templates</dt><dd><code>{deployment.templateStorageDirectory}</code></dd></div>
          <div><dt>Checklist templates</dt><dd><code>{deployment.checklistTemplateDirectory}</code></dd></div>
          <div><dt>Excel files</dt><dd><Paths values={deployment.excelDirectories} /></dd></div>
        </dl>
      </section>

      <section className="wtm-panel" aria-labelledby="ofs-history">
        <h4 id="ofs-history" className="ofs-title">Change history</h4>
        <History entries={data.history} />
      </section>

      {confirming && (
        <Dialog title="Save these changes?" labelId="ofs-confirm-title" onClose={() => setConfirming(null)} busy={saving} role="alertdialog">
          <ul className="ofs-consequences">
            {confirming.map((text) => <li key={text}>{text}</li>)}
          </ul>
          <div className="wtm-dialog__buttons">
            <button type="button" className="wtm-button" onClick={() => setConfirming(null)} disabled={saving}>Cancel</button>
            <button type="button" className="wtm-button wtm-button--primary" onClick={save} disabled={saving}>{saving ? "Saving…" : "Save changes"}</button>
          </div>
        </Dialog>
      )}
    </div>
  );
}
