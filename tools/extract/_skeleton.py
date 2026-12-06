import importlib.util, json, re, sys
spec = importlib.util.spec_from_file_location("M", "tools/extract/monsters-adventures.py")
M = importlib.util.module_from_spec(spec); spec.loader.exec_module(M)

def book_seq(book):
    first, last = M.RANGES[book]
    st = M.streams(book, first, last)
    seq = [(b["page"], c, i, b) for c in (0, 1) for i, b in enumerate(st[c])]
    seq.sort(key=lambda x: (x[0], x[1], x[2]))
    return [x[3] for x in seq]

def norm(s):
    return re.sub(r"[^a-z]", "", s.lower())

def entries_for_book(book, census_names):
    seq = book_seq(book)
    want = [(n, p) for n, (d, b, p) in census_names.items() if b == book]
    starts = []
    for name, page in sorted(want, key=lambda x: x[1]):
        pass
    return seq

if __name__ == "__main__":
    census, per_book = M.heading_census()
    out = {}
    for book in M.BOOKS:
        seq = book_seq(book)
        titles = sorted([(d, p) for k, (d, b, p) in census.items() if b == book], key=lambda x: x[1])
        idx = []
        cursor = 0
        for d, p in titles:
            key = norm(d)
            found = None
            for j in range(cursor, len(seq)):
                tj = norm(seq[j]["text"])
                if tj.startswith(key) or (key and key in tj[:len(key)+20] and len(tj) < len(key) + 20):
                    ctx = " ".join(seq[k]["text"] for k in range(j, min(j + 4, len(seq))))
                    if M.is_type_line(ctx) or re.search(r"Armor Class", ctx):
                        found = j
                        break
            if found is None:
                out.setdefault("_missing", []).append([book, d, p])
                continue
            idx.append((found, d, p))
            cursor = found + 1
        for n, (j, d, p) in enumerate(idx):
            end = idx[n + 1][0] if n + 1 < len(idx) else len(seq)
            text = "\n".join(seq[k]["text"] for k in range(j, end))
            out.setdefault(book, []).append({"name": d, "page": p, "text": text})
    json.dump(out, open("/tmp/skeleton.json", "w", encoding="utf-8"), ensure_ascii=False, indent=1)
    for b in M.BOOKS:
        print(b, len(out.get(b, [])))
    print("missing", out.get("_missing"))
