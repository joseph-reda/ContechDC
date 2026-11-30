import "@fontsource-variable/newsreader/opsz.css";
import "@fontsource-variable/karla/wght.css";
import "./app-loading.css";

/**
 * Route-change screen. A drawn mark and a progressing rule instead of a
 * spinner; every animation is switched off under reduced motion.
 * `quick` is the short version held while a link changes the page.
 */
export default function AppLoading({ quick = false }) {
  return (
    <div className={quick ? "dcl dcl--quick" : "dcl"} role="status" aria-live="polite">
      <div className="dcl__stage">
        <svg className="dcl__mark" viewBox="0 0 64 64" aria-hidden="true">
          <rect className="dcl__frame" x="4" y="4" width="56" height="56" fill="none" stroke="currentColor" strokeWidth="1.6" />
          <path className="dcl__path" d="M23 45V19l18 26V19" fill="none" stroke="currentColor" strokeWidth="1.8" />
        </svg>

        <p className="dcl__title">Preparing the workspace</p>
        <p className="dcl__sub">Opening the controlled register</p>

        <span className="dcl__rail" aria-hidden="true">
          <span className="dcl__fill" />
        </span>
      </div>
    </div>
  );
}
