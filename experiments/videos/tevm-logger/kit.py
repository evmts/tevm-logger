"""Drawing kit: a display-list canvas, scene timing, captions and the ffmpeg pipe.

Scenes describe a frame as a list of operations. That list is what gets drawn, what
decides whether the previous frame can be reused, and what the layout check inspects.
"""
from __future__ import annotations

import functools
import pathlib
import subprocess

from PIL import Image, ImageDraw, ImageFont

W, H, FPS, SS = 1280, 720, 24, 2
BAND = 628  # top of the caption band; scene content stays above it
HERE = pathlib.Path(__file__).parent

BG = "#EDF1EE"
CARD = "#FFFFFF"
INK = "#14211B"
MUTED = "#4F5F57"
RULE = "#C3CEC7"
GREEN = "#0B7A5E"
RED = "#B3261E"
BLUE = "#1F5FA8"
PALE = "#D5E8E0"

FONT_ROOT = pathlib.Path("/usr/share/fonts/truetype")
FONTS = {
    "sans": "liberation/LiberationSans-Regular.ttf",
    "bold": "liberation/LiberationSans-Bold.ttf",
    "mono": "jetbrains-mono/JetBrainsMono-Regular.ttf",
    "monob": "jetbrains-mono/JetBrainsMono-Bold.ttf",
}


@functools.lru_cache(maxsize=None)
def font(name, size):
    # Basic layout keeps "=>" as two characters; JetBrains Mono would otherwise join them.
    return ImageFont.truetype(str(FONT_ROOT / FONTS[name]), round(size * SS), layout_engine=ImageFont.Layout.BASIC)


def width(text, name, size):
    return font(name, size).getlength(text) / SS


def ease(p):
    p = min(1.0, max(0.0, p))
    return 1 - (1 - p) ** 3


def rgba(color, a):
    return tuple(int(color[i : i + 2], 16) for i in (1, 3, 5)) + (round(255 * min(1, max(0, a))),)


class Canvas:
    def __init__(self):
        self.ops = []
        self.texts = []  # (string, bbox, alpha) for the layout check
        self.fade = 1.0

    def _add(self, *op):
        self.ops.append(op)

    def text(self, x, y, s, size=24, f="sans", color=INK, a=1.0, anchor="l"):
        """Draw one line; y is the baseline, anchor is l, m or r."""
        a = round(a * self.fade, 3)
        if a <= 0 or not s:
            return x
        x, y = round(x, 2), round(y, 2)
        self._add("text", x, y, s, size, f, color, a, anchor)
        box = font(f, size).getbbox(s, anchor=anchor + "s")
        self.texts.append((s, tuple(v / SS + o for v, o in zip(box, (x, y, x, y))), a))
        return x + (width(s, f, size) if anchor == "l" else 0)

    def runs(self, x, y, parts, size=20, f="mono", a=1.0):
        """Draw consecutive (string, color) or (string, color, font) pieces on one line."""
        for s, color, *own in parts:
            x = self.text(x, y, s, size, own[0] if own else f, color, a)
        return x

    def rect(self, x, y, w, h, fill=CARD, a=1.0, r=6, line=None, lw=1.5):
        a = round(a * self.fade, 3)
        if a > 0 and w > 0 and h > 0:
            self._add("rect", round(x, 2), round(y, 2), round(w, 2), round(h, 2), fill, a, r, line, lw)

    def line(self, x1, y1, x2, y2, color=RULE, a=1.0, lw=2):
        a = round(a * self.fade, 3)
        if a > 0:
            self._add("line", round(x1, 2), round(y1, 2), round(x2, 2), round(y2, 2), color, a, lw)

    def dot(self, x, y, r, color=GREEN, a=1.0):
        a = round(a * self.fade, 3)
        if a > 0 and r > 0:
            self._add("dot", round(x, 2), round(y, 2), round(r, 2), color, a)

    def arrow(self, x1, y1, x2, y2, color=MUTED, p=1.0, lw=2.5):
        """Straight arrow that grows from start to end as p goes 0 to 1."""
        if p <= 0:
            return
        x, y = x1 + (x2 - x1) * p, y1 + (y2 - y1) * p
        self.line(x1, y1, x, y, color, 1, lw)
        a = round(self.fade, 3)
        n = max(1e-6, ((x2 - x1) ** 2 + (y2 - y1) ** 2) ** 0.5)
        ux, uy = (x2 - x1) / n, (y2 - y1) / n
        self._add("tri", round(x, 2), round(y, 2), round(ux, 4), round(uy, 4), color, a)

    def draw(self):
        img = Image.new("RGB", (W * SS, H * SS), BG)
        d = ImageDraw.Draw(img, "RGBA")
        for kind, *v in self.ops:
            if kind == "text":
                x, y, s, size, f, color, a, anchor = v
                d.text((x * SS, y * SS), s, font=font(f, size), fill=rgba(color, a), anchor=anchor + "s")
            elif kind == "rect":
                x, y, w, h, fill, a, r, line, lw = v
                box = (x * SS, y * SS, (x + w) * SS, (y + h) * SS)
                r = min(r, w / 2, h / 2)
                d.rounded_rectangle(
                    box,
                    r * SS,
                    fill=rgba(fill, a) if fill else None,
                    outline=rgba(line, a) if line else None,
                    width=round(lw * SS) if line else 0,
                )
            elif kind == "line":
                x1, y1, x2, y2, color, a, lw = v
                d.line((x1 * SS, y1 * SS, x2 * SS, y2 * SS), fill=rgba(color, a), width=round(lw * SS))
            elif kind == "dot":
                x, y, r, color, a = v
                d.ellipse([c * SS for c in (x - r, y - r, x + r, y + r)], fill=rgba(color, a))
            elif kind == "tri":
                x, y, ux, uy, color, a = v
                bx, by = x - ux * 11, y - uy * 11
                pts = [(x, y), (bx - uy * 6, by + ux * 6), (bx + uy * 6, by - ux * 6)]
                d.polygon([(px * SS, py * SS) for px, py in pts], fill=rgba(color, a))
        return img.reduce(SS)


