import { useInstanceConfig } from "../instanceContext";
import "./instance-panel.css";

function Row({ label, children }) {
  return (
    <div className="instance-panel__row">
      <dt>{label}</dt>
      <dd>{children ?? "—"}</dd>
    </div>
  );
}

function Paths({ values }) {
  // The same folder can appear twice in the search order (WORD_TEMPLATE_DIR set to the repository's Files/).
  const list = [...new Set((Array.isArray(values) ? values : [values]).filter(Boolean))];
  if (!list.length) return "—";
  return list.map((value, index) => <code key={value}>{index ? `then ${value}` : value}</code>);
}

/**
 * Read-only summary of this office's site on the dashboard. Name, prefixes,
 * logo and features are edited in Admin → Settings; the data folders come from
 * the environment file.
 */
export default function InstancePanel({ info }) {
  const config = useInstanceConfig();
  // The config reloads after a change in Settings; the system information is read once.
  const flags = Object.entries(config.features);
  const definitions = info?.featureDefinitions || {};

  return (
    <section className="instance-panel" aria-labelledby="instance-panel-title">
      <header className="instance-panel__head">
        <h2 id="instance-panel-title">This office</h2>
        <p>Name, prefixes, logo, features and document types: <a href="#settings">change in Settings</a>. Folders: environment file.</p>
      </header>

      <div className="instance-panel__grid">
        <dl className="instance-panel__list">
          <Row label="Name">{config.instanceName}</Row>
          <Row label="Document prefix"><code>{config.docPrefix}</code></Row>
          <Row label="Drawing reference prefix"><code>{config.sdReferencePrefix}</code></Row>
          <Row label="Session cookie"><code>{info?.sessionCookieName}</code></Row>
          <Row label="Environment file">{info?.environmentFile ? <code>{info.environmentFile}</code> : "None (built-in defaults)"}</Row>
        </dl>

        <dl className="instance-panel__list">
          <Row label="Strict data folders">{info ? (info.strictPaths ? "On: only the folders named here" : "Off: original fallback folders allowed") : "—"}</Row>
          <Row label="Word templates"><Paths values={info?.wordTemplateDirectories} /></Row>
          {info?.checklistTemplateDirectory && <Row label="Checklist templates"><Paths values={info.checklistTemplateDirectory} /></Row>}
          <Row label="Excel files"><Paths values={info?.excelDirectories} /></Row>
          <Row label="Word export order">{info?.exportSectionOrder?.join(" → ")}</Row>
        </dl>
      </div>

      <div className="instance-panel__flags">
        <h3>Features and document types</h3>
        <ul>
          {flags.map(([name, on]) => (
            <li key={name}>
              <span className={`instance-panel__state ${on ? "is-on" : "is-off"}`}>{on ? "On" : "Off"}</span>
              <span className="instance-panel__flag">{definitions[name]?.label || name}</span>
            </li>
          ))}
          {Object.entries(config.documentTypes).map(([type, on]) => (
            <li key={type}>
              <span className={`instance-panel__state ${on ? "is-on" : "is-off"}`}>{on ? "On" : "Off"}</span>
              <span className="instance-panel__flag">{type} requests</span>
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
