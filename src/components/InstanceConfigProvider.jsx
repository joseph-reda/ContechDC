import { useCallback, useEffect, useState } from "react";

import { API_URL } from "../config";
import { setCoverPrefix } from "../utils/documentNumber";
import { documentTitle, normalizeInstanceConfig } from "../utils/instanceConfig";
import { setStorageNamespace } from "../utils/storage";
import AppLoading from "./AppLoading";
import { InstanceConfigContext, InstanceConfigReloadContext } from "./instanceContext";
import "./instance-badge.css";

/**
 * Loads the office values (GET /api/config) and holds every page until
 * they are known: the cover-name prefix, the storage namespace and the feature
 * flags must be right before the first screen reads them.
 */
export default function InstanceConfigProvider({ children }) {
  const [config, setConfig] = useState(null);
  const [failed, setFailed] = useState(false);

  const load = useCallback(async ({ quiet = false } = {}) => {
    if (!quiet) setFailed(false);
    try {
      const response = await fetch(`${API_URL}/config`, { credentials: "include", cache: "no-store" });
      if (!response.ok) throw new Error(`Configuration request failed (${response.status})`);
      const loaded = normalizeInstanceConfig(await response.json());
      if (loaded.docPrefix) setCoverPrefix(loaded.docPrefix);
      setStorageNamespace(loaded.storageNamespace);
      document.title = documentTitle(loaded);
      setConfig(loaded);
    } catch (error) {
      console.error("Instance configuration could not be loaded:", error);
      // A reload after a settings change keeps the page; only the first load blocks it.
      if (quiet) throw error;
      setFailed(true);
    }
  }, []);
  const reload = useCallback(() => load({ quiet: true }), [load]);

  useEffect(() => {
    // The request runs once, on mount; state is only set after it answers.
    // eslint-disable-next-line react-hooks/set-state-in-effect
    load();
  }, [load]);

  if (failed) {
    return (
      <main className="instance-unavailable" role="alert">
        <h1>The workspace server is not answering</h1>
        <p>The instance settings could not be loaded, so no page is shown. Check that the server is running, then try again.</p>
        <button type="button" onClick={() => load()}>Try again</button>
      </main>
    );
  }
  if (!config) return <AppLoading />;
  return (
    <InstanceConfigReloadContext.Provider value={reload}>
      <InstanceConfigContext.Provider value={config}>{children}</InstanceConfigContext.Provider>
    </InstanceConfigReloadContext.Provider>
  );
}
