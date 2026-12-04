import type { HubData, PublicationT, ExperienceT, EducationT } from "../lib/schema.ts";
import { md, esc, escUrl, displayUrl, dateRange, sentence } from "../lib/latex.ts";

/**
 * One function per generated CV file. Each returns the LaTeX for the body of a section;
 * the section headings, order and page design live in cv/main.tex.
 */

export function header(d: HubData): string {
  // Private rows were filled in or dropped by resolveFor(), so every row has a value here.
  const rows = d.profile.contact.map((c) => {
    const text = esc(c.value ?? "");
    const value = c.url ? `\\href{${escUrl(c.url)}}{${text}}` : text;
    return `{\\bf ${esc(c.label)}} \\> ${value}`;
  });
  const half = Math.ceil(rows.length / 2);
  const left = rows.slice(0, half).join(" \\\\\n");
  // An odd count leaves the right column a row short: end it with \\ so both boxes are the same height.
  const right = rows.slice(half).join(" \\\\\n") + (rows.length % 2 ? " \\\\" : "");
  const column = (body: string) =>
    [
      "\\parbox{0.5\\textwidth}{",
      "\\begin{tabbing}",
      "\\hspace{3cm} \\= \\hspace{4cm} \\= \\kill",
      body,
      "\\end{tabbing}}",
    ].join("\n");
  return [`\\title{${esc(d.profile.name)}}`, "", column(left), "\\hfill", column(right)].join("\n");
}

function educationEntry(e: EducationT): string {
  const firstLine = [e.degree, e.distinction, e.institution].filter(Boolean).map((s) => esc(s!)).join("; ");
  // Detail lines wrap inside a parbox: plain tabbing lines would run off the page.
  const details = e.details.map((l) => `\\>\\> \\parbox[t]{\\dimexpr\\linewidth-6cm\\relax}{${md(l)}}`);
  const lines = [`\\textbf{${esc(dateRange(e))}} \\>\\> ${firstLine}`, ...details];
  // No trailing \\ on the last line: it would add an empty row and a visible gap.
  return `\\tabbedblock{\n${lines.join("\\\\\n")}\n}`;
}

export function education(d: HubData): string {
  return d.education.map(educationEntry).join("\n");
}

export function researchInterests(d: HubData): string {
  return md(d.profile.researchInterests ?? "");
}

function authorLine(p: PublicationT, me: string): { latex: string; raw: string } {
  if (p.authorsText) return { latex: md(p.authorsText), raw: p.authorsText };
  const names = p.authors!.map((a) => (a === me ? `\\textbf{${esc(a)}}` : esc(a)));
  const latex = names.length === 1 ? names[0]! : `${names.slice(0, -1).join(", ")}, \\& ${names.at(-1)}`;
  return { latex, raw: p.authors!.at(-1)! };
}

function publicationEntry(p: PublicationT, me: string, n?: number): string {
  const authors = authorLine(p, me);
  let venue = "";
  if (p.venue) {
    venue = [p.venuePrefix, `\\textit{${md(p.venue)}}`, p.venueSuffix && esc(p.venueSuffix)].filter(Boolean).join(" ");
  }
  const tail = [venue, p.venueDetails && md(p.venueDetails), !p.hideYear && String(p.year)].filter(Boolean).join(", ");
  const parts = [
    n !== undefined ? `\\textbf{[${n}]} ` : "",
    sentence(authors.latex, authors.raw),
    " ",
    sentence(md(p.title), p.title),
    tail ? ` ${tail}.` : "",
  ];
  if (p.links.preprint) parts.push(`\nPreprint: \\href{${escUrl(p.links.preprint)}}{${esc(displayUrl(p.links.preprint))}}`);
  if (p.links.doi) parts.push(`\nDOI: \\href{https://doi.org/${escUrl(p.links.doi)}}{${esc(p.links.doi)}}`);
  if (p.award) parts.push(/best paper/i.test(p.award) ? "\n\\bestpaper" : `\n\\textbf{(${esc(p.award)})}`);
  return parts.join("");
}

