import { dispatchDueSmsJobs } from "../modules/announcements/announcements.service.js";
import { envFlag, startGuardedCronJob } from "./cronRunner.js";
import { attendanceSms } from "../modules/attendance/attendance.sms.service.js";

export function startAnnouncementSmsDispatchJob() {
  const enabled = envFlag("ANNOUNCEMENT_SMS_WORKER_ENABLED", true);
  const cronExpr = process.env.ANNOUNCEMENT_SMS_WORKER_CRON || "*/1 * * * *";

  return startGuardedCronJob({
    name: "Announcement SMS dispatch worker",
    enabled,
    cronExpr,
    runOnStartDelayMs: 10000,
    run: async () => {
      // A failure in either queue must not starve the other queue.
      const [announcement, attendance] = await Promise.allSettled([dispatchDueSmsJobs(), attendanceSms.dispatch()]);
      if (attendance.status === "fulfilled" && attendance.value.attempted) console.log("Attendance SMS dispatch", attendance.value);
      if (attendance.status === "rejected") console.error("Attendance SMS dispatch failed:", attendance.reason.message);
      await attendanceSms.refreshDelivery();
      if (announcement.status === "rejected") throw announcement.reason;
      const result = announcement.value;
      if (result.attempted) {
        console.log(
          `Announcement SMS dispatch processed ${result.attempted} recipient(s): ${result.sent} sent, ${result.failed} failed`
        );
      }
    },
  });
}
