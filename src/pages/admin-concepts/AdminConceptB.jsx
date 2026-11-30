import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "./admin-concepts.css";
import { Brand, Stats, Tabs, UserChip, UserFields, UsersTable } from "./parts";

/** Concept B — everything on one page: full-width grouped form, then the register. */
export default function AdminConceptB() {
  return (
    <div className="adc adc--b">
      <div className="adc__bar">
        <Brand />
        <Tabs active="Users" />
        <UserChip />
      </div>

      <div className="adc__page">
        <h1 className="adc__title">User management</h1>
        <p className="adc__sub">One page: the account form on top, the register underneath.</p>

        <Stats />

        <section className="adc__card adc__formcard" aria-labelledby="adc-form-title">
          <div className="adc__cardhead" style={{ padding: "0 0 0.8rem", borderBottom: "1px solid var(--adc-line-soft)" }}>
            <h2 id="adc-form-title">New account</h2>
            <span>Three groups: account, access, security</span>
          </div>

          <div className="adc__groups" style={{ marginTop: "0.85rem" }}>
            <UserFields />
          </div>

          <div className="adc__formfoot">
            <p className="adc__hint">
              The form takes the full width of the page, so identity and access fields sit side by side instead of
              stacking in a narrow column.
            </p>
            <div style={{ display: "flex", gap: "0.5rem" }}>
              <button type="button" className="adc__button">Clear</button>
              <button type="button" className="adc__button adc__button--primary">Create user</button>
            </div>
          </div>
        </section>

        <UsersTable />
      </div>
    </div>
  );
}
