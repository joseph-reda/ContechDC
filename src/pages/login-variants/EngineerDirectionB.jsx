import { useMemo, useState } from "react";
import "@fontsource-variable/archivo/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./engineer-b.css";
import {
  ENGINEER,
  FLOORS,
  LOCATIONS_BY_PROJECT,
  PROJECTS,
  RECENT_RECORDS,
  REQUEST_TYPES,
} from "./engineer-demo-data";

const GRADES = ["C25", "C30", "C35", "C40"];

export default function EngineerDirectionB() {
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
    <main className="enb">
      <header className="enb__head">
        <a className="enb__brand" href="/design">
          <svg className="enb__mark" viewBox="0 0 24 24" aria-hidden="true">
            <path d="M3 3h7M3 3v7M21 21h-7M21 21v-7" fill="none" stroke="currentColor" strokeWidth="1.6" />
            <rect x="9.2" y="9.2" width="5.6" height="5.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
          </svg>
          <span>Contech</span>
        </a>
        <span className="enb__rule" aria-hidden="true" />
        <span className="enb__section-name">Inspection requests</span>
        <span className="enb__session">
          <span className="enb__user">{ENGINEER.username}</span>
          <span className="enb__dept">{ENGINEER.department}</span>
        </span>
      </header>

      <div className="enb__sheet">
        <div className="enb__main">
          <div className="enb__titlebar">
            <div>
              <h1 className="enb__title">New request</h1>
              <p className="enb__meta">
                Raised by {ENGINEER.username} · {ENGINEER.department} discipline · Local session
              </p>
            </div>

            <div className="enb__types" role="tablist" aria-label="Request type">
              {REQUEST_TYPES.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  role="tab"
                  aria-selected={type === item.id}
                  className={`enb__type ${type === item.id ? "is-active" : ""}`}
                  onClick={() => changeType(item.id)}
                >
                  {item.id}
                </button>
              ))}
              <span className="enb__type enb__type--off" aria-disabled="true" title="Shop drawings use a separate sheet form">
                SD
              </span>
            </div>
          </div>

          <form
            className="enb__form"
            onSubmit={(event) => {
              event.preventDefault();
              setStaged(true);
            }}
            aria-busy={false}
          >
            <section className="enb__block" aria-labelledby="enb-request">
              <div className="enb__blockhead">
                <h2 id="enb-request">Request</h2>
                <span className="enb__hint">{activeType.label}</span>
              </div>

              <div className="enb__grid">
                <div className="enb__field">
                  <label htmlFor="enb-project">Project</label>
                  <select
                    id="enb-project"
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

                <div className="enb__field">
                  <label htmlFor="enb-location">Location</label>
                  <select
                    id="enb-location"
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

                <div className="enb__field">
                  <label htmlFor="enb-description">Work description</label>
                  <select
                    id="enb-description"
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
                  <div className="enb__field">
                    <label htmlFor="enb-grade">Concrete grade</label>
                    <select
                      id="enb-grade"
                      value={grade}
                      onChange={(event) => setGrade(event.target.value)}
                    >
                      <option value="">Select a grade</option>
                      {GRADES.map((item) => (
                        <option key={item} value={item}>
                          {item}
                        </option>
                      ))}
                    </select>
                  </div>
                ) : (
                  <div className="enb__field">
                    <label htmlFor="enb-floor">Floor (optional)</label>
                    <select id="enb-floor" value={floor} onChange={(event) => setFloor(event.target.value)}>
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

            <section className="enb__block" aria-labelledby="enb-attachments">
              <div className="enb__blockhead">
                <h2 id="enb-attachments">Attachments and references</h2>
                <span className="enb__hint">Controlled drawings are kept separate</span>
              </div>

              <div className="enb__split">
                <div className="enb__sub">
                  <h3>IR attachments</h3>
                  <div className="enb__inline">
                    <input
                      aria-label="Add an IR attachment"
                      onChange={(event) => setAttachmentDraft(event.target.value)}
                      placeholder="File name or note"
                      value={attachmentDraft}
                    />
                    <button
                      type="button"
                      className="enb__add"
                      onClick={() => addTo(attachmentDraft, setAttachmentDraft, attachments, setAttachments)}
                    >
                      Add
                    </button>
                  </div>
                  {attachments.length === 0 ? (
                    <p className="enb__empty">No attachments added.</p>
                  ) : (
                    <ul className="enb__chips">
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

                <div className="enb__sub">
                  <div className="enb__subhead">
                    <h3>Reference drawings / SD</h3>
                    <span>{references.length}/20</span>
                  </div>
                  <div className="enb__inline">
                    <input
                      aria-label="Add a reference drawing"
                      onChange={(event) => setReferenceDraft(event.target.value)}
                      placeholder="e.g. SD-ARCH-017 or A-201 Rev. 3"
                      value={referenceDraft}
                    />
                    <button
                      type="button"
                      className="enb__add"
                      onClick={() => addTo(referenceDraft, setReferenceDraft, references, setReferences)}
                    >
                      Add
                    </button>
                  </div>
                  {references.length === 0 ? (
                    <p className="enb__empty">No drawing references added.</p>
                  ) : (
                    <ul className="enb__chips">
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

            <section className="enb__block" aria-labelledby="enb-description-block">
              <div className="enb__blockhead">
                <h2 id="enb-description-block">Description</h2>
                <span className="enb__hint">Written into the Word template</span>
              </div>

              <div className="enb__field enb__field--wide">
                <label htmlFor="enb-final">Final description</label>
                <textarea
                  id="enb-final"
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
              <div className="enb__staged" role="status">
                <span>Request staged — this is a design preview, nothing was sent to the server.</span>
                <button type="button" onClick={reset}>
                  Start another
                </button>
              </div>
            ) : (
              <div className="enb__bar">
                <span className="enb__progress">
                  {done} of 4 required fields
                </span>
                <div className="enb__actions">
                  <button type="button" className="enb__ghost" onClick={reset}>
                    Clear
                  </button>
                  <button type="submit" className="enb__submit" disabled={done < 4}>
                    Submit {activeType.id === "CPR" ? "pouring request" : "inspection request"}
                  </button>
                </div>
              </div>
            )}
          </form>
        </div>

        <aside className="enb__rail" aria-label="Request context">
          <section className="enb__railblock">
            <h2>Before you submit</h2>
            <ul className="enb__check">
              {[
                ["Project", Boolean(project)],
                ["Location", Boolean(location)],
                ["Work description", Boolean(description)],
                ["Final description", Boolean(finalText.trim())],
              ].map(([label, ok]) => (
                <li key={label} className={ok ? "is-done" : ""}>
                  <span aria-hidden="true" className="enb__dot" />
                  {label}
                  <span className="enb__checkstate">{ok ? "set" : "required"}</span>
                </li>
              ))}
            </ul>
          </section>

          <section className="enb__railblock">
            <h2>Recently raised</h2>
            <ul className="enb__records">
              {RECENT_RECORDS.map((record) => (
                <li key={record.number}>
                  <span className="enb__recnum">{record.number}</span>
                  <span className="enb__rectitle">{record.title}</span>
                  <span className="enb__recdate">{record.date}</span>
                </li>
              ))}
            </ul>
          </section>

          <p className="enb__railnote">Local workspace · Contech</p>
        </aside>
      </div>
    </main>
  );
}
