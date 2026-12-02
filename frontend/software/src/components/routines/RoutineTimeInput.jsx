import { useId, useState } from "react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Clock } from "lucide-react";
import { cn } from "@/lib/utils";
import { formatRoutineTime, parseRoutineTime } from "../../lib/routineTime";

// Native time inputs choose their display format from the browser/OS locale.
// Explicit hour/minute/AM-PM choices keep the picker in 12-hour format everywhere.
const selectClass = "h-10 w-full rounded-md border border-input bg-background px-2 text-base text-foreground outline-none focus-visible:border-ring focus-visible:ring-2 focus-visible:ring-ring/50 dark:bg-input/30 [color-scheme:light] dark:[color-scheme:dark] [&_option]:bg-background [&_option]:text-foreground";
const numbers = (count, start = 0) => Array.from({ length: count }, (_, index) => String(index + start).padStart(2, "0"));
const HOURS = numbers(12, 1);
const MINUTES = numbers(60);

function pickerValue(value) {
  const match = (formatRoutineTime(value, true) || "12:00 AM").match(/^(\d{1,2}):(\d{2})(?::(\d{2}))? (AM|PM)$/);
  return { hour: match[1].padStart(2, "0"), minute: match[2], second: match[3] || "00", period: match[4] };
}

export default function RoutineTimeInput({ value = "", onChange, onEdit, className, ...props }) {
  const helpId = useId();
  const [open, setOpen] = useState(false);
  const [picker, setPicker] = useState(() => pickerValue(value));
  const [draft, setDraft] = useState({ value, text: formatRoutineTime(value, true) });
  if (draft.value !== value) {
    setDraft({ value, text: formatRoutineTime(value, true) });
  }

  function chooseTime(field, selected) {
    const next = { ...picker, [field]: selected };
    const seconds = next.second !== "00" ? `:${next.second}` : "";
    const parsed = parseRoutineTime(`${next.hour}:${next.minute}${seconds} ${next.period}`);
    setPicker(next);
    setDraft({ value: parsed, text: formatRoutineTime(parsed, true) });
    onEdit?.();
    onChange(parsed);
  }

  return (
    <>
      <Popover open={open} onOpenChange={(nextOpen) => {
        if (nextOpen) setPicker(pickerValue(parseRoutineTime(draft.text) || value));
        setOpen(nextOpen);
      }}>
        <div className="relative min-w-32">
          <Input {...props} className={cn("pr-10", className)} type="text" value={draft.text} placeholder="h:mm AM/PM"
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
          <PopoverTrigger asChild>
            <Button type="button" variant="ghost" size="icon" className="absolute inset-y-0 right-0 h-9 w-9" disabled={props.disabled || props.readOnly} aria-label={`Choose ${props["aria-label"] || "time"}`}>
              <Clock className="size-4" aria-hidden="true" />
            </Button>
          </PopoverTrigger>
        </div>
        <PopoverContent align="end" collisionPadding={8} aria-label={`Choose ${props["aria-label"] || "time"}`} className="w-72 max-w-[calc(100vw-2rem)] space-y-3">
          <p className="text-sm font-medium">Choose time</p>
          <div className={`grid gap-2 ${picker.second !== "00" ? "grid-cols-4" : "grid-cols-3"}`}>
            {[
              { field: "hour", label: "Hour", options: HOURS },
              { field: "minute", label: "Minute", options: MINUTES },
              ...(picker.second !== "00" ? [{ field: "second", label: "Second", options: MINUTES }] : []),
              { field: "period", label: "AM/PM", options: ["AM", "PM"] },
            ].map(({ field, label, options }) => (
              <div key={field} className="space-y-1">
                <Label htmlFor={`${helpId}-${field}`} className="text-xs">{label}</Label>
                <select id={`${helpId}-${field}`} name={`${props.name || helpId}-${field}`} className={selectClass} value={picker[field]} disabled={props.disabled || props.readOnly} onChange={(event) => chooseTime(field, event.target.value)}>
                  {options.map((option) => <option key={option} value={option}>{option}</option>)}
                </select>
              </div>
            ))}
          </div>
          <div className="flex justify-end"><Button type="button" size="sm" variant="outline" onClick={() => {
            if (!props.disabled && !props.readOnly) chooseTime("hour", picker.hour);
            setOpen(false);
          }}>Done</Button></div>
        </PopoverContent>
      </Popover>
      <span id={helpId} className="sr-only">Type a 12-hour time with AM or PM, or use the Choose time button.</span>
    </>
  );
}
