"""Scratch slicer: per-section spans from registry dumps. Gitignored helper."""
import sys, importlib.util, os, re, difflib
sys.path.insert(0, 'tools/extract')
spec = importlib.util.spec_from_file_location('rx', 'tools/extract/rules-xgte-tasha.py')
rx = importlib.util.module_from_spec(spec); spec.loader.exec_module(rx)

def ishead(t):
    letters = [c for c in t if c.isalpha()]
    if len(letters) < 4:
        return False
    return sum(1 for c in letters if c.isupper()) / len(letters) >= 0.7

ns = lambda t: re.sub(r'[^A-Z0-9]', '', rx.norm_title(t))
heads = {}
for e in rx.REG:
    heads.setdefault(e['book'], {})[ns(e['title'])] = e['id']

def own_match(line_ns, title_ns):
    if line_ns == title_ns:
        return True
    if title_ns.startswith(line_ns) and len(line_ns) >= 12:
        return True
    if len(line_ns) >= 12 and difflib.SequenceMatcher(None, line_ns, title_ns).ratio() >= 0.9:
        return True
    return False

d = 'tools/extract/_scratch/xgterules'
only = set(sys.argv[1:])

def head_lines(body, i):
    m = re.match(r'\[p\d+ s[\d.]+B?\] (.*)', body[i])
    if not m or not ishead(m.group(1)):
        return []
    out = [ns(m.group(1))]
    if i + 1 < len(body):
        m2 = re.match(r'\[p\d+ s[\d.]+B?\] (.*)', body[i + 1])
        if m2 and ishead(m2.group(1)):
            out.append(out[0] + ns(m2.group(1)))
    return out

bad = []
for e in rx.REG:
    if only and e['id'] not in only:
        continue
    raw = open(os.path.join(d, e['id'] + '.txt'), encoding='utf-8').read().split('\n')
    body = raw[1:]
    tn = ns(e['title'])
    si = None
    for i in range(len(body)):
        cands = head_lines(body, i)
        if not cands:
            # sentence-case exact fallback for sub-heads like "Minor and Major Items."
            m = re.match(r'\[p\d+ s[\d.]+B?\] (.*)', body[i])
            if m and ns(m.group(1)) == tn:
                si = i
                break
            continue
        if any(own_match(c, tn) for c in cands):
            # two-line combined match: anchor on first line
            si = i
            break
    cut = len(body)
    if si is not None:
        for i in range(si + 1, len(body)):
            cands = head_lines(body, i)
            if cands and any(c in heads[e['book']] for c in cands):
                cut = i
                break
        seg = body[si:cut]
    else:
        seg = body
        si = -1
    open(os.path.join(d, e['id'] + '.slice.txt'), 'w', encoding='utf-8').write(
        f"# {e['title']} slice lines {si}-{cut}\n" + '\n'.join(seg) + '\n')
    if si == -1 or cut - si < 3:
        bad.append((e['id'], si))
print('bad:', bad)
