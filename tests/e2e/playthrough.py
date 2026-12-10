"""
End-to-end playthrough in a real pseudo-terminal: create a hero, explore, win (or survive) a fight, take the stairs down,
save, quit, start the game again and continue the saved run. A small bot reads the rendered screen (unicode glyphs) and
plays: it walks toward visible foes, otherwise toward the stairs, otherwise toward unexplored ground.

Run: python3 tests/e2e/playthrough.py [--seed S] [--verbose]   (uses throwaway save and config dirs; offline narrator)
Exit code 0 when every stage passed.
"""
import argparse, os, sys, tempfile, time

sys.dont_write_bytecode = True
from collections import deque

sys.path.insert(0, os.path.dirname(__file__))
from drive import Game

PASSABLE = set("·╫╌▒░~▫╤╳$>%")
DIRS = {(-1, -1): "7", (0, -1): "8", (1, -1): "9", (-1, 0): "4", (1, 0): "6", (-1, 1): "1", (0, 1): "2", (1, 1): "3"}


def log(*a):
    if ARGS.verbose:
        print(*a, flush=True)


def map_region(text):
    """Returns (cells, width) for the map panel: rows between its top and bottom border, columns inside its side borders."""
    lines = text.split("\n")
    top = next((i for i, l in enumerate(lines) if l.startswith("╭─ Floor") or l.startswith("╭─ Battle")), None)
    if top is None:
        return None
    right = lines[top].find("╮")
    rows = []
    for l in lines[top + 1:]:
        if l.startswith("╰"):
            break
        rows.append(l[1:right].ljust(right - 1))
    return rows[:-1]  # last row is the prompt line


def party_initials(text):
    out = set()
    for l in text.split("\n"):
        seg = l[l.find("╮╭") + 2:] if "╮╭" in l else ""
        if "│" in l and " L" in l:
            parts = l.split("│")
            for p in parts:
                p = p.strip()
                if len(p.split()) >= 2 and p.split()[1].startswith("L") and p.split()[1][1:].isdigit():
                    out.add(p[0].upper())
    return out


def find(rows, ch):
    for y, r in enumerate(rows):
        x = r.find(ch)
        if x != -1:
            return x, y
    return None


def foes(rows, allies):
    out = []
    for y, r in enumerate(rows):
        for x, c in enumerate(r):
            if c.isalpha() and c not in allies:
                out.append((x, y))
    return out


def bfs_step(rows, start, goal_fn, blocked=set(), extra=set()):
    """First step (dx, dy) of a shortest 8-way path from start to any cell where goal_fn is true, over passable glyphs."""
    h = len(rows)
    seen = {start: None}
    q = deque([start])
    while q:
        p = q.popleft()
        if p != start and goal_fn(p):
            while seen[p] != start:
                p = seen[p]
            return (p[0] - start[0], p[1] - start[1])
        for d in DIRS:
            n = (p[0] + d[0], p[1] + d[1])
            if n in seen or not (0 <= n[1] < h and 0 <= n[0] < len(rows[n[1]])):
                continue
            c = rows[n[1]][n[0]]
            if goal_fn(n) or ((c in PASSABLE or n in extra) and n not in blocked):
                seen[n] = p
                q.append(n)
    return None


def cell(rows, p):
    x, y = p
    if 0 <= y < len(rows) and 0 <= x < len(rows[y]):
        return rows[y][x]
    return " "


