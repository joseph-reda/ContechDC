import { useEffect, useMemo, useState } from "react";

import { API_URL } from "../../config";
import SearchableInput from "../SearchableInput";
import { LoadingIndicator, useNotifications } from "../Feedback";
import { coverName } from "../../utils/documentNumber";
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

// The TR form no longer asks for a revision number: new TRs are stored with revision 0, the
// server default (the same rule as the engineer IR / CPR form). The cover name is built with 0.
const TR_REVISION = 0;

export default function DcRequestForm({ onCreated }) {
  const { notify } = useNotifications();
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
  const [form, setForm] = useState({ project: "", location: "", category: "", testAge: "" });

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
    ? coverName({ project: form.project, requestType: REQUEST_TYPE, department: TR_DEPARTMENT, serialNumber: nextNumber.serialNumber, revision: TR_REVISION })
    : ""), [form.project, nextNumber]);

  const update = (key, value) => {
    setForm((current) => ({ ...current, [key]: value, ...(key === "project" ? { location: "" } : {}) }));
  };

  const submit = async (event) => {
    event.preventDefault();
    if (saving) return;
    if (catalogLoading || !projects.includes(form.project) || !locations.includes(form.location) || !descriptions.includes(form.category) || !TEST_AGES.includes(form.testAge)) {
      notify("Complete all four fields before saving.", "error");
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
      notify(
        duplicates.length
          ? `${created} created. Warning: serial ${data.item.serialNumber} is also used by ${duplicates.map((other) => other.irNo).join(", ")}.`
          : `${created} created and added to the TR register below.`,
        duplicates.length ? "warning" : "success",
      );
      setForm((current) => ({ ...current, location: "", category: "", testAge: "" }));
      // Pick up the next free number for the same project.
      setReloadToken((value) => value + 1);
      onCreated?.(data.item);
    } catch (error) {
      notify(error.message, "error");
    } finally {
      setSaving(false);
    }
  };

  const locked = !form.project || catalogLoading || Boolean(catalogError);
  const submitDisabled = saving || catalogLoading || !description;

  return (
    <form className="trf" onSubmit={submit} aria-busy={catalogLoading || saving} aria-label="Create a test report">
      <section className="trf__card" aria-labelledby="tr-details-title">
        <h2 id="tr-details-title" className="trf__heading">Test report details</h2>
        <div className="trf__grid">
          <SearchableInput
            label="Project *"
            options={projects}
            value={form.project}
            onChange={(value) => update("project", value)}
            placeholder={projects.length || projectLoading ? "Select project..." : "No projects available"}
            loading={projectLoading}
            disabled={projectLoading}
          />
          <SearchableInput
            label="Location *"
            options={locations}
            value={form.location}
            onChange={(value) => update("location", value)}
            placeholder={form.project ? "Select location..." : "Select project first"}
            loading={Boolean(form.project) && catalogLoading}
            disabled={locked || locations.length === 0}
            noOptionsMessage={form.project && locations.length === 0 ? "No locations found" : "No matching options"}
          />
          <SearchableInput
            label="Description *"
            options={descriptions}
            value={form.category}
            onChange={(value) => update("category", value)}
            placeholder={form.project ? "Select description..." : "Select project first"}
            loading={Boolean(form.project) && catalogLoading}
            disabled={locked || descriptions.length === 0}
            noOptionsMessage="No descriptions configured"
          />
          <SearchableInput
            label="Test age *"
            options={TEST_AGES}
            value={form.testAge}
            onChange={(value) => update("testAge", value)}
            placeholder="Select test age..."
          />
        </div>

        {(projectError || catalogError) && (
          <div role="alert" className="trf__note trf__note--error">
            {projectError || catalogError}
            <button type="button" onClick={() => setReloadToken((value) => value + 1)}>Retry</button>
          </div>
        )}
        {!projectLoading && !projectError && projects.length === 0 && <p className="trf__note trf__note--warning">No projects are configured. Ask an administrator to add a project.</p>}
        {form.project && !catalogLoading && !catalogError && locations.length === 0 && <p className="trf__note trf__note--warning">No locations are configured for this project. Ask an administrator to add location rules.</p>}

        {form.project && catalogLoading && <div className="trf__preview"><LoadingIndicator label="Calculating the authoritative next number…" /></div>}
        {form.project && !catalogLoading && nextNumber && (
          <div className="trf__preview" aria-live="polite">
            <p className="trf__previewlabel">Next number will be:</p>
            <p className="trf__previewvalue">{nextNumber.irNo}</p>
            {nextCoverName && <p className="trf__previewmeta">Cover name: <span>{nextCoverName}</span></p>}
          </div>
        )}
      </section>

      <section className="trf__card" aria-labelledby="tr-final-title">
        <div className="trf__cardhead">
          <h2 id="tr-final-title" className="trf__heading">Final description</h2>
          <span className="trf__badge">TR</span>
        </div>
        <div className="trf__final">{description || "Description will be generated automatically..."}</div>
      </section>

      <button type="submit" className="trf__submit" disabled={submitDisabled}>
        {saving ? <LoadingIndicator label="Submitting test report…" compact inverse /> : "Submit test report"}
      </button>
    </form>
  );
}
