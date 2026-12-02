import { createHash } from "node:crypto";
import AppError from "../../core/errors/AppError.js";

export const SMS_LANGUAGES = ["english", "assamese"];
export const SMS_FIELDS = ["student_name", "class_name", "section_name"];
const PLACEHOLDER = /\{#(?:alp|var)#\}/gi;
export function jsonValue(value) { return typeof value === "string" ? JSON.parse(value) : value; }
export function fingerprint(value) { return createHash("sha256").update(JSON.stringify(value)).digest("hex"); }
export function validateLanguage(value) {
  if (!SMS_LANGUAGES.includes(value)) throw new AppError("Choose English or Assamese", 400);
  return value;
}
export function validateFieldOrder(value) {
  if (!Array.isArray(value) || value.length !== 3 || new Set(value).size !== 3 || value.some((field) => !SMS_FIELDS.includes(field))) {
    throw new AppError("Map each placeholder once to student name, class and section", 400);
  }
  return value;
}
export function templateReadiness(template) {
  if (!template || template.status !== "registered") return "Select a registered template from Announcements";
  if ((String(template.template_content).match(PLACEHOLDER) || []).length !== 3) return "The attendance template must contain exactly three placeholders";
  if (template.provider !== "fast2sms") return "Select a Fast2SMS template";
  if (!template.dlt_template_id || !template.header || !template.provider_template_id) return "Complete the DLT ID, sender header and Fast2SMS message ID in Announcements";
  return null;
}
export function normalizeSmsPhone(value) {
  let phone = String(value || "").replace(/[\s()+-]/g, "");
  if (/^0091\d{10}$/.test(phone)) phone = phone.slice(4);
  if (/^91\d{10}$/.test(phone)) phone = phone.slice(2);
  return /^[6-9]\d{9}$/.test(phone) ? phone : null;
}
export function renderAttendanceSms(template, fieldOrder, student) {
  const values = validateFieldOrder(fieldOrder).map((field) => String(student[field] || "").trim());
  if (values.some((value) => !value || value.includes("|") || /[\r\n]/.test(value))) throw new AppError("Student name, class and section must be present and cannot contain SMS separators", 400);
  let index = 0;
  return { values, message_body: String(template.template_content).replace(PLACEHOLDER, () => values[index++]) };
}
export function schoolDate() {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Kolkata", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}
export function attendanceDate(value) {
  // mysql2 materializes a SQL DATE at local midnight. Preserve its calendar
  // fields rather than interpreting that placeholder midnight as an instant.
  if (value instanceof Date) return `${value.getFullYear()}-${String(value.getMonth() + 1).padStart(2, "0")}-${String(value.getDate()).padStart(2, "0")}`;
  return String(value).slice(0, 10);
}
