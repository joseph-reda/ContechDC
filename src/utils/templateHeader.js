// The Word template a download used travels in the X-Contech-Template response
// header. Header values may only hold Latin-1 characters, and an uploaded
// template keeps the name the administrator gave it, which may be Arabic. So the
// server percent-encodes every character outside printable ASCII (and "%"
// itself) as UTF-8, and the browser decodes it. Plain ASCII names such as
// "ARCH.docx" are sent unchanged.
//
// Shared by backend/server.js and the download handlers in the frontend; keep
// this file plain ESM (no JSX, no Vite-only imports).

export const TEMPLATE_HEADER = "X-Contech-Template";

export function encodeTemplateHeader(name) {
  return String(name ?? "").replace(/[^\x20-\x7E]|%/gu, (character) => {
    try {
      return encodeURIComponent(character);
    } catch {
      return "%EF%BF%BD"; // a lone surrogate: send the replacement character
    }
  });
}

export function decodeTemplateHeader(value) {
  if (!value) return "";
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}