class Beats:
    """Progress of a scene. on(i) eases 0 to 1 once caption i begins (plus a delay)."""

    def __init__(self, t, starts, length):
        self.t, self.starts, self.length = t, starts, length

    def on(self, i, delay=0.0, dur=0.5):
        return ease((self.t - self.starts[i] - delay) / dur)

    def between(self, i, j):
        """1 while captions i..j-1 are on screen."""
        end = self.starts[j] if j < len(self.starts) else self.length + 1
        return 1.0 if self.starts[i] <= self.t < end else 0.0


def hold(text):
    """Seconds a caption stays up: about 17 characters a second plus 0.7 s, never under 3 s."""
    return round(max(3.0, len(text) / 17 + 0.7) * FPS) / FPS


class Film:
    def __init__(self, name, title, scenes):
        """scenes: list of (function(canvas, beats), [caption, ...])."""
        self.name, self.title, self.scenes, self.cues = name, title, [], []
        t = 0.0
        for fn, captions in scenes:
            starts, begin = [], t
            for text in captions:
                starts.append(t - begin)
                self.cues.append((t, t + hold(text), text))
                t += hold(text)
            self.scenes.append((begin, t, fn, starts))
        self.length = t
        self.frames = round(t * FPS)

    def frame(self, n):
        t = n / FPS
        begin, end, fn, starts = next(s for s in self.scenes if s[0] <= t < s[1] or s is self.scenes[-1])
        c = Canvas()
        c.fade = ease((end - t) / 0.3) if end < self.length else 1.0
        fn(c, Beats(t - begin, starts, end - begin))
        c.fade = 1.0
        text = next((q[2] for q in self.cues if q[0] <= t < q[1]), self.cues[-1][2])
        c.rect(0, BAND, W, H - BAND, INK, r=0)
        lines = wrap(text, "sans", 26, 1120)
        y = BAND + (56 if len(lines) == 1 else 40)
        for s in lines:
            c.text(W / 2, y, s, 26, "sans", "#FFFFFF", anchor="m")
            y += 34
        return c

    def vtt(self):
        out = ["WEBVTT", ""]
        for i, (a, b, text) in enumerate(self.cues, 1):
            out += [str(i), f"{stamp(a)} --> {stamp(b)}", *wrap(text, "sans", 26, 1120), ""]
        return "\n".join(out)

    def render(self, path):
        vtt = HERE / "captions" / f"{self.name}.vtt"
        cmd = [
            "ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
            "-f", "rawvideo", "-pix_fmt", "rgb24", "-s", f"{W}x{H}", "-r", str(FPS), "-i", "-",
            "-i", str(vtt), "-map", "0:v", "-map", "1:s", "-an",
            "-vf", "scale=out_color_matrix=bt709:out_range=tv", "-colorspace", "bt709",
            "-color_primaries", "bt709", "-color_trc", "bt709", "-color_range", "tv",
            "-c:v", "libx264", "-threads", "1", "-preset", "medium", "-crf", "18", "-pix_fmt", "yuv420p",
            "-c:s", "mov_text", "-metadata:s:s:0", "language=eng",
            "-metadata", f"title={self.title}", "-movflags", "+faststart", str(path),
        ]  # fmt: skip
        p = subprocess.Popen(cmd, stdin=subprocess.PIPE)
        last, raw = None, b""
        for n in range(self.frames):
            c = self.frame(n)
            if c.ops != last:
                last, raw = c.ops, c.draw().tobytes()
            p.stdin.write(raw)
        p.stdin.close()
        if p.wait():
            raise SystemExit("ffmpeg failed")
        switch_off_captions(path)


def switch_off_captions(path):
    """Clear the enabled flag on the text track.

    ffmpeg always enables the first subtitle track in an MP4. Captions are already in the
    picture, so a player that turned the track on by itself would show them twice.
    """
    data = bytearray(path.read_bytes())

    def boxes(start, end):
        while start < end:
            size, kind = int.from_bytes(data[start : start + 4], "big"), bytes(data[start + 4 : start + 8])
            yield kind, start + 8, start + size
            start += size

    moov = next(b for b in boxes(0, len(data)) if b[0] == b"moov")
    for kind, a, z in boxes(*moov[1:]):
        if kind == b"trak":
            parts = {k: (s, e) for k, s, e in boxes(a, z)}
            hdlr = next(s for k, s, _ in boxes(*parts[b"mdia"]) if k == b"hdlr")
            if data[hdlr + 8 : hdlr + 12] in (b"sbtl", b"text"):
                data[parts[b"tkhd"][0] + 3] &= 0xFE
    path.write_bytes(data)


def stamp(t):
    ms = round(t * 1000)
    return f"{ms // 3600000:02}:{ms // 60000 % 60:02}:{ms // 1000 % 60:02}.{ms % 1000:03}"


def wrap(text, f, size, limit):
    lines, cur = [], ""
    for word in text.split():
        trial = f"{cur} {word}".strip()
        if width(trial, f, size) > limit and cur:
            lines.append(cur)
            cur = word
        else:
            cur = trial
    return lines + [cur]


def heading(c, s, a=1.0):
    c.text(64, 78, s, 38, "bold", a=a)


def source(c, s, a=1.0):
    c.text(64, 606, s, 16, "sans", MUTED, a)
