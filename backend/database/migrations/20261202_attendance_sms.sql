-- Attendance links existing announcement templates; this migration creates no templates.
CREATE TABLE IF NOT EXISTS attendance_sms_config (
  language VARCHAR(12) PRIMARY KEY,
  template_id BIGINT NOT NULL,
  field_order JSON NOT NULL,
  updated_by BIGINT NOT NULL,
  updated_at DATETIME NOT NULL
);

CREATE TABLE IF NOT EXISTS attendance_sms_queue (
  id BIGINT PRIMARY KEY AUTO_INCREMENT,
  attendance_session_id BIGINT NOT NULL,
  student_id BIGINT NOT NULL,
  phone VARCHAR(16) NOT NULL,
  language VARCHAR(12) NOT NULL,
  template_id BIGINT NOT NULL,
  template_snapshot JSON NOT NULL,
  message_body TEXT NOT NULL,
  variables_json JSON NOT NULL,
  preview_fingerprint CHAR(64) NOT NULL,
  status VARCHAR(20) NOT NULL DEFAULT 'queued',
  attempt_count INT NOT NULL DEFAULT 0,
  provider_message_id VARCHAR(255) NULL,
  provider_status VARCHAR(255) NULL,
  error_message VARCHAR(1000) NULL,
  queued_by BIGINT NOT NULL,
  queued_at DATETIME NOT NULL,
  next_attempt_at DATETIME NULL,
  started_at DATETIME NULL,
  accepted_at DATETIME NULL,
  delivered_at DATETIME NULL,
  last_status_check_at DATETIME NULL,
  UNIQUE KEY uq_attendance_sms_notice (attendance_session_id, student_id, phone),
  KEY idx_attendance_sms_due (status, next_attempt_at, id),
  KEY idx_attendance_sms_provider (provider_message_id)
);
