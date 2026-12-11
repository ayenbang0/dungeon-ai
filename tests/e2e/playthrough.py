"""
End-to-end playthrough in a real pseudo-terminal: create a hero, walk from the town on the surface to the main dungeon's
entrance, go down, win a fight on floor 1, take the stairs to floor 2, save, quit, start the game again and continue the
saved run, then open the inventory.

The map is pixel art, so the bot does not read it. It plans from the save file (save.json holds the whole game state: the
floor layout, the stairs, the encounters) and acts the way a player does with the offline GM: it opens the GM chat (Enter)
and types slash commands (/go x,y, /descend, /attack <foe>, /end, /rest short). It reads the chat's status lines for its
position, whose turn it is and the foes in sight.

Run: python3 tests/e2e/playthrough.py [--seed S] [--verbose]   (uses throwaway save and config dirs; offline narrator)
Exit code 0 when every stage passed.
"""
import argparse, json, os, re, sys, tempfile, time

sys.dont_write_bytecode = True

sys.path.insert(0, os.path.dirname(__file__))
from drive import Game

HERO = "Vex"
# Number-row compass keys for single map steps (they also move in combat and never type into a text field on the map).
STEP_KEYS = {(-1, -1): "7", (0, -1): "8", (1, -1): "9", (-1, 0): "4", (1, 0): "6", (-1, 1): "1", (0, 1): "2", (1, 1): "3"}
POS_RE = re.compile(r"\((\d+),(\d+)\)\s*$")
FOE_RE = re.compile(r"^(.+?) (\d+)/(\d+) (\d+)ft$")


def log(*a):
    if ARGS.verbose:
        print(*a, flush=True)


def lines_of(text):
    return text.split("\n")


def first(text):
    return lines_of(text)[0]


