import { readFile, writeFile } from "node:fs/promises";
import { parse } from "yaml";
import { loadData, dataPath } from "../lib/data.ts";
import { updateYaml } from "../lib/yaml-write.ts";

/**
 * Publication sync via OpenAlex (https://openalex.org): a free, open index of scholarly works with
 * an official API. Google Scholar has no API and blocks scraping, so this is the reliable route.
 * Nothing is added automatically: the dashboard lists candidates and you choose.
 */

const API = "https://api.openalex.org";

async function get<T>(path: string): Promise<T> {
  const res = await fetch(`${API}${path}`, { headers: { "user-agent": "professional-hub" } });
  if (!res.ok) throw new Error(`OpenAlex request failed (${res.status})`);
  return (await res.json()) as T;
}

export interface AuthorCandidate {
  id: string;
  name: string;
  institution?: string;
  works: number;
  citations: number;
  orcid?: string;
}

interface OAAuthor {
  id: string;
  display_name: string;
  works_count: number;
  cited_by_count: number;
  orcid?: string | null;
  last_known_institutions?: { display_name: string }[];
}

const shortId = (url: string) => url.replace("https://openalex.org/", "");

export async function searchAuthors(name: string): Promise<AuthorCandidate[]> {
  const r = await get<{ results: OAAuthor[] }>(`/authors?search=${encodeURIComponent(name)}&per-page=10`);
  return r.results.map((a) => ({
    id: shortId(a.id),
    name: a.display_name,
    institution: a.last_known_institutions?.[0]?.display_name,
    works: a.works_count,
    citations: a.cited_by_count,
    orcid: a.orcid ?? undefined,
  }));
}

interface OAWork {
  id: string;
  doi: string | null;
  title: string | null;
  publication_year: number;
  publication_date: string | null;
  type: string;
  cited_by_count: number;
  authorships: { author: { display_name: string } }[];
  primary_location: { source: { display_name: string; type?: string } | null } | null;
}

export interface WorkCandidate {
  openalex: string;
  title: string;
  authors: string[];
  venue?: string;
  year: number;
  date?: string;
  doi?: string;
  type: string;
  citations: number;
  /** Group the hub suggests for it. */
  group: string;
}

/** "April M. Wright" → "Wright, A. M."; drops suffixes like "II" or "Jr.". */
export function citeName(full: string): string {
  const parts = full.replace(/,?\s+(jr\.?|sr\.?|ii|iii|iv)$/i, "").trim().split(/\s+/);
  if (parts.length === 1) return parts[0]!;
  const last = parts.pop()!;
  return `${last}, ${parts.map((p) => p.split("-").map((x) => `${x[0]!.toUpperCase()}.`).join("-")).join(" ")}`;
}

const norm = (s: string) => s.toLowerCase().replace(/<[^>]+>/g, "").replace(/[^a-z0-9]+/g, "");

function suggestGroup(w: OAWork, groups: Set<string>): string {
  const src = w.primary_location?.source?.type;
  const pick = (...g: string[]) => g.find((x) => groups.has(x));
  if (w.type === "preprint" || src === "repository") return pick("preprint", "under-review") ?? [...groups][0]!;
  if (src === "journal" && w.type === "article") return pick("journal") ?? [...groups][0]!;
  if (src === "conference") return pick("conference", "workshop") ?? [...groups][0]!;
  return pick("conference", "journal") ?? [...groups][0]!;
}

/** Works by the configured author that are not yet in publications.yaml (or ignored). */
export async function findNewWorks(): Promise<{ authorId: string; candidates: WorkCandidate[]; known: number }> {
  const d = loadData();
  const authorId = d.settings.publicationSync.openalexAuthorId;
  if (!authorId) throw new Error("choose your OpenAlex author profile first");
  const r = await get<{ results: OAWork[] }>(
    `/works?filter=author.id:${encodeURIComponent(authorId)}&per-page=100&sort=publication_date:desc` +
      `&select=id,doi,title,publication_year,publication_date,type,cited_by_count,authorships,primary_location`,
  );

  const known = { ids: new Set<string>(), dois: new Set<string>(), titles: new Set<string>() };
  for (const p of d.publications) {
    if (p.openalex) known.ids.add(p.openalex);
    if (p.links.doi) known.dois.add(p.links.doi.toLowerCase().replace(/^https?:\/\/doi\.org\//, ""));
    known.titles.add(norm(p.title));
  }
  const ignored = new Set(d.settings.publicationSync.ignored);
  const groups = new Set([...d.settings.publicationGroups.map((g) => g.key), ...d.site.publicationGroups]);

  const candidates = r.results
    .filter((w) => w.title)
    .map((w): WorkCandidate => ({
      openalex: shortId(w.id),
      title: w.title!,
      authors: w.authorships.map((a) => citeName(a.author.display_name)),
      venue: w.primary_location?.source?.display_name,
      year: w.publication_year,
      date: w.publication_date ?? undefined,
      doi: w.doi?.replace(/^https?:\/\/doi\.org\//, "") ?? undefined,
      type: w.type,
      citations: w.cited_by_count,
      group: suggestGroup(w, groups),
    }))
    .filter((c) => !ignored.has(c.openalex) && !known.ids.has(c.openalex) && !(c.doi && known.dois.has(c.doi.toLowerCase())) && !known.titles.has(norm(c.title)));
  return { authorId, candidates, known: r.results.length - candidates.length };
}

async function editFile(name: "publications" | "settings", change: (value: any) => void): Promise<void> {
  const path = dataPath(name);
  const source = await readFile(path, "utf8");
  const value = parse(source);
  change(value);
  await writeFile(path, updateYaml(source, value));
}

/** Add a candidate to the top of publications.yaml. */
export async function addWork(c: WorkCandidate, group: string): Promise<string> {
  const id = `${c.year}-${norm(c.title).slice(0, 24)}`;
  await editFile("publications", (pubs: Record<string, unknown>[]) => {
    const entry: Record<string, unknown> = { id, group, title: c.title, authors: c.authors };
    if (c.venue) Object.assign(entry, { venuePrefix: group === "journal" ? undefined : "In", venue: c.venue });
    if (entry.venuePrefix === undefined) delete entry.venuePrefix;
    Object.assign(entry, { year: c.year });
    if (c.date) entry.date = c.date;
    if (c.doi) entry.links = { doi: c.doi };
    entry.openalex = c.openalex;
    pubs.unshift(entry);
  });
  return id;
}

export async function setAuthor(id: string): Promise<void> {
  await editFile("settings", (s) => {
    s.publicationSync = { ...(s.publicationSync ?? {}), openalexAuthorId: id, ignored: s.publicationSync?.ignored ?? [] };
  });
}

export async function ignoreWork(openalex: string): Promise<void> {
  await editFile("settings", (s) => {
    s.publicationSync ??= { ignored: [] };
    s.publicationSync.ignored = [...new Set([...(s.publicationSync.ignored ?? []), openalex])];
  });
}
