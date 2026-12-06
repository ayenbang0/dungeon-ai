/** Usage: npx tsx tools/validate_unit.ts data/<category>/<unit>.json
 *  Validates a unit file against src/data/schema.ts and reports expected names with no matching entry.
 *  Exits 1 on any schema error or missing expected name. */
import { readFileSync } from "node:fs";
import { parseUnitFile, normalizeName, entryNames } from "../src/data/schema.js";

let bad = 0;
for (const path of process.argv.slice(2)) {
  const unit = parseUnitFile(JSON.parse(readFileSync(path, "utf8")));
  const have = new Set(unit.entries.flatMap((e) => entryNames(e).map(normalizeName)));
  const missing = unit.expected.filter((n) => !have.has(normalizeName(n)));
  console.log(`${path}: ${unit.entries.length} entries, ${unit.expected.length} expected, ${missing.length} missing`);
  if (missing.length) { bad++; console.log("  MISSING:", missing.join(" | ")); }
}
process.exit(bad ? 1 : 0);
