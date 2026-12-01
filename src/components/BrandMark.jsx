// The one Contech logo. Direction C colours are fixed here, in the SVG source:
// forest square, paper "N", ochre rule. No filter and no CSS colour override, so
// the mark looks the same on the sign-in page, the admin screens and the
// Document Control pages.
export const BRAND_COLORS = {
  forest: "#24382c",
  paper: "#f7f0e1",
  ochre: "#a96a1c",
};

export default function BrandMark({ size = 36, className = "" }) {
  return (
    <svg
      className={`brand-mark ${className}`.trim()}
      width={size}
      height={size}
      viewBox="0 0 28 28"
      aria-hidden="true"
      focusable="false"
    >
      <rect x="1" y="1" width="26" height="26" rx="4" fill={BRAND_COLORS.forest} />
      <path d="M9.5 18v-8.5l9 8.5v-8.5" fill="none" stroke={BRAND_COLORS.paper} strokeWidth="2" strokeLinecap="square" strokeLinejoin="miter" />
      <path d="M8 22h12" stroke={BRAND_COLORS.ochre} strokeWidth="2" strokeLinecap="square" />
    </svg>
  );
}
