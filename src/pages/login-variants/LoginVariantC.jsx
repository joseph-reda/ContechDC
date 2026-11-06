import { useLogin } from "./use-login";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "./variant-c.css";

/**
 * Direction C — "Field manual"
 * Sand and forest green, warm serif voice, soft paper panel, ochre accent.
 */
export default function LoginVariantC() {
  const { form, error, loading, revealed, update, submit, toggleReveal } = useLogin();

  return (
    <main className="lgc">
      <div className="lgc__frame">
        <header className="lgc__head">
          <a className="lgc__brand" href="/design" aria-label="Contech design directions">
            <svg className="lgc__mark" viewBox="0 0 28 28" aria-hidden="true">
              <rect x="2.5" y="2.5" width="23" height="23" fill="none" stroke="currentColor" strokeWidth="1.8" />
              <path d="M9.5 18.5v-9l9 9v-9" fill="none" stroke="currentColor" strokeWidth="1.8" />
            </svg>
            <span>Contech</span>
          </a>
          <span className="lgc__tag">Document control</span>
        </header>

        <div className="lgc__grid">
          <section className="lgc__intro" aria-labelledby="lgc-title">
            <h1 className="lgc__title" id="lgc-title">
              The site register,
              <br />
              kept in order.
            </h1>
            <p className="lgc__copy">
              Every inspection request, pour, test report and drawing sits in one place, with the
              person, the date and the revision still attached to it.
            </p>

            <ul className="lgc__roles">
              <li>
                <strong>Engineers</strong> raise requests and follow their own records.
              </li>
              <li>
                <strong>Document controllers</strong> keep the register and its revisions.
              </li>
              <li>
                <strong>Administrators</strong> issue accounts and set permissions.
              </li>
            </ul>
          </section>

          <section className="lgc__panel" aria-labelledby="lgc-panel-title">
            <form className="lgc__form" onSubmit={submit} noValidate aria-busy={loading}>
              <h2 className="lgc__paneltitle" id="lgc-panel-title">
                Sign in
              </h2>
              <p className="lgc__panelsub">Use the account your administrator issued.</p>

              {error && (
                <p className="lgc__error" role="alert">
                  <svg viewBox="0 0 18 18" aria-hidden="true">
                    <circle cx="9" cy="9" r="7.2" fill="none" stroke="currentColor" strokeWidth="1.4" />
                    <path d="M9 5.4v4.4" stroke="currentColor" strokeWidth="1.5" />
                    <circle cx="9" cy="12.5" r=".85" fill="currentColor" />
                  </svg>
                  <span>{error}</span>
                </p>
              )}

              <div className="lgc__field">
                <label htmlFor="lgc-username">Username</label>
                <input
                  id="lgc-username"
                  name="username"
                  autoComplete="username"
                  autoFocus
                  onChange={update("username")}
                  placeholder="Your username"
                  value={form.username}
                />
              </div>

              <div className="lgc__field">
                <label htmlFor="lgc-password">Password</label>
                <div className="lgc__passrow">
                  <input
                    id="lgc-password"
                    name="password"
                    autoComplete="current-password"
                    onChange={update("password")}
                    placeholder="Your password"
                    type={revealed ? "text" : "password"}
                    value={form.password}
                  />
                  <button
                    type="button"
                    className="lgc__reveal"
                    onClick={toggleReveal}
                    aria-label={revealed ? "Hide password" : "Show password"}
                    aria-pressed={revealed}
                  >
                    <svg viewBox="0 0 20 14" aria-hidden="true">
                      <path d="M1 7s3.2-5 9-5 9 5 9 5-3.2 5-9 5-9-5-9-5Z" fill="none" stroke="currentColor" strokeWidth="1.4" />
                      <circle cx="10" cy="7" r="2.3" fill="none" stroke="currentColor" strokeWidth="1.4" />
                      {revealed && <path d="M3 12.5 17 1.5" stroke="currentColor" strokeWidth="1.4" />}
                    </svg>
                  </button>
                </div>
              </div>

              <button className="lgc__submit" type="submit" disabled={loading}>
                {loading ? "Signing in…" : "Sign in"}
              </button>

              <p className="lgc__note">
                No account yet? An administrator creates one from Admin Mode. There is no public
                registration.
              </p>
            </form>
          </section>
        </div>

        <footer className="lgc__foot">
          <span>Contech</span>
          <span>Local document control workspace</span>
        </footer>
      </div>
    </main>
  );
}
