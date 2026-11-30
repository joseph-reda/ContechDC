import { useLogin } from "./use-login";
import "@fontsource-variable/archivo/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./variant-b.css";

/**
 * Direction B — "Drafting sheet"
 * Graphite ground, one acid accent, drafting-sheet geometry and a title block.
 */
export default function LoginVariantB() {
  const { form, error, loading, revealed, update, submit, toggleReveal } = useLogin();

  return (
    <main className="lgb">
      <span className="lgb__tick lgb__tick--tl" aria-hidden="true" />
      <span className="lgb__tick lgb__tick--tr" aria-hidden="true" />
      <span className="lgb__tick lgb__tick--bl" aria-hidden="true" />
      <span className="lgb__tick lgb__tick--br" aria-hidden="true" />

      <header className="lgb__head">
        <svg className="lgb__mark" viewBox="0 0 24 24" aria-hidden="true">
          <path d="M3 3h7M3 3v7M21 21h-7M21 21v-7" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <rect x="9.2" y="9.2" width="5.6" height="5.6" fill="none" stroke="currentColor" strokeWidth="1.6" />
        </svg>
        <span className="lgb__name">Contech</span>
        <span className="lgb__rule" aria-hidden="true" />
        <span className="lgb__meta">Document control</span>
        <span className="lgb__meta lgb__meta--end">Local workspace</span>
      </header>

      <div className="lgb__body">
        <section className="lgb__intro" aria-labelledby="lgb-title">
          <h1 className="lgb__title" id="lgb-title">
            <span>Controlled</span>
            <span>records, every</span>
            <span>sheet.</span>
          </h1>
          <p className="lgb__copy">
            One register for inspection requests, concrete pours, test reports and shop drawings,
            with every revision tied to the record it came from.
          </p>

          <dl className="lgb__specs">
            <div>
              <dt>Record types</dt>
              <dd>IR / CPR / TR / SD</dd>
            </div>
            <div>
              <dt>Access</dt>
              <dd>Issued accounts only</dd>
            </div>
            <div>
              <dt>Storage</dt>
              <dd>Local SQLite instance</dd>
            </div>
          </dl>
        </section>

        <section className="lgb__auth" aria-labelledby="lgb-auth-title">
          <form className="lgb__form" onSubmit={submit} noValidate aria-busy={loading}>
            <div className="lgb__formhead">
              <h2 className="lgb__formtitle" id="lgb-auth-title">
                Sign in
              </h2>
              <span className="lgb__status" aria-hidden="true">
                <i />
                Secure session
              </span>
            </div>

            {error && (
              <p className="lgb__error" role="alert">
                <span>{error}</span>
              </p>
            )}

            <div className="lgb__field">
              <label htmlFor="lgb-username">Username</label>
              <input
                id="lgb-username"
                name="username"
                autoComplete="username"
                autoFocus
                onChange={update("username")}
                placeholder="e.g. nehru"
                value={form.username}
              />
            </div>

            <div className="lgb__field">
              <label htmlFor="lgb-password">Password</label>
              <div className="lgb__passrow">
                <input
                  id="lgb-password"
                  name="password"
                  autoComplete="current-password"
                  onChange={update("password")}
                  placeholder="Enter your password"
                  type={revealed ? "text" : "password"}
                  value={form.password}
                />
                <button
                  type="button"
                  className="lgb__reveal"
                  onClick={toggleReveal}
                  aria-label={revealed ? "Hide password" : "Show password"}
                  aria-pressed={revealed}
                >
                  {revealed ? "HIDE" : "SHOW"}
                </button>
              </div>
            </div>

            <button className="lgb__submit" type="submit" disabled={loading}>
              {loading ? (
                <>
                  <span className="lgb__spin" aria-hidden="true" />
                  Signing in
                </>
              ) : (
                <>
                  Sign in
                  <svg className="lgb__arrow" viewBox="0 0 16 16" aria-hidden="true">
                    <path d="M2 8h11M9 4l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.6" />
                  </svg>
                </>
              )}
            </button>

            <p className="lgb__note">Accounts are created by an administrator. There is no public sign-up.</p>
          </form>
        </section>
      </div>

      <footer className="lgb__block">
        <div className="lgb__cell">
          <span>Project</span>
          <strong>Contech</strong>
        </div>
        <div className="lgb__cell">
          <span>Sheet</span>
          <strong>CON-01</strong>
        </div>
        <div className="lgb__cell">
          <span>Scope</span>
          <strong>Document control</strong>
        </div>
        <div className="lgb__cell lgb__cell--end">
          <span>Environment</span>
          <strong>Local</strong>
        </div>
      </footer>
    </main>
  );
}
