import { readdir, stat, mkdir, rename, readFile, writeFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { join, resolve, extname, basename, dirname, sep } from "node:path";
import { homedir, tmpdir } from "node:os";
import { createHash } from "node:crypto";
import sharp, { type Sharp } from "sharp";
import { parse } from "yaml";
import { ROOT, loadData, dataPath } from "../lib/data.ts";
import { runOk, run } from "../lib/proc.ts";
import { updateYaml } from "../lib/yaml-write.ts";
import type { EventT } from "../lib/schema.ts";

/**
 * The photo inbox: folders you drop photos into (e.g. a synced Google Drive folder). Photos are
 * processed into media/events/<event>/ as web-sized JPEGs with all metadata (incl. GPS) removed;
 * the originals move into a "Processed" subfolder of their inbox, never deleted.
 */

export const MEDIA_DIR = join(ROOT, "media", "events");
const THUMB_CACHE = join(ROOT, "build", "thumbs");
const IMAGE_EXT = new Set([".jpg", ".jpeg", ".png", ".heic", ".heif", ".webp", ".tif", ".tiff"]);
const NEEDS_SIPS = new Set([".heic", ".heif"]); // sharp's prebuilt binaries can't decode HEIC; macOS sips can

export interface InboxFolder {
  pattern: string;
  path?: string;
  /** path with the home folder shown as ~ and cloud account names hidden, for display. */
  display?: string;
  exists: boolean;
}

export interface InboxPhoto {
  id: string;
  name: string;
  folder: string;
  size: number;
  /** When the photo was taken (from its metadata), else file time; ISO date. */
  takenAt: string;
}

/** Expand "~" and a single "*" wildcard per path segment. Relative paths are relative to the hub. */
async function expand(pattern: string): Promise<string[]> {
  const abs = resolve(ROOT, pattern.replace(/^~(?=\/|$)/, homedir()));
  const parts = abs.split(sep);
  let paths = [parts[0] || sep];
  for (const part of parts.slice(1)) {
    if (!part.includes("*")) {
      paths = paths.map((p) => join(p, part));
      continue;
    }
    const re = new RegExp(`^${part.split("*").map((s) => s.replace(/[.+?^${}()|[\]\\]/g, "\\$&")).join(".*")}$`);
    const next: string[] = [];
    for (const p of paths) for (const e of await readdir(p).catch(() => [] as string[])) if (re.test(e)) next.push(join(p, e));
    paths = next;
  }
  return paths;
}

export async function inboxFolders(): Promise<InboxFolder[]> {
  const out: InboxFolder[] = [];
  for (const pattern of loadData().settings.inbox.folders) {
    const found = await expand(pattern);
    if (!found.length) out.push({ pattern, exists: false });
    for (const path of found)
      out.push({ pattern, path, display: path.replace(homedir(), "~").replace(/(CloudStorage\/[^-/]+-)[^/]+/, "$1…"), exists: existsSync(path) });
  }
  return out;
}

const idOf = (path: string) => Buffer.from(path).toString("base64url");

/** Map an id from the browser back to a file, refusing anything outside the inbox folders. */
async function pathOf(id: string): Promise<string> {
  const path = resolve(Buffer.from(id, "base64url").toString());
  const roots = (await inboxFolders()).filter((f) => f.exists).map((f) => f.path!);
  const inside = roots.some((r) => dirname(path) === r);
  if (!inside || !IMAGE_EXT.has(extname(path).toLowerCase()) || !existsSync(path)) throw new Error("photo not found in the inbox");
  return path;
}

async function takenAt(path: string, fallback: Date): Promise<string> {
  // sips reads capture dates from every format macOS knows (including HEIC). "creation: 2024:08:21 10:00:00"
  const r = await run("sips", ["-g", "creation", path]);
  const m = r.stdout.match(/creation: (\d{4}):(\d{2}):(\d{2})/);
  return m ? `${m[1]}-${m[2]}-${m[3]}` : fallback.toISOString().slice(0, 10);
}

export async function listInbox(): Promise<{ folders: InboxFolder[]; photos: InboxPhoto[] }> {
  const folders = await inboxFolders();
  const photos: InboxPhoto[] = [];
  for (const f of folders.filter((f) => f.exists)) {
    for (const name of await readdir(f.path!)) {
      if (name.startsWith(".") || !IMAGE_EXT.has(extname(name).toLowerCase())) continue;
      const path = join(f.path!, name);
      const st = await stat(path);
      if (!st.isFile()) continue;
      photos.push({ id: idOf(path), name, folder: f.pattern, size: st.size, takenAt: await takenAt(path, st.mtime) });
    }
  }
  photos.sort((a, b) => a.takenAt.localeCompare(b.takenAt) || a.name.localeCompare(b.name));
  return { folders, photos };
}

/** A small JPEG preview for the dashboard (cached in build/thumbs). */
export async function inboxThumb(id: string): Promise<Buffer> {
  const path = await pathOf(id);
  const st = await stat(path);
  const key = createHash("sha1").update(`${path}:${st.mtimeMs}`).digest("hex");
  const out = join(THUMB_CACHE, `${key}.jpg`);
  if (!existsSync(out)) {
    await mkdir(THUMB_CACHE, { recursive: true });
    await runOk("sips", ["-s", "format", "jpeg", "-Z", "480", path, "--out", out]);
  }
  return readFile(out);
}

/** Decode any supported photo into a sharp pipeline, auto-rotated, with no metadata carried over. */
async function load(path: string): Promise<{ img: Sharp; cleanup: () => Promise<void> }> {
  if (!NEEDS_SIPS.has(extname(path).toLowerCase())) return { img: sharp(path).rotate(), cleanup: async () => {} };
  const tmp = join(tmpdir(), `hub-${createHash("sha1").update(path).digest("hex")}.jpg`);
  await runOk("sips", ["-s", "format", "jpeg", "-s", "formatOptions", "best", path, "--out", tmp]);
  return { img: sharp(tmp).rotate(), cleanup: () => rm(tmp, { force: true }) };
}

const slug = (s: string) => s.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) || "event";

