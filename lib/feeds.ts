import { load } from "cheerio";

export type Source = {
  provider: "greenhouse" | "lever";
  board: string;
  hosts: string[];
};

export type Listing = {
  externalId: string;
  title: string;
  location: string;
  mode: "Remote" | "Hybrid" | "On-site" | null;
  type: "Internship" | "Full-time" | "Part-time" | "Contract" | null;
  publishedAt: string | null;
  url: string;
  description: string;
};

type GreenhouseJob = {
  id: number;
  internal_job_id?: number | null;
  title: string;
  location: { name: string };
  absolute_url: string;
  first_published?: string | null;
  application_deadline?: string | null;
  metadata?: { name: string; value: unknown }[] | null;
  content: string;
};

type LeverJob = {
  id: string;
  text: string;
  categories: { location: string; allLocations?: string[]; commitment?: string };
  country?: string;
  workplaceType?: string;
  applyUrl: string;
  description: string;
  lists?: { text: string; content: string }[];
  additional?: string;
};

function required(value: string): string {
  if (typeof value !== "string" || !value.trim()) throw new Error("Missing posting field");
  return value.trim();
}

function applicationUrl(raw: string, source: Source) {
  const url = new URL(raw);
  if (url.protocol !== "https:" || url.username || url.password || !source.hosts.includes(url.host)) {
    throw new Error("Untrusted application URL");
  }
  return url.href;
}

// Many boards only supply a city, even when the employer hires globally.
const cities = /\b(Bengaluru|Gurugram|New Delhi|Delhi|Mumbai|Hyderabad|Pune|Chennai|Noida|Mohali|Kolkata|Ahmedabad|Surat|Jaipur|Kochi|Coimbatore|Chandigarh|Indore|Lucknow|Nagpur|Bhubaneswar|Thiruvananthapuram)\b/gi;

function indiaLocation(raw: string, country?: string) {
  const names = raw.replace(/\bbangalore\b/gi, "Bengaluru").replace(/\bgurgaon\b/gi, "Gurugram")
    .match(cities)?.map(name => name.toLowerCase().replace(/\b\w/g, c => c.toUpperCase()));
  if (names) return [...new Set(names)].join(", ");
  return country === "IN" || /\bIndia\b/i.test(raw) ? "India" : null;
}

function workMode(value: string): Listing["mode"] {
  if (/\bhybrid\b/i.test(value)) return "Hybrid";
  if (/\bremote\b/i.test(value)) return "Remote";
  if (/\b(on[ -]?site|in[ -]office)\b/i.test(value)) return "On-site";
  return null;
}

function employmentType(title: string, value: string): Listing["type"] {
  // A full-time commitment can still be an internship.
  if (/\b(intern|internship)\b/i.test(title + " " + value)) return "Internship";
  if (/\bpart[ -]?time\b/i.test(value)) return "Part-time";
  if (/\bcontract(or)?\b/i.test(value)) return "Contract";
  if (/\bfull[ -]?time\b/i.test(value)) return "Full-time";
  return null;
}

// Extract only text, preserving the employer's sections and list boundaries.
function plainText(html: string) {
  // Pasted Word lists use a private-use bullet and hard-wrap text mid-sentence.
  if (html.includes("\uf0b7")) {
    html = html.replace(/\uf0b7/g, "•").replace(/-<br>(?=\w)/gi, "-")
      .replace(/(?<![.!?:>])<br>(?=\w)/gi, " ");
  }
  const $ = load(html, null, false);
  $("script, style, noscript").remove();
  $("br").replaceWith("\n");
  $("h1, h2, h3, h4, h5, h6").before("\n## ").after("\n");
  $("p, div").each((_, element) => {
    const block = $(element);
    const bold = block.children("strong, b").first();
    if (bold.length && bold.text().trim() === block.text().trim().split("\n", 1)[0]) {
      bold.before("## ");
    }
    block.after("\n");
  });
  $("li").before("\n• ").after("\n");
  return $.root().text().split("\n")
    .map(line => line.replace(/\s+/g, " ").trim())
    .filter(line => line && line !== "•" && line !== "##")
    .join("\n");
}

function greenhouse(job: GreenhouseJob, source: Source): Listing[] {
  if (!Number.isSafeInteger(job.id)) throw new Error("Invalid Greenhouse ID");
  if (job.internal_job_id === null) return []; // Prospect form, not an opening.
  const title = required(job.title).replace(/\s+/g, " ");
  const place = required(job.location.name);
  const location = indiaLocation(place);
  if (!location || (job.application_deadline && Date.parse(job.application_deadline) < Date.now())) return [];
  const metadata = (name: string) => job.metadata?.find(entry => entry.name === name)?.value;
  const content = required(job.content);
  // Greenhouse escapes the entire HTML document once before returning it.
  const html = content.includes("<") ? content : load(content, null, false).text();
  return [{
    externalId: String(job.id), title, location,
    mode: workMode(String(metadata("Working Model Eligibility"))) ?? workMode(place),
    type: employmentType(title, String(metadata("Employment Type") || metadata("Job Type") || "")),
    publishedAt: job.first_published ? new Date(job.first_published).toISOString() : null,
    url: applicationUrl(job.absolute_url, source),
    description: required(plainText(html)),
  }];
}

function lever(job: LeverJob, source: Source): Listing[] {
  const externalId = required(job.id);
  const title = required(job.text).replace(/\s+/g, " ");
  if (/^(future opportunities|general application|join our talent community)\b/i.test(title)) return [];
  const place = [required(job.categories.location), ...(job.categories.allLocations?.map(required) ?? [])].join("; ");
  const location = indiaLocation(place, job.country);
  if (!location) return [];
  const sections = job.lists?.map(list => {
    const heading = plainText(list.text || "");
    return (heading ? "## " + heading + "\n" : "") + plainText(list.content);
  }) ?? [];
  const description = [plainText(job.description), ...sections, plainText(job.additional || "")];
  return [{
    externalId, title, location,
    mode: workMode(job.workplaceType || place),
    type: employmentType(title, job.categories.commitment || ""),
    publishedAt: null, // Lever's createdAt is creation time, not publication time.
    url: applicationUrl(job.applyUrl, source),
    description: required(description.filter(Boolean).join("\n")),
  }];
}

export async function fetchJobs(source: Source): Promise<Listing[]> {
  const board = encodeURIComponent(source.board);
  const url = source.provider === "greenhouse"
    ? `https://boards-api.greenhouse.io/v1/boards/${board}/jobs?content=true`
    : `https://api.lever.co/v0/postings/${board}?mode=json`;
  const response = await fetch(url, { redirect: "error", signal: AbortSignal.timeout(30_000) });
  // A 206 response could be a valid array but only part of a board.
  if (response.status !== 200) throw new Error(`Feed returned HTTP ${response.status}`);
  const data = await response.json();
  if (source.provider === "greenhouse") {
    if (!Array.isArray(data?.jobs) || data.meta?.total !== data.jobs.length) {
      throw new Error("Incomplete Greenhouse board");
    }
    return data.jobs.flatMap((job: GreenhouseJob) => greenhouse(job, source));
  }
  if (!Array.isArray(data)) throw new Error("Invalid Lever board");
  return data.flatMap((job: LeverJob) => lever(job, source));
}
