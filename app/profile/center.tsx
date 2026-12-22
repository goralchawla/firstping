"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState, useTransition } from "react";
import { ArrowUpRight, Check, FileText, Mail, Pencil, Upload } from "lucide-react";
import type { Preview, Settings, PersonalProfile, Summary } from "../../lib/alerts";
import { extractProfile } from "../../lib/matching";
import { Logo } from "../controls";
import { manage } from "./actions";

type Props = {
  current: PersonalProfile | null;
  locations: string[];
  initialResults: Preview | null;
  contact: { email: string; verified: boolean; pending: boolean };
  mailReady: boolean;
};

const defaults: Settings = {
  roles: [], skills: [], location: "", type: "", mode: "", experience: null, graduation: null,
  earlyCareer: true, instant: false, daily: true, time: "08:00", zone: "Asia/Kolkata", email: false,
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

function Results({ results }: { results: Preview }) {
  return <section className="panel matches">
    <div className="page-title"><h2>Current matches <span>{results.count}</span></h2></div>
    <p>{results.count ? "These existing roles are shown for review. The morning email includes roles discovered after you save this profile." :
      "No current matches. You can broaden your criteria or keep the profile for new openings."}</p>
    {results.jobs.map(job => <Result key={job.id} job={job}/>)}
    {results.jobs.length < results.count && <small>Showing the first {results.jobs.length} current matches.</small>}
  </section>;
}

export function AlertCenter({ current, locations, initialResults, contact, mailReady }: Props) {
  const router = useRouter();
  const saved = current?.settings ?? defaults;
  const [edit, setEdit] = useState(!current);
  const [draft, setDraft] = useState(saved);
  const [roles, setRoles] = useState(saved.roles.join(", "));
  const [skills, setSkills] = useState(saved.skills.join(", "));
  const [results, setResults] = useState<Preview | null>(initialResults);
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
  const settings: Settings = { ...draft, roles: terms(roles), skills: terms(skills), instant: false, daily: true,
    email: contact.verified };

  function update(patch: Partial<Settings>) {
    setDraft(old => ({ ...old, ...patch }));
    setResults(null); setError(""); setNotice("");
  }
  function restore(next: Settings) {
    setRoles(next.roles.join(", ")); setSkills(next.skills.join(", ")); setFilename(""); setFileError("");
    setResults(null); setDraft(next); setError(""); setNotice(""); setConfirm(false); setAddress(""); setCode("");
  }
  function run(command: Parameters<typeof manage>[0]) {
    setError(""); setNotice("");
    start(async () => {
      try {
        const response = await manage(command);
        if (response.error) { setError(response.error); return; }
        if (response.preview) { setResults(response.preview); return; }
        if (command.action === "save") { setEdit(false); setNotice("Your private profile is saved. The next digest will cover newly discovered matches."); }
        else if (command.action === "remove") { restore(defaults); setEdit(true); setNotice("Your CV profile and email address were removed."); }
        else if (command.action === "verify") { setNotice("Email address verified. Save your profile to enable the morning digest."); }
        else if (command.action === "request") setNotice("Check your email for the six-digit code.");
        else if (command.action === "disconnect") { setAddress(""); setCode(""); setEdit(true); }
        router.refresh();
      } catch { setError("Unable to update your profile. Check your connection and retry."); }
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
      setFilename(file.name); setRoles(profile.roles.slice(0, 6).join(", "));
      setSkills(profile.skills.slice(0, 40).join(", ")); update({ graduation: profile.graduation });
    } catch (e) { setFileError(e instanceof Error ? e.message : "Couldn’t read the file. Enter your details below."); }
    finally { setReading(false); }
  }

  const feedback = <>{error && <p className="form-error" role="alert">{error}</p>}
    {notice && <p role="status" className="notice"><Check size={17}/>{notice}</p>}</>;
  return <main className="wrap alert-page">
    <div className="page-title">
      <h1>My CV and morning email</h1>
      {current && !edit && <button className="button" onClick={() => { restore(saved); setEdit(true); }}>
        <Pencil size={15}/>Edit profile</button>}
      {current && edit && <button className="button" disabled={disabled} onClick={() => { restore(saved); setEdit(false); }}>Cancel</button>}
    </div>
    <p className="intro">A private profile for matching newly discovered internships and early-career roles. No paid plan or shared email list.</p>
    {edit ? <div className="alert-grid">
      <section className="panel profile">
        <h2>Match preferences</h2>
        <div className="cv-row">
          <FileText size={23}/>
          <div><strong>{reading ? "Reading your CV…" : filename || "Start with your CV"}</strong>
            <small>{filename ? "Review the suggestions below." : "Optional · PDF, DOCX or TXT up to 5 MB"}</small></div>
          <label className="button file-button"><Upload size={15}/>{filename ? "Replace CV" : "Choose CV"}
            <input type="file" accept=".pdf,.docx,.txt" aria-label="Choose CV" disabled={disabled} onChange={e => {
              const file = e.target.files?.[0]; e.target.value = ""; if (file) void read(file);
            }}/>
          </label>
        </div>
        {fileError && <p className="form-error" role="alert">{fileError} Your fields are unchanged.</p>}
        <small>Your original CV stays in this browser. Only the fields you review below are stored in your private profile.</small>
        <fieldset disabled={disabled}>
          <label>Target roles<input name="roles" value={roles} placeholder="Software engineer, Data analyst" maxLength={370}
            onChange={e => {setRoles(e.target.value); update({});}}/></label>
          <label>Skills<textarea name="skills" rows={2} maxLength={2500} placeholder="Python, SQL, React"
            value={skills} onChange={e => {setSkills(e.target.value); update({});}}/></label>
          <small>Separate entries with commas. When both are present, a job must match a role and mention a listed skill.</small>
          <div className="field-grid">
            <label>Location<select value={draft.location} onChange={e => update({location:e.target.value})}>
              <option value="">Anywhere in India</option>{locations.map(name => <option key={name} value={name}>{name === "India" ? "No city listed" : name}</option>)}
            </select></label>
            <label>Job type<select value={draft.type} onChange={e => update({type:e.target.value})}>
              <option value="">Any type</option>{["Internship","Full-time","Contract","Part-time"].map(t => <option key={t}>{t}</option>)}
            </select></label>
            <label>Work mode<select value={draft.mode} onChange={e => update({mode:e.target.value})}>
              <option value="">Any mode</option>{["Remote","On-site","Hybrid"].map(m => <option key={m}>{m}</option>)}
            </select></label>
            <label>Experience in years<input type="number" min={0} max={60} placeholder="Optional" value={draft.experience ?? ""}
              onChange={e => update({experience:numeric(e.target.value)})}/></label>
            <label>Graduation year<input type="number" min={1950} max={2100} placeholder="Optional" value={draft.graduation ?? ""}
              onChange={e => update({graduation:numeric(e.target.value)})}/></label>
          </div>
          <label className="check"><input type="checkbox" checked={draft.earlyCareer} onChange={e => update({earlyCareer:e.target.checked})}/>
            <span>Prioritise early-career roles<small>Skip senior titles and stated minimums above two years.</small></span>
          </label>
        </fieldset>
      </section>
      <div className="alert-column">
        <section className="panel delivery">
          <h2>Morning email</h2>
          <p>FirstPing checks employer boards every six hours and sends one email around your chosen morning time when new matching roles are available. On Vercel Hobby, delivery can be up to 15 minutes late.</p>
          <fieldset disabled={disabled}>
            <div className="schedule">
              <label>Delivery time<input type="time" value={draft.time} onChange={e => update({time:e.target.value})}/></label>
              <label>Time zone<select value={draft.zone} onChange={e => update({zone:e.target.value})}>
                {[...new Set(["Asia/Kolkata","UTC",...Intl.supportedValuesOf("timeZone")])].map(zone => <option key={zone}>{zone}</option>)}
              </select></label>
            </div>
            {!mailReady ? <div className="mail-box"><small><Mail size={16}/>Email is waiting for the private instance owner to configure a Resend sender and API key.</small></div>
              : contact.verified ? <div className="mail-box"><small><Mail size={16}/>{contact.email} · verified</small>
                <button className="text-link" onClick={() => run({action:"disconnect"})}>Change email</button></div>
              : contact.pending ? <div className="mail-box">
                <label>Code sent to {contact.email}<input value={code} maxLength={6} inputMode="numeric" autoComplete="one-time-code" onChange={e => setCode(e.target.value)}/></label>
                <button className="button" onClick={() => run({action:"verify",value:code})}>Verify address</button>
                <button className="text-link" onClick={() => run({action:"disconnect"})}>Change address</button>
              </div> : <div className="mail-box">
                <label>Email address<input type="email" placeholder="you@example.com" value={address} onChange={e => setAddress(e.target.value)}/></label>
                <button className="button" onClick={() => run({action:"request",value:address})}>Send verification code</button>
              </div>}
          </fieldset>
          <div className="alert-actions">
            <button className="button" disabled={disabled} onClick={() => run({action:"preview",settings})}>Preview matches</button>
            <button className="button primary" disabled={disabled || !contact.verified || !mailReady}
              onClick={() => run({action:"save",settings})}><Mail size={16}/>{current ? "Save profile" : "Save profile and email"}</button>
          </div>
          {feedback}
          <small>Only this private FirstPing instance can send to this verified address. The public demo has no email setup.</small>
        </section>
        {results && <div aria-live="polite"><Results results={results}/></div>}
      </div>
    </div> : <div className="alert-grid dashboard">
      <section className="panel overview">
        <h2><span className="dot live"/>Profile active</h2>
        <h3>{saved.roles.join(", ") || "Skills-based matches"}</h3>
        <p>{[saved.location || "Anywhere in India",saved.type,saved.mode,saved.earlyCareer && "Early career"].filter(Boolean).join(" · ")}</p>
        {saved.skills.length > 0 && <p>{saved.skills.join(", ")}</p>}
        <div className="rule"/><strong>Daily email</strong>
        <p>{contact.email} · {saved.time} {saved.zone}</p>
        <Link className="text-link" href="/?matches=1">Review current matches</Link>
        <div className="alert-actions">
          {!confirm ? <button disabled={disabled} className="danger" onClick={() => setConfirm(true)}>Delete profile and email</button> : <>
            <p>Remove your saved matching fields, recipient and pending messages?</p>
            <button disabled={disabled} className="button danger" onClick={() => run({action:"remove"})}>Confirm deletion</button>
            <button disabled={disabled} onClick={() => setConfirm(false)}>Cancel</button>
          </>}
        </div>
        {feedback}
      </section>
      <section className="panel matches">
        <h2>How it works</h2>
        <p>The original CV file is parsed in your browser and never uploaded. Reviewed roles, skills and filters are stored in the private database. New openings are checked against those fields and emailed once each morning.</p>
        <Link className="text-link" href="/">Browse all jobs <ArrowUpRight size={15}/></Link>
      </section>
    </div>}
  </main>;
}
