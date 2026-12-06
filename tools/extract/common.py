"""Shared helpers for unit extractors. Reads raw/<book>/pages.jsonl (made by tools/extract_raw.py).
Contract: pure readers + write_unit; never touches anything outside games/dungeon-gm/."""
import json, os, re
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
RAW = os.path.join(ROOT, "raw")
DATA = os.path.join(ROOT, "data")
SUMMARIES = os.path.join(os.path.dirname(__file__), "summaries")

def pages(book):
    """Returns list of page dicts {page, width, height, blocks:[{bbox,size,bold,font,text}]} (1-based `page`)."""
    with open(os.path.join(RAW, book, "pages.jsonl"), encoding="utf-8") as f:
        return [json.loads(l) for l in f]

def page_blocks_reading_order(page, columns=2):
    """Blocks of one page in reading order: full-width blocks stay in y order, two-column pages are read
    left column top->bottom then right column top->bottom. Splits at page width/2 (blocks whose bbox crosses the
    middle by a wide margin count as full-width). columns=1 disables splitting."""
    bl = page["blocks"]
    if columns == 1:
        return sorted(bl, key=lambda b: (b["bbox"][1], b["bbox"][0]))
    mid = page["width"] / 2
    full = [b for b in bl if b["bbox"][0] < mid - 40 and b["bbox"][2] > mid + 40]
    left = [b for b in bl if b not in full and (b["bbox"][0] + b["bbox"][2]) / 2 < mid]
    right = [b for b in bl if b not in full and b not in left]
    key = lambda b: (b["bbox"][1], b["bbox"][0])
    out = []
    for f in sorted(full, key=key):
        out.append(("F", f))
    # emit: full-width blocks above columns first is not generally right; callers that care use raw bboxes.
    return [b for _, b in out] + sorted(left, key=key) + sorted(right, key=key)

def text(book, first, last, columns=2):
    """Plain text of PDF pages first..last inclusive in column reading order, with '=== PAGE n ===' separators."""
    out = []
    for p in pages(book):
        if first <= p["page"] <= last:
            out.append(f"=== PAGE {p['page']} ===")
            out.extend(b["text"] for b in page_blocks_reading_order(p, columns))
    return "\n".join(out)

def find_pages(book, pattern, flags=re.I):
    """PDF page numbers whose text matches the regex (use to locate chapters, lists and indexes)."""
    rx = re.compile(pattern, flags)
    return [p["page"] for p in pages(book) if rx.search("\n".join(b["text"] for b in p["blocks"]))]

def write_unit(category, unit, books, expected, entries):
    """Writes data/<category>/<unit>.json deterministically (sorted by name, stable key order)."""
    os.makedirs(os.path.join(DATA, category), exist_ok=True)
    key = lambda e: (e.get("name") or e.get("title") or e.get("id") or "").lower()
    doc = {"unit": unit, "category": category, "books": books, "expected": sorted(set(expected), key=str.lower),
           "entries": sorted(entries, key=key)}
    path = os.path.join(DATA, category, unit + ".json")
    with open(path, "w", encoding="utf-8") as f:
        json.dump(doc, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print(f"wrote {path}: {len(entries)} entries, {len(doc['expected'])} expected names")

def load_summaries(unit):
    """Own-words condensed text authored by the extractor agent: tools/extract/summaries/<unit>.json (dict; any shape)."""
    p = os.path.join(SUMMARIES, unit + ".json")
    if not os.path.exists(p): return {}
    with open(p, encoding="utf-8") as f: return json.load(f)