export function eventId(title: string, date: string): string {
  return `${date.slice(0, 7)}-${slug(title)}`;
}

export interface AssignRequest {
  ids: string[];
  /** Existing event id, or a new event to create. */
  eventId?: string;
  newEvent?: { title: string; date: string; location?: string };
}

/**
 * Process photos into an event: write media/events/<id>/<id>-N.jpg (web size) and thumbs/, add them
 * to data/events.yaml (creating the event if asked), and move the originals to <inbox>/Processed/.
 */
export async function assignPhotos(req: AssignRequest): Promise<{ event: EventT; added: number }> {
  const { settings } = loadData();
  const path = dataPath("events");
  const source = existsSync(path) ? await readFile(path, "utf8") : "";
  const events = (parse(source) as EventT[] | null) ?? [];

  let event = events.find((e) => e.id === req.eventId);
  if (!event) {
    if (!req.newEvent?.title || !req.newEvent.date) throw new Error("choose an event, or give the new event a title and date");
    let id = eventId(req.newEvent.title, req.newEvent.date);
    while (events.some((e) => e.id === id)) id += "-2";
    // Key order here is the order they appear in events.yaml.
    event = { id, date: req.newEvent.date, title: req.newEvent.title, ...(req.newEvent.location ? { location: req.newEvent.location } : {}), photos: [] } as unknown as EventT;
    events.unshift(event);
  }

  event.photos ??= [];
  const dir = join(MEDIA_DIR, event.id);
  await mkdir(join(dir, "thumbs"), { recursive: true });
  const taken = new Set((await readdir(dir)).filter((f) => f.endsWith(".jpg")));
  let n = taken.size + 1;
  const sources = await Promise.all(req.ids.map(pathOf));

  for (const src of sources) {
    while (taken.has(`${event.id}-${n}.jpg`)) n++;
    const name = `${event.id}-${n}.jpg`;
    taken.add(name);
    const { img, cleanup } = await load(src);
    try {
      // sharp drops EXIF/GPS/XMP by default; .rotate() above bakes in the camera orientation first.
      const full = img.clone().resize({ width: settings.inbox.maxSize, height: settings.inbox.maxSize, fit: "inside", withoutEnlargement: true });
      await full.jpeg({ quality: settings.inbox.quality, mozjpeg: true }).toFile(join(dir, name));
      await img.clone().resize({ width: 600, height: 600, fit: "inside", withoutEnlargement: true }).jpeg({ quality: 78, mozjpeg: true }).toFile(join(dir, "thumbs", name));
    } finally {
      await cleanup();
    }
    event.photos.push({ file: `${event.id}/${name}` });
    // Keep the original, out of the way.
    const done = join(dirname(src), "Processed");
    await mkdir(done, { recursive: true });
    let dest = join(done, basename(src));
    if (existsSync(dest)) dest = join(done, `${Date.now()}-${basename(src)}`);
    await rename(src, dest);
  }
  if (!event.photos.some((p) => p.cover) && event.photos[0]) event.photos[0].cover = true;

  await writeFile(path, updateYaml(source, events));
  return { event, added: sources.length };
}

/** Serve a processed photo (or its thumbnail) for dashboard previews. */
export async function mediaFile(rel: string): Promise<Buffer> {
  const path = resolve(MEDIA_DIR, rel);
  if (!path.startsWith(MEDIA_DIR + sep) || extname(path) !== ".jpg") throw new Error("not found");
  return readFile(path);
}