class Bot:
    def __init__(self, g):
        self.g = g
        self.won_fight = False
        self.descended = False
        self.depth0 = None
        self.steps = 0
        self.allies = set()

    def ally_set(self, t):
        """Party initials, remembered from the exploration screen (the battle screen has no party panel)."""
        got = party_initials(t)
        if got:
            self.allies |= got
        return self.allies | got

    def text(self):
        return self.g.text()

    def handle_overlays(self, t):
        if "[esc] skip all" in t:
            self.g.send("esc", delay=0.25)
            return True
        if "─ Victory" in t or "═ Victory" in t:
            log("victory screen")
            self.won_fight = True
            self.g.send("enter", delay=0.5)
            return True
        if "Ability Score Improvement" in t or "choose your" in t:
            self.g.send("esc", delay=0.4)
            return True
        if "(y/n)" in t or "y/n" in t.split("\n")[-6:][0]:
            self.g.send("y", delay=0.3)
            return True
        return False

    def combat_turn(self, t):
        rows = map_region(t)
        me = find(rows, "@") if rows else None
        if not me:
            self.g.send("e", delay=0.4)
            return
        allies = self.ally_set(t)
        fs = foes(rows, allies)
        if not fs:
            self.g.send("e", delay=0.4)
            return
        near = min(fs, key=lambda f: max(abs(f[0] - me[0]), abs(f[1] - me[1])))
        dist = max(abs(near[0] - me[0]), abs(near[1] - me[1]))
        if dist == 1:
            d = (near[0] - me[0], near[1] - me[1])
            log("attack", d)
            self.g.send(DIRS[d], delay=0.6)
            self.g.pump(0.3)
            t2 = self.text()
            while "[esc] skip all" in t2:
                self.g.send("esc", delay=0.3)
                t2 = self.text()
            if "•Act" not in t2 and "Vex's turn" in t2:
                self.g.send("e", delay=0.4)
            elif "Vex's turn" in t2 and "•Act" in t2:
                self.g.send("e", delay=0.4)  # attack spent or failed: end the turn anyway
            return
        fset = set(fs)
        step = bfs_step(rows, me, lambda p: p in fset)
        if step and " 0 ft" not in t and "cannot reach" not in t:
            log("approach", step)
            before = t
            self.g.send(DIRS[step], delay=0.4)
            if self.text() == before:
                self.g.send("e", delay=0.4)
        else:
            self.g.send("e", delay=0.4)

    def explore_turn(self, t):
        rows = map_region(t)
        if not rows:
            return
        me = find(rows, "@")
        if not me:
            return
        allies = self.ally_set(t)
        fs = [f for f in foes(rows, allies)]
        if fs and not self.won_fight:
            fset = set(fs)
            step = bfs_step(rows, me, lambda p: p in fset, blocked=set())
            if step:
                log("hunt", step)
                self.g.send(DIRS[step], delay=0.3)
                return
        stairs = find(rows, ">")
        if stairs and (self.won_fight or not fs):
            if max(abs(stairs[0] - me[0]), abs(stairs[1] - me[1])) == 0:
                self.g.send(">", delay=1.0)
                return
            mates = set(f for f in foes(rows, set()) if cell(rows, f) in allies)
            step = bfs_step(rows, me, lambda p: p == stairs, extra=mates)
            if step:
                log("to stairs", step)
                self.g.send(DIRS[step], delay=0.3)
                if (me[0] + step[0], me[1] + step[1]) == stairs:
                    self.g.send(">", delay=1.0)
                return

        def frontier(p):
            if cell(rows, p) not in PASSABLE:
                return False
            return any(cell(rows, (p[0] + d[0], p[1] + d[1])) == " " for d in DIRS)

        # Outside combat the leader swaps places with a companion, so companions do not block the way.
        allyset = set(f for f in foes(rows, set()) if cell(rows, f) in allies)
        step = bfs_step(rows, me, frontier, extra=allyset)
        if step:
            log("explore", step)
            self.g.send(DIRS[step], delay=0.3)
        else:
            log("stuck; waiting")
            self.g.send(".", delay=0.3)

    def run(self, max_actions=900):
        for _ in range(max_actions):
            self.g.pump(0.15)
            t = self.text()
            if not self.g.alive:
                raise RuntimeError("game exited unexpectedly")
            if "Floor 2" in t.split("\n")[0] or "Battle - floor 2" in t.split("\n")[0]:
                self.descended = True
                return True
            if "has fallen" in t or "Here ends" in t or "You have died" in t:
                raise RuntimeError("the hero died before reaching floor 2")
            if self.handle_overlays(t):
                continue
            if "─ Battle" in t.split("\n")[0]:
                if "Vex's turn" in t:
                    self.combat_turn(t)
                continue
            if "─ Floor" in t.split("\n")[0]:
                self.explore_turn(t)
        return False


