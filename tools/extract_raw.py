"""Dump every source PDF to raw/<slug>/pages.jsonl (one JSON object per page, with text blocks
carrying bbox/font-size/bold) and raw/<slug>/text.txt (page-delimited plain text).
Contract: reads games/DnD-Books-main (read-only); writes only under games/dungeon-gm/raw/.
Raises if any page yields no text (would require OCR)."""
import pymupdf, glob, os, json, re, sys
ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), ".."))
SRC = os.path.abspath(os.path.join(ROOT, "..", "DnD-Books-main"))
def slug(path):
    s = os.path.splitext(os.path.basename(path))[0]
    s = re.sub(r"^D&D 5E - ", "", s)
    return re.sub(r"[^a-z0-9]+", "-", s.lower()).strip("-")
ONLY = sys.argv[1:]
for p in sorted(glob.glob(SRC + "/**/*.pdf", recursive=True)):
    name = slug(p)
    if ONLY and name not in ONLY: continue
    out = os.path.join(ROOT, "raw", name); os.makedirs(out, exist_ok=True)
    d = pymupdf.open(p); empty = []
    with open(os.path.join(out, "pages.jsonl"), "w", encoding="utf-8") as jf, open(os.path.join(out, "text.txt"), "w", encoding="utf-8") as tf:
        for i, page in enumerate(d):
            blocks = []
            for b in page.get_text("dict")["blocks"]:
                if b.get("type") != 0: continue
                spans = [s for l in b["lines"] for s in l["spans"]]
                if not spans: continue
                text = "\n".join("".join(s["text"] for s in l["spans"]) for l in b["lines"]).strip()
                if not text: continue
                blocks.append({"bbox": [round(x, 1) for x in b["bbox"]], "size": round(spans[0]["size"], 1),
                               "bold": bool(spans[0]["flags"] & 16), "font": spans[0]["font"], "text": text})
            if not blocks: empty.append(i + 1)
            jf.write(json.dumps({"page": i + 1, "width": page.rect.width, "height": page.rect.height, "blocks": blocks}, ensure_ascii=False) + "\n")
            tf.write(f"\n\n=== PAGE {i+1} ===\n" + page.get_text("text", sort=True))
    print(f"{name}: {d.page_count} pages, empty pages: {empty}")
