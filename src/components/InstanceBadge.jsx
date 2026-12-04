import { API_URL } from "../config";
import { logoSource } from "../utils/instanceConfig";
import BrandMark from "./BrandMark";
import { useInstanceConfig } from "./instanceContext";

/** The office this instance belongs to, shown next to the product mark. */
export function InstanceBadge({ className = "" }) {
  const { instanceName } = useInstanceConfig();
  if (!instanceName) return null;
  return (
    <span className={`instance-badge ${className}`.trim()} title={`Instance: ${instanceName}`}>
      <span className="sr-only">Instance: </span>
      {instanceName}
    </span>
  );
}

/** The instance's own logo (BRAND_LOGO_PATH) when it has one, otherwise the built-in mark. */
export function BrandLogo({ size = 40 }) {
  const config = useInstanceConfig();
  const source = logoSource(config, API_URL);
  if (!source) return <BrandMark size={size} />;
  return <img className="brand-logo" src={source} width={size} height={size} alt="" aria-hidden="true" />;
}
