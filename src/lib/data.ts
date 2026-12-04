import { parseLinkedIn } from "./linkedin.ts";
import { readFileSync, existsSync } from "node:fs";
import { join, resolve } from "node:path";
import { parse } from "yaml";
import { z } from "zod";
import { files, optionalFiles, type FileName, type HubData } from "./schema.ts";

export const ROOT = resolve(import.meta.dirname, "../..");
export const DATA_DIR = join(ROOT, "data");

export class DataError extends Error {
  constructor(public problems: string[]) {
    super(problems.join("\n"));
  }
}

export function dataPath(name: FileName, dataDir = DATA_DIR): string {
  return join(dataDir, `${name}.yaml`);
}

/** Validate one file's parsed content. Returns problems as "file → path: message" strings. */
export function validateFile(name: FileName, raw: unknown): { data?: unknown; problems: string[] } {
  const result = (files[name] as z.ZodType).safeParse(raw ?? (optionalFiles.has(name) ? emptyOf(name) : raw));
  if (result.success) return { data: result.data, problems: [] };
  return {
    problems: result.error.issues.map((i) => `${name}.yaml → ${i.path.join(".") || "(root)"}: ${i.message}`),
  };
}

function emptyOf(name: FileName): unknown {
  return name === "private" ? {} : [];
}

/** Load and validate every data file. Throws a DataError listing every problem found. */
export function loadData(dataDir = DATA_DIR): HubData {
  const problems: string[] = [];
  const out: Record<string, unknown> = {};

  for (const name of Object.keys(files) as FileName[]) {
    const path = dataPath(name, dataDir);
    let raw: unknown;
    if (!existsSync(path)) {
      if (!optionalFiles.has(name)) {
        problems.push(`${name}.yaml: missing`);
        continue;
      }
    } else {
      try {
        raw = parse(readFileSync(path, "utf8"));
      } catch (e) {
        problems.push(`${name}.yaml: invalid YAML: ${(e as Error).message}`);
        continue;
      }
    }
    const r = validateFile(name, raw);
    if (r.problems.length) problems.push(...r.problems);
    else out[name] = r.data;
  }

  problems.push(...crossChecks(out as Partial<HubData>));
  if (problems.length) throw new DataError(problems);
  return out as HubData;
}

function crossChecks(d: Partial<HubData>): string[] {
  const problems: string[] = [];
  if (d.publications && d.settings) {
    // A publication's group must be a CV group if it appears on the CV. Items left off the CV
    // (cv: false) may use a website-only group; groups listed nowhere are always a mistake.
    const cvGroups = new Set(d.settings.publicationGroups.map((g) => g.key));
    const siteGroups = new Set(d.site?.publicationGroups ?? []);
    for (const p of d.publications) {
      if (p.cv !== false && !cvGroups.has(p.group))
        problems.push(
          `publications.yaml → ${p.id}: group "${p.group}" is not a CV publication group, so it can't be shown on the CV. ` +
            `Add "${p.group}" under CV settings → Publication groups, or untick "On the CV" for this item.`,
        );
      else if (!cvGroups.has(p.group) && !siteGroups.has(p.group))
        problems.push(`publications.yaml → ${p.id}: group "${p.group}" is not listed in CV settings or Website settings`);
    }
  }
  for (const e of d.events ?? [])
    for (const p of e.photos)
      if (!existsSync(join(ROOT, "media", "events", p.file)))
        problems.push(`events.yaml → ${e.id}: photo "${p.file}" is missing from media/events/`);
  for (const [i, p] of (d.posts ?? []).entries()) {
    if (!p.date && !parseLinkedIn(p.url))
      problems.push(`posts.yaml → post ${i + 1}: can't read a date from the link; paste the post's link or set date`);
    if (p.image && !existsSync(join(ROOT, "media", "events", p.image)))
      problems.push(`posts.yaml → post ${i + 1}: image "${p.image}" is missing from media/events/`);
  }
  for (const name of ["education", "publications", "experience", "projects", "events"] as const) {
    const seen = new Set<string>();
    for (const item of d[name] ?? []) {
      if (seen.has(item.id)) problems.push(`${name}.yaml: duplicate id "${item.id}"`);
      seen.add(item.id);
    }
  }
  return problems;
}

export type Target = "cv" | "site";
export interface ResolveOptions {
  blind: boolean;
  /** Fill in private contact rows and references (only for your own copy of the CV). */
  includePrivate: boolean;
}

type Obj = Record<string, unknown>;
const isObj = (v: unknown): v is Obj => !!v && typeof v === "object" && !Array.isArray(v);

/**
 * Produce the view of the data one output should see: drop items flagged off for this target
 * or hidden in blind mode, merge `web` (site only) and `blind` overrides, and resolve private info.
 */
export function resolveFor(data: HubData, target: Target, opts: ResolveOptions): HubData {
  const walk = (value: unknown): unknown => {
    if (Array.isArray(value))
      return value
        .filter((v) => {
          if (!isObj(v)) return true;
          if (v[target] === false) return false;
          if (target === "site" && isObj(v.web) && v.web.hide === true) return false;
          if (opts.blind && isObj(v.blind) && v.blind.hide === true) return false;
          return true;
        })
        .map(walk);
    if (isObj(value)) {
      const { blind, web, ...rest } = value;
      // `cv` / `site` are flags only when boolean (settings.cv and the root `site` are objects).
      for (const k of ["cv", "site"]) if (typeof rest[k] === "boolean") delete rest[k];
      let merged: Obj = rest;
      if (target === "site" && isObj(web)) merged = { ...merged, ...web };
      if (opts.blind && isObj(blind)) merged = { ...merged, ...blind };
      delete merged.hide;
      for (const k of Object.keys(merged)) merged[k] = walk(merged[k]);
      return merged;
    }
    return value;
  };
  const view = walk(data) as HubData;

  // Private contact rows: filled from private.yaml for your own copy, dropped otherwise.
  const privateRows = new Map(view.private.contact.map((r) => [r.label.toLowerCase(), r]));
  view.profile.contact = view.profile.contact.flatMap((row) => {
    if (!row.private) return [row];
    const p = privateRows.get(row.label.toLowerCase());
    return opts.includePrivate && p ? [{ ...row, value: p.value, url: p.url ?? row.url }] : [];
  });
  if (!opts.includePrivate) view.private = { contact: [], references: [] };
  return view;
}
