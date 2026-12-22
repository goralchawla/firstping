import { setTimeout as wait } from "node:timers/promises";
import { collect } from "../lib/alerts.ts";
import { deliver } from "../lib/delivery.ts";
import { fetchJobs } from "../lib/feeds.ts";
import { database, recordSync, type Employer } from "../lib/store.ts";

function greenhouse(id: string, company: string, host = "job-boards.greenhouse.io", board = id): Employer {
  return { id, company, provider: "greenhouse", board, hosts: [host] };
}

function lever(id: string, company: string, board = id): Employer {
  return { id, company, provider: "lever", board, hosts: ["jobs.lever.co"] };
}

const employers = [
  greenhouse("rubrik", "Rubrik", "www.rubrik.com"),
  greenhouse("stripe", "Stripe", "stripe.com"),
  greenhouse("mongodb", "MongoDB", "www.mongodb.com"),
  greenhouse("gitlab", "GitLab"),
  greenhouse("hackerrank", "HackerRank"),
  greenhouse("zscaler", "Zscaler"),
  greenhouse("twilio", "Twilio"),
  greenhouse("groww", "Groww", "job-boards.eu.greenhouse.io"),
  greenhouse("databricks", "Databricks", "databricks.com"),
  greenhouse("okta", "Okta", "www.okta.com"),
  greenhouse("coinbase", "Coinbase", "www.coinbase.com"),
  greenhouse("razorpay", "Razorpay", "job-boards.greenhouse.io", "razorpaysoftwareprivatelimited"),
  greenhouse("enterpret", "Enterpret"),
  greenhouse("karya", "Karya"),
  greenhouse("greenland", "Greenland Investment Management", "job-boards.greenhouse.io", "greenlandinvestmentmanagement"),
  lever("meesho", "Meesho"),
  lever("mindtickle", "Mindtickle"),
  lever("wayground", "Wayground", "Wayground"),
  lever("hevodata", "Hevo Data"),
  lever("dozee", "Dozee"),
];

const watch = process.argv.includes("--watch");
const ids = process.argv.slice(2).filter(arg => arg !== "--watch");
const sources = ids.length ? employers.filter(s => ids.includes(s.id)) : employers;
if (ids.some(id => !sources.some(source => source.id === id))) {
  throw new Error(`Choose a source from ${employers.map(s => s.id).join(", ")}`);
}

const db = database();
async function alerts() {
  collect(db);
  if (watch) db.prepare("INSERT OR REPLACE INTO worker VALUES (1,?)").run(new Date().toISOString());
  await deliver(db);
}

const interval = 10 * 60_000;
const retries = new Map<string, { delay: number; at: number }>();
do {
  for (const source of sources) {
    const retry = retries.get(source.id);
    if (retry && Date.now() < retry.at) continue;
    try {
      const jobs = await fetchJobs(source);
      recordSync(db, source, { jobs });
      retries.delete(source.id);
      console.log(`${source.company}: ${jobs.length} India openings`);
    } catch (e) {
      const error = e instanceof Error ? e.message : "Failed to sync";
      recordSync(db, source, { error });
      console.error(`${source.company}: ${error}. Keeping previous listings.`);
      if (!watch) process.exitCode = 1;
      const delay = Math.min((retry?.delay ?? interval) * 2, 60 * 60_000);
      retries.set(source.id, { delay, at: Date.now() + delay });
    }
  }
  await alerts();
  if (watch) {
    const next = Date.now() + interval;
    while (Date.now() < next) {
      await wait(Math.min(60_000, next - Date.now()));
      await alerts();
    }
  }
} while (watch);
db.close();
