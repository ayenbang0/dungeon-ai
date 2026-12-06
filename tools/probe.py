import pymupdf, glob, os, sys
root = r"C:/Users/welov/Desktop/Projects/games/DnD-Books-main"
for p in sorted(glob.glob(root + "/**/*.pdf", recursive=True)):
    d = pymupdf.open(p)
    n = d.page_count
    sample = [i for i in range(0, n, max(1, n // 25))]
    chars = sum(len(d[i].get_text()) for i in sample)
    print(f"{os.path.basename(p)[:60]:60} pages={n:4} avg_chars_sampled={chars//len(sample):5}")
