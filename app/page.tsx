import Link from "next/link";
import {
  ArrowLeft, ArrowUpRight, BriefcaseBusiness, Building2, ChevronLeft, ChevronRight,
  Clock3, FileText, MapPin, Search,
} from "lucide-react";
import { catalog, stages, type Company, type Details, type Job, type View } from "../lib/catalog";
import { database } from "../lib/store";
import { guest } from "./session";
import { Companies, CopyLink, Employer, Filters, Logo, Save, Sort, Track } from "./controls";

import { Header, sections, home } from "./header";
import { personalProfile } from "../lib/alerts";
import { matchJob, type Criteria } from "../lib/matching";
import { scheduleHostedSync } from "../lib/hosted-sync";
import { firstPingMode, personalOwner } from "../lib/mode";

function age(iso: string) {
  const minutes = Math.floor((Date.now() - Date.parse(iso)) / 60000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes}m ago`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)}h ago`;
  if (minutes < 43200) return `${Math.floor(minutes / 1440)}d ago`;
  return new Date(iso).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

function Freshness({ job, full = false }: { job: Job; full?: boolean }) {
  if (!job.active) return <span className="danger">Closed</span>;
  const date = job.publishedAt || job.firstSeen;
  const label = job.publishedAt ? full && "Posted " : "Found ";
  return <time dateTime={date} title={job.publishedAt ? "Published by employer" : "First seen by FirstPing"}>
    {label}{age(date)}
  </time>;
}

function Card({ job, href, current }: { job: Job; href: string; current: boolean }) {
  return <li className={`card ${current ? "current" : ""}`}>
    <Link href={href} scroll={false} prefetch={false} aria-current={current || undefined}>
      <Logo id={job.source}/>
      <div className="summary">
        <strong>{job.title}</strong>
        <span>{job.company}</span>
      </div>
      <div className="facts">
        <span><MapPin size={14}/>{job.location}</span>
        {job.stage ? <b>{job.stage}</b> : (job.type || job.mode) && <span>{job.type || job.mode}</span>}
        <Freshness job={job}/>
      </div>
    </Link>
    <Save compact id={job.id} title={job.title} saved={!!job.saved}/>
  </li>;
}

function Description({ text }: { text: string }) {
  const lines = text.split("\n");
  const heading = (line: string) => line.length < 90 && (/^## |:$/.test(line) || /^[A-Z ]{5,}$/.test(line));
  return <div className="description">
    {!heading(lines[0]) && <h3>Job description</h3>}
    {lines.map((line, i) => {
      if (/^[•-]\s*/.test(line)) return <p key={i} className="bullet">{line.replace(/^[•-]\s*/, "")}</p>;
      if (heading(line)) return <h3 key={i}>{line.replace(/^## |:$/g, "")}</h3>;
      return <p key={i}>{line.replace(/^## /, "")}</p>;
    })}
  </div>;
}

function JobDetails({ job, company, back, criteria }: { job: Details; company: Company; back: string; criteria?: Criteria }) {
  const fit = criteria && matchJob(criteria, job);
  const provider = company.provider === "lever" ? "Lever" : "Greenhouse";
  return <article className="details" aria-labelledby="job-title">
    <Link className="back" href={back} scroll={false}><ArrowLeft size={17}/>Back to results</Link>
    <div className="job-top">
      <Employer company={company}/>
      <CopyLink url={job.url}/>
    </div>
    <h2 id="job-title">{job.title}</h2>
    <div className="metadata">
      <span><MapPin/>{job.location}</span>
      {job.type && <span><BriefcaseBusiness/>{job.type}</span>}
      {job.mode && <span><Building2/>{job.mode}</span>}
      <span><Clock3/><Freshness job={job} full/></span>
    </div>
    <div className="actions">
      {!!job.active && <a className="button primary" href={job.url} target="_blank" rel="noopener noreferrer">
        Apply now <ArrowUpRight size={17}/>
      </a>}
      <Save id={job.id} title={job.title} saved={!!job.saved}/>
      <Track id={job.id} stage={job.stage} stages={stages}/>
    </div>
    {!job.active ? <p className="warning">This listing is no longer on the employer’s board.</p>
      : company.error && <p className="warning">The latest sync failed. Confirm availability on the employer’s site.</p>}
    {fit && <div className="fit">
      <strong>{fit.matches ? "Matches your alert" : "Outside your alert"}</strong>
      {fit.matches && <p>{fit.reasons.join(" · ")}</p>}
      {!!fit.warnings.length && <p>{fit.warnings.join(" ")}</p>}
    </div>}
    <Description text={job.description}/>
    <footer>
      <strong>{company.company} · {provider}</strong>
      <span>First seen {age(job.firstSeen)} · Last seen on the board {age(job.lastSeen)}</span>
      {(!job.type || !job.mode || !job.publishedAt) && <span>
        {[
          !job.type && "Job type", !job.mode && "Work mode", !job.publishedAt && "Posting date",
        ].filter(Boolean).join(", ")} not specified in the feed.
      </span>}
    </footer>
  </article>;
}

function Empty({ view, filtered, hasSources }: { view: View; filtered: boolean; hasSources: boolean }) {
  const [title, body] = !hasSources ? ["No job sources yet", "Run npm run sync to import employer listings."]
    : filtered ? ["No matching jobs", "Try a different role or clear your filters."]
    : {
      explore: ["No openings available", "Check the job sources above for sync issues."],
      saved: ["No saved jobs yet", "Use the bookmark on a job to keep it here."],
      applications: ["No applications yet", "Choose “Mark as applied” on a job to start tracking it here."],
      watchlist: ["No openings on your watchlist", "Follow companies to see their openings here."],
    }[view];
  const Icon = filtered ? Search : sections[view].icon;
  return <div className="empty">
    <Icon size={28}/><h2>{title}</h2><p>{body}</p>
    {hasSources && (filtered || view !== "explore") &&
      <Link className="button" href={filtered ? home(view) : "/"}>{filtered ? "Clear filters" : "Explore jobs"}</Link>}
  </div>;
}

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function Page({ searchParams }: { searchParams: SearchParams }) {
  scheduleHostedSync();
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(await searchParams)) {
    if (typeof value === "string" && value) params.set(key, value);
  }
  const owner = await guest();
  const isPersonal = firstPingMode() === "personal";
  const db = database(owner);
  const alert = isPersonal ? await personalProfile(db, personalOwner()) : null;
  if (!isPersonal) params.delete("matches");
  const { companies, locations, view, jobs, details, total, page, pages, showDetails } =
    await catalog(db, owner, params, alert?.settings);
  const section = sections[view];
  const lastSync = companies.map(c => c.lastSuccess || "").sort().at(-1);
  const sync = companies.some(c => c.error) ? "Sync issues" : lastSync ? "Last sync " + age(lastSync) : "No sources";
  const personal = view === "explore" && params.get("matches") === "1";
  const filtered = personal || ["q", "mode", "type", "location", "days", "company", "stage"].some(k => params.has(k));
  const query = params.toString();
  function href(job?: number, index = page) {
    const url = new URLSearchParams(params);
    if (job) url.set("job", String(job));
    else url.delete("job");
    if (index > 1) url.set("page", String(index));
    else url.delete("page");
    return url.size ? "/?" + url : "/";
  }

  return <>
    <Header view={view} personal={isPersonal}/>
    <main className={`wrap ${showDetails ? "chosen" : ""}`}>
      <div className="page-title">
        <h1>{personal ? "My matches" : section.title}</h1>
        <div className="title-tools">
        {!!companies.length && <Companies companies={companies.map(c => ({...c, checked: c.lastSuccess && age(c.lastSuccess)}))}
          sync={view === "watchlist" ? undefined : sync}/>}
        {isPersonal && view === "explore" && <Link className="button alert-cta" href="/profile">
          <FileText size={16}/>{alert ? "My CV profile" : "Add my CV"}
        </Link>}
        </div>
      </div>
      <Filters key={view} query={query} view={view} companies={companies.map(c => c.company)} locations={locations} stages={stages}/>
      {!details && params.has("job") ? <div className="empty">
        <h2>This job is no longer in these results</h2>
        <p>The listing may have closed or your filters may have changed.</p>
        <Link className="button" href={href()}>Back to results</Link>
      </div> : details ? <div className="results">
        <section className="list" aria-label="Job results">
          <div className="results-heading">
            <div className="scope">
              <h2 aria-live="polite">{total.toLocaleString("en-IN")} {total === 1 ? "job" : "jobs"}</h2>
              {alert && view === "explore" && <Link href={personal ? "/" : "/?matches=1"}>
                {personal ? "All jobs" : "My matches"}
              </Link>}
            </div>
            <Sort query={query} label={section.sort}/>
          </div>
          <div className="scroll" key={href()}>
            <ul>{jobs.map(job => <Card key={job.id} job={job} href={href(job.id)} current={job.id === details.id}/>)}</ul>
            {pages > 1 && <nav className="pages" aria-label="Results pages">
              {page > 1 && <Link href={href(undefined, page - 1)}><ChevronLeft size={16}/>Previous</Link>}
              <span>{page} of {pages}</span>
              {page < pages && <Link href={href(undefined, page + 1)}>Next<ChevronRight size={16}/></Link>}
            </nav>}
          </div>
        </section>
        <JobDetails key={details.id} job={details} back={href()} criteria={alert?.settings} company={companies.find(c => c.id === details.source)!}/>
      </div> : <Empty view={view} filtered={filtered} hasSources={companies.length > 0}/>}
    </main>
  </>;
}
