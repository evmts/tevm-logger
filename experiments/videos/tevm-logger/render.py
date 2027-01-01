"""Render the tevm-logger videos.

python3 render.py state --out DIR       write DIR/state.mp4
python3 render.py state --frame 12.5 --out DIR   write one PNG at 12.5 s
python3 render.py --captions            rewrite captions/*.vtt from the scene files
"""
import argparse
import importlib
import pathlib

from kit import FPS, HERE

NAMES = ("state", "product", "engineering")


def film(name):
    return importlib.import_module(name).FILM


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("name", nargs="?", choices=NAMES)
    ap.add_argument("--out", type=pathlib.Path, default=pathlib.Path("out"))
    ap.add_argument("--frame", type=float, action="append")
    ap.add_argument("--captions", action="store_true")
    a = ap.parse_args()
    if a.captions:
        for n in NAMES:
            (HERE / "captions").mkdir(exist_ok=True)
            (HERE / "captions" / f"{n}.vtt").write_text(film(n).vtt())
        return
    if not a.name:
        ap.error("name a video, or pass --captions")
    a.out.mkdir(parents=True, exist_ok=True)
    f = film(a.name)
    if a.frame:
        for t in a.frame:
            f.frame(min(f.frames - 1, round(t * FPS))).draw().save(a.out / f"{a.name}-{t:06.2f}.png")
        return
    f.render(a.out / f"{a.name}.mp4")
    print(f"{a.name}: {f.length:.2f} s, {f.frames} frames")


if __name__ == "__main__":
    main()