class Bot:
    """Plays one run through the chat. `data_dir` is the game's DUNGEON_DATA_DIR (where save.json is written)."""

    def __init__(self, g, data_dir):
        self.g = g
        self.dir = data_dir
        self.won_fight = False
        self.fights = 0
        self.actions = 0

    # ------------------------------------------------------------------ screen reading

    def text(self):
        return self.g.text()

    def in_chat(self, t=None):
        return "═ Game master:" in first(t or self.text())

    def on_map(self, t=None):
        top = first(t or self.text())
        return top.startswith("╭─ ") and ("─ Party ─" in top or "─ Initiative ─" in top)

    def status(self, t=None):
        """The chat's status lines: (x, y) of the hero, and the fight line (or None outside a fight)."""
        pos, fight = None, None
        for l in lines_of(t or self.text())[1:6]:
            s = l.strip("║│ ")
            if s.startswith(f"{HERO}  HP "):
                m = POS_RE.search(s)
                if m:
                    pos = (int(m.group(1)), int(m.group(2)))
            elif s.startswith("Round "):
                fight = s
        return pos, fight

    def hp(self, t=None):
        for l in lines_of(t or self.text())[1:6]:
            m = re.search(rf"{HERO}  HP (\d+)/(\d+)", l)
            if m:
                return int(m.group(1)), int(m.group(2))
        return None

    def check_alive(self, t=None):
        t = t or self.text()
        if not self.g.alive:
            raise RuntimeError("game exited unexpectedly")
        if "═ You have died" in first(t):
            raise RuntimeError(f"the hero died: {next((l.strip('║ ') for l in lines_of(t) if 'Cause:' in l), '?')}")

    def handle_overlays(self):
        """Dismisses the screens that sit over the map. Post: True when one was closed (the map is showing again)."""
        t = self.text()
        self.check_alive(t)
        top = first(t)
        if "═ Victory" in top and "Experience:" in t:
            log("victory report")
            self.won_fight = True
            self.g.send("enter", delay=0.6)
            return True
        if "═ Level up" in top:
            log("level-up screen: later")
            self.g.send("esc", delay=0.5)
            return True
        if "[esc] skip all" in t:
            self.g.send("esc", delay=0.3)
            return True
        if self.on_map(t) and "(y/n)" in t:
            self.g.send("n", delay=0.3)
            return True
        return False

    def settle(self, secs=0.4):
        """Lets the game draw, then clears any overlay."""
        self.g.pump(secs)
        for _ in range(10):
            if not self.handle_overlays():
                return
            self.g.pump(0.3)

    # ------------------------------------------------------------------ chat and map

    def open_chat(self):
        for _ in range(20):
            self.settle(0.1)
            t = self.text()
            if self.in_chat(t):
                return
            if self.on_map(t):
                self.g.send("enter", delay=0.5)
            else:
                self.g.pump(0.3)
        raise RuntimeError("could not open the GM chat:\n" + self.text())

    def close_chat(self):
        for _ in range(20):
            self.settle(0.1)
            t = self.text()
            if self.on_map(t):
                return
            if self.in_chat(t):
                self.g.send("esc", delay=0.5)
            else:
                self.g.pump(0.3)
        raise RuntimeError("could not get back to the map:\n" + self.text())

    def cmd(self, line):
        """Types a slash command in the GM chat. Post: the chat (or an overlay the command led to) is showing."""
        self.actions += 1
        if self.actions > 400:
            raise RuntimeError("too many commands; the bot is going round in circles")
        self.open_chat()
        log(">", line)
        self.g.send(line, delay=0.1)
        before = self.text()
        self.g.send("enter", delay=0.1)
        end = time.time() + 5  # the input clears and the chat echoes the line with its answer in one frame
        while self.text() == before and time.time() < end:
            self.g.pump(0.1)
        self.settle(0.2)
        return self.text()

    def read_save(self):
        """Saves from the map (S) and loads save.json. Post: the map is showing."""
        self.close_chat()
        self.g.send("S", delay=0.2)
        assert self.g.wait_for("Game saved", 5), "save message missing"
        with open(os.path.join(self.dir, "save.json"), encoding="utf8") as f:
            return json.load(f)

    def key_step(self, dx, dy):
        """One map step with the keyboard, confirming a hazard. Post: the map (or an overlay) is showing."""
        self.close_chat()
        self.g.send(STEP_KEYS[(dx, dy)], delay=0.4)
        if "(y/n)" in self.text():
            self.g.send("y", delay=0.5)
        self.settle(0.2)

    # ------------------------------------------------------------------ fighting

    def fight(self):
        """Fights from the chat until the fight is over. Post: the victory report was closed (won_fight set)."""
        self.fights += 1
        log("fight", self.fights)
        idle = 0
        while True:
            self.settle(0.2)
            t = self.text()
            if self.on_map(t) and "─ Battle" not in first(t):
                return  # the report was closed: back to exploring
            self.open_chat()
            t = self.text()
            _, line = self.status(t)
            if line is None:
                return
            if f"  {HERO} acts" not in line:
                idle += 1
                if idle > 120:
                    raise RuntimeError("the fight never came back to the hero:\n" + t)
                self.g.pump(0.4)
                continue
            idle = 0
            foes = []
            for part in line.split("Foes: ", 1)[-1].split(", "):
                m = FOE_RE.match(part.strip())
                if m:
                    foes.append((int(m.group(4)), m.group(1)))
            if not foes:
                self.seek_unseen_foe()
            else:
                dist, name = min(foes)
                if dist > 5:
                    self.cmd(f"/go {name}")
                if self.my_turn():
                    self.cmd(f"/attack {name}")
            if self.my_turn():
                self.cmd("/end")

    def seek_unseen_foe(self):
        """No foe in sight on the hero's turn (one hides in the dark or round a corner and never comes out): head for the
        nearest living foe, as a player would walk toward the noise. Its position comes from the save."""
        fight = self.read_save().get("combat") or {}
        cs = fight.get("combatants", [])
        me = next((c for c in cs if c.get("name") == HERO), None)
        foes = [c for c in cs if c.get("side") == "foes" and not c.get("dead") and c.get("hp", 0) > 0]
        if not me or not foes:
            return
        near = min(foes, key=lambda c: max(abs(c["pos"]["x"] - me["pos"]["x"]), abs(c["pos"]["y"] - me["pos"]["y"])))
        log("no foe in sight; heading for", near["name"], near["pos"])
        self.cmd(f"/go {near['pos']['x']},{near['pos']['y']}")
        if self.my_turn():
            self.cmd(f"/attack {near['name']}")

    def my_turn(self):
        t = self.text()
        if not self.in_chat(t):
            return False
        _, line = self.status(t)
        return line is not None and f"  {HERO} acts" in line

    def fighting(self):
        t = self.text()
        if "─ Battle" in first(t):
            return True
        return self.in_chat(t) and self.status(t)[1] is not None and "fight over" not in self.status(t)[1]

    # ------------------------------------------------------------------ walking

    def walk_to(self, x, y, what, until_fight=False):
        """Walks to (x, y) with /go, fighting whatever starts on the way (and resting after it when hurt).
        Post: the hero stands on (x, y) out of combat, or, with `until_fight`, a fight on the way was won."""
        log("walk to", what, (x, y))
        last, still = None, 0
        for _ in range(80):
            self.settle(0.1)
            if not self.fighting():
                self.cmd(f"/go {x},{y}")
            if self.fighting():
                self.fight()
                if until_fight:
                    return
                self.recover()
                continue
            self.open_chat()
            pos, _ = self.status()
            if pos == (x, y):
                return
            if pos is None:
                continue
            if pos == last:
                still += 1
                if still >= 2:
                    # /go stops before a hazard (it never confirms one); take that step by hand and go on.
                    dx = (x > pos[0]) - (x < pos[0])
                    dy = (y > pos[1]) - (y < pos[1])
                    log("stuck at", pos, "- key step", (dx, dy))
                    self.key_step(dx, dy)
                    still = 0
            else:
                still = 0
            last = pos
        raise RuntimeError(f"could not reach {what} at ({x},{y}); stopped at {last}")

    def recover(self):
        """Rests after a fight when hurt, so the next one is not the last."""
        self.open_chat()
        cur_max = self.hp()
        if cur_max and cur_max[0] < cur_max[1] * 0.7:
            self.cmd("/rest short")
            if self.hp() and self.hp()[0] < self.hp()[1] * 0.5:
                self.cmd("/rest long")

    def descend(self, expect):
        """Uses /descend where the hero stands. Pre: on an entrance or the stairs."""
        t = self.cmd("/descend")
        assert expect in t, f"/descend did not work:\n{t}"


