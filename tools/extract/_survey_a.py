import json
by={json.loads(l)['page']:json.loads(l) for l in open('raw/volo-s-guide-to-monsters/pages.jsonl',encoding='utf-8')}
for pg in range(122,161):
    p=by[pg]
    print(f"===== PAGE {pg}")
    for i,b in enumerate(p['blocks']):
        t=b['text'].replace('\n',' | ')
        print(f" {i:02d} s={b['size']:.1f} b={int(b['bold'])} {t[:110]}")
