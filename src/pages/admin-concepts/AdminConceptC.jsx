import { useState } from "react";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "./admin-concepts.css";
import { Brand, Stats, Tabs, UserChip, UserFields } from "./parts";
import { DEMO_USERS, ROLE_LABEL } from "./demo-data";

/** Concept C — master list left, editable record right. No drawer, no modal. */
export default function AdminConceptC() {
  const [selected, setSelected] = useState(DEMO_USERS[1]);
  const [isNew, setIsNew] = useState(false);
  const [query, setQuery] = useState("");

  const visible = DEMO_USERS.filter((user) =>
    `${user.username} ${user.fullname} ${user.department}`.toLowerCase().includes(query.toLowerCase()),
  );

  return (
    <div className="adc adc--c">
      <div className="adc__bar">
        <Brand />
        <Tabs active="Users" />
        <UserChip />
      </div>

      <div className="adc__page">
        <h1 className="adc__title">User management</h1>
        <p className="adc__sub">Pick a person on the left, edit the record on the right.</p>

        <Stats />

        <div className="adc__split">
          <section className="adc__card" aria-label="Accounts">
            <div className="adc__list">
              <input
                className="adc__search"
                onChange={(event) => setQuery(event.target.value)}
                placeholder="Search a user"
                value={query}
              />
              {visible.map((user) => (
                <button
                  key={user.username}
                  type="button"
                  className={`adc__usr ${!isNew && selected.username === user.username ? "is-active" : ""}`}
                  onClick={() => {
                    setSelected(user);
                    setIsNew(false);
                  }}
                >
                  <span className="adc__usravatar" aria-hidden="true">
                    {user.username.slice(0, 1).toUpperCase()}
                  </span>
                  <span className="adc__usrbody">
                    <strong>{user.username}</strong>
                    <small>
                      {ROLE_LABEL[user.role]} · {user.department}
                    </small>
                  </span>
                </button>
              ))}

              <button type="button" className="adc__usr" onClick={() => setIsNew(true)}>
                <span className="adc__usravatar" aria-hidden="true">+</span>
                <span className="adc__usrbody">
                  <strong>New account</strong>
                  <small>Issue credentials</small>
                </span>
              </button>
            </div>
          </section>

          <section className="adc__card adc__detail" aria-label="Account record">
            <div className="adc__detailhead">
              <span className="adc__avatar" aria-hidden="true">
                {isNew ? "+" : selected.username.slice(0, 1).toUpperCase()}
              </span>
              <div>
                <h2 className="adc__title" style={{ fontSize: "1.35rem" }}>
                  {isNew ? "New account" : selected.username}
                </h2>
                <p className="adc__note">
                  {isNew ? "Nothing is saved until you create the account." : `${ROLE_LABEL[selected.role]} · ${selected.department}`}
                </p>
              </div>
              <div style={{ marginLeft: "auto", display: "flex", gap: "0.5rem" }}>
                <button type="button" className="adc__button">
                  Reset password
                </button>
                <button type="button" className="adc__button adc__button--primary">
                  {isNew ? "Create user" : "Save changes"}
                </button>
              </div>
            </div>

            <div style={{ display: "grid", gap: "0.8rem" }}>
              <UserFields user={isNew ? { ...selected, username: "", fullname: "", phone: "" } : selected} />
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
