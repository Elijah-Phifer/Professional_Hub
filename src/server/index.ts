import { Hono, type Context } from "hono";
import { serve } from "@hono/node-server";
import { serveStatic } from "@hono/node-server/serve-static";
import { existsSync, readFileSync } from "node:fs";
import { writeFile, rename, readFile, stat } from "node:fs/promises";
import { join, relative } from "node:path";
import { spawn } from "node:child_process";
import { parse } from "yaml";
import { z } from "zod";
import { files, optionalFiles, type FileName } from "../lib/schema.ts";
import { ROOT, dataPath, validateFile, loadData, DataError } from "../lib/data.ts";
import { updateYaml } from "../lib/yaml-write.ts";
import { buildCv, pdfPath, type Variant, type BuildResult } from "../cv/build.ts";
import { siteStatus, previewSite, publishSite } from "../site/publish.ts";
import { listInbox, inboxThumb, assignPhotos, mediaFile, type AssignRequest } from "../media/inbox.ts";
import { searchAuthors, findNewWorks, addWork, setAuthor, ignoreWork, type WorkCandidate } from "../pubs/openalex.ts";
import { parseLinkedIn } from "../lib/linkedin.ts";

const PORT = Number(process.env.HUB_PORT ?? 4321);
const HOST = "127.0.0.1";
const app = new Hono();

/**
 * This server can write your files and push to GitHub, so it only answers this machine:
 * it binds to 127.0.0.1, rejects foreign Host headers (DNS rebinding), and requires a custom
 * header on writes, which a web page on another site cannot send without a CORS preflight we never grant.
 */
/**
 * Lifecycle: the server stops itself once no dashboard tab has been open for IDLE_MINUTES
 * (open tabs ping /api/ping every minute), or immediately via the dashboard's Quit button.
 * HUB_IDLE_MINUTES=0 keeps it running until Ctrl+C.
 */
const IDLE_MINUTES = Number(process.env.HUB_IDLE_MINUTES ?? 5);
let lastSeen = Date.now();
let inFlight = 0;
function stop(reason: string) {
  console.log(`Professional Hub stopped (${reason}).`);
  process.exit(0);
}
if (IDLE_MINUTES > 0)
  setInterval(() => {
    if (inFlight === 0 && Date.now() - lastSeen > IDLE_MINUTES * 60_000) stop(`no dashboard open for ${IDLE_MINUTES} min`);
  }, 15_000).unref();

app.use("/api/*", async (c, next) => {
  const host = c.req.header("host") ?? "";
  if (host !== `127.0.0.1:${PORT}` && host !== `localhost:${PORT}`) return c.json({ error: "forbidden host" }, 403);
  if (c.req.method !== "GET" && c.req.header("x-hub") !== "1") return c.json({ error: "missing x-hub header" }, 403);
  lastSeen = Date.now();
  inFlight++;
  try {
    await next();
  } finally {
    inFlight--;
    lastSeen = Date.now();
  }
});

app.get("/api/ping", (c) => c.json({ ok: true, idleMinutes: IDLE_MINUTES }));
app.post("/api/quit", (c) => {
  setTimeout(() => stop("Quit from the dashboard"), 200);
  return c.json({ ok: true });
});

const isFile = (name: string): name is FileName => Object.hasOwn(files, name);

function errorBody(e: unknown) {
  if (e instanceof DataError) return { error: "Some data files have problems", problems: e.problems };
  return { error: (e as Error).message };
}

let lastBuild: (BuildResult & { at: string }) | { error: string; problems?: string[]; at: string } | null = null;

async function rebuild() {
  try {
    lastBuild = { ...(await buildCv()), at: new Date().toISOString() };
  } catch (e) {
    lastBuild = { ...errorBody(e), at: new Date().toISOString() };
  }
  return lastBuild;
}

// ---- data ---------------------------------------------------------------------------------

app.get("/api/meta", (c) =>
  c.json({
    files: (Object.keys(files) as FileName[]).map((name) => ({
      name,
      optional: optionalFiles.has(name),
      exists: existsSync(dataPath(name)),
      schema: z.toJSONSchema(files[name] as z.ZodType, { io: "input", unrepresentable: "any" }),
    })),
  }),
);

app.get("/api/data/:name", async (c) => {
  const name = c.req.param("name");
  if (!isFile(name)) return c.json({ error: "unknown file" }, 404);
  const path = dataPath(name);
  if (!existsSync(path)) return c.json({ value: null, exists: false });
  return c.json({ value: parse(await readFile(path, "utf8")) ?? null, exists: true });
});

app.put("/api/data/:name", async (c) => {
  const name = c.req.param("name");
  if (!isFile(name)) return c.json({ error: "unknown file" }, 404);
  const { value } = await c.req.json<{ value: unknown }>();
  const check = validateFile(name, value);
  if (check.problems.length) return c.json({ error: "Not saved: please fix these first", problems: check.problems }, 400);

  const path = dataPath(name);
  const before = existsSync(path) ? await readFile(path, "utf8") : "";
  const after = updateYaml(before, value);
  if (after !== before) {
    // Write-then-rename so a crash can never leave a half-written data file.
    await writeFile(`${path}.tmp`, after);
    await rename(`${path}.tmp`, path);
  }

  // Cross-file problems (e.g. a publication group missing from settings) don't block saving.
  let warnings: string[] = [];
  try {
    loadData();
  } catch (e) {
    if (e instanceof DataError) warnings = e.problems;
  }
  return c.json({ ok: true, changed: after !== before, warnings });
});

