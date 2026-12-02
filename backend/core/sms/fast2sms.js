import AppError from "../errors/AppError.js";

// Shared transport. Callers own queues, permissions, personalized values and audits.
export async function sendDltSms({ header, provider_template_id, brand_dlt_id, variables_values, phone }) {
  if (String(process.env.NODE_ENV).trim().toLowerCase() !== "production" && String(process.env.SMS_ALLOW_NON_PRODUCTION).trim().toLowerCase() !== "true") {
    return { skipped: true, provider_status: "skipped_non_production", provider_message_id: null };
  }
  if (String(process.env.SMS_PROVIDER || "fast2sms").toLowerCase() !== "fast2sms") throw new AppError("SMS_PROVIDER must be fast2sms", 500);
  if (!process.env.SMS_API_KEY) throw new AppError("SMS_API_KEY is not configured", 500);
  const sender = header || process.env.SMS_SENDER_ID;
  if (!sender || !provider_template_id) throw new AppError("SMS sender and Fast2SMS message ID must be configured", 400);
  const body = { route: "dlt", sender_id: sender, message: provider_template_id, variables_values, numbers: phone, flash: 0 };
  if (brand_dlt_id || process.env.SMS_ENTITY_ID) body.entity_id = brand_dlt_id || process.env.SMS_ENTITY_ID;
  let response;
  try {
    response = await fetch("https://www.fast2sms.com/dev/bulkV2", {
      method: "POST", headers: { authorization: process.env.SMS_API_KEY, "Content-Type": "application/json", Accept: "application/json" },
      body: JSON.stringify(body), signal: AbortSignal.timeout(15000),
    });
  } catch {
    const error = new AppError("SMS submission outcome is unknown; check the provider before resending", 502);
    error.uncertain = true;
    throw error;
  }
  const payload = await response.json().catch(() => ({}));
  if (!response.ok || payload?.return !== true) {
    const message = payload?.message || payload?.error || "SMS provider did not confirm acceptance";
    const error = new AppError(Array.isArray(message) ? message.join(", ") : String(message), 502);
    error.retryable = response.status === 429 || (payload?.return === false && response.status >= 500);
    error.uncertain = payload?.return !== false && response.status !== 429;
    throw error;
  }
  return { provider_status: "accepted", provider_message_id: payload.request_id || payload.message_id || null, payload };
}

export async function fetchDltDeliveryReport(recipient) {
  const pattern = process.env.FAST2SMS_STATUS_URL || process.env.SMS_STATUS_URL;
  if (!pattern) return null;
  const url = pattern.replace(/\{(?:messageId|message_id|requestId|request_id)\}/g, encodeURIComponent(recipient.provider_message_id || ""))
    .replace(/\{phone\}/g, encodeURIComponent(recipient.phone || ""));
  const response = await fetch(url, { headers: { authorization: process.env.SMS_API_KEY || "", Accept: "application/json" }, signal: AbortSignal.timeout(15000) });
  const body = await response.json();
  if (!response.ok || body?.return === false) throw new AppError("Could not retrieve SMS delivery status", 502);
  const rows = [body.events, body.reports, body.data, body.result, body.messages, body.delivery_report, body.delivery_reports].find(Array.isArray)
    || (Array.isArray(body) ? body : [body]);
  return rows;
}
