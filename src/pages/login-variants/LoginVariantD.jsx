import { useLogin } from "./use-login";
import "@fontsource-variable/archivo/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "@fontsource/ibm-plex-mono/latin-500.css";
import "./variant-d.css";

/**
 * Direction D — "Hard contrast"
 * Bone white, true black rules, one vermilion signal, hard corners, large type.
 */
export default function LoginVariantD() {
  const { form, error, loading, revealed, update, submit, toggleReveal } = useLogin();

  return (
    <main className="lgd">
      <header className="lgd__head">
        <div className="lgd__brand">
          <svg className="lgd__mark" viewBox="0 0 22 22" aria-hidden="true">
            <rect x="1" y="1" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="1.8" />
            <path d="M14.5 7.5a4.2 4.2 0 1 0 0 7" fill="none" stroke="currentColor" strokeWidth="1.8" />
          </svg>
          <span>Contech</span>
        </div>
        <span className="lgd__stamp">Document control · Local</span>
      </header>

      <div className="lgd__body">
        <section className="lgd__intro" aria-labelledby="lgd-title">
          <h1 className="lgd__title" id="lgd-title">
            <span className="lgd__mask"><span className="lgd__word">Control</span></span>
            <span className="lgd__mask"><span className="lgd__word">the record.</span></span>
          </h1>
          <p className="lgd__copy">
            Submissions, reviews and revisions of inspection requests, pours, test reports and shop
            drawings — held in a single controlled register.
          </p>
          <p className="lgd__index" aria-hidden="true">
            IR — CPR — TR — SD
          </p>
        </section>

        <section className="lgd__auth" aria-labelledby="lgd-auth-title">
          <form className="lgd__form" onSubmit={submit} noValidate aria-busy={loading}>
            <h2 className="lgd__formtitle" id="lgd-auth-title">
              Sign in
            </h2>

            {error && (
              <p className="lgd__error" role="alert">
                <span>{error}</span>
              </p>
            )}

            <div className="lgd__field">
              <label htmlFor="lgd-username">Username</label>
              <input
                id="lgd-username"
                name="username"
                autoComplete="username"
                autoFocus
                onChange={update("username")}
                placeholder="Your username"
                value={form.username}
              />
            </div>

            <div className="lgd__field">
              <label htmlFor="lgd-password">Password</label>
              <div className="lgd__passrow">
                <input
                  id="lgd-password"
                  name="password"
                  autoComplete="current-password"
                  onChange={update("password")}
                  placeholder="Your password"
                  type={revealed ? "text" : "password"}
                  value={form.password}
                />
                <button
                  type="button"
                  className="lgd__reveal"
                  onClick={toggleReveal}
                  aria-label={revealed ? "Hide password" : "Show password"}
                  aria-pressed={revealed}
                >
                  {revealed ? "Hide" : "Show"}
                </button>
              </div>
            </div>

            <button className="lgd__submit" type="submit" disabled={loading}>
              <span className="lgd__submitlabel">{loading ? "Signing in…" : "Sign in"}</span>
              <svg className="lgd__arrow" viewBox="0 0 20 10" aria-hidden="true">
                <path d="M0 5h17M13 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.5" />
              </svg>
            </button>

            <p className="lgd__note">No public registration. An administrator issues every account.</p>
          </form>
        </section>
      </div>

      <footer className="lgd__foot">
        <span>Contech</span>
        <span>Document control workspace</span>
        <span>Local instance</span>
      </footer>
    </main>
  );
}