def create(g, name="Vex"):
    assert g.wait_for("What is your hero", 60), "creation wizard did not open"
    g.send(*name, "enter")
    assert g.wait_for("New hero (2/", 5)
    # Human if present, else the first race
    for _ in range(80):
        if "› Human" in g.text():
            break
        g.send("down", delay=0.05)
    g.send("enter")
    assert g.wait_for("New hero (3/", 5)
    for _ in range(20):
        if "› Fighter" in g.text():
            break
        g.send("down", delay=0.05)
    g.send("enter")
    assert g.wait_for("New hero (4/", 5)
    g.send("enter")  # background
    g.send("enter")  # standard array
    assert g.wait_for("Space on two abilities", 5)
    g.send("enter")
    if "different abilities" in g.text():
        g.send("space", "down", "space", "enter")
    assert g.wait_for("skills (", 5), "skill step missing"
    g.send("space", "down", "space", "enter")
    # A Fighter adopts a fighting style; pick the first one offered.
    assert g.wait_for("fighting style", 5), "fighting style step missing"
    assert "Archery" in g.text()
    g.send("enter")
    # Starting equipment (first choice of each pick), languages (new ones each step), sheet details (skip), name (let fate choose).
    lang_steps = 0
    for _ in range(24):
        g.pump(0.4)
        text = g.text()
        if "Press Enter to begin" in text:
            break
        assert "New hero (" in text, "left hero creation early"
        if "Languages" in text:
            n = 1
            for w in text.split("choose ", 1)[1:]:
                n = int(w.split(".")[0].split()[0]) if w[:1].isdigit() else 1
            for _ in range(lang_steps * 4):
                g.send("down", delay=0.03)
            for i in range(n):
                g.send("space", delay=0.05)
                g.send("down", delay=0.05)
            lang_steps += 1
        elif "Who is your hero?" in text:
            for _ in range(20):
                if "› Continue" in g.text():
                    break
                g.send("down", delay=0.05)
        g.send("enter")
    assert g.wait_for("Press Enter to begin", 5)
    assert "chosen twice" not in g.text(), "a language was picked twice"
    g.send("enter", delay=1.0)
    assert g.wait_for("─ Floor 1", 20), "game screen did not appear"


ARGS = None


def main():
    global ARGS
    ap = argparse.ArgumentParser()
    ap.add_argument("--seed", default="e2e-1")
    ap.add_argument("--verbose", action="store_true")
    ARGS = ap.parse_args()
    d = tempfile.mkdtemp(prefix="dungeon-e2e-")
    env = {"DUNGEON_DATA_DIR": d, "DUNGEON_CONFIG_DIR": d}
    stages = []
    g = Game(["--seed", ARGS.seed, "--new"], env=env)
    try:
        create(g)
        stages.append("created a hero")
        bot = Bot(g)
        ok = bot.run()
        stages.append(f"explored; fight won: {bot.won_fight}")
        if not ok:
            print(g.text())
            raise RuntimeError("did not reach floor 2 in time")
        stages.append("descended to floor 2")
        g.send("S", delay=0.5)
        assert "Game saved" in g.text(), "save message missing"
        stages.append("saved")
        g.send("q", delay=1.0)
        assert g.wait_for("Continue", 10), "quit did not return to the title"
        g.send("q", delay=1.0)
        g.pump(1.0)
        stages.append("quit")
    finally:
        g.close()
    assert os.path.exists(os.path.join(d, "save.json")), "no save file"
    g2 = Game(["--seed", ARGS.seed], env=env)
    try:
        assert g2.wait_for("Continue", 60), "title missing on restart"
        g2.send("enter", delay=1.5)
        assert g2.wait_for("Floor 2", 15), "continue did not restore floor 2"
        stages.append("continued the saved run on floor 2")
        g2.send("i", delay=0.6)
        assert "Equipped" in g2.text() or "Inventory" in g2.text() or "Items" in g2.text(), "inventory did not open"
        g2.send("esc", delay=0.4)
        g2.send("q", delay=0.8)
    finally:
        g2.close()
    print("PLAYTHROUGH OK: " + "; ".join(stages))


if __name__ == "__main__":
    try:
        main()
    except (AssertionError, RuntimeError) as e:
        print(f"PLAYTHROUGH FAILED: {e}")
        sys.exit(1)
