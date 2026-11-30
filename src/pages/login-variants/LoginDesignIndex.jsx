import { Link } from "react-router-dom";
import "@fontsource-variable/archivo/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "./index-page.css";

const DIRECTIONS = [
  {
    id: "a",
    name: "Register",
    line: "Warm paper, editorial serif, ink accent.",
    colors: ["#f3ede1", "#e9e0cf", "#1a1712", "#a33d1b"],
  },
  {
    id: "b",
    name: "Drafting sheet",
    line: "Graphite ground, acid accent, drawn geometry.",
    colors: ["#0b0d0c", "#262c27", "#edf0e9", "#c9f24c"],
  },
  {
    id: "c",
    name: "Field manual",
    line: "Sand, forest green, warm serif, soft paper panel.",
    colors: ["#e6dac6", "#f7f0e1", "#24382c", "#a96a1c"],
  },
  {
    id: "d",
    name: "Hard contrast",
    line: "Bone white, black rules, one vermilion signal.",
    colors: ["#f2f0ea", "#0a0a0a", "#6e6b62", "#e0380d"],
  },
];

export default function LoginDesignIndex() {
  return (
    <main className="lgi">
      <header className="lgi__head">
        <h1 className="lgi__title">Sign-in directions</h1>
        <p className="lgi__sub">
          Four complete replacements for the Contech sign-in screen. Same working form, different
          visual world. Open one, then choose.
        </p>
      </header>

      <ol className="lgi__list">
        {DIRECTIONS.map((direction) => (
          <li key={direction.id} className="lgi__row">
            <Link className="lgi__link" to={`/design/${direction.id}`}>
              <span className="lgi__letter" aria-hidden="true">
                {direction.id.toUpperCase()}
              </span>
              <span className="lgi__body">
                <span className="lgi__name">{direction.name}</span>
                <span className="lgi__line">{direction.line}</span>
              </span>
              <span className="lgi__swatches" aria-hidden="true">
                {direction.colors.map((color) => (
                  <span key={color} className="lgi__swatch" style={{ background: color }} />
                ))}
              </span>
              <span className="lgi__open">Open</span>
            </Link>
          </li>
        ))}
      </ol>

      <h2 className="lgi__subhead">Engineer request page — directions B and C extended</h2>
      <div className="lgi__extended">
        <Link className="lgi__extlink" to="/design/b/engineer">
          <span className="lgi__extletter" aria-hidden="true">B</span>
          <span>
            <strong>Request sheet</strong>
            <small>Graphite, acid accent, mono labels, sheet rail.</small>
          </span>
        </Link>
        <Link className="lgi__extlink" to="/design/c/engineer">
          <span className="lgi__extletter" aria-hidden="true">C</span>
          <span>
            <strong>Request page</strong>
            <small>Sand, forest green, serif headings, paper cards.</small>
          </span>
        </Link>
      </div>

      <h2 className="lgi__subhead">Records views — one table, one filter bar</h2>
      <div className="lgi__extended lgi__extended--three">
        <Link className="lgi__extlink" to="/design/c/records">
          <span className="lgi__extletter" aria-hidden="true">MR</span>
          <span>
            <strong>My records</strong>
            <small>Whole discipline, every filter, no action column.</small>
          </span>
        </Link>
        <Link className="lgi__extlink" to="/design/c/queue">
          <span className="lgi__extletter" aria-hidden="true">Q</span>
          <span>
            <strong>DC queue</strong>
            <small>Same table and filters, with the action column.</small>
          </span>
        </Link>
        <Link className="lgi__extlink" to="/design/c/archive">
          <span className="lgi__extletter" aria-hidden="true">AR</span>
          <span>
            <strong>DC archive</strong>
            <small>Same again, plus restore on each row.</small>
          </span>
        </Link>
        <Link className="lgi__extlink" to="/design/c/reports">
          <span className="lgi__extletter" aria-hidden="true">RP</span>
          <span>
            <strong>Reports</strong>
            <small>Charts, filters and Excel export, for DC and engineers.</small>
          </span>
        </Link>
      </div>

      <h2 className="lgi__subhead">Admin workspace — three layout concepts</h2>
      <div className="lgi__extended lgi__extended--three">
        <Link className="lgi__extlink" to="/design/admin/a">
          <span className="lgi__extletter" aria-hidden="true">A</span>
          <span>
            <strong>Rail and drawer</strong>
            <small>List stays visible, the account form opens on the right.</small>
          </span>
        </Link>
        <Link className="lgi__extlink" to="/design/admin/b">
          <span className="lgi__extletter" aria-hidden="true">B</span>
          <span>
            <strong>One page, grouped form</strong>
            <small>Full-width form in three groups, register underneath.</small>
          </span>
        </Link>
        <Link className="lgi__extlink" to="/design/admin/c">
          <span className="lgi__extletter" aria-hidden="true">C</span>
          <span>
            <strong>Master and detail</strong>
            <small>Pick a user on the left, edit the record on the right.</small>
          </span>
        </Link>
      </div>

      <footer className="lgi__foot">
        <span>Contech · design review</span>
        <Link className="lgi__back" to="/login">
          Back to the current sign-in
        </Link>
      </footer>
    </main>
  );
}
