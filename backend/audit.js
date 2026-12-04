// Audit trail of administrator changes. One row per action, never edited or
// deleted by the application. The table lives in the instance's own database.

let auditDb = null;

export function configureAudit(db) {
  auditDb = db;
  db.exec(`
    CREATE TABLE IF NOT EXISTS audit_log (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      at TEXT NOT NULL,
      actor TEXT NOT NULL,
      action TEXT NOT NULL,
      target_type TEXT NOT NULL,
      target_id TEXT NOT NULL,
      summary TEXT NOT NULL DEFAULT '',
      details TEXT NOT NULL DEFAULT '{}'
    );
    CREATE INDEX IF NOT EXISTS idx_audit_target ON audit_log(target_type, target_id, at DESC);
  `);
}

/** Records one administrator action. `details` is stored as JSON. */
export function writeAudit({ actor, action, targetType, targetId, summary = "", details = {} }) {
  if (!auditDb) return;
  auditDb.prepare(`INSERT INTO audit_log (at, actor, action, target_type, target_id, summary, details)
    VALUES (?, ?, ?, ?, ?, ?, ?)`)
    .run(new Date().toISOString(), String(actor || "system"), action, targetType, String(targetId), summary, JSON.stringify(details));
}

export function listAudit({ targetType, targetId, limit = 100 } = {}) {
  if (!auditDb) return [];
  const clauses = [];
  const values = [];
  if (targetType) { clauses.push("target_type = ?"); values.push(targetType); }
  if (targetId) { clauses.push("target_id = ?"); values.push(String(targetId)); }
  const where = clauses.length ? `WHERE ${clauses.join(" AND ")}` : "";
  return auditDb.prepare(`SELECT * FROM audit_log ${where} ORDER BY at DESC, id DESC LIMIT ?`)
    .all(...values, Math.max(1, Math.min(500, Number(limit) || 100)))
    .map((row) => {
      let details = {};
      try { details = JSON.parse(row.details); } catch { /* Keep an empty object. */ }
      return { id: row.id, at: row.at, actor: row.actor, action: row.action, targetType: row.target_type, targetId: row.target_id, summary: row.summary, details };
    });
}
