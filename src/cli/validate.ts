import { loadData, DataError } from "../lib/data.ts";

try {
  const d = loadData();
  console.log(
    `✓ data is valid: ${d.publications.length} publications, ${d.experience.length} positions, ` +
      `${d.education.length} degrees, ${d.projects.length} projects`,
  );
} catch (e) {
  console.error(e instanceof DataError ? `✗ data problems:\n${e.message}` : e);
  process.exit(1);
}
