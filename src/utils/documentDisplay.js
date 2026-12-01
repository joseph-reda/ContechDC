function uniqueValues(...sources) {
  const seen = new Set();
  return sources.flatMap((source) => Array.isArray(source) ? source : [source])
    .map((value) => String(value ?? "").trim())
    .filter((value) => {
      if (!value) return false;
      const key = value.toLocaleLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
}

import { revisionOf } from "./documentNumber.js";

/**
 * The revision to show for a record: its own "IR Revision Number". Shop drawings
 * keep a revision per sheet (typed on the sheet), so they list those values.
 * Never the serial number.
 */
export function revisionLabel(item) {
  if (item?.sdNo || Array.isArray(item?.sheets)) {
    const values = [...new Set((item.sheets || []).map((sheet) => String(sheet?.sheetRevision ?? "").trim()).filter(Boolean))];
    return values.length ? values.join(" · ") : "—";
  }
  return String(revisionOf(item));
}

/**
 * True for an IR, CPR or TR record (or a revision of one) that is marked
 * complete. Its table row is painted light green (see "row-done" in src/components/completed-rows.css).
 */
export function isCompletedDocument(item) {
  if (!item?.isDone || item?.sdNo || Array.isArray(item?.sheets)) return false;
  const type = String(item.baseType || (item.isRevision ? (item.parentRequestType || "IR") : (item.requestType || (item.isCPR ? "CPR" : "IR")))).toUpperCase();
  return ["IR", "CPR", "TR"].includes(type);
}

/**
 * The name of the revision field a record's own form uses: "IR Revision Number",
 * "CPR Revision Number" or "TR Revision Number". Revision submissions follow the
 * type of the document they revise.
 */
export function revisionNumberName(item) {
  if (item?.sdNo) return "Sheet revision";
  const type = String(item?.isRevision ? (item.parentRequestType || "IR") : (item?.requestType || (item?.isCPR ? "CPR" : "IR"))).toUpperCase();
  return `${["IR", "CPR", "TR"].includes(type) ? type : "IR"} Revision Number`;
}

export function documentReferences(item) {
  return {
    irAttach: uniqueValues(item.tags?.engineer, item.irAttach, item.irAttatch),
    refSD: uniqueValues(item.refDrawings, item.refSD, item.SDAttatch, item.sdAttachment, item.SDattach, item.sdAttach, item.tags?.sd),
    refMethod: String(item.refMethod || item.RefMethod || "").trim(),
  };
}

export function displayTimestamp(value) {
  if (!value) return { date: "—", time: "" };
  const raw = String(value).trim();
  const date = new Date(raw);
  if (Number.isNaN(date.getTime())) return { date: raw, time: "" };
  const options = { timeZone: "Africa/Cairo" };
  return {
    date: new Intl.DateTimeFormat("en-GB", { ...options, day: "2-digit", month: "short", year: "numeric" }).format(date),
    time: /^\d{4}-\d{2}-\d{2}$/.test(raw) ? "" : new Intl.DateTimeFormat("en-GB", { ...options, hour: "2-digit", minute: "2-digit", hourCycle: "h23" }).format(date),
  };
}
