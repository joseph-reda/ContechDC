import { useMemo } from "react";

import { ARCHIVE_ALL_TYPES, COPY_ALL_TYPES, KINDS, describeTable, groupByTypeProjectDepartment, mergedKind } from "../../utils/dcGroups";
import "./dc-groups.css";

const plural = (count, noun) => `${count} ${noun}${count === 1 ? "" : "s"}`;

// "5 pending · 7 completed" for the rows shown; a part with no rows is left out.
// Text always carries the meaning, colour is only a supporting cue.
function statusBreakdown(items) {
  let pending = 0;
  let completed = 0;
  let archived = 0;
  for (const item of items) {
    if (item.isArchived) archived += 1;
    else if (item.isDone) completed += 1;
    else pending += 1;
  }
  return [
    pending && `${pending} pending`,
    completed && `${completed} completed`,
    archived && `${archived} archived`,
  ].filter(Boolean).join(" · ");
}

/**
 * Document Control records as separate tables, nested Type > Project >
 * Department. The project is the strong heading, the department the
 * sub-heading of each table. Inside each department the normal requests come
 * first and the revisions of that same type, project and department follow in a
 * separate, labelled sub-table (hidden when it has no rows). Copy All and
 * Archive All belong to one table and receive that table (one type, one
 * project, one department, one kind) and nothing else.
 *
 * The buttons stay enabled while an action runs (the hook ignores a second
 * click), so keyboard focus and the scroll position never move.
 */
export default function DcGroupedTables({
  items,
  columns,
  renderRow,
  typeOf,
  tableClassName = "",
  scrollClassName = "",
  headerCellClassName = "",
  allowArchive = true,
  mergeKinds = false,
  sortOrder,
  onCopyAll,
  onArchiveAll,
  busyKey = "",
  disabled = false,
}) {
  const groups = useMemo(() => groupByTypeProjectDepartment(items, typeOf, mergeKinds ? mergedKind : undefined, sortOrder), [items, typeOf, mergeKinds, sortOrder]);
  if (!groups.types.length) return null;

  // preventDefault: never let a click act as navigation or form submission.
  const run = (handler, table) => (event) => {
    event.preventDefault();
    if (!disabled && !busyKey) handler?.(table);
  };

  return (
    <div className="dgt">
      {groups.types.map((typeGroup) => (
        <section key={typeGroup.type} className={`dgt__type dgt__type--${typeGroup.type.toLowerCase()}`} aria-label={`${typeGroup.name} records`}>
          <header className="dgt__typehead">
            <div>
              <span className="dgt__eyebrow">Type</span>
              <h2>{typeGroup.name} <span className="dgt__code">{typeGroup.type}</span></h2>
            </div>
            <span className="dgt__total">{plural(typeGroup.count, "record")}</span>
          </header>

          {typeGroup.projects.map((projectGroup) => {
            const projectName = projectGroup.project || "Unassigned";
            return (
              <section key={projectGroup.project || "unassigned"} className="dgt__project" aria-label={`${typeGroup.type} · Project ${projectName}`}>
                <header className="dgt__projecthead">
                  <div>
                    <span className="dgt__eyebrow">Project</span>
                    <h3>{projectName}</h3>
                  </div>
                  <small>
                    {plural(projectGroup.count, "record")} · {plural(projectGroup.departments.length, "department")}
                    {(() => {
                      const summary = statusBreakdown(projectGroup.departments.flatMap((entry) => entry.tables.flatMap((table) => table.items)));
                      return summary ? ` · ${summary}` : "";
                    })()}
                  </small>
                </header>

                {projectGroup.departments.map((entry) => (
                  <div key={`${entry.department}`} className="dgt__department-group" data-department={entry.department}>
                    {entry.tables.map((table) => {
                      const isRevisionTable = table.kind === KINDS.revision;
                      const copyBusy = busyKey === `copy:${table.key}`;
                      const archiveBusy = busyKey === `archive:${table.key}`;
                      const incomplete = !table.project || !table.department;
                      const canCopy = COPY_ALL_TYPES.includes(table.type);
                      const canArchive = allowArchive && ARCHIVE_ALL_TYPES.includes(table.type);
                      const label = isRevisionTable ? `${table.type} Revisions` : table.departmentLabel;
                      return (
                        <section
                          key={table.key}
                          className={`dgt__table ${isRevisionTable ? "dgt__table--revisions" : ""} ${isRevisionTable && !entry.table ? "dgt__table--alone" : ""}`}
                          aria-label={describeTable(table)}
                          data-table-key={table.key}
                          data-kind={table.kind}
                        >
                          <header className="dgt__tablehead">
                            <div className="dgt__department">
                              <span className="dgt__eyebrow">{isRevisionTable ? `Revisions · ${table.departmentLabel}` : "Department"}</span>
                              <h4>{label}</h4>
                            </div>
                            <dl className="dgt__triple">
                              <div><dt>Type</dt><dd>{table.type}</dd></div>
                              <div><dt>Project</dt><dd>{projectName}</dd></div>
                            </dl>
                            <span className="dgt__count">
                              {plural(table.items.length, isRevisionTable ? "revision" : "record")}
                              {statusBreakdown(table.items) ? ` · ${statusBreakdown(table.items)}` : ""}
                            </span>
                            {(canCopy || canArchive) && (
                              <div className="dgt__actions">
                                {canCopy && (
                                  <button
                                    type="button"
                                    className="dgt__button"
                                    disabled={disabled || incomplete}
                                    aria-busy={copyBusy}
                                    onClick={run(onCopyAll, table)}
                                    aria-label={`Copy all ${plural(table.items.length, isRevisionTable ? "revision" : "record")} — ${describeTable(table)}`}
                                  >
                                    {copyBusy ? "Copying…" : `Copy All ${table.items.length}`}
                                  </button>
                                )}
                                {canArchive && (
                                  <button
                                    type="button"
                                    className="dgt__button dgt__button--archive"
                                    disabled={disabled || incomplete}
                                    aria-busy={archiveBusy}
                                    onClick={run(onArchiveAll, table)}
                                    aria-label={`Archive all ${plural(table.items.length, isRevisionTable ? "revision" : "record")} — ${describeTable(table)}`}
                                  >
                                    {archiveBusy ? "Checking…" : `Archive All ${table.items.length}`}
                                  </button>
                                )}
                              </div>
                            )}
                          </header>
                          <div className={scrollClassName}>
                            <table className={tableClassName}>
                              <thead>
                                <tr>{columns.map((column) => <th key={column} scope="col" className={headerCellClassName}>{column}</th>)}</tr>
                              </thead>
                              <tbody>{table.items.map(renderRow)}</tbody>
                            </table>
                          </div>
                        </section>
                      );
                    })}
                  </div>
                ))}
              </section>
            );
          })}
        </section>
      ))}
    </div>
  );
}
