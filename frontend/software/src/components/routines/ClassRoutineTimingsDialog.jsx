import { useEffect, useId, useRef, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription, AlertTitle } from "@/components/ui/alert";
import RoutineTimeInput from "./RoutineTimeInput";
import { formatRoutineTimeText } from "../../lib/routineTime";
import { applyClassRoutineTimings, getTimeSlotTemplate } from "../../api/routines.api";

const DAYS = ["Every day", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday"];
const selectClass = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30 [color-scheme:light] dark:[color-scheme:dark] [&_option]:bg-background [&_option]:text-foreground";

export default function ClassRoutineTimingsDialog({ target, templates, onClose, onApplied }) {
  const formId = useId();
  const errorRef = useRef(null);
  const savingRef = useRef(false);
  const [scope, setScope] = useState(target.routine_id ? "routine" : "template");
  const [templateId, setTemplateId] = useState(String(target.time_slot_template_id || ""));
  const [slots, setSlots] = useState([]);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(Boolean(target.time_slot_template_id));
  const [busy, setBusy] = useState(false);

  useEffect(() => { if (error) errorRef.current?.focus(); }, [error]);
  useEffect(() => {
    let active = true;
    if (!templateId) return;
    getTimeSlotTemplate(templateId).then((response) => {
      if (active) {
        setSlots(response.data?.slots || []);
        if (!response.data?.slots?.length) setError("Add periods in Time Slots before changing routine times.");
      }
    }).catch((err) => {
      if (active) setError(err.message || "Could not load times. Close this window and try again.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [templateId]);

  async function saveTimes(event) {
    event.preventDefault();
    if (savingRef.current) return;
    setError("");
    if (!slots.length) {
      setError("Select time slots with existing periods before saving.");
      return;
    }
    savingRef.current = true;
    setBusy(true);
    try {
      const response = await applyClassRoutineTimings({
        routine_id: target.routine_id,
        source_template_id: target.source_template_id || target.time_slot_template_id,
        time_slot_template_id: Number(templateId), scope,
        slots: slots.map((slot) => ({ weekday: slot.weekday, period_number: slot.period_number, start_time: slot.start_time, end_time: slot.end_time })),
      });
      await onApplied(response.data);
    } catch (err) {
      setError(err.message || "Could not save routine times. Try again.");
    } finally {
      savingRef.current = false;
      setBusy(false);
    }
  }

  const disabled = busy || loading;
  const templateName = templates.find((template) => String(template.id) === templateId)?.name;
  return (
    <Dialog open onOpenChange={(open) => !open && !busy && onClose()}>
      <DialogContent className="flex max-h-[85vh] flex-col overflow-hidden sm:max-w-3xl">
        <DialogHeader>
          <DialogTitle id={`${formId}-title`}>Change Routine Times</DialogTitle>
          <DialogDescription>Select the routines, change the times, and save.</DialogDescription>
        </DialogHeader>
        <form aria-labelledby={`${formId}-title`} onSubmit={saveTimes} aria-busy={busy} className="flex min-h-0 flex-1 flex-col gap-4">
          <div className="min-h-0 space-y-4 overflow-y-auto pr-1">
            {error ? <div ref={errorRef} tabIndex={-1}><Alert variant="destructive" role="alert"><AlertTitle>Could not save times</AlertTitle><AlertDescription className="whitespace-pre-line">{formatRoutineTimeText(error)}</AlertDescription></Alert></div> : null}
            {target.routine_id ? (
              <fieldset disabled={disabled} className="space-y-2">
                <legend className="mb-2 text-sm font-medium">Change times for</legend>
                <div className="flex flex-wrap gap-x-6 gap-y-2">
                  <div className="flex items-center gap-2">
                    <input id={`${formId}-one`} name="scope" type="radio" value="routine" checked={scope === "routine"} onChange={() => { setScope("routine"); setError(""); }} />
                    <Label htmlFor={`${formId}-one`}>This routine only</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input id={`${formId}-all`} name="scope" type="radio" value="template" checked={scope === "template"} disabled={!target.time_slot_template_id} onChange={() => { setScope("template"); setError(""); }} />
                    <Label htmlFor={`${formId}-all`}>All routines using the same time slots</Label>
                  </div>
                </div>
              </fieldset>
            ) : <p className="text-sm">All routines using these time slots</p>}
            {target.time_slot_template_id ? <p className="text-sm font-medium">{templateName}</p> : (
              <div className="space-y-1.5">
                <Label htmlFor={`${formId}-template`}>Time slots (required)</Label>
                <select id={`${formId}-template`} name="time_slot_template_id" required className={selectClass} value={templateId} disabled={disabled} onChange={(event) => {
                  setTemplateId(event.target.value); setSlots([]); setError(""); setLoading(Boolean(event.target.value));
                }}>
                  <option value="">Select time slots</option>
                  {templates.map((template) => <option key={template.id} value={template.id}>{template.name}</option>)}
                </select>
              </div>
            )}
            {loading ? <p role="status" className="text-sm text-muted-foreground">Loading times…</p> : null}
            {slots.length ? (
              <div className="space-y-2">
                <p id={`${formId}-help`} className="text-xs text-muted-foreground">Use the clock button or enter a time with AM or PM, for example 8:30 AM. All times are required.</p>
                <div className="overflow-x-auto rounded-md border border-border">
                  <table className="w-full text-sm">
                    <caption className="sr-only">Routine period times</caption>
                    <thead className="bg-muted/40 text-left"><tr><th scope="col" className="p-2">Day / period</th><th scope="col" className="p-2">Start</th><th scope="col" className="p-2">End</th></tr></thead>
                    <tbody>{slots.map((slot, index) => (
                      <tr key={slot.id} className="border-t border-border">
                        <th scope="row" className="p-2 text-left font-normal">{DAYS[Number(slot.weekday || 0)]} · {slot.label || `Period ${slot.period_number}`}</th>
                        {["start_time", "end_time"].map((field) => <td key={field} className="p-2"><RoutineTimeInput name={`slot-${slot.id}-${field}`} required disabled={disabled} aria-describedby={`${formId}-help`} aria-label={`${DAYS[Number(slot.weekday || 0)]} period ${slot.period_number} ${field === "start_time" ? "start" : "end"}`} value={slot[field]} onEdit={() => setError("")} onChange={(value) => setSlots((current) => current.map((item, i) => i === index ? { ...item, [field]: value } : item))} /></td>)}
                      </tr>
                    ))}</tbody>
                  </table>
                </div>
              </div>
            ) : null}
          </div>
          <div className="flex shrink-0 justify-end gap-2 border-t border-border pt-4">
            <Button type="button" variant="outline" disabled={busy} onClick={onClose}>Cancel</Button>
            <Button type="submit" disabled={disabled}>{busy ? "Saving…" : "Save"}</Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}
