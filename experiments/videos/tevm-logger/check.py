"""Checks for the tevm-logger videos.

python3 check.py                       layout, captions and on-screen facts (no video needed)
python3 check.py --upstream DIR        also compare code excerpts with a tevm-logger checkout
python3 check.py --media DIR           also inspect rendered DIR/<name>.mp4 files
"""
import argparse
import json
import pathlib
import re
import subprocess

from PIL import Image, ImageChops, ImageStat

import engineering
import product
import render
import state
from kit import BAND, FPS, H, HERE, W, wrap

fails = []


def expect(ok, what):
    if not ok:
        fails.append(what)


def overlap(a, b):
    return min(a[2], b[2]) - max(a[0], b[0]) > 1 and min(a[3], b[3]) - max(a[1], b[1]) > 1


def layout(name, film):
    """Look at every third frame: text inside the frame, inside its box, and not on other text."""
    seen = 0
    for n in [*range(0, film.frames, 3), film.frames - 1]:
        c = film.frame(n)
        rects = [(x, y, x + w, y + h) for k, *v in c.ops if k == "rect" and v[5] > 0.2 for x, y, w, h in [v[:4]]]
        solid = [(s, box) for s, box, a in c.texts if a > 0.2 and s.strip()]
        for i, (s, box) in enumerate(solid):
            seen += 1
            at = f"{name} {n / FPS:.2f}s {s!r}"
            in_band = box[1] >= BAND
            expect(box[0] >= 40 and box[2] <= W - 40 and box[1] >= 24 and box[3] <= H - 16, f"off frame: {at}")
            expect(in_band or box[3] < BAND - 8, f"runs into captions: {at}")
            under = [r for r in rects if r[0] <= box[0] < r[2] and r[1] <= (box[1] + box[3]) / 2 < r[3]]
            for r in under[-1:]:  # the topmost box behind the text
                expect(box[2] <= r[2] and box[1] >= r[1] and box[3] <= r[3], f"spills from its box: {at}")
            for s2, box2 in solid[i + 1 :]:
                expect(not overlap(box, box2), f"overlap: {at} with {s2!r}")
    print(f"{name}: {film.length:.2f} s, {seen} text placements checked")


def captions(name, film):
    vtt = (HERE / "captions" / f"{name}.vtt").read_text()
    expect(vtt == film.vtt(), f"{name}: captions/{name}.vtt is stale, run render.py --captions")
    expect(film.cues[0][0] == 0 and abs(film.cues[-1][1] - film.length) < 1e-6, f"{name}: cues do not span the film")
    for a, b in zip(film.cues, film.cues[1:]):
        expect(abs(a[1] - b[0]) < 1e-6, f"{name}: gap after {a[2]!r}")
    for start, end, text in film.cues:
        expect(len(text) / (end - start) <= 17.5, f"{name}: too fast to read: {text!r}")
        expect(len(wrap(text, "sans", 26, 1120)) <= 2, f"{name}: over two lines: {text!r}")
    expect(45 <= film.length <= 91, f"{name}: length {film.length:.1f} s")


def facts():
    """Numbers written into captions and headings must match the stored evidence."""
    f, v = state.F, state.F["versions"]
    years = [sum(x["date"].startswith(y) for x in v) for y in ("2024", "2025", "2026")]
    expect((len(v), years) == (25, [18, 6, 1]), "release counts")
    expect(all("-" in x["v"] for x in v), "every version is a prerelease")
    expect((f["tags"]["latest"], f["tags"]["rc"]) == ("1.0.0-next.148", "1.0.0-rc.151"), "dist-tags")
    own = f["downloads"]["@tevm/logger"]
    expect((own["monthly"], own["weekly"], own["dependents"]) == (16891, 1119, 6), "download figures")
    expect(round(own["monthly"] / 30 * 7, -2) == 3900, "monthly pace per week")
    expect(sum(f["downloads"][n]["weekly"] >= 2e7 for n in state.OTHERS) == 4, "four loggers above 20M a week")
    expect(sum(d["logger"] is not None for d in f["declares"].values()) == 5, "five declared dependents")
    rows = product.APP
    expect([r["level"] for r in rows] == [30, 50, 30] and "requestId" not in rows[2], "product records")
    expect("port" in product.VAR[0] and "port" not in product.VAR[1] and len(product.VAR) == 3, "argument order")
    app = [re.sub(r"\s+", "", "".join(s for s, _ in p)) for p in product.CODE if p]
    src = [re.sub(r"\s+", "", s) for s in (HERE / "evidence" / "app.mjs").read_text().splitlines()]
    expect([s for s in src if s and not s.startswith("//")] == app, "code on screen differs from app.mjs")
    t = engineering.T
    expect(t["emitted"] == 21 and t["debugIsNoop"] == "noop" and t["infoFn"] == "LOG" and t["childProto"], "trace")
    op = {k: o["median"] for k, o in engineering.TIME["ops"].items()}
    expect(op["suppressed debug"] < 10 < op["create child"] < op["create logger"] / 20, "timing captions")
    expect(op["emitted info"] > 20 * op["suppressed debug"], "timing captions")


