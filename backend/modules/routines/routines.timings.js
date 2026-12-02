import { createHash } from "node:crypto";
import AppError from "../../core/errors/AppError.js";

const DAYS = ["", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];

function positiveId(value, name) {
  const id = Number(value);
  if (!Number.isSafeInteger(id) || id <= 0) throw new AppError(`${name} is required`, 400);
  return id;
}

function clock(value) {
  const match = String(value || "").match(/^([01]\d|2[0-3]):([0-5]\d)(?::([0-5]\d))?$/);
  if (!match) throw new AppError("Timings must use valid HH:mm or HH:mm:ss values", 400);
  return `${match[1]}:${match[2]}:${match[3] || "00"}`;
}

function routineLabel(routine) {
  return [routine.class_name, routine.section_name, routine.medium, routine.session_name].filter(Boolean).join(" / ");
}

function slotFor(slots, entry) {
  const matches = slots.filter((slot) => Number(slot.period_number) === Number(entry.period_number));
  return matches.find((slot) => Number(slot.weekday) === Number(entry.weekday)) || matches.find((slot) => !slot.weekday);
}

function buildTimingGroup(snapshot, body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) throw new AppError("Invalid timing update", 400);
  const templateId = positiveId(body.time_slot_template_id, "Time-slot template");
  const template = snapshot.templates.find((item) => Number(item.id) === templateId);
  if (!template) throw new AppError("Time-slot template not found", 404);
  const scope = body.scope || "routine";
  if (!["routine", "template"].includes(scope)) throw new AppError("Choose this routine or all routines using the template", 400);
  const source = body.routine_id ? snapshot.routines.find((item) => Number(item.id) === positiveId(body.routine_id, "Routine")) : null;
  if (body.routine_id && !source) throw new AppError("Only draft or published routines can change timings", 404);
  const sourceTemplateId = scope === "template"
    ? positiveId(source?.time_slot_template_id || body.source_template_id, "Source template")
    : null;
  if (scope === "routine" && !source) throw new AppError("Select a routine", 400);
  const targets = scope === "routine" ? [source] : snapshot.routines.filter((item) => Number(item.time_slot_template_id) === sourceTemplateId);
  if (!targets.length) throw new AppError("No draft or published routines use this template", 400);

  const storedSlots = snapshot.slots.filter((slot) => Number(slot.template_id) === templateId);
  const inputSlots = body.slots === undefined ? storedSlots : body.slots;
  if (!Array.isArray(inputSlots) || !inputSlots.length) throw new AppError("At least one time slot is required", 400);
  const slots = inputSlots.map((slot, index) => {
    const weekday = slot.weekday === "" || slot.weekday == null ? null : Number(slot.weekday);
    if (weekday !== null && (!Number.isInteger(weekday) || weekday < 1 || weekday > 7)) throw new AppError("Invalid slot weekday", 400);
    const period = positiveId(slot.period_number, "Period number");
    const start = clock(slot.start_time);
    const end = clock(slot.end_time);
    if (start >= end) throw new AppError(`Period ${period}: start must be before end`, 400);
    const stored = storedSlots.find((item) => Number(item.period_number) === period && Number(item.weekday || 0) === Number(weekday || 0));
    if (!stored) throw new AppError("Adding or removing periods requires editing the time-slot template first", 400);
    return { ...stored, weekday, start_time: start, end_time: end, sort_order: stored.sort_order ?? index };
  });
  if (slots.length !== storedSlots.length || new Set(slots.map((slot) => `${slot.weekday || 0}|${slot.period_number}`)).size !== slots.length) {
    throw new AppError("Keep each template period exactly once; resolve added or removed periods in Time Slots first", 400);
  }
  const errors = [];
  const targetIds = new Set(targets.map((item) => Number(item.id)));
  const routinesById = new Map(snapshot.routines.map((item) => [Number(item.id), item]));
  const changes = [];
  snapshot.entries.forEach((entry) => {
    if (!targetIds.has(Number(entry.routine_version_id))) return;
    const routine = routinesById.get(Number(entry.routine_version_id));
    const slot = slotFor(slots, entry);
    if (!slot) {
      errors.push(`${routineLabel(routine)}, ${DAYS[entry.weekday]} period ${entry.period_number}: no matching template slot. Resolve the period mapping in Time Slots first.`);
      return;
    }
    changes.push({
      entry_id: Number(entry.id), routine_id: Number(routine.id), routine_label: routineLabel(routine),
      weekday: Number(entry.weekday), weekday_label: DAYS[entry.weekday], period_number: Number(entry.period_number),
      title: entry.title || entry.subject_name || entry.entry_type,
      old_start_time: entry.start_time, old_end_time: entry.end_time,
      start_time: slot.start_time, end_time: slot.end_time, time_slot_id: Number(slot.id),
      changed: entry.start_time !== slot.start_time || entry.end_time !== slot.end_time,
    });
  });

  const customTimings = slots.some((slot) => {
    const stored = storedSlots.find((item) => Number(item.id) === Number(slot.id));
    return stored.start_time !== slot.start_time || stored.end_time !== slot.end_time;
  });
  return {
    scope, source_template_id: sourceTemplateId, time_slot_template_id: templateId,
    template_name: template.name, custom_timings: customTimings, slots,
    routines: targets.map((item) => ({ id: Number(item.id), label: routineLabel(item), status: item.status, old_template_id: item.time_slot_template_id })),
    changes, changed_count: changes.filter((item) => item.changed).length,
    errors: [...new Set(errors)],
    has_changes: changes.some((item) => item.changed) || customTimings || targets.some((item) => Number(item.time_slot_template_id) !== templateId),
  };
}

export function buildClassRoutineTimingPlan(snapshot, body) {
  const updates = body.updates === undefined ? [body] : body.updates;
  if (!Array.isArray(updates) || !updates.length || updates.length > 20) {
    throw new AppError("Choose between one and twenty timing updates", 400);
  }
  const groups = updates.map((update) => buildTimingGroup(snapshot, update));
  const targetIds = new Set();
  for (const group of groups) {
    for (const routine of group.routines) {
      if (targetIds.has(routine.id)) throw new AppError("A routine is selected by more than one timing update. Choose non-overlapping groups.", 400);
      targetIds.add(routine.id);
    }
  }
  const changes = groups.flatMap((group) => group.changes);
  const errors = [...new Set(groups.flatMap((group) => group.errors))];
  const conflicts = []; // Timing saves intentionally do not validate the teaching schedule.
  const result = {
    ...groups[0], groups,
    routines: groups.flatMap((group) => group.routines), changes,
    changed_count: changes.filter((item) => item.changed).length,
    custom_timings: groups.some((group) => group.custom_timings), errors, conflicts,
  };
  return {
    ...result, can_apply: !errors.length,
    preview_token: createHash("sha256").update(JSON.stringify({ snapshot, result })).digest("hex"),
  };
}
