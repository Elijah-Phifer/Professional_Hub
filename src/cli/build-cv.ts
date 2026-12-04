import { relative } from "node:path";
import { buildCv } from "../cv/build.ts";
import { ROOT, DataError } from "../lib/data.ts";

// Usage: npm run cv [-- --no-compile] [-- --blind | --no-blind]
const args = new Set(process.argv.slice(2));
const blind = args.has("--blind") ? true : args.has("--no-blind") ? false : undefined;

try {
  const r = await buildCv({ compile: !args.has("--no-compile"), blind });
  console.log(`✓ CV built (blind mode: ${r.blind ? "ON" : "off"}, ${(r.ms / 1000).toFixed(1)}s)`);
  if (r.pdfs.public) console.log(`  public:  ${relative(ROOT, r.pdfs.public)}   (website + repo)`);
  if (r.pdfs.private) console.log(`  private: ${relative(ROOT, r.pdfs.private)}   (with phone + references; git-ignored)`);
  for (const w of r.warnings) console.log(`  ⚠ ${w}`);
} catch (e) {
  console.error(e instanceof DataError ? `✗ data problems:\n${e.message}` : `✗ ${(e as Error).message}`);
  process.exit(1);
}
