"""Prints one line per data unit: entries / expected / missing names, plus whether authored summaries exist.
Usage: python tools/status.py   (run from the dungeon-gm root). Read-only. A unit with expected == 0 is NOT done."""
import glob, json, os

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
rows = []
for path in sorted(glob.glob(os.path.join(ROOT, "data", "*", "*.json"))):
    with open(path, encoding="utf-8") as f:
        doc = json.load(f)
    if "entries" not in doc:
        continue
    unit = doc["unit"]
    names = {(e.get("name") or e.get("title") or e.get("id") or "").lower() for e in doc["entries"]}
    missing = [n for n in doc["expected"] if n.lower() not in names]
    has_summ = os.path.exists(os.path.join(ROOT, "tools", "extract", "summaries", unit + ".json"))
    flag = "OK " if doc["expected"] and not missing and has_summ else "TODO"
    rows.append((flag, f"{doc['category']}/{unit}", len(doc["entries"]), len(doc["expected"]), len(missing), has_summ))
for flag, unit, n, e, m, s in rows:
    print(f"{flag} {unit:48} entries={n:5} expected={e:5} missing={m:4} summaries={'yes' if s else 'NO'}")
print(f"{sum(r[0] == 'OK ' for r in rows)}/{len(rows)} units look complete")
