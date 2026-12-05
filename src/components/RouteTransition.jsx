import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";

import AppLoading from "./AppLoading";
import { stripBase } from "../utils/basePath";

// How long the route-change screen is held before the next page opens.
// The one place to tune the pace of navigation.
export const ROUTE_TRANSITION_MS = 350;
// If the route never changes (a failed navigation), the screen leaves anyway.
const FAILSAFE_MS = 2500;

const RouteTransitionContext = createContext({ go: () => {} });

export function useRouteTransition() {
  return useContext(RouteTransitionContext);
}

function prefersReducedMotion() {
  return typeof window !== "undefined" && Boolean(window.matchMedia?.("(prefers-reduced-motion: reduce)").matches);
}

/**
 * Holds the existing route-change screen for ROUTE_TRANSITION_MS before a link
 * changes the page. Only navigations to a different path are delayed: query
 * changes, filters, tabs and bulk actions are not. The latest click wins, Back
 * and Forward are never delayed, and reduced motion switches pages at once.
 */
export function RouteTransitionProvider({ children }) {
  const navigate = useNavigate();
  const location = useLocation();
  const [active, setActive] = useState(false);
  const pathname = useRef(location.pathname);
  const target = useRef(null);
  const timer = useRef(0);
  const failsafe = useRef(0);

  const finish = useCallback(() => {
    window.clearTimeout(timer.current);
    window.clearTimeout(failsafe.current);
    timer.current = 0;
    target.current = null;
    setActive(false);
  }, []);

  // Any route change (ours, or Back / Forward) ends the screen and cancels a pending jump.
  useEffect(() => {
    pathname.current = location.pathname;
    finish();
  }, [location.key, location.pathname, finish]);

  useEffect(() => finish, [finish]);

  const go = useCallback((to, options) => {
    const url = new URL(to, window.location.href);
    if (url.origin !== window.location.origin) {
      window.location.assign(url.href);
      return;
    }
    const path = stripBase(url.pathname);
    const next = `${path}${url.search}${url.hash}`;
    if (path === pathname.current || prefersReducedMotion()) {
      finish();
      navigate(next, options);
      return;
    }
    target.current = { next, options };   // the latest click replaces the earlier one
    setActive(true);
    window.clearTimeout(failsafe.current);
    failsafe.current = window.setTimeout(finish, ROUTE_TRANSITION_MS + FAILSAFE_MS);
    if (!timer.current) {
      timer.current = window.setTimeout(() => {
        timer.current = 0;
        const pending = target.current;
        if (!pending) return;
        try {
          navigate(pending.next, pending.options);
        } catch {
          finish();
        }
      }, ROUTE_TRANSITION_MS);
    }
  }, [finish, navigate]);

  // Plain <a href> and <Link> clicks that change the page go through the same path.
  // Only the address is known here, so a <Link> that needs `state`, `replace` or
  // `reloadDocument` must opt out with data-no-transition, or call go(to, options).
  useEffect(() => {
    const onClick = (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const anchor = event.target instanceof Element ? event.target.closest("a[href]") : null;
      if (!anchor || (anchor.target && anchor.target !== "_self") || anchor.hasAttribute("download") || "noTransition" in anchor.dataset) return;
      const href = anchor.getAttribute("href") || "";
      if (!href || href.startsWith("#") || /^(mailto|tel|javascript):/i.test(href)) return;
      const url = new URL(anchor.href, window.location.href);
      if (url.origin !== window.location.origin || stripBase(url.pathname).startsWith("/api")) return;
      // preventDefault only: the link's own onClick still runs, and a <Link> sees the
      // click as handled and does not navigate a second time.
      event.preventDefault();
      go(`${url.pathname}${url.search}${url.hash}`);
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [go]);

  const value = useMemo(() => ({ go }), [go]);
  return (
    <RouteTransitionContext.Provider value={value}>
      {children}
      {active ? <AppLoading quick /> : null}
    </RouteTransitionContext.Provider>
  );
}
