import { useMemo } from "react";

import { DC_HOME, dcNavItems } from "../../utils/dcNav";
import { logout } from "../../utils/session";

/**
 * The Document Control bar: logo, the seven DC sections, the signed-in person
 * and the Log out button at the end. Needs a `.dwc` ancestor for its tokens.
 */
export default function DcHeader({ current = "" }) {
  const user = useMemo(() => JSON.parse(localStorage.getItem("user") || "{}"), []);
  return (
    <header className="dwc__head">
      <a className="dwc__brand" href={DC_HOME} aria-label="Contech document control">
        <svg className="dwc__mark" viewBox="0 0 28 28" aria-hidden="true">
          <rect x="2.5" y="2.5" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" />
          <path d="M9.5 18.5v-9l9 9v-9" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>
        <span>Contech</span>
      </a>

      <nav className="dwc__nav" aria-label="Document control sections">
        {dcNavItems(current).map((item) =>
          item.current ? (
            <span key={item.label} className="dwc__navlink is-current" aria-current="page">{item.label}</span>
          ) : (
            <a key={item.label} className="dwc__navlink" href={item.href}>{item.label}</a>
          ),
        )}
      </nav>

      <span className="dwc__user">
        <span className="dwc__avatar" aria-hidden="true">{String(user?.username || "C").slice(0, 1).toUpperCase()}</span>
        <span className="dwc__who">
          <strong>{user?.username || "dc"}</strong>
          <small>{user?.department || user?.role || "Document control"}</small>
        </span>
        <button type="button" className="dwc__logout" onClick={logout}>Logout</button>
      </span>
    </header>
  );
}
