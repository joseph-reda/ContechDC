import { useEffect, useMemo, useState } from "react";

import { API_URL } from "../../config";
import { coverName, parseRevision } from "../../utils/documentNumber";
import "./dc-tr-form.css";

// TR reports are always Civil (ST) and the server builds the final description.
const REQUEST_TYPE = "TR";
const TR_DEPARTMENT = "Civil";
const TEST_AGES = ["7 Days", "28 Days"];

async function readJson(path, signal) {
  const response = await fetch(API_URL + path, { credentials: "include", signal });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "The entry options could not be loaded");
  return data;
}

export default function DcRequestForm({ onCreated }) {
  const [open, setOpen] = useState(true);
  const [projects, setProjects] = useState([]);
  const [locations, setLocations] = useState([]);
  const [descriptions, setDescriptions] = useState([]);
  const [nextNumber, setNextNumber] = useState(null);
  const [projectLoading, setProjectLoading] = useState(true);
  const [catalogLoading, setCatalogLoading] = useState(false);
  const [catalogError, setCatalogError] = useState("");
  const [projectError, setProjectError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState(null);
  const [form, setForm] = useState({ project: "", location: "", category: "", testAge: "", revision: "0" });

  useEffect(() => {
    const controller = new AbortController();
    setProjectLoading(true);
    setProjectError("");
    readJson("/projects", controller.signal)
      .then((data) => {
        const names = Object.keys(data.projects || {}).sort();
        setProjects(names);
        setForm((value) => ({ ...value, project: names.includes(value.project) ? value.project : "" }));
      })
      .catch((error) => { if (error.name !== "AbortError") setProjectError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setProjectLoading(false); });
    return () => controller.abort();
  }, [reloadToken]);

  // Locations, TR descriptions and the next serial number all depend on the project.
  useEffect(() => {
    if (!form.project) {
      setCatalogLoading(false);
      setLocations([]);
      setDescriptions([]);
      setNextNumber(null);
      return undefined;
    }
    const controller = new AbortController();
    setCatalogLoading(true);
    setCatalogError("");
    setLocations([]);
    setDescriptions([]);
    setNextNumber(null);
    const locationQuery = new URLSearchParams({ project: form.project, requestType: REQUEST_TYPE });
    const descriptionQuery = new URLSearchParams({ project: form.project, dept: TR_DEPARTMENT, requestType: REQUEST_TYPE });
    const numberQuery = new URLSearchParams({ project: form.project, requestType: REQUEST_TYPE, department: TR_DEPARTMENT });
    Promise.all([
      readJson(`/locations?${locationQuery}`, controller.signal),
      readJson(`/general-descriptions?${descriptionQuery}`, controller.signal),
      readJson(`/irs/next-number?${numberQuery}`, controller.signal),
    ])
      .then(([places, categories, number]) => {
        if (controller.signal.aborted) return;
        const nextLocations = Array.isArray(places.locations) ? places.locations.filter(Boolean) : [];
        const nextDescriptions = Array.isArray(categories.base) ? categories.base.filter(Boolean) : [];
        setLocations(nextLocations);
        setDescriptions(nextDescriptions);
        setNextNumber(number);
        setForm((current) => ({
          ...current,
          location: nextLocations.includes(current.location) ? current.location : "",
          category: nextDescriptions.includes(current.category) ? current.category : "",
        }));
      })
      .catch((error) => { if (error.name !== "AbortError") setCatalogError(error.message); })
      .finally(() => { if (!controller.signal.aborted) setCatalogLoading(false); });
    return () => controller.abort();
  }, [form.project, reloadToken]);

  const description = useMemo(() => (form.category.trim() && form.location && form.testAge
    ? `Compressive Strength Test Results for ${form.category.trim()} at ${form.location} ${form.testAge}.`
    : ""), [form.category, form.location, form.testAge]);

  // The name the cover will carry, built with the shared cover-name rule.
  const nextCoverName = useMemo(() => (nextNumber
    ? coverName({ project: form.project, requestType: REQUEST_TYPE, department: TR_DEPARTMENT, serialNumber: nextNumber.serialNumber, revision: parseRevision(form.revision) ?? 0 })
    : ""), [form.project, form.revision, nextNumber]);

  const update = (key, value) => {
    setForm((current) => ({ ...current, [key]: value, ...(key === "project" ? { location: "" } : {}) }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    setMessage(null);
    if (parseRevision(form.revision) === null) {
      setMessage({ tone: "error", text: "TR Revision Number must be a whole number, 0 or more." });
      return;
    }
    if (catalogLoading || !projects.includes(form.project) || !locations.includes(form.location) || !descriptions.includes(form.category) || !TEST_AGES.includes(form.testAge)) {
      setMessage({ tone: "error", text: "Complete all four fields before saving." });
      return;
    }
    setSaving(true);
    try {
      const response = await fetch(`${API_URL}/irs`, {
        method: "POST",
        credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          requestType: REQUEST_TYPE,
          project: form.project,
          location: form.location,
          category: form.category.trim(),
          testAge: form.testAge,
          revision: parseRevision(form.revision),
          // The server refuses the save when another request took this number meanwhile.
          ...(nextNumber?.irNo ? { expectedIrNo: nextNumber.irNo } : {}),
        }),
      });
      const data = await response.json().catch(() => ({}));
      if (response.status === 409 && data.preview) {
        setNextNumber(data.preview);
        throw new Error(data.error || "The next number changed. Review it and save again.");
      }
      if (!response.ok) throw new Error(data.error || "The TR could not be created");
      const duplicates = data.duplicateSerialRequests || [];
      const created = coverName(data.item) || data.item.irNo;
      setMessage({
        tone: duplicates.length ? "warning" : "success",
        text: duplicates.length
          ? `${created} created. Warning: serial ${data.item.serialNumber} is also used by ${duplicates.map((other) => other.irNo).join(", ")}.`
          : `${created} created and added to the TR register below.`,
      });
      setForm((current) => ({ ...current, location: "", category: "", testAge: "", revision: "0" }));
      // Pick up the next free number for the same project.
      setReloadToken((value) => value + 1);
      onCreated?.(data.item);
    } catch (error) {
      setMessage({ tone: "error", text: error.message });
    } finally {
      setSaving(false);
    }
  };

  const locked = !form.project || catalogLoading || Boolean(catalogError);

  return (
    <section className="tre" aria-labelledby="tr-entry-title">
      <button type="button" className="tre__toggle" aria-expanded={open} onClick={() => setOpen((value) => !value)}>
        <span>
          <span className="tre__eyebrow">01 · New test report</span>
          <span id="tr-entry-title" className="tre__title">Create a TR</span>
          <span className="tre__hint">Pick the project and the test details. The description and the cover name are generated for you.</span>
        </span>
        <span className="tre__chip">{open ? "Hide form" : "Open form"}</span>
      </button>

      {open && (
        <form onSubmit={submit} className="tre__body" aria-busy={catalogLoading || saving}>
          <div className="tre__grid">
            <label className="tre__field">
              <span>Project *</span>
              <select disabled={projectLoading} value={form.project} onChange={(event) => update("project", event.target.value)}>
                <option value="">{projectLoading ? "Loading projects…" : projects.length ? "Select project" : "No projects available"}</option>
                {projects.map((project) => <option key={project}>{project}</option>)}
              </select>
            </label>
            <label className="tre__field">
              <span>Location *</span>
              <select disabled={locked} value={form.location} onChange={(event) => update("location", event.target.value)}>
                <option value="">{!form.project ? "Select project first" : catalogLoading ? "Loading locations…" : locations.length ? "Select location" : "No locations available"}</option>
                {locations.map((location) => <option key={location}>{location}</option>)}
              </select>
            </label>
            <label className="tre__field">
              <span>Description *</span>
              <select disabled={locked} value={form.category} onChange={(event) => update("category", event.target.value)}>
                <option value="">{!form.project ? "Select project first" : catalogLoading ? "Loading descriptions…" : descriptions.length ? "Select description" : "No descriptions available"}</option>
                {descriptions.map((value) => <option key={value} value={value}>{value}</option>)}
              </select>
            </label>
            <label className="tre__field">
              <span>TR Revision Number *</span>
              <input type="number" inputMode="numeric" min="0" step="1" required value={form.revision} onChange={(event) => update("revision", event.target.value)} />
            </label>
            <label className="tre__field">
              <span>Test age *</span>
              <select value={form.testAge} onChange={(event) => update("testAge", event.target.value)}>
                <option value="">Select test age</option>
                {TEST_AGES.map((age) => <option key={age} value={age}>{age}</option>)}
              </select>
            </label>
          </div>

          <aside className="tre__preview" aria-live="polite">
            <span className="tre__eyebrow">Report preview</span>
            <dl>
              <div><dt>Project</dt><dd>{form.project || "Not selected"}</dd></div>
              <div><dt>Cover name</dt><dd className="tre__mono">{nextCoverName || "Select a project"}</dd></div>
            </dl>
            <p className="tre__description">{description || "Complete the four fields to preview the generated description."}</p>
            <button type="submit" className="tre__submit" disabled={saving || catalogLoading || !description}>{saving ? "Saving…" : "Create TR"}</button>
          </aside>

          {(projectError || catalogError) && (
            <div role="alert" className="tre__note tre__note--error">
              {projectError || catalogError}
              <button type="button" onClick={() => setReloadToken((value) => value + 1)}>Retry</button>
            </div>
          )}
          {!projectLoading && !projectError && projects.length === 0 && <p className="tre__note tre__note--warning">No projects are configured. Ask an administrator to add a project.</p>}
          {form.project && !catalogLoading && !catalogError && locations.length === 0 && <p className="tre__note tre__note--warning">No locations are configured for this project. Ask an administrator to add location rules.</p>}
          {message && <div role="status" className={`tre__note tre__note--${message.tone}`}>{message.text}</div>}
        </form>
      )}
    </section>
  );
}
