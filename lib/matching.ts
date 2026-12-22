export type Criteria = {
  roles: string[];
  skills: string[];
  location: string;
  mode: string;
  type: string;
  experience: number | null;
  graduation: number | null;
  earlyCareer: boolean;
};

type Posting = {
  title: string; description: string; location: string;
  mode: string | null; type: string | null;
};

// Match complete terms. Preserve the distinction between C, C++ and C#.
function words(text: string) {
  return " " + text.toLowerCase().replace(/[^a-z0-9+#]+/g, " ").trim() + " ";
}

function roleText(text: string) {
  return words(text)
    .replace(/\b(front|back) end\b/g, "$1end")
    .replace(/\bfull stack\b/g, "fullstack")
    .replace(/\b(?:swe|sde)(?=\d?\b)/g, "software engineer ")
    .replace(/\bengineering\b/g, "engineer")
    .replace(/\bsoftware (?:development(?: engineer)?|developer)\b/g, "software engineer")
    .replace(/\b(frontend|backend|fullstack)(?: software)? (?:developer|engineer)\b/g, "$1 engineer")
    .replace(/\bproduct management\b/g, "product manager")
    .replace(/\binternship\b/g, "intern")
    .replace(/\bml\b/g, "machine learning")
    .replace(/\s+/g, " ");
}

function matchesRole(title: string, role: string) {
  let term = roleText(role);
  if (title.includes(" intern ")) term = term.replace(/(\w )intern $/, "$1");
  if (term.trim() && title.includes(term)) return true;
  const area = term.trim().match(/^(frontend|backend|fullstack) engineer$/);
  if (area) return title.includes(" " + area[1] + " ") && /\b(?:developer|engineer|intern)\b/.test(title);
  if (term === " machine learning engineer ") return title.includes(" machine learning intern ");
  return term === " software engineer " &&
    /\b(?:frontend|backend|fullstack|web|mobile) (?:developer|engineer|intern)\b/.test(title);
}

const roleNames = [
  "Software Engineer", "Frontend Developer", "Backend Developer", "Full Stack Developer",
  "Data Analyst", "Data Scientist", "Data Science Intern", "Data Engineer",
  "Machine Learning Engineer", "Machine Learning Intern",
  "Product Manager", "Product Designer", "DevOps Engineer", "QA Engineer", "Business Analyst",
];
const skillNames = [
  "Python", "Java", "JavaScript", "TypeScript", "C++", "C#", "C", "Go", "Rust", "Kotlin", "Swift",
  "SQL", "PostgreSQL", "MySQL", "MongoDB", "Redis", "HTML", "CSS", "React", "Node.js", "Next.js",
  "Angular", "Vue", "Express", "Spring Boot", "Django", "Flask", "FastAPI", "Git", "Linux", "Docker",
  "Kubernetes", "AWS", "Azure", "GCP", "Figma", "Excel", "Power BI", "Tableau", "Pandas", "NumPy",
  "Machine Learning", "PyTorch", "TensorFlow",
];

function skillText(text: string) {
  return words(text.replace(/\b(node|next|react|vue|express)[ .-]?js\b/gi, "$1js"))
    .replace(/\b(react|vue|express)js\b/g, "$1")
    .replace(/\bjs\b/g, "javascript")
    .replace(/\bts\b/g, "typescript")
    .replace(/\bpostgres\b/g, "postgresql")
    .replace(/\bml\b/g, "machine learning");
}

function sharedSkills(text: string, skills: string[]) {
  const content = skillText(text);
  return skills.filter(skill => {
    if (/^(?:go|golang)$/i.test(skill)) return /\b(?:Go|GO|Golang|golang)\b/.test(text);
    const term = skillText(skill);
    return term.trim() && content.includes(term);
  });
}

// Require a graduation cue. A job date or project year is not a cohort.
const cohort = /\b20\d{2}(?:\s*(?:\/|,|&|or|and|to|[-–])\s*(?:20)?\d{2}){0,5}\b/gi;
const graduationCue = /\b(?:graduat(?:ion|ing|ed|es?)|class|batch|year of passing)(?: (?:date|year|of|in|is))?[\s:,-]+(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)\w*\.? )?$/i;
function graduationYears(text: string) {
  for (const match of text.matchAll(cohort)) {
    const before = text.slice(Math.max(0, match.index - 50), match.index);
    const after = text.slice(match.index + match[0].length, match.index + match[0].length + 32);
    if (!graduationCue.test(before) && !/^\s+(?:graduates?|batch|class)\b/i.test(after)) continue;
    if (/\b(?:or later|or earlier|onwards|and beyond)\b/i.test(after)) return [];
    const years = match[0].match(/\d+/g)!.map(s => s.length === 2 ? 2000 + Number(s) : Number(s));
    if (/[-–]|to/i.test(match[0]) && years[1] > years[0]) {
      return Array.from({ length: years[1] - years[0] + 1 }, (_, i) => years[0] + i);
    }
    return years;
  }
  return [];
}

export function extractProfile(text: string): Pick<Criteria, "roles" | "skills" | "graduation"> {
  const content = roleText(text);
  const years = graduationYears(text);
  return {
    roles: roleNames.filter(role => content.includes(roleText(role))),
    skills: sharedSkills(text, skillNames),
    graduation: years.length === 1 ? years[0] : null,
  };
}

function minimumYears(text: string) {
  let minimum: number | null = null;
  let optional = false;
  for (const line of text.split("\n")) {
    if (/^## /.test(line)) optional = /preferred|bonus|nice to have/i.test(line);
    if (optional || !/\by(?:ea)?rs?\b/i.test(line)) continue;
    if (/\b(?:preferred|optional|nice to have|bonus|a plus|up to|at most|maximum)\b/i.test(line)) continue;
    const years = line.match(/\b(\d{1,2}(?:\.\d+)?)(?:\s*(?:[-–—]|to)\s*\d+)?\s*\+?\s*y(?:ea)?rs?\b/i);
    if (!years) continue;
    const start = years.index!;
    const before = line.slice(Math.max(0, start - 40), start);
    const after = line.slice(start + years[0].length, start + years[0].length + 65);
    if (/\b(?:exp(?:erience)?|minimum|at least|required)\b/i.test(before) || (!before.trim() && !after.trim()) ||
        /^(?: in\b|[^.!?]*\b(?:exp(?:erience)?|required)\b)/i.test(after)) {
      minimum = Math.max(minimum ?? 0, Number(years[1]));
    }
  }
  return minimum;
}

const senior = /\b(?:senior|sr|staff|principal|lead(?! generation)|director|head|architect|vp|chief|iii|iv)\b|\b(?:engineering|team|people) manager\b/i;

export function matchJob(criteria: Criteria, job: Posting) {
  const reasons: string[] = [];
  const warnings: string[] = [];
  const reject = (message: string) => ({ matches: false, reasons, warnings: [message] });
  if (criteria.roles.length) {
    const title = roleText(job.title);
    const role = criteria.roles.find(r => matchesRole(title, r));
    if (!role) return reject("The job title doesn’t match your roles.");
    reasons.push("Role matches " + role);
  }
  if (criteria.earlyCareer && senior.test(job.title)) return reject("The title indicates a senior role.");
  if (criteria.location) {
    if (!job.location.split(", ").includes(criteria.location)) return reject("Location doesn’t match " + criteria.location + ".");
    reasons.push(criteria.location);
  }
  for (const [field, label] of [["mode", "Work mode"], ["type", "Job type"]] as const) {
    if (!criteria[field]) continue;
    if (!job[field]) return reject(label + " isn’t listed.");
    if (criteria[field] !== job[field]) return reject(label + " doesn’t match your preference.");
    reasons.push(criteria[field]);
  }
  const text = job.title + "\n" + job.description;
  const years = minimumYears(text);
  if (years === null) warnings.push("Minimum experience is unclear.");
  else {
    const limit = Math.min(criteria.experience ?? Infinity, criteria.earlyCareer ? 2 : Infinity);
    const stated = years + (years === 1 ? " year" : " years") + " of experience";
    if (years > limit) return reject("The employer asks for " + stated + ".");
    if (years === 0) reasons.push("Lists a 0-year minimum");
    else if (criteria.experience === null) warnings.push("Check the requirement for " + stated + ".");
    else reasons.push("Asks for " + stated);
  }
  const batches = graduationYears(text);
  if (batches.length) {
    const listed = "The employer lists the " + batches.join(" or ") + " batch.";
    if (criteria.graduation === null) warnings.push(listed);
    else if (batches.includes(criteria.graduation)) reasons.push("Lists the " + criteria.graduation + " batch");
    else return reject(listed);
  } else if (criteria.graduation !== null) warnings.push("Graduation year eligibility is unclear.");
  if (criteria.skills.length) {
    const shared = sharedSkills(text, criteria.skills);
    if (!shared.length) return reject("None of your skills are mentioned.");
    reasons.push("Mentions " + shared.slice(0, 4).join(", "));
  }
  return { matches: true, reasons, warnings };
}