def create(g, name=HERO):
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
    # Starting equipment (first choice of each pick), languages (new ones each step), sheet details (skip), no campaign.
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
    assert "Campaign: none" in g.text(), "the run should be a free dungeon"
    g.send("enter", delay=1.0)
    assert g.wait_for("╭─ Surface", 20), "game screen did not appear"


def pick_encounter(save):
    """The weakest uncleared, non-boss group on this floor (fewest foes, then nearest), or None."""
    encs = [e for e in save["floor"]["encounters"] if not e.get("cleared") and not e.get("boss") and e.get("foes")]
    if not encs:
        return None
    order = {"easy": 0, "medium": 1, "hard": 2, "deadly": 3}
    here = save["floor"]["positions"][0]
    return min(encs, key=lambda e: (order.get(e.get("difficulty"), 9), len(e["foes"]),
                                    max(abs(e["foes"][0]["pos"]["x"] - here["x"]), abs(e["foes"][0]["pos"]["y"] - here["y"]))))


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
        bot = Bot(g, d)
        bot.settle(1.0)

        # The surface: the run starts in town; the main dungeon's entrance is the surface map's exit.
        save = bot.read_save()
        assert save["depth"] == 0, "a new run should start on the surface"
        ent = save["floor"]["layout"]["exit"]
        bot.walk_to(ent["x"], ent["y"], "the main dungeon's entrance")
        stages.append("walked the surface to the dungeon")
        bot.descend("descend into")
        save = bot.read_save()
        assert save["depth"] == 1, f"expected floor 1, got depth {save['depth']}"
        site = save["site"]
        assert g.text().startswith(f"╭─ {site} 1"), "floor 1 title missing"
        stages.append(f"entered {site}, floor 1")

        # Floor 1: win a fight (unless one already happened on the way), then take the stairs.
        tries = 0
        while not bot.won_fight and tries < 4:
            tries += 1
            enc = pick_encounter(save)
            if enc is None:
                break
            foe = enc["foes"][0]
            log("hunting", [f["name"] for f in enc["foes"]], enc.get("difficulty"))
            try:
                bot.walk_to(foe["pos"]["x"], foe["pos"]["y"], f"the {foe['name']}", until_fight=True)
            except RuntimeError as e:
                if "died" in str(e) or "exited" in str(e):
                    raise
                log("hunt ended:", e)
            if bot.fighting():
                bot.fight()
            save = bot.read_save()
        assert bot.won_fight, "no fight was won on floor 1"
        stages.append(f"won a fight ({bot.fights} fought)")
        bot.recover()
        save = bot.read_save()
        stairs = save["floor"]["layout"]["exit"]
        bot.walk_to(stairs["x"], stairs["y"], "the stairs down")
        bot.descend("You descend to floor 2")
        bot.close_chat()
        assert g.text().startswith(f"╭─ {site} 2"), "floor 2 title missing:\n" + g.text()
        stages.append("descended to floor 2")

        g.send("S", delay=0.2)
        assert g.wait_for("Game saved", 5), "save message missing"
        with open(os.path.join(d, "save.json"), encoding="utf8") as f:
            assert json.load(f)["depth"] == 2, "the save is not on floor 2"
        stages.append("saved")
        g.send("q", delay=1.0)
        assert g.wait_for("Continue", 10), "quit did not return to the title"
        g.send("q", delay=1.0)
        g.pump(1.0)
        stages.append("quit")
    except Exception:
        print(g.text())
        print(f"(save and settings in {d})")
        raise
    finally:
        g.close()
    assert os.path.exists(os.path.join(d, "save.json")), "no save file"
    g2 = Game(["--seed", ARGS.seed], env=env)
    try:
        assert g2.wait_for("Continue", 60), "title missing on restart"
        g2.send("enter", delay=1.5)
        assert g2.wait_for(f"╭─ {site} 2", 15), "continue did not restore floor 2"
        stages.append("continued the saved run on floor 2")
        g2.send("i", delay=0.2)
        assert g2.wait_for("Inventory", 5), "inventory did not open"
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
