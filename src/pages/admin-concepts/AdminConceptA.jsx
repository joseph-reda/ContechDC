import { useState } from "react";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "./admin-concepts.css";
import { Brand, Stats, UserChip, UserFields, UsersTable } from "./parts";

const SECTIONS = ["Overview", "Users", "Projects", "Data setup", "DC workspace"];

/** Concept A — persistent rail, list stays visible, forms live in a side drawer. */
export default function AdminConceptA() {
  const [drawer, setDrawer] = useState(true);

  return (
    <div className="adc adc--a">
      <div className="adc__bar">
        <Brand />
        <span className="adc__hint">Admin</span>
        <UserChip />
      </div>

      <div className={`adc__shell ${drawer ? "is-drawer-open" : ""}`}>
        <nav className="adc__rail" aria-label="Admin sections">
          <p className="adc__railtitle">Workspace</p>
          {SECTIONS.map((section) => (
            <button
              key={section}
              type="button"
              className={`adc__railsection ${section === "Users" ? "is-active" : ""}`}
            >
              <span className="adc__raildot" aria-hidden="true" />
              {section}
            </button>
          ))}
          <div className="adc__railnote">
            Accounts are issued here. The sign-in page never registers users.
          </div>
        </nav>

        <main className="adc__main">
          <h1 className="adc__title">User management</h1>
          <p className="adc__sub">Issue accounts, set roles and control what each engineer may raise.</p>

          <Stats />

          <div className="adc__cardhead" style={{ border: 0, padding: 0, marginBottom: "0.6rem" }}>
            <p className="adc__note">Select a row to open it, or add a new account from the drawer.</p>
            <button type="button" className="adc__button adc__button--primary" onClick={() => setDrawer(true)}>
              Add user
            </button>
          </div>

          <UsersTable />
        </main>

        {drawer ? (
          <aside className="adc__drawer" aria-label="Account editor">
            <div className="adc__drawerhead">
              <h2 className="adc__title" style={{ fontSize: "1.35rem" }}>
                New account
              </h2>
              <p className="adc__note">Role first, then identity, then access.</p>
            </div>
            <div className="adc__drawerbody">
              <UserFields />
            </div>
            <div className="adc__drawerfoot">
              <button type="button" className="adc__button" onClick={() => setDrawer(false)}>
                Cancel
              </button>
              <button type="button" className="adc__button adc__button--primary">
                Create user
              </button>
            </div>
          </aside>
        ) : null}
      </div>
    </div>
  );
}
