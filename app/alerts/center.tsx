"use client";

import Link from "next/link";
import { useState, useTransition } from "react";
import { ArrowUpRight, Bell, Check, FileText, Mail, Pause, Pencil, Play, Upload } from "lucide-react";
import type { Batch, Preview, Settings, Subscription, Summary } from "../../lib/alerts";
import { extractProfile } from "../../lib/matching";
import { Logo } from "../controls";
import { BrowserAlerts } from "../notices";
import { manage } from "./actions";

type Props = {
  current: Subscription | null; locations: string[]; initialResults: Preview | null;
  batches: Batch[]; contact: { email: string; verified: boolean; pending: boolean };
  running: boolean; hosted: boolean; mailReady: boolean; count: number;
};

const defaults: Settings = {
  roles: [], skills: [], location: "", type: "", mode: "", experience: null, graduation: null,
  earlyCareer: true, instant: true, daily: false, time: "08:00", zone: "Asia/Kolkata", email: false,
};
const terms = (input: string) => input.split(/[,;\n]/).map(s => s.trim()).filter(Boolean);
const numeric = (value: string) => value === "" ? null : Number(value);

function Result({ job }: { job: Summary }) {
  return <div className="match-row">
    <Logo id={job.source}/>
    <div>
      {job.active ? <Link href={"/?job=" + job.id}>{job.title}<ArrowUpRight size={15}/></Link> :
        <strong>{job.title} · Closed</strong>}
      <p>{[job.company, job.location, job.type].filter(Boolean).join(" · ")}</p>
      <p className="reason">{job.reasons.join(" · ")}</p>
      {!!job.warnings.length && <small>{job.warnings.join(" ")}</small>}
    </div>
  </div>;
}

function Results({ results, saved }: { results: Preview; saved?: boolean }) {
  return <section className="panel matches">
    <div className="page-title">
      <h2>Current matches <span>{results.count}</span></h2>
      {saved && results.count > 0 && <Link className="text-link" href="/?matches=1">Explore all</Link>}
    </div>
    <p>{results.count ? "Existing roles are for review only. Check eligibility with the employer."
      : "No matches right now. Try fewer requirements or keep your alert for future openings."}</p>
    {results.jobs.map(job => <Result key={job.id} job={job}/>)}
    {results.jobs.length < results.count && <small>Showing the first {results.jobs.length} current matches.</small>}
  </section>;
}

const mailStatus: Record<string, string> = {
  sent: "Email accepted", failed: "Email failed", retry: "Retrying email",
  pending: "Email queued", cancelled: "Email cancelled",
};

