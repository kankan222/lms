import { pool } from "../../database/pool.js";
import { query, execute } from "../../core/db/query.js";

// This module uses UTC DATETIME consistently for queue scheduling and audit stamps.
export function listConfiguration() { return query("SELECT * FROM attendance_sms_config ORDER BY language"); }
export function saveConfiguration(language, templateId, fieldOrder, userId) {
  return execute(`INSERT INTO attendance_sms_config (language, template_id, field_order, updated_by, updated_at)
    VALUES (?, ?, ?, ?, UTC_TIMESTAMP()) ON DUPLICATE KEY UPDATE template_id = VALUES(template_id),
    field_order = VALUES(field_order), updated_by = VALUES(updated_by), updated_at = UTC_TIMESTAMP()`,
  [language, templateId, JSON.stringify(fieldOrder), userId]);
}
export function listRecipients(sessionId, studentIds) {
  return query(`SELECT sa.student_id, s.name AS student_name, sa.status, c.name AS class_name, sec.name AS section_name,
    p.id AS parent_id, CASE WHEN u.id IS NOT NULL AND u.status <> 'active' THEN NULL
      ELSE COALESCE(NULLIF(TRIM(p.phone), ''), u.phone) END AS phone
    FROM student_attendance sa JOIN attendance_sessions att ON att.id = sa.attendance_session_id
    JOIN students s ON s.id = sa.student_id
    JOIN classes c ON c.id = att.class_id JOIN sections sec ON sec.id = att.section_id
    LEFT JOIN student_parents sp ON sp.student_id = s.id LEFT JOIN parents p ON p.id = sp.parent_id
    LEFT JOIN users u ON u.id = p.user_id
    WHERE att.id = ? AND sa.student_id IN (${studentIds.map(() => "?").join(",")})
      ORDER BY sa.student_id, p.id`, [sessionId, ...studentIds]);
}
export async function enqueue(sessionId, rows, token, userId) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const [sessions] = await conn.execute("SELECT approval_status FROM attendance_sessions WHERE id = ? AND attendance_type = 'student' FOR UPDATE", [sessionId]);
    if (sessions[0]?.approval_status !== "approved") throw new Error("Attendance is no longer approved; preview again");
    let queued = 0;
    for (const row of rows) {
      try {
        await conn.execute(`INSERT INTO attendance_sms_queue
        (attendance_session_id, student_id, phone, language, template_id, template_snapshot, message_body,
         variables_json, preview_fingerprint, queued_by, queued_at)
        VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, UTC_TIMESTAMP())`,
      [sessionId, row.student_id, row.phone, row.language, row.template_id, JSON.stringify(row.template_snapshot),
        row.message_body, JSON.stringify(row.values), token, userId]);
        queued++;
      } catch (error) {
        if (error.code !== "ER_DUP_ENTRY") throw error;
      }
    }
    await conn.commit();
    return { queued_count: queued, duplicate_count: rows.length - queued };
  } catch (error) { await conn.rollback(); throw error; } finally { conn.release(); }
}
export function history(sessionId) {
  return query(`SELECT q.id, q.student_id, s.name AS student_name, CONCAT('******', RIGHT(q.phone, 4)) AS phone,
    q.language, q.message_body, q.status, q.attempt_count, q.error_message,
    CONCAT(DATE_FORMAT(q.queued_at, '%Y-%m-%dT%H:%i:%s'), 'Z') AS queued_at,
    q.provider_message_id, q.provider_status FROM attendance_sms_queue q LEFT JOIN students s ON s.id = q.student_id
    WHERE q.attendance_session_id = ? ORDER BY q.id DESC`, [sessionId]);
}
export async function recoverInterrupted() {
  // No automatic resend after a crash: the provider may already have accepted it.
  await execute(`UPDATE attendance_sms_queue SET status = 'uncertain', error_message = 'Worker interrupted; verify provider before resending'
    WHERE status = 'processing' AND started_at < DATE_SUB(UTC_TIMESTAMP(), INTERVAL 5 MINUTE)`);
}
export function due(limit = 50) {
  return query(`SELECT * FROM attendance_sms_queue WHERE status IN ('queued', 'retrying')
    AND (next_attempt_at IS NULL OR next_attempt_at <= UTC_TIMESTAMP()) ORDER BY id LIMIT ${Math.max(1, Math.min(100, Number(limit) || 50))}`);
}
export async function claim(id) {
  const result = await execute(`UPDATE attendance_sms_queue SET status = 'processing', attempt_count = attempt_count + 1,
    started_at = UTC_TIMESTAMP() WHERE id = ? AND status IN ('queued', 'retrying')
    AND (next_attempt_at IS NULL OR next_attempt_at <= UTC_TIMESTAMP())`, [id]);
  return result.affectedRows === 1;
}
export function finish(id, status, result = {}) {
  return execute(`UPDATE attendance_sms_queue SET status = ?, provider_message_id = COALESCE(?, provider_message_id),
    provider_status = ?, error_message = ?, accepted_at = CASE WHEN ? = 'accepted' THEN UTC_TIMESTAMP() ELSE accepted_at END,
    next_attempt_at = CASE WHEN ? = 'retrying' THEN DATE_ADD(UTC_TIMESTAMP(), INTERVAL 5 MINUTE) ELSE NULL END WHERE id = ?`,
  [status, result.provider_message_id || null, result.provider_status || status, result.error_message || null, status, status, id]);
}
export async function retry(id, sessionId) {
  const result = await execute(`UPDATE attendance_sms_queue SET status = 'queued', attempt_count = 0, next_attempt_at = NULL,
    error_message = NULL WHERE id = ? AND attendance_session_id = ? AND status IN ('failed', 'skipped')`, [id, sessionId]);
  return result.affectedRows === 1;
}
export function trackable(limit = 25) {
  return query(`SELECT * FROM attendance_sms_queue WHERE status = 'accepted' AND provider_message_id IS NOT NULL
    AND accepted_at >= DATE_SUB(UTC_TIMESTAMP(), INTERVAL 7 DAY)
    ORDER BY COALESCE(last_status_check_at, accepted_at), id LIMIT ${Math.max(1, Math.min(100, Number(limit) || 25))}`);
}
export function noteStatusCheck(id) { return execute("UPDATE attendance_sms_queue SET last_status_check_at = UTC_TIMESTAMP() WHERE id = ?", [id]); }
export function updateDelivery(id, status, providerStatus) {
  return execute(`UPDATE attendance_sms_queue SET status = ?, provider_status = ?,
    delivered_at = CASE WHEN ? = 'delivered' THEN UTC_TIMESTAMP() ELSE delivered_at END
    WHERE id = ? AND status = 'accepted'`, [status, String(providerStatus || status).slice(0, 255), status, id]);
}
