// Routine times are school wall-clock values, independent of browser time zone.
export function formatRoutineTime(value, includeSeconds = false) {
  const match = String(value || "").match(/^([01]?\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) return "";
  const hour = Number(match[1]);
  const seconds = includeSeconds && match[3] && match[3] !== "00" ? `:${match[3]}` : "";
  return `${hour % 12 || 12}:${match[2]}${seconds} ${hour >= 12 ? "PM" : "AM"}`;
}

export function parseRoutineTime(value) {
  const match = String(value).trim().match(/^(0?[1-9]|1[0-2]):([0-5]\d)(?::([0-5]\d))?\s*([ap]m)$/i);
  if (!match) return null;
  const hour = Number(match[1]) % 12 + (match[4].toUpperCase() === "PM" ? 12 : 0);
  return `${String(hour).padStart(2, "0")}:${match[2]}${match[3] ? `:${match[3]}` : ""}`;
}

export function formatRoutineTimeText(value) {
  return String(value || "").replace(/\b(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d)?\b(?!\s*[AP]M)/gi, (time) => formatRoutineTime(time));
}