def excerpts(root):
    for path, lines in (("src/createLogger.js", engineering.SRC), ("test/logger.fuzz.spec.ts", engineering.TEST)):
        text = (root / path).read_text().splitlines()
        for n, s in lines:
            expect(text[n - 1].strip() == s.strip(), f"{path}:{n} differs from the excerpt")
    pkg = json.loads((root / "package.json").read_text())
    expect(pkg["version"] == "1.0.0" and pkg["dependencies"] == {"pino": "^10.4.0"}, "package.json on main")


def media(name, film, folder):
    path = folder / f"{name}.mp4"
    q = ["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)]
    info = json.loads(subprocess.run(q, capture_output=True, check=True, text=True).stdout)
    kinds = [s["codec_type"] for s in info["streams"]]
    v = info["streams"][0]
    expect(kinds == ["video", "subtitle"], f"{name}: streams are {kinds}")
    expect(info["streams"][1]["disposition"]["default"] == 0, f"{name}: caption track is switched on")
    expect((v["width"], v["height"], v["avg_frame_rate"], v["pix_fmt"], v.get("color_space")) == (W, H, f"{FPS}/1", "yuv420p", "bt709"), f"{name}: format")
    expect(abs(float(v["duration"]) - film.length) < 0.05, f"{name}: duration {v['duration']}")
    d = subprocess.run(["ffmpeg", "-v", "error", "-threads", "1", "-i", str(path), "-f", "null", "-"], capture_output=True)
    expect(d.returncode == 0 and not d.stderr, f"{name}: decode errors")
    s = subprocess.run(["ffmpeg", "-v", "error", "-i", str(path), "-map", "0:s", "-f", "webvtt", "-"], capture_output=True, text=True)
    clean = lambda x: re.sub(r"\s+", " ", re.sub(r"\S+ --> \S+|^\d+$|WEBVTT", "", x, flags=re.M)).strip()
    expect(clean(s.stdout) == clean(film.vtt()), f"{name}: embedded captions differ from the sidecar")
    worst = 0
    for begin, end, _, _ in film.scenes:
        n = round((begin + (end - begin) * 0.8) * FPS)
        cmd = ["ffmpeg", "-v", "error", "-ss", f"{(n + 0.5) / FPS:.4f}", "-i", str(path), "-frames:v", "1",
               "-vf", "scale=flags=accurate_rnd+full_chroma_int", "-f", "rawvideo", "-pix_fmt", "rgb24", "-"]  # fmt: skip
        raw = subprocess.run(cmd, capture_output=True, check=True).stdout
        # -ss lands on the frame at or after the time, so compare with both neighbours.
        got = Image.frombytes("RGB", (W, H), raw)
        diffs = [max(ImageStat.Stat(ImageChops.difference(got, film.frame(m).draw())).mean) for m in (n, n + 1)]
        worst = max(worst, min(diffs))
    expect(worst < 2, f"{name}: a decoded frame differs from its source by {worst:.2f}/255")
    mb = int(info["format"]["size"]) / 1e6
    print(f"{name}.mp4: {float(v['duration']):.2f} s, {v['nb_frames']} frames, {mb:.1f} MB, streams {kinds}, worst frame difference {worst:.2f}/255")


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--upstream", type=pathlib.Path)
    ap.add_argument("--media", type=pathlib.Path)
    a = ap.parse_args()
    facts()
    if a.upstream:
        excerpts(a.upstream)
    for name in render.NAMES:
        film = render.film(name)
        captions(name, film)
        layout(name, film)
        if a.media:
            media(name, film, a.media)
    if fails:
        raise SystemExit("\n".join(["FAILED", *dict.fromkeys(fails)]))
    print("all checks passed")


main()
