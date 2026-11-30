import { useCallback, useEffect, useRef, useState } from "react";

import { archiveGroup, copyGroupRecords, previewGroupArchive } from "../../archiveService";
import { API_URL } from "../../config";
import { copyAllRows } from "../../excelClipboardService";
import { describeTable } from "../../utils/dcGroups";
import "./dc-groups.css";

function ArchiveGroupDialog({ table, count, busy, onCancel, onConfirm }) {
  const cancelRef = useRef(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (event) => { if (event.key === "Escape" && !busy) onCancel(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [busy, onCancel]);

  const isRevisions = table.kind === "revision";
  const kindNoun = isRevisions ? "revision" : "record";
  const noun = count === 1 ? kindNoun : `${kindNoun}s`;
  return (
    <div className="dgt-dialog" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onCancel(); }}>
      <div className="dgt-dialog__panel" role="alertdialog" aria-modal="true" aria-labelledby="dgt-dialog-title" aria-describedby="dgt-dialog-body">
        <h2 id="dgt-dialog-title">Archive {count} {noun}?</h2>
        <dl className="dgt-dialog__group" id="dgt-dialog-body">
          <div><dt>Type</dt><dd>{isRevisions ? `${table.type} Revisions` : table.type}</dd></div>
          <div><dt>Department</dt><dd>{table.departmentLabel}</dd></div>
          <div><dt>Project</dt><dd>{table.project}</dd></div>
        </dl>
        <p>
          Only the {count} active {noun} in this table will be archived.
          {isRevisions ? " The normal requests of this group are not touched." : " The revisions of this group are not touched."} Records of other types,
          departments or projects are not touched either. Archived records leave the active lists and stay in the archive.
        </p>
        <div className="dgt-dialog__buttons">
          <button type="button" ref={cancelRef} className="dgt__button" disabled={busy} onClick={onCancel}>Cancel</button>
          <button type="button" className="dgt__button dgt__button--archive dgt__button--solid" disabled={busy} onClick={onConfirm}>
            {busy ? "Archiving…" : `Archive ${count} ${noun}`}
          </button>
        </div>
      </div>
    </div>
  );
}

/**
 * Copy All / Archive All for one table. `notify(message, tone)` takes the tone
 * "success", "warning" or "error"; `onArchived` refreshes the list.
 */
export default function useGroupActions({ notify, onArchived }) {
  const [busyKey, setBusyKey] = useState("");
  const [pending, setPending] = useState(null);
  const lock = useRef(false);

  const copyAll = useCallback(async (table) => {
    if (lock.current) return;
    lock.current = true;
    setBusyKey(`copy:${table.key}`);
    try {
      const result = await copyGroupRecords(API_URL, table);
      const records = result.records || [];
      if (!records.length) throw new Error("No copyable records are in this table");
      await copyAllRows(records);
      notify(`Copied ${records.length} ${records.length === 1 ? "item" : "items"} — ${describeTable(table)}`, "success");
    } catch (error) {
      notify(error.message || "Copy failed", "error");
    } finally {
      lock.current = false;
      setBusyKey("");
    }
  }, [notify]);

  // Step 1: ask the server how many of the table's records can be archived.
  const requestArchive = useCallback(async (table) => {
    if (lock.current) return;
    lock.current = true;
    setBusyKey(`archive:${table.key}`);
    try {
      const preview = await previewGroupArchive(API_URL, table);
      if (!preview.eligibleCount) notify(`Nothing to archive — ${describeTable(table)}`, "warning");
      else setPending({ table, count: preview.eligibleCount, working: false });
    } catch (error) {
      notify(error.message || "Archive check failed", "error");
    } finally {
      lock.current = false;
      setBusyKey("");
    }
  }, [notify]);

  // Step 2: the person confirmed the count and the group.
  const confirmArchive = useCallback(async () => {
    if (!pending || lock.current) return;
    lock.current = true;
    setPending((current) => current && { ...current, working: true });
    try {
      const result = await archiveGroup(API_URL, pending.table);
      notify(`${result.archivedCount} ${result.archivedCount === 1 ? "record" : "records"} archived — ${describeTable(pending.table)}`, "success");
      setPending(null);
      onArchived?.(result);
    } catch (error) {
      notify(error.message || "Archive failed", "error");
      setPending((current) => current && { ...current, working: false });
    } finally {
      lock.current = false;
    }
  }, [notify, onArchived, pending]);

  const cancelArchive = useCallback(() => setPending(null), []);

  const dialog = pending
    ? <ArchiveGroupDialog table={pending.table} count={pending.count} busy={pending.working} onCancel={cancelArchive} onConfirm={confirmArchive} />
    : null;

  return { busyKey: busyKey || (pending?.working ? `archive:${pending.table.key}` : ""), copyAll, requestArchive, dialog };
}
