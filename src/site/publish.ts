import { loadData } from "../lib/data.ts";
import { run, runOk } from "../lib/proc.ts";
import { buildCv } from "../cv/build.ts";
import { generateSite, managedPaths, siteRepo } from "./generate.ts";

const git = (repo: string, ...args: string[]) => runOk("git", args, { cwd: repo });

export interface SiteStatus {
  repo: string;
  /** The live site's URL (profile.links.website). */
  siteUrl?: string;
  branch: string;
  /** Commits on the remote you don't have / local commits not yet pushed (as of the last fetch). */
  behind: number;
  ahead: number;
  /** Hub-owned files that differ from the last commit, as `git status --porcelain` lines. */
  changes: string[];
  /** Changes in files the hub does NOT own (your own edits in the site repo). */
  otherChanges: string[];
}

async function upstreamCounts(repo: string): Promise<{ ahead: number; behind: number }> {
  const r = await run("git", ["rev-list", "--left-right", "--count", "HEAD...@{u}"], { cwd: repo });
  if (r.code !== 0) return { ahead: 0, behind: 0 };
  const [ahead, behind] = r.stdout.trim().split(/\s+/).map(Number);
  return { ahead: ahead ?? 0, behind: behind ?? 0 };
}

export async function siteStatus(opts: { fetch?: boolean } = {}): Promise<SiteStatus> {
  const data = loadData();
  const repo = siteRepo(data);
  if (opts.fetch) await run("git", ["fetch", "--quiet"], { cwd: repo });
  const paths = managedPaths(data);
  const branch = (await git(repo, "rev-parse", "--abbrev-ref", "HEAD")).trim();
  const lines = (s: string) => s.split("\n").filter(Boolean);
  const changes = lines(await git(repo, "status", "--porcelain", "--untracked-files=all", "--", ...paths));
  const all = lines(await git(repo, "status", "--porcelain", "--untracked-files=all"));
  const owned = new Set(changes);
  const siteUrl = data.profile.links.website;
  return { repo, siteUrl, branch, ...(await upstreamCounts(repo)), changes, otherChanges: all.filter((l) => !owned.has(l)) };
}

/** Rebuild the CV, regenerate the site files, and report what would change (nothing is committed). */
export async function previewSite(): Promise<SiteStatus & { diff: string }> {
  await buildCv();
  await generateSite(loadData());
  const status = await siteStatus();
  const data = loadData();
  // --intent-to-add lets new files show up in the diff too; it only marks paths, it stages no content.
  await run("git", ["add", "--intent-to-add", "--", ...managedPaths(data)], { cwd: status.repo });
  const diff = await git(status.repo, "diff", "--no-color", "--", ...managedPaths(data).filter((p) => !p.endsWith(".pdf")));
  return { ...status, diff: diff.length > 60_000 ? diff.slice(0, 60_000) + "\n… (diff truncated)" : diff };
}

export interface PublishResult {
  committed: boolean;
  commit?: string;
  message: string;
  files: string[];
}

/**
 * Bring the site repo up to date, regenerate, commit only hub-owned paths, and push.
 * Your own uncommitted edits elsewhere in the site repo are never staged.
 */
export async function publishSite(message?: string): Promise<PublishResult> {
  const data = loadData();
  const repo = siteRepo(data);
  const paths = managedPaths(data);

  await git(repo, "fetch", "--quiet");
  const { behind } = await upstreamCounts(repo);
  if (behind > 0) {
    // Hub-owned files are regenerated anyway, so reset them before fast-forwarding to avoid conflicts.
    await run("git", ["reset", "--quiet", "--", ...paths], { cwd: repo });
    await run("git", ["checkout", "HEAD", "--", ...paths], { cwd: repo });
    await run("git", ["clean", "-fdq", "--", ...paths], { cwd: repo });
    const ff = await run("git", ["merge", "--ff-only", "@{u}"], { cwd: repo });
    if (ff.code !== 0)
      throw new Error(`the website repo has diverged from GitHub; resolve it in ${repo} first:\n${ff.stderr.trim()}`);
  }

  await buildCv();
  await generateSite(loadData());
  await git(repo, "add", "-A", "--", ...paths);
  const staged = (await git(repo, "diff", "--cached", "--name-only", "--", ...paths)).split("\n").filter(Boolean);
  if (!staged.length) return { committed: false, message: "website already up to date", files: [] };

  const msg = message?.trim() || `Update from Professional Hub (${new Date().toISOString().slice(0, 10)})`;
  // Path-limited commit: anything else you had staged in the site repo stays staged, uncommitted.
  await git(repo, "commit", "--quiet", "-m", msg, "--", ...paths);
  await git(repo, "push", "--quiet");
  const commit = (await git(repo, "rev-parse", "--short", "HEAD")).trim();
  return { committed: true, commit, message: msg, files: staged };
}
