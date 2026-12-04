import { useMemo } from "react";

import { dcNavItems, engineerNavItems, homeFor, isEngineerRole } from "../utils/dcNav";
import { logout as endSession } from "../utils/session";
import { BrandLogo, InstanceBadge } from "./InstanceBadge";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "./app-header.css";
import { readStoredUser } from "../utils/storage";

/**
 * The one navigation bar of the application. Every signed-in page renders this
 * component, so its height, width, padding and position never change when the
 * person switches pages. It is sticky at the top of the screen.
 *
 * - `current`: the key of the active section; the list itself comes from the
 *   signed-in role (Document Control and admin on a DC screen, or engineer).
 * - `items`: an explicit list (the admin tabs). An item with `href` is a link,
 *   an item with `onClick` is a button.
 * - `actions`: extra buttons before Logout, for example "DC view".
 * - `onLogout`: replaces the default logout (the admin screen asks first).
 */
export default function AppHeader({ current = "", items, actions = [], onLogout, navLabel = "Sections" }) {
  const user = useMemo(() => readStoredUser() || {}, []);
  const role = user.role || "dc";

  const links = items || (isEngineerRole(role) ? engineerNavItems(current) : dcNavItems(current));
  const subtitle = role === "admin" ? "Administrator" : user.department || role;
  const name = user.username || "";

  return (
    <header className="app-header">
      <div className="app-header__inner">
        <a className="app-header__brand" href={homeFor(role)} aria-label="Contech home">
          <BrandLogo size={40} />
          <span className="app-header__wordmark">Contech</span>
        </a>
        <InstanceBadge className="app-header__instance" />

        <nav className="app-header__nav" aria-label={navLabel}>
          {links.map((item) => {
            const className = `app-header__link${item.current ? " is-current" : ""}`;
            if (item.onClick) {
              return (
                <button key={item.key || item.label} type="button" className={className} aria-current={item.current ? "page" : undefined} onClick={item.onClick}>
                  {item.label}
                </button>
              );
            }
            return item.current ? (
              <span key={item.key || item.label} className={className} aria-current="page">{item.label}</span>
            ) : (
              <a key={item.key || item.label} className={className} href={item.href}>{item.label}</a>
            );
          })}
        </nav>

        <div className="app-header__user">
          <span className="app-header__avatar" aria-hidden="true">{String(name || "C").slice(0, 1).toUpperCase()}</span>
          <span className="app-header__who">
            <strong>{name || "—"}</strong>
            <small>{subtitle}</small>
          </span>
          {actions.map((action) => (
            <button key={action.label} type="button" className="app-header__button" onClick={action.onClick} aria-label={action.ariaLabel}>
              {action.label}
            </button>
          ))}
          <button type="button" className="app-header__button" onClick={onLogout || endSession}>Logout</button>
        </div>
      </div>
    </header>
  );
}
