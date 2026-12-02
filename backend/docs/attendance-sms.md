# Attendance absence SMS

This feature adds phone SMS to Attendance > Notify. Existing in-app messages
remain a separate action. No templates, provider IDs or language links are seeded.

## Deployment

1. Review and apply `database/migrations/20261202_attendance_sms.sql` once, before
   deploying the new Notify panel/worker. It creates only `attendance_sms_config`
   and `attendance_sms_queue`; it does not modify the announcement template registry.
2. Deploy the backend and software build. Release the mobile update when desired.
3. Restart the existing `lms-cron` worker. Its announcement SMS callback now processes
   both queues. Existing `ANNOUNCEMENT_SMS_WORKER_ENABLED` and
   `ANNOUNCEMENT_SMS_WORKER_CRON` settings control that callback. No second process
   or separate schedule is required. `ATTENDANCE_SMS_BATCH_SIZE` defaults to 50
   recipients per run (maximum 100).

No live migration, template registration, SMS send or environment change is part
of the implementation checks. Tests use synthetic data and local temporary tables.

## One-time setup after provider registration

1. Add the English and Assamese templates yourself in Announcements > SMS Templates.
   Preserve their exact registered text, including Unicode and the three
   `{#alp#}` / `{#var#}` placeholders. Set status to registered and provider to
   Fast2SMS. Enter the DLT template ID, sender header and Fast2SMS Message ID in
   `provider_template_id`. These are different identifiers; the DLT ID alone does
   not make attendance SMS ready.
2. In software Attendance > Notify > Attendance SMS Configuration, select each
   language's registry template. Map variables 1, 2 and 3 to Student name, Class
   and Section in the registered order, then save that language's link.
3. Linking requires both `student_attendance.notify` and
   `announcement_templates.manage`. Sending/preview/history/retry requires
   `student_attendance.notify`. Users without these permissions cannot use the APIs.
4. SMS remains unavailable while links or provider fields are missing. Templates
   can be linked before Fast2SMS fields are completed, but cannot be queued then.

## Daily sending

1. Open today's approved attendance and select absent students.
2. Choose English or Assamese and select Preview SMS. Values are resolved on the
   server: student name, class/section from that attendance session, linked
   parent/guardian phone. A parent app account is not required. An explicitly
   inactive linked account is not contacted.
3. Review the personalized messages, masked phone numbers, and missing-phone rows.
4. Select Queue SMS. The backend rechecks the preview, snapshots template/provider
   IDs and values, and queues one notice per student and normalized phone number.
   Queueing does not itself send a provider request. Approving attendance does not
   automatically queue notices.
5. The existing worker sends queued notices. Refresh SMS History for progress.
   Mobile Notify supports the same language, preview, queue and history actions;
   one-time template linking is managed in the software UI.

Both contextual messages say 'today'. Past-day queue attempts are rejected and
unprocessed notices expire/cancel when the school-local date changes. Scheduling
historical absence notices requires a different template/workflow.

Duplicate key: attendance session + student + normalized parent phone. Changing
language/template or clicking twice does not enqueue a second notice for that
student/phone. Siblings on the same parent number still receive separate notices.

## Delivery and retry behavior

- `queued` / `retrying`: waiting for a worker; transient provider rejection retries
  after five minutes, at most three attempts in that retry cycle.
- `processing`: atomically claimed by one worker across multiple processes.
- `accepted`: Fast2SMS accepted the request; this is not confirmed phone delivery.
- `delivered` / `undelivered`: confirmed from the configured provider status API.
  Existing `FAST2SMS_STATUS_URL` or `SMS_STATUS_URL` supports `{request_id}`,
  `{message_id}`, `{requestId}`, `{messageId}` and `{phone}` tokens. Without a
  supported/configured provider status URL, notices remain accepted. Polling is
  bounded and rotates through notices from the last seven days.
- `failed`: rejected/pre-send failure; operator may retry after fixing the cause.
- `skipped`: nonproduction guard prevented an actual send; operator may explicitly
  retry later. Default development behavior sends no SMS. Existing
  `SMS_ALLOW_NON_PRODUCTION=true` overrides that guard; automated tests never use
  real provider traffic.
- `uncertain`: timeout, unknown provider response, or worker crash after a claim.
  Do not automatically resend: the original request might have succeeded. Verify
  the provider outcome before any administrative repair. UI retry is unavailable.
- `cancelled`: register is no longer approved or the notice is from a previous day.

Queue and retry endpoints never resend accepted, delivered, processing or uncertain
notices. UTC is used consistently for queue timestamps; notice validity uses the
school date in Asia/Kolkata. History does not expose API credentials or full phones.

## Validation

The implementation checks used a loopback development database and TEMPORARY
tables on a dedicated connection; no migration was applied to application tables.
The test files and their npm command were removed after use at the user's request.
The results below record the checks performed before that cleanup.

Frontend checks: software lint/build; mobile typecheck. Browser verification uses
mocked API responses; live SMS acceptance, Unicode delivery and report retrieval
remain pending actual template registration and a separately authorized live test.

Implementation verification (2026-12-02): 18 backend checks passed, including
actual local TEMPORARY-table MySQL checks, route permissions and announcement
dispatch compatibility. Software lint/build and mobile typecheck passed. Mocked
Chromium verified no implicit template registration, saving both language links,
retaining the other unfinished mapping, language preview invalidation, Assamese
preview, explicit queue payload and compact layout. No native-device QA yet.

Provider request format was checked against the official
[Fast2SMS DLT SMS API](https://docs.fast2sms.com/reference/dlt-sms-single): the
provider Message ID is submitted as message, with ordered pipe-separated variable
values. Registration and real delivery are not established by mocked tests.
