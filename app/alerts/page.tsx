import { database } from "../../lib/store";
import { inbox, preview, subscription, unread } from "../../lib/alerts";
import { emailReady, emailStatus } from "../../lib/email";
import { guest } from "../session";
import { Header } from "../header";
import { AlertCenter } from "./center";
import "./alerts.css";

export const metadata = { title: "Job alerts · FirstPing" };

export default async function AlertsPage() {
  const owner = await guest();
  const db = database();
  const sub = await subscription(db, owner);
  const cities = (await db.prepare("SELECT DISTINCT location FROM jobs WHERE active=1").all())
    .flatMap(row => String(row.location).split(", "));
  const beat = await db.prepare("SELECT heartbeat FROM worker").get();
  const running = !!beat && Date.now() - Date.parse(String(beat.heartbeat)) < 180_000;
  const count = await unread(db, owner);
  return <>
    <Header view="alerts" count={count}/>
    <AlertCenter current={sub} locations={[...new Set(cities)].sort()}
      initialResults={sub ? await preview(db, sub.settings) : null} batches={await inbox(db, owner)}
      contact={await emailStatus(db, owner)} mailReady={emailReady()} running={running} count={count}/>
  </>;
}
