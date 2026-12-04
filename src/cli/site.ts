import { previewSite, publishSite } from "../site/publish.ts";
import { DataError } from "../lib/data.ts";

// Usage:
//   npm run site                         rebuild CV + regenerate site files, show what changed
//   npm run site -- --publish ["msg"]    ...then commit the hub-owned files and push (goes live)
const args = process.argv.slice(2);

try {
  if (args[0] === "--publish") {
    const r = await publishSite(args[1]);
    console.log(r.committed ? `✓ published ${r.commit}: ${r.message}\n  ${r.files.join("\n  ")}` : `✓ ${r.message}`);
  } else {
    const r = await previewSite();
    console.log(`Website repo: ${r.repo} (${r.branch}${r.behind ? `, ${r.behind} behind GitHub` : ""})`);
    console.log(r.changes.length ? `Changes the hub would publish:\n  ${r.changes.join("\n  ")}` : "No changes: the website is up to date.");
    if (r.otherChanges.length) console.log(`Your own uncommitted edits (never touched by the hub):\n  ${r.otherChanges.join("\n  ")}`);
    if (r.changes.length) console.log("\nRun `npm run site -- --publish` to commit and push these.");
  }
} catch (e) {
  console.error(e instanceof DataError ? `✗ data problems:\n${e.message}` : `✗ ${(e as Error).message}`);
  process.exit(1);
}
