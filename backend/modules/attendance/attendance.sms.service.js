import AppError from "../../core/errors/AppError.js";
import { sendDltSms, fetchDltDeliveryReport } from "../../core/sms/fast2sms.js";
import * as repository from "./attendance.sms.repository.js";
import * as attendanceRepository from "./attendance.repository.js";
import * as templateRepository from "../announcements/announcements.repository.js";
import { SMS_LANGUAGES, validateLanguage, validateFieldOrder, jsonValue, fingerprint, templateReadiness,
  normalizeSmsPhone, renderAttendanceSms, attendanceDate, schoolDate } from "./attendance.sms.js";

// Dependency injection keeps verification isolated from actual DB/provider traffic.
export function createAttendanceSmsService({ repo = repository, attendance = attendanceRepository, templates = templateRepository,
  send = sendDltSms, deliveryReport = fetchDltDeliveryReport, today = schoolDate } = {}) {
  async function configuration() {
    const [links, registered] = await Promise.all([repo.listConfiguration(), templates.listSmsTemplates({ status: "registered" })]);
    return {
      templates: registered.map((item) => ({ id: item.id, template_name: item.template_name, template_content: item.template_content,
        readiness_error: templateReadiness(item) })),
      languages: SMS_LANGUAGES.map((language) => {
        const link = links.find((item) => item.language === language);
        const template = registered.find((item) => Number(item.id) === Number(link?.template_id));
        return { language, template_id: link?.template_id || null, field_order: link ? jsonValue(link.field_order) : ["student_name", "class_name", "section_name"],
          ready: Boolean(link && !templateReadiness(template)), readiness_error: link ? templateReadiness(template) : "Link a template after registering it in Announcements" };
      }),
    };
  }
  async function configure(body, userId) {
    const language = validateLanguage(body.language);
    const fieldOrder = validateFieldOrder(body.field_order);
    if (!Number.isSafeInteger(Number(body.template_id)) || Number(body.template_id) <= 0) throw new AppError("Select a registered template", 400);
    const template = await templates.getSmsTemplateById(Number(body.template_id));
    if (!template || template.status !== "registered" || (template.template_content.match(/\{#(?:alp|var)#\}/gi) || []).length !== 3) {
      throw new AppError("Select a registered attendance template with exactly three placeholders", 400);
    }
    await repo.saveConfiguration(language, Number(template.id), fieldOrder, userId);
    return configuration();
  }
  async function preview(sessionId, body) {
    const language = validateLanguage(body.language);
    const ids = [...new Set((Array.isArray(body.student_ids) ? body.student_ids : []).map(Number))];
    if (!ids.length || ids.length > 1000 || ids.some((id) => !Number.isSafeInteger(id) || id <= 0)) throw new AppError("Select between 1 and 1000 absent students", 400);
    const [session] = await attendance.getStudentAttendanceSessionById(Number(sessionId));
    if (!session || session.attendance_type && session.attendance_type !== "student") throw new AppError("Student attendance session not found", 404);
    if (session.approval_status !== "approved") throw new AppError("Approve attendance before queuing SMS", 400);
    // Both supplied messages say 'today'; a past register must not produce a false notice.
    if (attendanceDate(session.date) !== today()) throw new AppError("Absence SMS says today; select today's approved attendance", 400);
    const links = await repo.listConfiguration();
    const config = links.find((item) => item.language === language);
    if (!config) throw new AppError("Configure the selected language's attendance template first", 400);
    const template = await templates.getSmsTemplateById(Number(config.template_id));
    const problem = templateReadiness(template);
    if (problem) throw new AppError(problem, 400);
    const order = validateFieldOrder(jsonValue(config.field_order));
    const source = await repo.listRecipients(Number(sessionId), ids);
    if (ids.some((id) => !source.some((row) => Number(row.student_id) === id && row.status === "absent"))) {
      throw new AppError("Only absent students from this approved register can be selected", 400);
    }
    const recipients = [], skipped = [], seen = new Set();
    for (const row of source) {
      const phone = normalizeSmsPhone(row.phone);
      if (!phone) { skipped.push({ student_id: row.student_id, student_name: row.student_name, reason: "No valid linked parent phone number" }); continue; }
      const key = `${row.student_id}|${phone}`;
      if (seen.has(key)) continue;
      seen.add(key);
      recipients.push({ student_id: Number(row.student_id), student_name: row.student_name, phone, language, template_id: Number(template.id),
        template_snapshot: { template_content: template.template_content, dlt_template_id: template.dlt_template_id,
          provider_template_id: template.provider_template_id, header: template.header, brand_dlt_id: template.brand_dlt_id || null },
        ...renderAttendanceSms(template, order, row) });
    }
    const token = fingerprint({ session: { id: Number(sessionId), date: attendanceDate(session.date) }, recipients, skipped });
    return { language, recipients, skipped, preview_token: token };
  }
  async function queue(sessionId, body, userId) {
    const plan = await preview(sessionId, body);
    if (!body.preview_token || body.preview_token !== plan.preview_token) throw new AppError("Recipients or template changed. Preview again before queuing", 409);
    if (!plan.recipients.length) throw new AppError("No valid parent phone numbers to queue", 400);
    return { ...await repo.enqueue(Number(sessionId), plan.recipients, plan.preview_token, userId), skipped_count: plan.skipped.length };
  }
  async function dispatch() {
    const stats = { attempted: 0, accepted: 0, failed: 0, skipped: 0 };
    await repo.recoverInterrupted();
    for (const row of await repo.due(Number(process.env.ATTENDANCE_SMS_BATCH_SIZE) || 50)) {
      if (!await repo.claim(row.id)) continue;
      stats.attempted++;
      let submitted = false;
      try {
        const [session] = await attendance.getStudentAttendanceSessionById(row.attendance_session_id);
        if (session?.approval_status !== "approved" || attendanceDate(session.date) !== today()) {
          await repo.finish(row.id, "cancelled", { error_message: "Attendance not approved or notice no longer refers to today" });
          stats.skipped++; continue;
        }
        const template = jsonValue(row.template_snapshot);
        const values = jsonValue(row.variables_json);
        const result = await send({ ...template, phone: row.phone, variables_values: values.join("|") });
        submitted = true;
        await repo.finish(row.id, result.skipped ? "skipped" : "accepted", result);
        if (result.skipped) stats.skipped++; else stats.accepted++;
      } catch (error) {
        // Leave a provider-accepted row processing if its DB acknowledgement fails.
        // Recovery will flag it uncertain, never retry it automatically.
        if (submitted) throw error;
        const status = error.uncertain ? "uncertain" : error.retryable && Number(row.attempt_count) + 1 < 3 ? "retrying" : "failed";
        await repo.finish(row.id, status, { error_message: String(error.message).slice(0, 1000) });
        stats.failed++;
      }
    }
    return stats;
  }
  async function retry(sessionId, id) {
    const [session] = await attendance.getStudentAttendanceSessionById(Number(sessionId));
    if (session?.approval_status !== "approved" || attendanceDate(session.date) !== today()) throw new AppError("Only today's approved notices can be retried", 400);
    if (!await repo.retry(Number(id), Number(sessionId))) throw new AppError("Only failed or development-skipped messages can be retried; uncertain submissions require provider verification", 400);
    return { queued: true };
  }
  async function refreshDelivery() {
    if (!process.env.FAST2SMS_STATUS_URL && !process.env.SMS_STATUS_URL) return;
    for (const row of await repo.trackable()) {
      try {
        for (const event of await deliveryReport(row) || []) {
          const phone = normalizeSmsPhone(event.phone || event.mobile || event.number || event.to || event.recipient);
          const reference = event.provider_message_id || event.message_id || event.messageId || event.request_id || event.requestId || event.id;
          if ((phone && phone !== row.phone) || (reference && String(reference) !== String(row.provider_message_id))) continue;
          const status = String(event.status || event.delivery_status || event.deliveryStatus || event.state || "").toLowerCase();
          if (["delivered", "delivery_success", "success", "completed"].includes(status)) await repo.updateDelivery(row.id, "delivered", status);
          if (["undelivered", "delivery_failed", "failed", "rejected", "expired", "blocked"].includes(status)) await repo.updateDelivery(row.id, "undelivered", status);
        }
      } catch { /* Status retrieval failure never causes another SMS submission. */ }
      finally { await repo.noteStatusCheck(row.id); }
    }
  }
  return { configuration, configure, preview, queue, dispatch, retry, refreshDelivery, history: (id) => repo.history(Number(id)) };
}
export const attendanceSms = createAttendanceSmsService();
