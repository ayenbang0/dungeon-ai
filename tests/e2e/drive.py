"""Pty harness: run the game, send keys, read the rendered screen. Used by playthrough.py and for manual probing."""
import codecs, os, pty, select, signal, struct, fcntl, termios, time, sys
sys.path.insert(0, os.path.dirname(__file__))
from vt import Screen

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
KEYS = {"up": "\x1b[A", "down": "\x1b[B", "right": "\x1b[C", "left": "\x1b[D", "enter": "\r", "esc": "\x1b", "tab": "\t",
        "bs": "\x7f", "space": " ", "pgup": "\x1b[5~", "pgdn": "\x1b[6~", "home": "\x1b[H", "end": "\x1b[F"}


class Game:
    def __init__(self, args, cols=120, rows=40, env=None, cmd=None):
        self.screen = Screen(cols, rows)
        self.raw = ""
        self.decoder = codecs.getincrementaldecoder("utf8")("replace")
        pid, fd = pty.fork()
        if pid == 0:
            os.chdir(ROOT)
            e = dict(os.environ)
            e.update(env or {})
            e["TERM"] = "xterm-256color"
            e["FORCE_COLOR"] = "1"
            argv = cmd or ["node", "--import", "tsx", "src/cli.tsx"]
            os.execvpe(argv[0], argv + args, e)
        self.pid, self.fd = pid, fd
        fcntl.ioctl(fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
        self.alive = True

    def pump(self, secs=0.3):
        end = time.time() + secs
        while time.time() < end:
            r, _, _ = select.select([self.fd], [], [], max(0, end - time.time()))
            if not r:
                continue
            try:
                data = self.decoder.decode(os.read(self.fd, 65536))
            except OSError:
                self.alive = False
                return
            if not data:
                self.alive = False
                return
            self.raw += data
            self.screen.feed(data)

    def wait_for(self, text, timeout=20.0):
        end = time.time() + timeout
        while time.time() < end:
            if text in self.screen.text():
                return True
            self.pump(0.2)
            if not self.alive:
                break
        return text in self.screen.text()

    def send(self, *keys, delay=0.15):
        for k in keys:
            os.write(self.fd, KEYS.get(k, k).encode())
            self.pump(delay)

    def resize(self, cols, rows):
        fcntl.ioctl(self.fd, termios.TIOCSWINSZ, struct.pack("HHHH", rows, cols, 0, 0))
        self.screen = Screen(cols, rows)
        os.kill(self.pid, signal.SIGWINCH)
        self.pump(0.6)

    def text(self):
        return self.screen.text()

    def close(self):
        try:
            os.kill(self.pid, signal.SIGTERM)
        except ProcessLookupError:
            pass
        # Wait up to 5 s for a clean exit, then kill it, so a game that ignores SIGTERM cannot hang the test.
        end = time.time() + 5
        while time.time() < end:
            try:
                if os.waitpid(self.pid, os.WNOHANG)[0] != 0:
                    return
            except ChildProcessError:
                return
            self.pump(0.1)
        try:
            os.kill(self.pid, signal.SIGKILL)
            os.waitpid(self.pid, 0)
        except (ProcessLookupError, ChildProcessError):
            pass
