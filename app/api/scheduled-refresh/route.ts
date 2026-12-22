import { handleSchedule } from "@vercel/schedules";
import { personalMode } from "../../../lib/mode";
import { refreshAndDeliver } from "../../../lib/hosted-sync";

export const runtime = "nodejs";
export const maxDuration = 300;

export const POST = handleSchedule(async metadata => {
  if (!personalMode()) return;
  console.info("FirstPing scheduled refresh", metadata.name, metadata.executionId);
  await refreshAndDeliver();
});