export function publications(d: HubData): string {
  let n = 0;
  const blocks: string[] = [];
  for (const group of d.settings.publicationGroups) {
    const pubs = d.publications.filter((p) => p.group === group.key);
    if (!pubs.length) continue;
    const entries = pubs.map((p) => publicationEntry(p, d.profile.citationName, group.numbered ? ++n : undefined));
    blocks.push(`\\subsection*{${esc(group.heading)}}\n\n\\noindent\n${entries.join("\n\\\\[6pt]\n")}`);
  }
  return blocks.join("\n\n");
}

export function awards(d: HubData): string {
  return d.awards.map((a) => `\\textbf{${esc(a.year)}:} \\tab ${md(a.text)}`).join(" \\\\\n");
}

function experienceEntry(e: ExperienceT): string {
  const inline = e.unit ? `, ${md(e.unit)}` : e.orgInline ? `, ${md(e.org)}` : "";
  const lines = [`\\textbf{${esc(dateRange(e))}: ${md(e.title)}}${inline} \\\\`];
  if (!e.orgInline) lines.push(md(e.org) + (e.note ? ` \\textit{(${md(e.note)})}` : ""));
  if (e.summary) lines.push(md(e.summary));
  if (e.bullets.length)
    lines.push(["\\begin{itemize}", ...e.bullets.map((b) => `    \\item ${md(b.text)}`), "\\end{itemize}"].join("\n"));
  return lines.join("\n");
}

export function experience(kind: ExperienceT["kind"]) {
  return (d: HubData) => d.experience.filter((e) => e.kind === kind).map(experienceEntry).join("\n\n");
}

function activityList(items: HubData["activities"]["talks"]): string {
  return items
    .map((a) => [`\\textbf{${esc(a.role)}}`, md(a.text), a.when && esc(a.when)].filter(Boolean).join(", "))
    .join(" \\\\\n");
}

export const talks = (d: HubData) => activityList(d.activities.talks);
export const service = (d: HubData) => activityList(d.activities.service);
export const leadership = (d: HubData) => activityList(d.activities.leadership);

export function projects(d: HubData): string {
  return d.projects
    .map((p) => {
      const meta = [p.context, p.year].filter(Boolean).map((s) => md(s!)).join(", ");
      let s = `\\textbf{${md(p.name)}}${meta ? ` (${meta})` : ""}.`;
      if (p.description) s += ` ${sentence(md(p.description), p.description)}`;
      if (p.url) s += ` \\href{${escUrl(p.url)}}{${esc(p.urlLabel ?? displayUrl(p.url))}}`;
      return s;
    })
    .join(" \\\\\n");
}

export function skills(d: HubData): string {
  return d.skills.map((s) => `\\textbf{${esc(s.label)}:} ${md(s.items)}`).join(" \\\\\n");
}

export function references(d: HubData): string {
  // References live in data/private.yaml; the public CV gets the conventional line instead.
  if (!d.private.references.length) return "Available upon request.";
  return d.private.references
    .map((r) => {
      let s = `\\textbf{${esc(r.name)}}, ${esc(r.position)}, ${esc(r.org)}`;
      if (r.note) s += ` (${esc(r.note)})`;
      if (r.email) s += `\\\\\n\\tab \\textit{Email:} ${esc(r.email)}`;
      return s;
    })
    .join("\\\\[4pt]\n");
}

/** Generated file name (cv/generated/<name>.tex) → renderer. */
export const generatedFiles: Record<string, (d: HubData) => string> = {
  header,
  education,
  "research-interests": researchInterests,
  publications,
  awards,
  "experience-research": experience("research"),
  "experience-teaching": experience("teaching"),
  "experience-industry": experience("industry"),
  talks,
  service,
  leadership,
  projects,
  skills,
  references,
};
