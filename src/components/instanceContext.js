import { createContext, useContext } from "react";

import { isDocumentTypeOn, isFeatureOn } from "../utils/instanceConfig";

// The one place the frontend reads instance values. InstanceConfigProvider
// fills it from GET /api/config before any page renders.
export const InstanceConfigContext = createContext(null);
// Reloads GET /api/config, after the Admin page saved new office settings.
export const InstanceConfigReloadContext = createContext(async () => {});

export function useInstanceConfig() {
  const config = useContext(InstanceConfigContext);
  if (!config) throw new Error("useInstanceConfig must be used inside InstanceConfigProvider");
  return config;
}

/** True when the office has the feature turned on (Admin → Settings). */
export function useFeature(name) {
  return isFeatureOn(useInstanceConfig(), name);
}

/** True unless the office turned this document type (IR, CPR, TR) off. */
export function useDocumentType(type) {
  return isDocumentTypeOn(useInstanceConfig(), type);
}

export function useReloadInstanceConfig() {
  return useContext(InstanceConfigReloadContext);
}
