import { createContext, useContext } from "react";

import { isFeatureOn } from "../utils/instanceConfig";

// The one place the frontend reads instance values. InstanceConfigProvider
// fills it from GET /api/config before any page renders.
export const InstanceConfigContext = createContext(null);

export function useInstanceConfig() {
  const config = useContext(InstanceConfigContext);
  if (!config) throw new Error("useInstanceConfig must be used inside InstanceConfigProvider");
  return config;
}

/** True when the instance has the feature turned on (FEATURE_* in its environment file). */
export function useFeature(name) {
  return isFeatureOn(useInstanceConfig(), name);
}
