import { useEffect, useId, useState } from "react";
import { Button } from "@/components/ui/button";
import { Label } from "@/components/ui/label";
import { Alert, AlertDescription } from "@/components/ui/alert";
import { getAttendanceSmsConfig, saveAttendanceSmsConfig, previewAttendanceSms, queueAttendanceSms,
  getAttendanceSmsHistory, retryAttendanceSms } from "../../api/attendance.api";

const selectClass = "h-10 w-full rounded-md border border-input bg-background px-3 text-sm text-foreground shadow-xs outline-none transition-colors focus-visible:border-ring focus-visible:ring-ring/50 focus-visible:ring-[3px] dark:bg-input/30 [color-scheme:light] dark:[color-scheme:dark] [&_option]:bg-background [&_option]:text-foreground";
const labels = { student_name: "Student name", class_name: "Class", section_name: "Section" };
export default function AttendanceSmsPanel({ sessionId, studentIds, canConfigure }) {
  const id = useId();
  const [config, setConfig] = useState(null);
  const [draft, setDraft] = useState([]);
  const [language, setLanguage] = useState("english");
  const [preview, setPreview] = useState(null);
  const [history, setHistory] = useState([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const selection = JSON.stringify([sessionId, language, [...studentIds].sort((a, b) => a - b)]);
  const currentPreview = preview?.selection === selection ? preview.data : null;
  const selected = config?.languages.find((item) => item.language === language);

  useEffect(() => {
    let active = true;
    getAttendanceSmsConfig().then((result) => { if (active) { setConfig(result.data); setDraft(result.data.languages); } })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, []);
  useEffect(() => {
    let active = true;
    if (!sessionId) return;
    getAttendanceSmsHistory(sessionId).then((result) => { if (active) setHistory(result.data); })
      .catch((err) => { if (active) setError(err.message); });
    return () => { active = false; };
  }, [sessionId]);

  async function run(work) {
    setBusy(true); setError(""); setNotice("");
    try { await work(); } catch (err) { setError(err.message || "SMS operation failed"); } finally { setBusy(false); }
  }
  const refreshHistory = async () => setHistory((await getAttendanceSmsHistory(sessionId)).data);
  const payload = () => ({ language, student_ids: studentIds });
  return (
    <section aria-labelledby={`${id}-heading`} className="space-y-3 rounded-xl border border-border bg-card p-4">
      <h3 id={`${id}-heading`} className="font-semibold">Absence SMS</h3>
      <p className="text-sm text-muted-foreground">Phone SMS is queued separately from app messages. Select absent students below. These notices say “today”, so only today’s approved attendance can be sent.</p>
      {error ? <Alert variant="destructive" role="alert"><AlertDescription>{error}</AlertDescription></Alert> : null}
      {notice ? <p role="status" className="text-sm">{notice}</p> : null}
      {canConfigure ? <details className="rounded-md border border-border p-3">
        <summary className="cursor-pointer text-sm font-medium">Attendance SMS Configuration</summary>
        <p className="my-2 text-xs text-muted-foreground">Register templates in Announcements → SMS Templates first. Link each language here and map variables in their exact registered order. No templates are created automatically.</p>
        {!config ? <p className="text-sm">Loading configuration…</p> : <div className="grid gap-3 md:grid-cols-2">{draft.map((item, index) => (
          <form key={item.language} aria-label={`${item.language} SMS configuration`} className="space-y-2" onSubmit={(event) => {
            event.preventDefault(); run(async () => {
              const result = await saveAttendanceSmsConfig(item); setConfig(result.data);
              setDraft((rows) => rows.map((row) => row.language === item.language ? result.data.languages.find((saved) => saved.language === item.language) : row)); setPreview(null);
              setNotice(`${item.language === "english" ? "English" : "Assamese"} template link saved.`);
            });
          }}>
            <Label htmlFor={`${id}-${item.language}`}>{item.language === "english" ? "English" : "Assamese"} template</Label>
            <select id={`${id}-${item.language}`} name="template_id" required disabled={busy} className={selectClass} value={item.template_id || ""} onChange={(event) => setDraft((rows) => rows.map((row, i) => i === index ? { ...row, template_id: event.target.value } : row))}>
              <option value="">Select registered template</option>{config.templates.map((template) => <option key={template.id} value={template.id}>{template.template_name}</option>)}
            </select>
            {item.field_order.map((field, position) => <div key={position}>
              <Label htmlFor={`${id}-${item.language}-${position}`}>Variable {position + 1}</Label>
              <select id={`${id}-${item.language}-${position}`} name={`variable-${position}`} disabled={busy} className={selectClass} value={field} onChange={(event) => setDraft((rows) => rows.map((row, i) => i === index ? { ...row, field_order: row.field_order.map((value, j) => j === position ? event.target.value : value) } : row))}>
                {Object.entries(labels).map(([value, label]) => <option key={value} value={value}>{label}</option>)}
              </select>
            </div>)}
            <p className="whitespace-pre-wrap text-xs text-muted-foreground">{config.templates.find((template) => Number(template.id) === Number(item.template_id))?.template_content}</p>
            <Button type="submit" variant="outline" disabled={busy}>Save {item.language === "english" ? "English" : "Assamese"} Link</Button>
          </form>
        ))}</div>}
      </details> : null}
      <fieldset disabled={busy} className="flex flex-wrap gap-4"><legend className="mb-1 text-sm font-medium">SMS language</legend>
        {["english", "assamese"].map((value) => <label key={value} className="flex items-center gap-2 text-sm"><input type="radio" name={`${id}-language`} value={value} checked={language === value} onChange={() => setLanguage(value)} />{value === "english" ? "English" : "Assamese"}</label>)}
      </fieldset>
      {!selected?.ready ? <p className="text-sm text-muted-foreground">{selected?.readiness_error || "SMS is unavailable until templates are linked."}</p> : null}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="outline" disabled={busy || !sessionId || !studentIds.length || !selected?.ready} onClick={() => run(async () => {
          const result = await previewAttendanceSms(sessionId, payload()); setPreview({ selection, data: result.data });
        })}>Preview SMS</Button>
        <Button type="button" disabled={busy || !currentPreview?.recipients.length} onClick={() => run(async () => {
          const result = await queueAttendanceSms(sessionId, { ...payload(), preview_token: currentPreview.preview_token });
          setNotice(`${result.data.queued_count} SMS queued; ${result.data.duplicate_count} already queued. The worker sends queued notices.`);
          setPreview(null); await refreshHistory();
        })}>{busy ? "Working…" : "Queue SMS"}</Button>
      </div>
      {currentPreview ? <div className="max-h-64 space-y-2 overflow-auto text-sm" aria-live="polite">
        <p>{currentPreview.recipients.length} personalized SMS · {currentPreview.skipped.length} recipients without a valid phone</p>
        {currentPreview.recipients.map((row) => <div key={`${row.student_id}-${row.phone}`} className="rounded-md border border-border p-2"><p className="font-medium">{row.student_name} · ******{row.phone.slice(-4)}</p><p className="whitespace-pre-wrap">{row.message_body}</p></div>)}
        {currentPreview.skipped.map((row, i) => <p key={i}>{row.student_name}: {row.reason}</p>)}
      </div> : null}
      {sessionId ? <div className="space-y-2">
        <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => run(refreshHistory)}>Refresh SMS History</Button>
        <p className="text-xs text-muted-foreground">Accepted means the provider received the request; delivered requires provider confirmation. Uncertain submissions need provider verification before any resend.</p>
        <ul className="max-h-64 space-y-2 overflow-auto text-xs">{history.map((row) => <li key={row.id} className="rounded-md border border-border p-2">
          {row.student_name} · {row.phone} · {row.language} · <strong>{row.status}</strong>{row.error_message ? <p>{row.error_message}</p> : null}
          {["failed", "skipped"].includes(row.status) ? <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => run(async () => { await retryAttendanceSms(sessionId, row.id); await refreshHistory(); })}>Retry SMS</Button> : null}
        </li>)}</ul>
      </div> : null}
    </section>
  );
}
