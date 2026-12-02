import { useEffect, useState } from "react";
import { Pressable, Text, View } from "react-native";
import SelectField from "../form/SelectField";
import { useAppTheme } from "../../theme/AppThemeProvider";
import { AttendanceSmsConfig, AttendanceSmsLanguage, AttendanceSmsPreview, AttendanceSmsHistoryRow,
  getAttendanceSmsConfig, getAttendanceSmsHistory, previewAttendanceSms, queueAttendanceSms, retryAttendanceSms } from "../../services/attendanceService";

export default function AttendanceSmsPanel({ sessionId, studentIds }: { sessionId: number; studentIds: number[] }) {
  const { theme } = useAppTheme();
  const [config, setConfig] = useState<AttendanceSmsConfig | null>(null);
  const [language, setLanguage] = useState<AttendanceSmsLanguage>("english");
  const [preview, setPreview] = useState<{ selection: string; data: AttendanceSmsPreview } | null>(null);
  const [history, setHistory] = useState<AttendanceSmsHistoryRow[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const selection = JSON.stringify([sessionId, language, [...studentIds].sort((a, b) => a - b)]);
  const currentPreview = preview?.selection === selection ? preview.data : null;
  const selected = config?.languages.find((item) => item.language === language);
  useEffect(() => {
    let active = true;
    Promise.all([getAttendanceSmsConfig(), getAttendanceSmsHistory(sessionId)]).then(([data, rows]) => {
      if (active) { setConfig(data); setHistory(rows); }
    }).catch((err: unknown) => { if (active) setMessage(err instanceof Error ? err.message : "Could not load SMS configuration"); });
    return () => { active = false; };
  }, [sessionId]);
  async function run(work: () => Promise<void>) {
    setBusy(true); setMessage("");
    try { await work(); } catch (err: unknown) { setMessage(err instanceof Error ? err.message : "SMS operation failed"); } finally { setBusy(false); }
  }
  const payload = () => ({ language, student_ids: studentIds });
  const refresh = async () => setHistory(await getAttendanceSmsHistory(sessionId));
  const textStyle = { color: theme.text, fontSize: 13 };
  function action(label: string, disabled: boolean, onPress: () => void) {
    return <Pressable accessibilityRole="button" accessibilityState={{ disabled }} disabled={disabled} onPress={onPress}
      style={{ minHeight: 44, justifyContent: "center", padding: 10, borderWidth: 1, borderColor: theme.border, borderRadius: 8, opacity: disabled ? 0.5 : 1 }}>
      <Text style={textStyle}>{label}</Text>
    </Pressable>;
  }
  return <View style={{ gap: 8, borderTopWidth: 1, borderColor: theme.border, paddingTop: 12 }}>
    <Text style={{ ...textStyle, fontWeight: "700" }}>Absence SMS</Text>
    <Text style={{ color: theme.subText, fontSize: 12 }}>Select students above. SMS is separate from app messages and is available for today’s approved attendance. Link templates in the software Attendance → Notify configuration.</Text>
    <SelectField label="SMS language" value={language} disabled={busy} options={[{ value: "english", label: "English" }, { value: "assamese", label: "Assamese" }]} onChange={(value) => setLanguage(value as AttendanceSmsLanguage)} />
    {!selected?.ready ? <Text style={textStyle}>{selected?.readiness_error || "SMS templates have not been configured."}</Text> : null}
    {message ? <Text accessibilityLiveRegion="polite" style={textStyle}>{message}</Text> : null}
    {action("Preview SMS", busy || !selected?.ready || !studentIds.length, () => { void run(async () => setPreview({ selection, data: await previewAttendanceSms(sessionId, payload()) })); })}
    {currentPreview ? <View style={{ gap: 8 }}>
      <Text style={textStyle}>{currentPreview.recipients.length} SMS; {currentPreview.skipped.length} recipients without a valid phone</Text>
      {currentPreview.recipients.map((row) => <View key={`${row.student_id}-${row.phone}`} style={{ gap: 4 }}><Text style={textStyle}>{row.student_name} · ******{row.phone.slice(-4)}</Text><Text style={textStyle}>{row.message_body}</Text></View>)}
      {currentPreview.skipped.map((row, index) => <Text key={index} style={textStyle}>{row.student_name}: {row.reason}</Text>)}
    </View> : null}
    {action(busy ? "Working…" : "Queue SMS", busy || !currentPreview?.recipients.length, () => { void run(async () => {
      if (!currentPreview) return;
      const result = await queueAttendanceSms(sessionId, { ...payload(), preview_token: currentPreview.preview_token });
      setPreview(null); setMessage(`${result.queued_count} queued; ${result.duplicate_count} already queued. The worker processes SMS.`); await refresh();
    }); })}
    {action("Refresh SMS History", busy, () => { void run(refresh); })}
    <Text style={{ color: theme.subText, fontSize: 12 }}>Accepted means provider acceptance, not confirmed delivery. Uncertain messages require provider verification before resending.</Text>
    {history.map((row) => <View key={row.id} style={{ gap: 4 }}><Text style={textStyle}>{row.student_name} · {row.phone} · {row.language} · {row.status}</Text>
      {row.error_message ? <Text style={textStyle}>{row.error_message}</Text> : null}
      {["failed", "skipped"].includes(row.status) ? action("Retry SMS", busy, () => { void run(async () => { await retryAttendanceSms(sessionId, row.id); await refresh(); }); }) : null}
    </View>)}
  </View>;
}