// ---- CV -----------------------------------------------------------------------------------

app.post("/api/cv/build", async (c) => {
  const r = await rebuild();
  return c.json(r, "error" in r ? 500 : 200);
});

app.get("/api/cv/last", (c) => c.json(lastBuild));

app.get("/api/cv/:variant{(public|private)\\.pdf}", async (c) => {
  const variant = c.req.param("variant").replace(".pdf", "") as Variant;
  let path: string;
  try {
    path = pdfPath(variant);
  } catch (e) {
    return c.json(errorBody(e), 500);
  }
  if (!existsSync(path)) return c.json({ error: "not built yet" }, 404);
  return c.body(await readFile(path), 200, { "content-type": "application/pdf", "cache-control": "no-store" });
});

// ---- website ------------------------------------------------------------------------------

app.get("/api/site/status", async (c) => {
  try {
    return c.json(await siteStatus({ fetch: c.req.query("fetch") === "1" }));
  } catch (e) {
    return c.json(errorBody(e), 500);
  }
});

app.post("/api/site/preview", async (c) => {
  try {
    return c.json(await previewSite());
  } catch (e) {
    return c.json(errorBody(e), 500);
  }
});

app.post("/api/site/publish", async (c) => {
  const { message } = await c.req.json<{ message?: string }>().catch(() => ({ message: undefined }));
  try {
    return c.json(await publishSite(message));
  } catch (e) {
    return c.json(errorBody(e), 500);
  }
});

// ---- photos -------------------------------------------------------------------------------

const wrap = (fn: (c: Context) => Promise<Response>) => async (c: Context) => {
  try {
    return await fn(c);
  } catch (e) {
    return c.json(errorBody(e), 500);
  }
};

app.get("/api/inbox", wrap(async (c) => c.json(await listInbox())));

app.get("/api/inbox/thumb/:id", wrap(async (c) => c.body(new Uint8Array(await inboxThumb(c.req.param("id") ?? "")), 200, { "content-type": "image/jpeg", "cache-control": "max-age=3600" })));

app.post("/api/inbox/assign", wrap(async (c) => {
  const r = await assignPhotos(await c.req.json<AssignRequest>());
  rebuild(); // keep the CV/preview in step (events don't change the CV, but data did)
  return c.json(r);
}));

app.get("/api/media/*", wrap(async (c) => {
  const rel = decodeURIComponent(c.req.path.replace(/^\/api\/media\//, ""));
  return c.body(new Uint8Array(await mediaFile(rel)), 200, { "content-type": "image/jpeg", "cache-control": "no-cache" });
}));

// ---- LinkedIn & publications ----------------------------------------------------------------

app.get("/api/linkedin/parse", (c) => c.json(parseLinkedIn(c.req.query("url") ?? "")));

app.get("/api/pubs/authors", wrap(async (c) => c.json(await searchAuthors(c.req.query("name") ?? ""))));
app.post("/api/pubs/author", wrap(async (c) => {
  await setAuthor((await c.req.json<{ id: string }>()).id);
  return c.json({ ok: true });
}));
app.post("/api/pubs/check", wrap(async (c) => c.json(await findNewWorks())));
app.post("/api/pubs/add", wrap(async (c) => {
  const { candidate, group } = await c.req.json<{ candidate: WorkCandidate; group: string }>();
  const id = await addWork(candidate, group);
  rebuild();
  return c.json({ id });
}));
app.post("/api/pubs/ignore", wrap(async (c) => {
  await ignoreWork((await c.req.json<{ openalex: string }>()).openalex);
  return c.json({ ok: true });
}));

// ---- overview -----------------------------------------------------------------------------

app.get("/api/status", async (c) => {
  let blindMode: boolean | null = null;
  let problems: string[] = [];
  try {
    blindMode = loadData().settings.blindMode;
  } catch (e) {
    if (e instanceof DataError) problems = e.problems;
  }
  const pdf = existsSync(join(ROOT, "dist")) ? await stat(pdfPath("private")).catch(() => null) : null;
  return c.json({ blindMode, problems, pdfBuiltAt: pdf?.mtime.toISOString() ?? null, lastBuild });
});

// ---- dashboard UI -------------------------------------------------------------------------

const UI = join(ROOT, "dashboard", "dist");
app.use("/*", serveStatic({ root: relative(process.cwd(), UI) }));
app.get("*", (c) =>
  existsSync(join(UI, "index.html"))
    ? c.html(readFileSync(join(UI, "index.html"), "utf8"))
    : c.text("Dashboard UI not built. Run `npm run dashboard`.", 503),
);

serve({ fetch: app.fetch, port: PORT, hostname: HOST }, () => {
  const url = `http://localhost:${PORT}`;
  console.log(`Professional Hub dashboard: ${url}   (Ctrl+C to stop)`);
  if (!process.argv.includes("--no-open")) spawn("open", [url], { stdio: "ignore", detached: true }).unref();
});
