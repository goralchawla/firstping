import { database } from "../../lib/store";
import { inbox, preview, subscription, unread } from "../../lib/alerts";
import { emailReady, emailStatus } from "../../lib/email";
import { guest } from "../session";
import { Header } from "../header";
import { AlertCenter } from "./center";
import "./alerts.css";
import { scheduleHostedSync } from "../../lib/hosted-sync";

export const metadata = { title: "Job alerts · FirstPing" };

export default async function AlertsPage() {
  scheduleHostedSync();
  const owner = await guest();
  const db = database();
  const sub = await subscription(db, owner);
  const cities = (await db.prepare("SELECT DISTINCT location FROM jobs WHERE active=1").all())
    .flatMap(row => String(row.location).split(", "));
  const beat = await db.prepare("SELECT heartbeat FROM worker").get();
  const hosted = !!process.env.VERCEL;
  const running = !!beat && Date.now() - Date.parse(String(beat.heartbeat)) < (hosted ? 36 : 3) * 60 * 60_000;
  const count = await unread(db, owner);
  return <>
    <Header view="alerts" count={count}/>
    <AlertCenter current={sub} locations={[...new Set(cities)].sort()}
      initialResults={sub ? await preview(db, sub.settings) : null} batches={await inbox(db, owner)}
      contact={await emailStatus(db, owner)} mailReady={emailReady()} running={running} hosted={hosted} count={count}/>
  </>;
}
