import { DEMO_STATS, DEMO_USERS, DEPARTMENTS, REQUEST_TYPES, ROLES, ROLE_LABEL, ROLE_SHORT } from "./demo-data";
import "./admin-concepts.css";

export function Brand() {
  return (
    <a className="adc__brand" href="/design">
      <svg className="adc__mark" viewBox="0 0 28 28" aria-hidden="true">
        <rect x="2.5" y="2.5" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" />
        <path d="M9.5 18.5v-9l9 9v-9" fill="none" stroke="currentColor" strokeWidth="1.8" />
      </svg>
      <span>Contech</span>
    </a>
  );
}

export function UserChip() {
  return (
    <span className="adc__user">
      <span className="adc__avatar" aria-hidden="true">A</span>
      <span className="adc__who">
        <strong>admin</strong>
        <small>Administrator</small>
      </span>
    </span>
  );
}

export function Tabs({ active }) {
  return (
    <div className="adc__tabs" role="tablist" aria-label="Admin sections">
      {["Overview", "Users", "Projects", "Data setup", "DC workspace"].map((tab) => (
        <span key={tab} className={`adc__tab ${tab === active ? "is-active" : ""}`} role="tab" aria-selected={tab === active}>
          {tab}
        </span>
      ))}
    </div>
  );
}

export function Stats() {
  return (
    <div className="adc__stats">
      {DEMO_STATS.map((stat) => (
        <div key={stat.label} className="adc__stat">
          <span className="adc__statvalue">{stat.value}</span>
          <span className="adc__statlabel">{stat.label}</span>
          <span className="adc__statnote">{stat.note}</span>
        </div>
      ))}
    </div>
  );
}

export function UsersTable({ onSelect, selected }) {
  return (
    <div className="adc__card">
      <div className="adc__cardhead">
        <h2>Accounts</h2>
        <span>{DEMO_USERS.length} users</span>
      </div>
      <table className="adc__table">
        <thead>
          <tr>
            <th scope="col">User</th>
            <th scope="col">Role</th>
            <th scope="col">Discipline</th>
            <th scope="col">Request types</th>
            <th scope="col">Phone</th>
          </tr>
        </thead>
        <tbody>
          {DEMO_USERS.map((user) => (
            <tr key={user.username} onClick={onSelect ? () => onSelect(user) : undefined} style={onSelect ? { cursor: "pointer" } : undefined}>
              <td>
                <strong>{user.username}</strong>
                <div className="adc__hint">{user.fullname}</div>
              </td>
              <td>
                <span className={`adc__role adc__role--${user.role}`}>{ROLE_LABEL[user.role]}</span>
              </td>
              <td>{user.department}</td>
              <td>
                <span className="adc__chips">
                  {user.types.map((type) => (
                    <span key={type} className="adc__chip">{type.toUpperCase()}</span>
                  ))}
                </span>
              </td>
              <td className="adc__hint">{user.phone || "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function UserFields({ user = DEMO_USERS[1], compact = false }) {
  return (
    <>
      <div className={`adc__group ${compact ? "adc__group--compact" : ""}`}>
        <h3>Account</h3>
        <div className="adc__row2">
          <div className="adc__field">
            <label htmlFor="adc-role">Role</label>
            <select id="adc-role" defaultValue={user.role}>
              {ROLES.map((role) => (
                <option key={role} value={role}>{ROLE_SHORT[role]}</option>
              ))}
            </select>
          </div>
          <div className="adc__field">
            <label htmlFor="adc-username">Username</label>
            <input id="adc-username" defaultValue={user.username} />
          </div>
          <div className="adc__field">
            <label htmlFor="adc-fullname">Full name</label>
            <input id="adc-fullname" defaultValue={user.fullname} />
          </div>
          <div className="adc__field">
            <label htmlFor="adc-phone">Phone</label>
            <input id="adc-phone" defaultValue={user.phone} placeholder="+20 10 0000 0000" />
          </div>
        </div>
      </div>

      <div className="adc__group">
        <h3>Access</h3>
        <div className="adc__row2">
          <div className="adc__field">
            <label htmlFor="adc-department">Discipline</label>
            <select id="adc-department" defaultValue={user.department}>
              {DEPARTMENTS.map((department) => (
                <option key={department} value={department}>{department}</option>
              ))}
            </select>
          </div>
          <div className="adc__field">
            <label htmlFor="adc-types">Request types</label>
            <select id="adc-types" defaultValue={user.types.join(",")}>
              {REQUEST_TYPES.map((type) => (
                <option key={type} value={type}>{type}</option>
              ))}
            </select>
          </div>
        </div>
        <p className="adc__hint">Discipline and request types only apply to engineer accounts.</p>
      </div>

      <div className="adc__group">
        <h3>Security</h3>
        <div className="adc__row2">
          <div className="adc__field">
            <label htmlFor="adc-password">Password</label>
            <input id="adc-password" type="password" defaultValue="••••••••" />
          </div>
          <div className="adc__field">
            <label htmlFor="adc-confirm">Confirm password</label>
            <input id="adc-confirm" type="password" defaultValue="••••••••" />
          </div>
        </div>
      </div>
    </>
  );
}
