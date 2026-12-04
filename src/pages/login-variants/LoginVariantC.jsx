import { useEffect, useRef } from "react";
import { useLogin } from "./use-login";
import { BrandLogo, InstanceBadge } from "../../components/InstanceBadge";
import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "./variant-c.css";
import { IS_DEMO, withBase } from "../../utils/basePath";
import { DEMO_ACCOUNTS, DEMO_PASSWORD } from "./demo-accounts";

/**
 * Direction C — "Field manual"
 * Sand and forest green, warm serif voice, soft paper panel, ochre accent.
 */
export default function LoginVariantC() {
  const { form, error, loading, revealed, update, submit, signInAs, toggleReveal } = useLogin();
  const autoSignIn = useRef(false);

  // Public demo: /login?as=dc (or admin, engineer) signs straight in.
  useEffect(() => {
    if (!IS_DEMO || autoSignIn.current) return;
    const key = new URLSearchParams(window.location.search).get("as");
    const account = DEMO_ACCOUNTS.find((entry) => entry.key === key);
    if (!account) return;
    autoSignIn.current = true;
    signInAs(account.username, DEMO_PASSWORD);
  }, [signInAs]);

  return (
    <main className="lgc">
      <div className="lgc__frame">
        <header className="lgc__head">
          <a className="lgc__brand" href={withBase("/")} aria-label="Contech home">
            <BrandLogo size={40} />
            <span>Contech</span>
          </a>
          <span className="lgc__tag">
            <InstanceBadge />
            Document control
          </span>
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

              {IS_DEMO ? (
                <section className="lgc__demo" aria-labelledby="lgc-demo-title">
                  <h3 className="lgc__demotitle" id="lgc-demo-title">Public demo</h3>
                  <p className="lgc__demosub">
                    Every record here is invented sample data. Sign in as any role; the data resets
                    on its own. Password for all three: <code>{DEMO_PASSWORD}</code>
                  </p>
                  <ul className="lgc__demolist">
                    {DEMO_ACCOUNTS.map((account) => (
                      <li key={account.username}>
                        <button
                          type="button"
                          className="lgc__demobtn"
                          disabled={loading}
                          onClick={() => signInAs(account.username, DEMO_PASSWORD)}
                        >
                          <strong>{account.role}</strong>
                          <span>{account.username}</span>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>
              ) : (
                <p className="lgc__note">
                  No account yet? An administrator creates one from Admin Mode. There is no public
                  registration.
                </p>
              )}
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
