import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { formatRoutineTime, parseRoutineTime } from "../../lib/routineTime";

// Native time inputs choose their display format from the browser/OS locale.
// Keep one explicit AM/PM field while passing canonical clock times to callers.
export default function RoutineTimeInput({ value = "", onChange, onEdit, ...props }) {
  const helpId = useId();
  const [draft, setDraft] = useState({ value, text: formatRoutineTime(value, true) });
  if (draft.value !== value) {
    setDraft({ value, text: formatRoutineTime(value, true) });
  }
  return (
    <>
      <Input {...props} type="text" value={draft.text} placeholder="h:mm AM/PM"
        aria-describedby={[props["aria-describedby"], helpId].filter(Boolean).join(" ")}
        autoComplete="off" spellCheck={false}
        pattern="(0?[1-9]|1[0-2]):[0-5][0-9](:[0-5][0-9])?\s*[aApP][mM]"
        title="Enter a 12-hour time, for example 8:30 AM or 1:20 PM."
        onChange={(event) => {
          const text = event.target.value;
          const parsed = text === "" ? "" : parseRoutineTime(text);
          setDraft({ value: parsed ?? value, text });
          onEdit?.();
          if (parsed !== null) onChange(parsed);
        }}
        onBlur={() => {
          if (parseRoutineTime(draft.text) !== null) setDraft({ value, text: formatRoutineTime(value, true) });
        }} />
      <span id={helpId} className="sr-only">12-hour time with AM or PM; for example, 8:30 AM or 1:20 PM.</span>
    </>
  );
}
