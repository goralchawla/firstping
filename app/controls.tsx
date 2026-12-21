"use client";

import { useEffect, useRef, useState, useTransition, type ReactNode } from "react";
import { useRouter } from "next/navigation";
import {
  ArrowDownUp, Bookmark, Check, ChevronDown, CircleCheck, Clock3,
  Copy, MapPin, Plus, Search, UserRound, X,
} from "lucide-react";
import type { Change, Company, Stage, View } from "../lib/catalog";
import { update } from "./actions";

export function Logo({ id }: { id: string }) {
  return <span className="logo" aria-hidden="true">
    {id === "greenland" ? "GI" : <img src={`/companies/${id}.png`} alt="" />}
  </span>;
}

type Options = Record<string, string>;

function Select({ name, value, label, options, icon, onChange }: {
  name: string; value: string; label: string; options: Options; icon?: ReactNode;
  onChange: (value: string) => void;
}) {
  return <label className={`select control ${value && name !== "sort" ? "filtered" : ""}`}>
    {icon}<span>{Object.hasOwn(options, value) ? options[value] : label}</span><ChevronDown size={15} />
    <select name={name} aria-label={label} value={value} onChange={e => onChange(e.target.value)}>
      <option value="">{options[""]}</option>
      {Object.entries(options).map(([key, text]) => key && <option key={key} value={key}>{text}</option>)}
    </select>
  </label>;
}

export function Filters({ query, view, companies, locations, stages }: {
  query: string; view: View; companies: string[]; locations: string[]; stages: readonly string[];
}) {
  const router = useRouter();
  const params = new URLSearchParams(query);
  const search = useRef<HTMLInputElement>(null);
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const [text, setText] = useState(params.get("q") ?? "");
  const [pending, start] = useTransition();
  const term = params.get("q") ?? "";
  useEffect(() => { setText(term); }, [term]);
  useEffect(() => {
    // Read the local snapshot again while browsing. Only the worker polls employers.
    const refresh = setInterval(() => {
      if (document.visibilityState === "visible") router.refresh();
    }, 60_000);
    return () => clearInterval(refresh);
  }, [router]);
  useEffect(() => {
    function focus(event: KeyboardEvent) {
      if (event.key === "/" && document.activeElement !== search.current && !document.querySelector("dialog[open]")) {
        event.preventDefault();
        search.current?.focus();
      }
    }
    window.addEventListener("keydown", focus);
    return () => { clearTimeout(timer.current); window.removeEventListener("keydown", focus); };
  }, []);

  function apply(q: string, key?: string, value?: string) {
    clearTimeout(timer.current);
    params.delete("page");
    params.delete("job");
    if (key) value ? params.set(key, value) : params.delete(key);
    if (q.trim()) params.set("q", q.trim());
    else params.delete("q");
    start(() => router.replace("/?" + params, { scroll: false }));
  }

  function filter(name: string, label: string, choices: readonly string[] | Options, icon?: ReactNode) {
    const options = Array.isArray(choices)
      ? Object.fromEntries(choices.map(item => [item, item])) : choices;
    return <Select name={name} label={label} icon={icon}
      options={{ "": label, ...options }} value={params.get(name) ?? ""}
      onChange={value => apply(text, name, value)} />;
  }

  const active = ["q", "location", "type", "mode", "company", "days", "stage"].some(k => params.has(k));
  return <form className="filters" role="search" aria-busy={pending} onSubmit={e => { e.preventDefault(); apply(text); }}>
    <label className="search control">
      <Search size={19} />
      <input ref={search} type="search" maxLength={120} placeholder="Search by role, company or skill"
        aria-label="Search by role, company or skill" value={text} onChange={e => {
          const q = e.target.value;
          setText(q);
          clearTimeout(timer.current);
          timer.current = setTimeout(() => apply(q), 300);
        }} />
      {!text && <kbd>/</kbd>}
    </label>
    <div className="filter-row">
      {view === "applications" && filter("stage", "All stages", stages)}
      {filter("location", "Location", locations, <MapPin size={17} />)}
      {filter("type", "Job type", { Internship: "Internship", "Full-time": "Full-time", "Part-time": "Part-time", Contract: "Contract", unknown: "Type unlisted" })}
      {filter("mode", "Work mode", { Remote: "Remote", Hybrid: "Hybrid", "On-site": "On-site", unknown: "Mode unlisted" })}
      {filter("company", "Company", companies)}
      {view !== "applications" && filter("days", "Date posted", {1: "Past 24 hours", 7: "Past week", 30: "Past month"})}
      {active && <button type="button" className="reset" onClick={() => {
        clearTimeout(timer.current);
        setText("");
        router.replace(view === "explore" ? "/" : "/?view=" + view);
      }}>Reset</button>}
    </div>
  </form>;
}

export function Sort({ query, label }: { query: string; label: string }) {
  const router = useRouter();
  const params = new URLSearchParams(query);
  return <Select name="sort" label="Sort jobs" value={params.get("sort") ?? ""}
    icon={<ArrowDownUp size={15} />} options={{ "": label, posted: "Newest posted", found: "Newest discovered" }}
    onChange={val => {
      params.delete("page");
      params.delete("job");
      if (val) params.set("sort", val);
      else params.delete("sort");
      router.replace("/?" + params, { scroll: false });
    }} />;
}