export function AlertCenter({ current, locations, initialResults, batches, contact, running, hosted, mailReady, count }: Props) {
  const saved = current?.settings ?? defaults;
  const [edit, setEdit] = useState(false);
  const [draft, setDraft] = useState(saved);
  const [roles, setRoles] = useState(saved.roles.join(", "));
  const [skills, setSkills] = useState(saved.skills.join(", "));
  const [results, setResults] = useState<Preview | null>(null);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [filename, setFilename] = useState("");
  const [fileError, setFileError] = useState("");
  const [reading, setReading] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [address, setAddress] = useState("");
  const [code, setCode] = useState("");
  const [busy, start] = useTransition();
  const disabled = busy || reading;
  const settings = { ...draft, roles: terms(roles), skills: terms(skills) };
  const setup = edit || !current;

  function update(patch: Partial<Settings>) {
    setDraft(old => ({ ...old, ...patch }));
    setResults(null);
    setError("");
    setNotice("");
  }
  function restore(s: Settings) {
    setRoles(s.roles.join(", "));
    setSkills(s.skills.join(", "));
    setFilename("");
    setFileError("");
    setResults(null);
    setDraft(s);
    setError("");
    setNotice("");
    setConfirm(false);
    setAddress("");
    setCode("");
  }
  function run(command: Parameters<typeof manage>[0]) {
    setError(""); setNotice("");
    start(async () => {
      try {
        const response = await manage(command);
        if (response.error) { setError(response.error); return; }
        if (response.preview) { setResults(response.preview); return; }
        if (command.action === "subscribe") {
          setEdit(false);
          setNotice("Subscription saved. Only new matches will trigger alerts.");
          window.scrollTo(0, 0);
        } else if (command.action === "remove") {
          localStorage.removeItem("firstping-notifications");
          restore(defaults);
          setNotice("Subscription and alert history deleted.");
        } else if (command.action === "verify") {
          update({email: true});
          setNotice("Address verified. Save your subscription to receive emails.");
        } else if (command.action === "disconnect") {
          update({email: false}); setAddress(""); setCode("");
        } else if (command.action === "request") {
          setNotice("Check your email for the six-digit code.");
        }
      } catch { setError("Unable to update alerts. Check your connection and retry."); }
    });
  }
  async function read(file: File) {
    setReading(true); setError(""); setNotice(""); setResults(null); setFileError("");
    try {
      const { readCV } = await import("../../lib/cv");
      const profile = extractProfile(await readCV(file));
      if (!profile.roles.length && !profile.skills.length && !profile.graduation) {
        throw new Error("No roles or skills recognised. You can enter them below.");
      }
      setFilename(file.name);
      setRoles(profile.roles.slice(0, 6).join(", "));
      setSkills(profile.skills.slice(0, 40).join(", "));
      update({ graduation: profile.graduation });
    } catch (e) {
      setFileError(e instanceof Error ? e.message : "Couldn’t read the file. Enter your details below.");
    } finally { setReading(false); }
  }

  const feedback = <>{error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p role="status" className="notice"><Check size={17}/>{notice}</p>}</>;
  return <main className="wrap alert-page">
    <div className="page-title">
      <h1>Job alerts</h1>
      {current && !edit && <button className="button" onClick={() => { restore(saved); setEdit(true); }}>
        <Pencil size={15}/>Edit alert</button>}
      {current && edit && <button className="button" disabled={disabled} onClick={() => {restore(saved); setEdit(false);}}>Cancel</button>}
    </div>
    {setup ? <>
      <p className="intro">Get updates when employers post roles that match your CV and preferences.</p>
      <div className="alert-grid">
        <section className="panel profile">
          <h2>Match preferences</h2>
          <div className="cv-row">
            <FileText size={23}/>
            <div>
              <strong>{reading ? "Reading your CV…" : filename || "Start with your CV"}</strong>
              <small>{filename ? "Review the suggestions below." : "Optional · PDF, DOCX or TXT up to 5 MB"}</small>
            </div>
            <label className="button file-button"><Upload size={15}/>{filename ? "Replace" : "Choose CV"}
              <input type="file" accept=".pdf,.docx,.txt" aria-label="Choose CV" disabled={disabled} onChange={e => {
                const file = e.target.files?.[0]; e.target.value = "";
                if (file) void read(file);
              }}/>
            </label>
          </div>
          {fileError && <p className="form-error" role="alert">{fileError} Your fields are unchanged.</p>}
          <small>Your CV stays in this browser. Preview checks the fields below without saving them.</small>
          <fieldset disabled={disabled}>
            <label>Target roles
              <input name="roles" value={roles} placeholder="Software engineer, Data analyst" maxLength={370}
                onChange={e => {setRoles(e.target.value); update({});}}/>
            </label>
            <label>Skills
              <textarea name="skills" rows={2} maxLength={2500} placeholder="Python, SQL, React"
                value={skills} onChange={e => {setSkills(e.target.value); update({});}}/>
            </label>
            <small>Separate entries with commas. If you add both, a job must match a role and mention at least one skill.</small>
            <div className="field-grid">
              <label>Location<select value={draft.location} onChange={e => update({location: e.target.value})}>
                <option value="">Anywhere in India</option>
                {locations.map(name => <option key={name} value={name}>{name === "India" ? "No city listed" : name}</option>)}
              </select></label>
              <label>Job type<select value={draft.type} onChange={e => update({type: e.target.value})}>
                <option value="">Any type</option>
                {["Internship","Full-time","Contract","Part-time"].map(t => <option key={t}>{t}</option>)}
              </select></label>
              <label>Work mode<select value={draft.mode} onChange={e => update({mode: e.target.value})}>
                <option value="">Any mode</option>
                {["Remote","On-site","Hybrid"].map(m => <option key={m}>{m}</option>)}
              </select></label>
              <label>Experience in years<input type="number" min={0} max={60} placeholder="Optional" value={draft.experience ?? ""}
                onChange={e => update({experience: numeric(e.target.value)})}/></label>
              <label>Graduation year<input type="number" min={1950} max={2100} placeholder="Optional" value={draft.graduation ?? ""}
                onChange={e => update({graduation: numeric(e.target.value)})}/></label>
            </div>
            <label className="check"><input type="checkbox" checked={draft.earlyCareer}
              onChange={e => update({earlyCareer:e.target.checked})}/>
              <span>Early career only<small>Skip senior titles and stated minimums above two years.</small></span>
            </label>
            <small>Selected locations, job types and work modes must appear in the listing. Unclear qualifications are flagged for review.</small>
          </fieldset>
        </section>
        <div className="alert-column">
          <section className="panel delivery">
            <h2>Delivery</h2>
            <p>{hosted ? "Updates arrive in your FirstPing inbox. Boards refresh about every 10 minutes while you have the app open, and again when you next visit." :
              "Updates arrive in your FirstPing inbox. Employers are checked about every 10 minutes."}</p>
            <fieldset disabled={disabled}>
              <label className="check"><input type="checkbox" checked={draft.instant} onChange={e => update({instant:e.target.checked})}/>
                <span>Instant alerts<small>{hosted ? "As soon as a refresh finds a new match while the app is open." : "As soon as FirstPing finds a new match."}</small></span>
              </label>
              <label className="check"><input type="checkbox" checked={draft.daily} onChange={e => update({daily:e.target.checked})}/>
                <span>Daily digest<small>One summary on days with new matches.</small></span>
              </label>
              {draft.daily && (hosted ? <small>Daily digests are delivered during an open session after your selected local time.</small> :
                <div className="schedule">
                  <label>Local time<input type="time" value={draft.time} onChange={e => update({time:e.target.value})}/></label>
                  <label>Time zone<select value={draft.zone} onChange={e => update({zone:e.target.value})}>
                    {[...new Set(["Asia/Kolkata","UTC",...Intl.supportedValuesOf("timeZone")])].map(zone => <option key={zone}>{zone}</option>)}
                  </select></label>
                </div>)}
              <div className="mail-box">
                {!mailReady ? <><small><Mail size={16}/>Email delivery isn’t configured on this server.</small>
                  {contact.email && <button className="text-link" onClick={() => run({action:"disconnect"})}>Remove email</button>}</> : contact.verified ?
                  <><label className="check"><input type="checkbox" checked={draft.email} onChange={e => update({email:e.target.checked})}/>
                    <span>Also email me<small>{contact.email}</small></span></label>
                    <button className="text-link" onClick={() => run({action:"disconnect"})}>Remove email</button></>
                  : contact.pending ? <>
                    <label>Code sent to {contact.email}<input value={code} maxLength={6} inputMode="numeric" autoComplete="one-time-code"
                      onChange={e => setCode(e.target.value)}/></label>
                    <button className="button" onClick={() => run({action:"verify", value:code})}>Verify code</button>
                    <button className="text-link" onClick={() => run({action:"disconnect"})}>Change email</button>
                  </> : <>
                    <label>Email updates (optional)<input type="email" placeholder="you@example.com" value={address} onChange={e => setAddress(e.target.value)}/></label>
                    <button className="button" onClick={() => run({action:"request",value:address})}>Send verification code</button>
                  </>}
              </div>
            </fieldset>
            <div className="alert-actions">
              <button className="button" disabled={disabled} onClick={() => run({action:"preview",settings})}>Preview matches</button>
              <button className="button primary" disabled={disabled} onClick={() => run({action:"subscribe",settings})}>
                <Bell size={16}/>{current ? current.active ? "Save changes" : "Save & resume" : "Subscribe"}
              </button>
            </div>
            {feedback}
            <small>Free · Linked to this browser. Pause or delete anytime.</small>
          </section>
          {results && <div aria-live="polite"><Results results={results}/></div>}
        </div>
      </div>
    </> : <>
      {feedback}
      <div className="alert-grid dashboard">
        <section className="panel overview">
          <h2><span className={current.active ? "dot live" : "dot"}/>{current.active ? "Alert active" : "Alert paused"}</h2>
          <h3>{saved.roles.join(", ") || "Skills only"}</h3>
          <p>{[saved.location || "India",saved.type,saved.mode,saved.earlyCareer && "Early career"].filter(Boolean).join(" · ")}</p>
          {saved.skills.length > 0 && <p>{saved.skills.join(", ")}</p>}
          <div className="rule"/>
          <strong>Delivery</strong>
          {saved.instant && <p>Instant alerts</p>}
          {saved.daily && <p>Daily at {saved.time} · {saved.zone}</p>}
          <p>{saved.email && contact.verified ? "Inbox and " + contact.email : "FirstPing inbox"}</p>
          {saved.email && (!contact.verified || !mailReady) && <p className="danger">Email unavailable. Check your alert settings.</p>}
          {current.active && <BrowserAlerts/>}
          {current.active && !running && !hosted && <p className="danger">Automatic checks are offline. Start the job worker to resume updates.</p>}
          <div className="alert-actions">
            {!confirm ? <>
              <button disabled={disabled} className="button" onClick={() => run({action:current.active ? "pause" : "resume"})}>
                {current.active ? <><Pause size={15}/>Pause alerts</> : <><Play size={15}/>Resume alerts</>}
              </button>
              <button disabled={disabled} className="danger" onClick={() => setConfirm(true)}>Delete alert</button>
            </> : <>
              <p>Delete this profile, email and alert history?</p>
              <button disabled={disabled} className="button danger" onClick={() => run({action:"remove"})}>Confirm deletion</button>
              <button disabled={disabled} onClick={() => setConfirm(false)}>Cancel</button>
            </>}
          </div>
        </section>
        <div className="alert-column">
          <section className="panel matches">
            <div className="page-title"><h2>Inbox</h2>
              {count > 0 && <button className="text-link" disabled={busy} onClick={() => run({action:"read"})}>Mark all as read</button>}
            </div>
            {!batches.length && <p>No new alerts yet. Only matching jobs found after you subscribe appear here.</p>}
            {batches.map(batch => <div key={batch.id} className="batch">
              <strong>{!batch.seen && <span className="dot live"/>}{batch.kind === "daily" ? "Daily digest" : "New match"}</strong>
              <small>{new Date(batch.issued).toLocaleString("en-GB", {timeZone:saved.zone, dateStyle:"medium",timeStyle:"short"})}
                {batch.status && " · " + mailStatus[batch.status]}</small>
              {batch.jobs.map(job => <Result key={job.id} job={job}/>)}
            </div>)}
          </section>
          {initialResults && <Results results={initialResults} saved/>}
        </div>
      </div>
    </>}
  </main>;
}
