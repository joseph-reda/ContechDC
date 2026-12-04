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
  const list = (Array.isArray(values) ? values : [values]).filter(Boolean);
  if (!list.length) return "—";
  return list.map((value, index) => <code key={value}>{index ? `then ${value}` : value}</code>);
}

/**
 * Read-only view of this instance: its identity, data folders and feature
 * flags. Everything here comes from the instance's environment file and is
 * changed there (then the server is restarted), never from this page.
 */
export default function InstancePanel({ info }) {
  const config = useInstanceConfig();
  const flags = Object.entries(info?.features || config.features);
  const definitions = info?.featureDefinitions || {};

  return (
    <section className="instance-panel" aria-labelledby="instance-panel-title">
      <header className="instance-panel__head">
        <h2 id="instance-panel-title">Instance</h2>
        <p>Read-only. Set in the instance&apos;s environment file; restart the server to apply a change.</p>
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
        <h3>Feature flags</h3>
        <ul>
          {flags.map(([name, on]) => (
            <li key={name}>
              <span className={`instance-panel__state ${on ? "is-on" : "is-off"}`}>{on ? "On" : "Off"}</span>
              <span className="instance-panel__flag">{definitions[name]?.label || name}</span>
              {definitions[name]?.variable && <code>{definitions[name].variable}</code>}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