function useChange() {
  const [pending, start] = useTransition();
  const [failed, setFailed] = useState(false);
  const change = (input: Change, after?: () => void) => start(async () => {
    setFailed(false);
    try {
      await update(input);
      after?.();
    } catch {
      setFailed(true);
    }
  });
  return { pending, change, error: failed && <button className="toast" role="alert"
    onClick={() => setFailed(false)}>Couldn’t save changes. Check your connection and try again. <X size={16} /></button> };
}

export function Save({ id, title, saved, compact = false }: {
  id: number; title: string; saved: boolean; compact?: boolean;
}) {
  const { pending, change, error } = useChange();
  return <>
    <button className={`${compact ? "icon save" : "button"} ${saved ? "selected" : ""}`}
      disabled={pending} aria-label={`${saved ? "Unsave" : "Save"} ${title}`} aria-pressed={saved}
      title={saved ? "Remove from saved" : "Save job"}
      onClick={() => change({action: "save", id, enabled: !saved})}>
      <Bookmark size={compact ? 19 : 17} fill={saved ? "currentColor" : "none"} />
      {!compact && (saved ? "Saved" : "Save")}
    </button>{error}
  </>;
}

function Follow({ company }: { company: Company }) {
  const { pending, change, error } = useChange();
  const following = !!company.following;
  return <>
    <button className={`follow ${following ? "selected" : ""}`} aria-pressed={following}
      aria-label={`${following ? "Unfollow" : "Follow"} ${company.company}`} disabled={pending}
      onClick={() => change({action: "follow", id: company.id, enabled: !following})}>
      {following ? <Check size={15} /> : <Plus size={15} />}{following ? "Following" : "Follow"}
    </button>{error}
  </>;
}

export function Employer({ company }: { company: Company }) {
  return <div className="employer">
    <Logo id={company.id}/><strong>{company.company}</strong><Follow company={company}/>
  </div>;
}

export function Track({ id, stage, stages }: { id: number; stage: Stage | null; stages: readonly Stage[] }) {
  const { pending, change, error } = useChange();
  return <>
    {stage ? <label className="select tracking">
      <CircleCheck size={17} />{stage}<ChevronDown size={15} />
      <select aria-label="Application status" value={stage} disabled={pending} onChange={e => {
        const next = stages.find(s => s === e.target.value) ?? null;
        change({action: "track", id, stage: next});
      }}>
        {stages.map(s => <option key={s}>{s}</option>)}
        <option value="">Remove from tracker</option>
      </select>
    </label> : <button className="track" disabled={pending}
      onClick={() => change({action: "track", id, stage: "Applied"})}>
      <CircleCheck size={17} />Mark as applied
    </button>}{error}
  </>;
}

export function CopyLink({ url }: { url: string }) {
  const [status, setStatus] = useState("");
  return <button className="icon copy" aria-label="Copy employer link" title="Copy employer link"
    onClick={async () => {
      try { await navigator.clipboard.writeText(url); setStatus("Link copied"); }
      catch { setStatus("Copy unavailable"); }
      setTimeout(() => setStatus(""), 2000);
    }}>
    {status === "Link copied" ? <Check size={18}/> : <Copy size={18}/>}
    {status && <span role="status" className="hint">{status}</span>}
  </button>;
}

function Modal({ title, trigger, children, className, onClose }: {
  title: string; trigger: ReactNode; children: ReactNode; className: string; onClose?: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  return <>
    <button className={className} aria-haspopup="dialog" onClick={() => dialog.current?.showModal()}>{trigger}</button>
    <dialog ref={dialog} aria-label={title} onClose={onClose} onClick={e => {
      if (e.target === dialog.current) dialog.current.close();
    }}>
      <section>
        <div className="modal-title"><h2>{title}</h2>
          <button className="icon" aria-label="Close" onClick={() => dialog.current?.close()}><X size={20} /></button>
        </div>
        {children}
      </section>
    </dialog>
  </>;
}

export function Guest() {
  const { change, pending, error } = useChange();
  const [confirm, setConfirm] = useState(false);
  return <Modal className="guest" title="Guest profile" onClose={() => setConfirm(false)}
    trigger={<><span className="avatar"><UserRound size={18}/></span>Guest<ChevronDown size={15}/></>}>
    <p>Your saved jobs, applications and watchlist are linked to this browser. Clearing cookies or switching browsers will remove access.</p>
    {confirm && <p>Delete these records from FirstPing? This can’t be undone.</p>}
    <div className="actions">
      <button disabled={pending} className="button danger" onClick={() => confirm
        ? change({action: "clear"}, () => location.assign("/")) : setConfirm(true)}>
        {confirm ? "Delete permanently" : "Clear my data"}
      </button>
      {confirm && <button className="button" onClick={() => setConfirm(false)}>Cancel</button>}
    </div>{error}
  </Modal>;
}

export function Companies({ companies, sync }: { companies: (Company & { checked: string | null })[]; sync?: string }) {
  return <Modal className={sync ? "synced" : "button"} title={sync ? "Job sources" : "Manage watchlist"}
    trigger={sync ? <><Clock3 size={15}/>{sync}<ChevronDown size={14}/></> : <><Plus size={16}/>Manage companies</>}>
    {companies.map(company => <div key={company.id} className="company-row">
      <Logo id={company.id} />
      <div><strong>{company.company}</strong>
        <small>{company.openings} open · {company.provider === "lever" ? "Lever" : "Greenhouse"}
          {company.checked && ` · Checked ${company.checked}`}
        </small>
        {company.error && <small className="danger">Sync failed. Showing last known results.</small>}
      </div>
      <Follow company={company}/>
    </div>)}
  </Modal>;
}
