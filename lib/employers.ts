import type { Source } from "./feeds.ts";

export type Employer = Source & { id: string; company: string };

function greenhouse(id: string, company: string, host = "job-boards.greenhouse.io", board = id): Employer {
  return { id, company, provider: "greenhouse", board, hosts: [host] };
}

function lever(id: string, company: string, board = id): Employer {
  return { id, company, provider: "lever", board, hosts: ["jobs.lever.co"] };
}

export const employers: Employer[] = [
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
