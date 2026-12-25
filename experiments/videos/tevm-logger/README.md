# tevm-logger videos

Three silent, captioned videos about [evmts/tevm-logger](https://github.com/evmts/tevm-logger), drawn with Pillow and encoded with ffmpeg. 1280x720, 24 fps, H.264, no audio.

| Video | Length | Story |
| --- | --- | --- |
| `state` | 89 s | Who uses the logger, how releases have gone, and what holds up 1.0 |
| `product` | 76 s | Install it, tag one request, check the output |
| `engineering` | 90 s | One `child.info()` call followed from source to stdout |

Captions are burned into the picture, embedded as a switched-off `mov_text` track, and kept as WebVTT files in `captions/` for a later voiceover.

## Render

Needs Python 3.10+, Pillow, ffmpeg with libx264, and the Liberation and JetBrains Mono fonts under `/usr/share/fonts/truetype`. Built with Python 3.13, Pillow 13.0.0 and ffmpeg 6.1.1.

```sh
python3 render.py --captions
python3 render.py state --out out
python3 render.py product --out out
python3 render.py engineering --out out
python3 check.py --media out
```

`python3 render.py state --frame 12.5 --out out` writes a single PNG. Rendering uses one ffmpeg thread and needs no network.

## Files

- `state.py`, `product.py`, `engineering.py`: scenes and caption text. Caption timing follows from text length.
- `kit.py`: canvas, timing and encoding.
- `check.py`: layout, caption coverage, facts and media checks. Add `--upstream DIR` to compare excerpts with a checkout.
- `data/`: the evidence the videos draw from.
- `evidence/`: the scripts that produced it.
- `SOURCES.md`: citations and known gaps.

## Refresh the evidence

Use Node 26.15.1. For the product example, in an empty directory:

```sh
npm install --ignore-scripts @tevm/logger@1.0.0-next.148
cp <bundle>/evidence/*.mjs .
node app.mjs | node check.mjs
node variants.mjs
```

For the engineering trace, in a tevm-logger checkout at `4be8db0` with `pino@10.4.0` installed:

```sh
node <bundle>/evidence/trace.mjs . > <bundle>/data/trace.json
node <bundle>/evidence/timing.mjs . > <bundle>/data/timing.json
```

Run `pnpm format` afterwards, since the repository lints JSON. `python3 evidence/fetch_facts.py` takes a new npm snapshot. The numbers in captions are fixed text, so `check.py` fails until the captions are updated to match.
