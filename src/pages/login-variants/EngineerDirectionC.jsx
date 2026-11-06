import { useMemo, useState } from "react";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "./engineer-c.css";
import {
  ENGINEER,
  FLOORS,
  LOCATIONS_BY_PROJECT,
  PROJECTS,
  RECENT_RECORDS,
  REQUEST_TYPES,
} from "./engineer-demo-data";

const GRADES = ["C25", "C30", "C35", "C40"];

export default function EngineerDirectionC() {
  const [type, setType] = useState("IR");
  const [project, setProject] = useState("");
  const [location, setLocation] = useState("");
  const [description, setDescription] = useState("");
  const [floor, setFloor] = useState("");
  const [grade, setGrade] = useState("");
  const [finalText, setFinalText] = useState("");
  const [references, setReferences] = useState([]);
  const [referenceDraft, setReferenceDraft] = useState("");
  const [attachments, setAttachments] = useState([]);
  const [attachmentDraft, setAttachmentDraft] = useState("");
  const [staged, setStaged] = useState(false);

  const activeType = REQUEST_TYPES.find((item) => item.id === type) || REQUEST_TYPES[0];
  const locations = useMemo(() => (project ? LOCATIONS_BY_PROJECT[project] || [] : []), [project]);

  const required = [Boolean(project), Boolean(location), Boolean(description), Boolean(finalText.trim())];
  const done = required.filter(Boolean).length;

  const reset = () => {
    setProject("");
    setLocation("");
    setDescription("");
    setFloor("");
    setGrade("");
    setFinalText("");
    setReferences([]);
    setAttachments([]);
    setStaged(false);
  };

  const changeType = (nextType) => {
    setType(nextType);
    setDescription("");
    setGrade("");
    setStaged(false);
  };

  const addTo = (draft, setDraft, list, setList, limit = 20) => {
    const value = draft.trim();
    if (!value || list.length >= limit) return;
    if (list.some((item) => item.toLowerCase() === value.toLowerCase())) return;
    setList([...list, value]);
    setDraft("");
  };

  return (
    <main className="enc">
      <header className="enc__head">
        <a className="enc__brand" href="/design">
          <svg className="enc__mark" viewBox="0 0 28 28" aria-hidden="true">
            <rect x="2.5" y="2.5" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M9.5 18.5v-9l9 9v-9" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
          <span>Contech</span>
        </a>

        <nav className="enc__nav" aria-label="Engineer sections">
          <span className="enc__navlink is-current">Inspection request</span>
          <span className="enc__navlink">Concrete pouring</span>
          <a className="enc__navlink" href="/design/c/records">
            My records
          </a>
        </nav>

        <span className="enc__user">
          <span className="enc__avatar" aria-hidden="true">
            C
          </span>
          <span className="enc__who">
            <strong>{ENGINEER.username}</strong>
            <small>{ENGINEER.department}</small>
          </span>
        </span>
      </header>

      <div className="enc__page">
        <div className="enc__intro">
          <h1 className="enc__title">Inspection request</h1>
          <p className="enc__sub">
            Raised by {ENGINEER.username} · {ENGINEER.department} discipline · Written to the
            controlled Word template
          </p>

          <div className="enc__types" role="tablist" aria-label="Request type">
            {REQUEST_TYPES.map((item) => (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={type === item.id}
                className={`enc__type ${type === item.id ? "is-active" : ""}`}
                onClick={() => changeType(item.id)}
              >
                {item.id} · {item.label}
              </button>
            ))}
            <span className="enc__type enc__type--off" aria-disabled="true">
              Shop drawings (separate sheet)
            </span>
          </div>
        </div>

        <div className="enc__layout">
          <form
            className="enc__card enc__form"
            onSubmit={(event) => {
              event.preventDefault();
              setStaged(true);
            }}
          >
            <section className="enc__section" aria-labelledby="enc-request">
              <h2 className="enc__sectiontitle" id="enc-request">
                Request details
              </h2>

              <div className="enc__grid">
                <div className="enc__field">
                  <label htmlFor="enc-project">Project</label>
                  <select
                    id="enc-project"
                    value={project}
                    onChange={(event) => {
                      setProject(event.target.value);
                      setLocation("");
                      setStaged(false);
                    }}
                  >
                    <option value="">Select a project</option>
                    {PROJECTS.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="enc__field">
                  <label htmlFor="enc-location">Location</label>
                  <select
                    id="enc-location"
                    value={location}
                    disabled={!project}
                    onChange={(event) => {
                      setLocation(event.target.value);
                      setStaged(false);
                    }}
                  >
                    <option value="">{project ? "Select a location" : "Select a project first"}</option>
                    {locations.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>

                <div className="enc__field">
                  <label htmlFor="enc-description">Work description</label>
                  <select
                    id="enc-description"
                    value={description}
                    onChange={(event) => {
                      setDescription(event.target.value);
                      setStaged(false);
                    }}
                  >
                    <option value="">Select a work description</option>
                    {activeType.descriptions.map((item) => (
                      <option key={item} value={item}>
                        {item}
                      </option>
                    ))}
                  </select>
                </div>

                {type === "CPR" ? (
                  <div className="enc__field">
                    <label htmlFor="enc-grade">Concrete grade</label>
                    <select id="enc-grade" value={grade} onChange={(event) => setGrade(event.target.value)}>
                      <option value="">Select a grade</option>
                      {GRADES.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="enc__field">
                    <label htmlFor="enc-floor">
                      Floor <span className="enc__optional">optional</span>
                    </label>
                    <select id="enc-floor" value={floor} onChange={(event) => setFloor(event.target.value)}>
                      <option value="">Not specified</option>
                      {FLOORS.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                )}
              </div>
            </section>

            <section className="enc__section" aria-labelledby="enc-attachments">
              <h2 className="enc__sectiontitle" id="enc-attachments">
                Attachments and references
              </h2>
              <p className="enc__sectionnote">
                Keep general attachments apart from the controlled drawings the request references.
              </p>

              <div className="enc__split">
                <div className="enc__sub">
                  <h3>IR attachments</h3>
                  <div className="enc__inline">
                    <input
                      aria-label="Add an IR attachment"
                      onChange={(event) => setAttachmentDraft(event.target.value)}
                      placeholder="File name or note"
                      value={attachmentDraft}
                    />
                    <button
                      type="button"
                      className="enc__add"
                      onClick={() => addTo(attachmentDraft, setAttachmentDraft, attachments, setAttachments)}
                    >
                      Add
                    </button>
                  </div>
                  {attachments.length === 0 ? (
                    <p className="enc__empty">No attachments added yet.</p>
                  ) : (
                    <ul className="enc__chips">
                      {attachments.map((item) => (
                        <li key={item}>
                          <span>{item}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${item}`}
                            onClick={() => setAttachments(attachments.filter((value) => value !== item))}
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>

                <div className="enc__sub">
                  <div className="enc__subhead">
                    <h3>Reference drawings / SD</h3>
                    <span>{references.length} of 20</span>
                  </div>
                  <div className="enc__inline">
                    <input
                      aria-label="Add a reference drawing"
                      onChange={(event) => setReferenceDraft(event.target.value)}
                      placeholder="e.g. SD-ARCH-017 or A-201 Rev. 3"
                      value={referenceDraft}
                    />
                    <button
                      type="button"
                      className="enc__add"
                      onClick={() => addTo(referenceDraft, setReferenceDraft, references, setReferences)}
                    >
                      Add
                    </button>
                  </div>
                  {references.length === 0 ? (
                    <p className="enc__empty">No drawing references added yet.</p>
                  ) : (
                    <ul className="enc__chips">
                      {references.map((item) => (
                        <li key={item}>
                          <span>{item}</span>
                          <button
                            type="button"
                            aria-label={`Remove ${item}`}
                            onClick={() => setReferences(references.filter((value) => value !== item))}
                          >
                            ×
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </div>
            </section>

            <section className="enc__section" aria-labelledby="enc-final">
              <h2 className="enc__sectiontitle" id="enc-final">
                Final description
              </h2>
              <div className="enc__field enc__field--wide">
                <label htmlFor="enc-finaltext" className="enc__visually-hidden">
                  Final description
                </label>
                <textarea
                  id="enc-finaltext"
                  onChange={(event) => {
                    setFinalText(event.target.value);
                    setStaged(false);
                  }}
                  placeholder="What is being inspected, and against which reference"
                  rows={4}
                  value={finalText}
                />
              </div>
            </section>

            {staged ? (
              <div className="enc__staged" role="status">
                <span>Request staged — this is a design preview, nothing was sent to the server.</span>
                <button type="button" onClick={reset}>
                  Start another
                </button>
              </div>
            ) : (
              <div className="enc__footer">
                <span className="enc__progress">
                  {done} of 4 required fields
                </span>
                <div className="enc__actions">
                  <button type="button" className="enc__ghost" onClick={reset}>
                    Clear
                  </button>
                  <button type="submit" className="enc__submit" disabled={done < 4}>
                    Submit {activeType.id === "CPR" ? "pouring request" : "inspection request"}
                  </button>
                </div>
              </div>
            )}
          </form>

          <aside className="enc__rail">
            <section className="enc__card enc__card--soft">
              <h2 className="enc__railtitle">Before you submit</h2>
              <ul className="enc__check">
                {[
                  ["Project", Boolean(project)],
                  ["Location", Boolean(location)],
                  ["Work description", Boolean(description)],
                  ["Final description", Boolean(finalText.trim())],
                ].map(([label, ok]) => (
                  <li key={label} className={ok ? "is-done" : ""}>
                    <span aria-hidden="true" className="enc__tick">
                      {ok ? "✓" : ""}
                    </span>
                    <span>{label}</span>
                    <span className="enc__state">{ok ? "set" : "still needed"}</span>
                  </li>
                ))}
              </ul>
            </section>

            <section className="enc__card enc__card--soft">
              <h2 className="enc__railtitle">Recently raised</h2>
              <ul className="enc__records">
                {RECENT_RECORDS.map((record) => (
                  <li key={record.number}>
                    <strong>{record.title}</strong>
                    <span className="enc__recnum">{record.number}</span>
                    <span className="enc__recdate">
                      {record.date} · {record.status}
                    </span>
                  </li>
                ))}
              </ul>
            </section>

            <p className="enc__railnote">Local workspace · Contech</p>
          </aside>
        </div>
      </div>
    </main>
  );
}
