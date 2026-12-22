import { notFound } from "next/navigation";
import { database } from "../../lib/store";
import { preview, personalProfile } from "../../lib/alerts";
import { emailReady, emailStatus } from "../../lib/email";
import { personalMode, personalOwner } from "../../lib/mode";
import { Header } from "../header";
import { AlertCenter } from "./center";
import "./profile.css";
import { scheduleHostedSync } from "../../lib/hosted-sync";

export const metadata = { title: "My CV and morning email · FirstPing" };
export const dynamic = "force-dynamic";

export default async function PersonalProfilePage() {
  if (!personalMode()) notFound();
  scheduleHostedSync();
  const db = database();
  const owner = personalOwner();
  const current = await personalProfile(db, owner);
  const locations = (await db.prepare("SELECT DISTINCT location FROM jobs WHERE active=1").all())
    .flatMap(row => String(row.location).split(", "));
  return <>
    <Header view="profile" personal/>
    <AlertCenter current={current} locations={[...new Set(locations)].sort()}
      initialResults={current ? await preview(db, current.settings) : null}
      contact={await emailStatus(db, owner)} mailReady={emailReady()}/>
  </>;
}
