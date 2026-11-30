import { useLogin } from "./use-login";
import "@fontsource/gloock/latin-400.css";
import "@fontsource-variable/archivo/wght.css";
import "./variant-a.css";

/**
 * Direction A — "Register"
 * A warm paper ledger: editorial serif display, hairline rules, ink accent.
 */
export default function LoginVariantA() {
  const { form, error, loading, revealed, update, submit, toggleReveal } = useLogin();

  return (
    <main className="lga">
      <section className="lga__sheet" aria-labelledby="lga-title">
        <header className="lga__brand">
          <svg className="lga__mark" viewBox="0 0 30 30" aria-hidden="true">
            <path d="M24 19.4A9.6 9.6 0 1 1 20.6 5.2" fill="none" stroke="currentColor" strokeWidth="2.4" />
            <path d="M19 14.6h8.4" stroke="currentColor" strokeWidth="2.4" />
          </svg>
          <span className="lga__wordmark">Contech</span>
          <span className="lga__hair" aria-hidden="true" />
          <span className="lga__product">Document control</span>
        </header>

        <div className="lga__lead">
          <h1 className="lga__title" id="lga-title">
            <span className="lga__line">Every drawing,</span>
            <span className="lga__line lga__line--second">accounted for.</span>
          </h1>
          <p className="lga__copy">
            Inspection requests, concrete pours, test reports and shop drawings move through one
            register, so a revision never loses hold of its parent record.
          </p>

          <dl className="lga__facts">
            <div className="lga__fact">
              <dt>Registered</dt>
              <dd>IR · CPR · TR · Shop drawings</dd>
            </div>
            <div className="lga__fact">
              <dt>Issued by</dt>
              <dd>Your system administrator</dd>
            </div>
            <div className="lga__fact">
              <dt>Held</dt>
              <dd>On this machine, in one local record</dd>
            </div>
          </dl>
        </div>

        <p className="lga__foot">
          <span>Contech</span>
          <span aria-hidden="true">·</span>
          <span>Local workspace</span>
        </p>
      </section>

      <section className="lga__panel" aria-labelledby="lga-form-title">
        <form className="lga__form" onSubmit={submit} noValidate aria-busy={loading}>
          <h2 className="lga__formtitle" id="lga-form-title">
            Sign in
          </h2>
          <p className="lga__formsub">Enter the credentials issued to you.</p>

          {error && (
            <p className="lga__error" role="alert">
              <svg viewBox="0 0 16 16" aria-hidden="true">
                <path d="M8 2.5 14.5 14h-13L8 2.5Z" fill="none" stroke="currentColor" strokeWidth="1.4" />
                <path d="M8 6.4v3.4" stroke="currentColor" strokeWidth="1.6" />
                <circle cx="8" cy="11.8" r=".9" fill="currentColor" />
              </svg>
              <span>{error}</span>
            </p>
          )}

          <div className="lga__field">
            <label htmlFor="lga-username">Username</label>
            <input
              id="lga-username"
              name="username"
              autoComplete="username"
              autoFocus
              onChange={update("username")}
              placeholder="Your username"
              value={form.username}
            />
          </div>

          <div className="lga__field">
            <label htmlFor="lga-password">Password</label>
            <div className="lga__passrow">
              <input
                id="lga-password"
                name="password"
                autoComplete="current-password"
                onChange={update("password")}
                placeholder="Your password"
                type={revealed ? "text" : "password"}
                value={form.password}
              />
              <button
                type="button"
                className="lga__reveal"
                onClick={toggleReveal}
                aria-label={revealed ? "Hide password" : "Show password"}
                aria-pressed={revealed}
              >
                {revealed ? (
                  <svg viewBox="0 0 20 14" aria-hidden="true">
                    <path d="M1 7s3.2-5 9-5 9 5 9 5-3.2 5-9 5-9-5-9-5Z" fill="none" stroke="currentColor" strokeWidth="1.3" />
                    <circle cx="10" cy="7" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
                    <path d="M3 12.5 17 1.5" stroke="currentColor" strokeWidth="1.3" />
                  </svg>
                ) : (
                  <svg viewBox="0 0 20 14" aria-hidden="true">
                    <path d="M1 7s3.2-5 9-5 9 5 9 5-3.2 5-9 5-9-5-9-5Z" fill="none" stroke="currentColor" strokeWidth="1.3" />
                    <circle cx="10" cy="7" r="2.4" fill="none" stroke="currentColor" strokeWidth="1.3" />
                  </svg>
                )}
              </button>
            </div>
          </div>

          <button className="lga__submit" type="submit" disabled={loading}>
            <span>{loading ? "Signing in" : "Sign in"}</span>
            <svg className="lga__arrow" viewBox="0 0 24 10" aria-hidden="true">
              <path d="M0 5h21M17 1l4 4-4 4" fill="none" stroke="currentColor" strokeWidth="1.4" />
            </svg>
          </button>

          <p className="lga__note">
            No account? Ask your administrator to create one from Admin Mode.
          </p>
        </form>
      </section>
    </main>
  );
}
