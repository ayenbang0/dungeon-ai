/** Usage: npx tsx tools/validate_characteristics.ts
 * Validates data/backgrounds/characteristics.json:
 * - loads it with zod (traits/ideals/bonds/flaws tables keyed by background name)
 * - asserts every key exists in data/backgrounds/*.json (entries or expected names)
 * - asserts every string is non-empty with no obvious OCR junk (no `|`, no `}`, no digits-only)
 * - prints the list of backgrounds that have NO entry
 * Exits 1 on unknown keys, schema violations, or OCR junk. Missing entries are
 * reported but do not fail (some books' tables are undecodable from OCR).
 */
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { z } from "zod";

const dir = "data/backgrounds";

const idealSchema = z.object({
  text: z.string(),
  alignment: z.string(),
});

const entrySchema = z.object({
  traits: z.array(z.string()).min(1),
  ideals: z.array(idealSchema).min(1),
  bonds: z.array(z.string()).min(1),
  flaws: z.array(z.string()).min(1),
});

const fileSchema = z.record(z.string(), entrySchema);

function isJunk(s: string): string | null {
  const t = s.trim();
  if (!t) return "empty string";
  if (/\|/.test(s)) return "contains `|`";
  if (/[{}]/.test(s)) return "contains brace";
  if (/^\d+$/.test(t)) return "digits-only";
  return null;
}

let bad = 0;

// Collect known background names from every unit file in data/backgrounds/.
const known = new Set<string>();
const unitFiles = readdirSync(dir).filter(
  (f) => f.endsWith(".json") && f !== "characteristics.json",
);
if (!unitFiles.length) {
  console.error(`No unit files found in ${dir}/`);
  process.exit(1);
}
for (const f of unitFiles) {
  const unit = JSON.parse(readFileSync(join(dir, f), "utf8")) as {
    entries?: Array<{ name?: string }>;
    expected?: string[];
  };
  for (const e of unit.entries ?? []) if (e?.name) known.add(e.name);
  for (const n of unit.expected ?? []) known.add(n);
}

const raw = JSON.parse(readFileSync(join(dir, "characteristics.json"), "utf8"));
const parsed = fileSchema.safeParse(raw);
if (!parsed.success) {
  console.error("Schema errors:");
  for (const issue of parsed.error.issues) {
    console.error(` - ${issue.path.join(".")}: ${issue.message}`);
  }
  process.exit(1);
}

for (const [name, entry] of Object.entries(parsed.data)) {
  if (!known.has(name)) {
    console.error(`Unknown background key: ${JSON.stringify(name)} (not in ${dir}/*.json)`);
    bad++;
  }
  const check = (label: string, s: string) => {
    const reason = isJunk(s);
    if (reason) {
      console.error(`Junk in ${JSON.stringify(name)} ${label}: ${reason}: ${JSON.stringify(s.slice(0, 80))}`);
      bad++;
    }
  };
  for (const [i, s] of entry.traits.entries()) check(`traits[${i}]`, s);
  for (const [i, s] of entry.bonds.entries()) check(`bonds[${i}]`, s);
  for (const [i, s] of entry.flaws.entries()) check(`flaws[${i}]`, s);
  for (const [i, ideal] of entry.ideals.entries()) {
    check(`ideals[${i}].text`, ideal.text);
    const a = ideal.alignment.trim();
    if (!a) {
      console.error(`Junk in ${JSON.stringify(name)} ideals[${i}].alignment: empty`);
      bad++;
    }
  }
}

const missing = [...known].filter((n) => !(n in parsed.data)).sort();
const have = Object.keys(parsed.data).length;
console.log(`${have} backgrounds have tables, ${missing.length} missing of ${known.size} known.`);
if (missing.length) console.log(`MISSING (${missing.length}): ${missing.join(" | ")}`);

process.exit(bad ? 1 : 0);
