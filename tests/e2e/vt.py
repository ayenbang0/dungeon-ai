"""Minimal VT100 screen model for driving the game in a pty: cursor moves, erase, SGR (ignored), alternate screen."""
import re

CSI = re.compile(r"\x1b\[([?0-9;]*)([A-Za-z@])")


class Screen:
    def __init__(self, cols, rows):
        self.cols, self.rows = cols, rows
        self.reset()

    pending = ""

    def reset(self):
        self.grid = [[" "] * self.cols for _ in range(self.rows)]
        self.x = self.y = 0

    def scroll(self):
        self.grid.pop(0)
        self.grid.append([" "] * self.cols)
        self.y = self.rows - 1

    def put(self, ch):
        if self.x >= self.cols:
            self.x = 0
            self.y += 1
        if self.y >= self.rows:
            self.scroll()
        self.grid[self.y][self.x] = ch
        self.x += 1

    def feed(self, s):
        s = self.pending + s
        self.pending = ""
        cut = s.rfind("\x1b")
        if cut != -1 and cut > len(s) - 32:
            tail = s[cut:]
            if not (CSI.match(tail) or re.match(r"\x1b\][^\x07]*(\x07|\x1b\\)", tail) or (len(tail) >= 2 and tail[1] not in "[]")):
                self.pending, s = tail, s[:cut]
        i = 0
        while i < len(s):
            c = s[i]
            if c == "\x1b":
                m = CSI.match(s, i)
                if m:
                    self.csi(m.group(1), m.group(2))
                    i = m.end()
                    continue
                m2 = re.match(r"\x1b\][^\x07]*(\x07|\x1b\\)", s[i:])
                if m2:
                    i += m2.end()
                    continue
                i += 2
                continue
            if c == "\r":
                self.x = 0
            elif c == "\n":
                self.y += 1
                if self.y >= self.rows:
                    self.scroll()
            elif c == "\b":
                self.x = max(0, self.x - 1)
            elif c >= " ":
                self.put(c)
            i += 1

    def csi(self, params, cmd):
        priv = params.startswith("?")
        nums = [int(p) if p else 0 for p in params.lstrip("?").split(";")] if params.lstrip("?") else []
        n = (nums[0] if nums and nums[0] else 1)
        if priv:
            if cmd in "hl" and nums and nums[0] in (1049, 47, 1047):
                self.reset()
            return
        if cmd == "A": self.y = max(0, self.y - n)
        elif cmd == "B": self.y = min(self.rows - 1, self.y + n)
        elif cmd == "C": self.x = min(self.cols - 1, self.x + n)
        elif cmd == "D": self.x = max(0, self.x - n)
        elif cmd == "G": self.x = min(self.cols - 1, n - 1)
        elif cmd in "Hf":
            r = (nums[0] if len(nums) > 0 and nums[0] else 1)
            c = (nums[1] if len(nums) > 1 and nums[1] else 1)
            self.y, self.x = min(self.rows - 1, r - 1), min(self.cols - 1, c - 1)
        elif cmd == "J":
            mode = nums[0] if nums else 0
            if mode == 2 or mode == 3:
                self.grid = [[" "] * self.cols for _ in range(self.rows)]
            elif mode == 0:
                self.grid[self.y][self.x:] = [" "] * (self.cols - self.x)
                for r in range(self.y + 1, self.rows):
                    self.grid[r] = [" "] * self.cols
        elif cmd == "K":
            mode = nums[0] if nums else 0
            if mode == 0: self.grid[self.y][self.x:] = [" "] * (self.cols - self.x)
            elif mode == 1: self.grid[self.y][: self.x + 1] = [" "] * (self.x + 1)
            else: self.grid[self.y] = [" "] * self.cols

    def text(self):
        return "\n".join("".join(r).rstrip() for r in self.grid)
