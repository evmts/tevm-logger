"""State video: where @tevm/logger stands, from dated primary sources (see SOURCES.md)."""
import datetime
import json
import math

from kit import BG, BLUE, CARD, GREEN, HERE, INK, MUTED, PALE, RED, RULE, Film, heading, source, width

F = json.loads((HERE / "data" / "facts.json").read_text())
DL = F["downloads"]
FAMILY = ["@tevm/logger", "@tevm/node", "@tevm/common", "@tevm/blockchain", "@tevm/evm", "@tevm/state"]
OTHERS = ["pino", "consola", "winston", "loglevel", "bunyan"]


def opening(c, b):
    p = b.on(0)
    c.text(64, 190 + 14 * (1 - p), "One small logger,", 72, "bold", a=p)
    c.text(64, 272 + 14 * (1 - p), "one step short of 1.0", 72, "bold", GREEN, p)
    for i, (n, label) in enumerate(
        [("4", "shipped source files"), ("1", "runtime dependency: pino"), (str(len(F["versions"])), "versions on npm")]
    ):
        q = b.on(1, i * 0.35)
        x = 64 + i * 384
        c.line(x, 372, x + 344 * q, 372, INK, 1, 2)
        c.text(x, 452, n, 64, "bold", a=q)
        c.text(x, 494, label, 24, color=MUTED, a=q)
    source(c, "Source tree at 4be8db0 and registry.npmjs.org, read 25 Dec 2026", b.on(1))


def origin(c, b):
    heading(c, "It moved out of the monorepo, not out of the family")
    p, q = b.on(0), b.on(1)
    c.rect(64, 130, 520, 430, CARD, p, 10, RULE)
    c.text(92, 176, "evmts/tevm", 28, "monob", a=p)
    names = ["node", "common", "blockchain", "evm", "state"]
    for i, n in enumerate(names):
        r = b.on(0, 0.2 + i * 0.1)
        y = 204 + i * 68
        c.rect(92, y, 236, 50, PALE, r)
        c.text(112, y + 33, f"@tevm/{n}", 21, "mono", a=r)
    # The logger package slides from the monorepo into its own repository.
    x = 360 + (820 - 360) * q
    left = b.on(1, 0.45)
    c.rect(360, 320, 200, 86, None, left, 6, MUTED)
    c.text(460, 370, "packages/logger", 19, "mono", MUTED, left, "m")
    c.rect(708, 130, 508, 430, CARD, q, 10, RULE)
    c.text(736, 176, "evmts/tevm-logger", 28, "monob", a=q)
    c.rect(x, 320, 284 if q > 0.5 else 200, 86, GREEN, p)
    c.text(x + (142 if q > 0.5 else 100), 371, "@tevm/logger", 24, "monob", "#FFFFFF", p, "m")
    r = b.on(1, 0.6)
    c.text(736, 470, "Same package name", 24, "bold", a=r)
    c.text(736, 504, "Own versions, tests, docs and release", 24, color=MUTED, a=r)
    source(c, "README.md and site/src/pages/relationship-to-tevm.mdx at 4be8db0", p)


def releases(c, b):
    heading(c, "25 versions on npm, every one a prerelease")
    x0, x1 = 210, 1190
    start, end = datetime.date(2024, 4, 1), datetime.date(2026, 12, 31)
    pos = lambda d: x0 + (x1 - x0) * (d - start).days / (end - start).days
    rows = {"8": 200, "9": 310, "10": 420}
    for major, y in rows.items():
        c.text(64, y + 7, f"pino {major}", 22, "mono", a=b.on(0))
        c.line(x0, y, x1, y, RULE, b.on(0))
    for year in (2024, 2025, 2026):
        a = datetime.date(year, 1, 1) if year > 2024 else start
        z = datetime.date(year, 12, 31)
        n = sum(v["date"].startswith(str(year)) for v in F["versions"])
        if year > 2024:
            c.line(pos(a), 150, pos(a), 480, RULE, b.on(0), 1.5)
        mid = (pos(a) + pos(z)) / 2
        c.text(mid, 508, str(year), 24, "bold", a=b.on(0), anchor="m")
        c.text(mid, 542, f"{n} release" + "s" * (n > 1), 22, color=MUTED, a=b.on(1, (year - 2024) * 0.4), anchor="m")
    for i, v in enumerate(F["versions"]):
        q = b.on(0, 0.3 + i * 0.09, 0.3)
        major = v["pino"].lstrip("^").split(".")[0]
        c.dot(pos(datetime.date.fromisoformat(v["date"])), rows[major], 9.5 * q, BG, q)
        c.dot(pos(datetime.date.fromisoformat(v["date"])), rows[major], 8 * q, GREEN, q)
    last = F["versions"][-1]
    x = pos(datetime.date.fromisoformat(last["date"]))
    c.text(x, 396, last["v"], 20, "monob", a=b.on(2), anchor="m")
    c.text(x, 454, "22 May 2026", 20, color=MUTED, a=b.on(2), anchor="m")
    source(c, "registry.npmjs.org/@tevm/logger: publish times and declared pino range, read 25 Dec 2026", b.on(0))


def users(c, b):
    heading(c, "Its known users are other Tevm packages")
    for i, n in enumerate(FAMILY[1:]):
        q = b.on(0, i * 0.15)
        y = 158 + i * 62
        c.text(64, y, n, 26, "monob", a=q)
        c.text(360, y, F["declares"][n]["logger"], 21, "mono", MUTED, q)
        c.line(64, y + 20, 610, y + 20, RULE, q)
    q = b.on(1)
    c.text(64, 480, "npm reports 6 dependents in total.", 24, a=q)
    c.text(64, 514, "Five are identified above.", 24, a=q)
    q = b.on(2)
    c.rect(676, 130, 540, 384, CARD, q, 10, RULE)
    c.text(706, 176, "The usual workflow", 26, "bold", a=q)
    code = [
        ("createTevmNode({", INK),
        ("  loggingLevel: 'debug',", BLUE),
        ("})", INK),
    ]
    for i, (s, col) in enumerate(code):
        c.text(706, 226 + i * 32, s, 22, "mono", col, q)
    r = b.on(2, 0.6)
    c.arrow(730, 316, 730, 366, p=r)
    c.text(706, 402, "name:  TevmClient", 22, "mono", GREEN, r)
    c.text(706, 434, "level: debug", 22, "mono", GREEN, r)
    c.text(706, 486, "Left unset, the level is warn.", 24, a=b.on(2, 1.2))
    source(c, "Latest-tag manifests on npm; site/src/pages/guides/tevm-node.mdx at 4be8db0", b.on(0))


def adoption(c, b):
    heading(c, "Its downloads match the rest of the set")
    top = 20000
    x0, scale = 330, 700 / top
    for i, n in enumerate(FAMILY):
        q = b.on(0, 0.2, 0.9) if i == 0 else b.on(1, i * 0.12, 0.9)
        y = 140 + i * 58
        v = DL[n]["monthly"]
        c.text(306, y + 24, n, 22, "monob" if i == 0 else "mono", a=q, anchor="r")
        c.rect(x0, y + 2, v * scale * q, 30, GREEN if i == 0 else "#9DB3A8", 1, 4)
        done = b.on(0, 1.1) if i == 0 else b.on(1, i * 0.12 + 0.9)
        c.text(x0 + v * scale + 14, y + 25, f"{v:,}", 22, "bold", a=done)
    c.line(x0, 134, x0, 482, INK, b.on(0), 1.5)
    c.text(x0, 512, "npm downloads, last month", 20, color=MUTED, a=b.on(0))
    c.text(64, 562, f"Last week, @tevm/logger: {DL['@tevm/logger']['weekly']:,}", 26, "bold", a=b.on(2))
    c.text(560, 562, "about 3,900 would match the monthly pace", 22, color=MUTED, a=b.on(2, 0.4))
    source(c, "registry.npmjs.org search metadata, counts updated 23 Dec 2026, read 25 Dec 2026", b.on(0))


def competition(c, b):
    heading(c, "General-purpose loggers are in another range")
    x0, x1 = 250, 1130
    pos = lambda v: x0 + (x1 - x0) * (math.log10(v) - 3) / 5
    for e, lab in zip(range(3, 9), ["1 thousand", "10 thousand", "100 thousand", "1 million", "10 million", "100 million"]):
        c.line(pos(10**e), 130, pos(10**e), 500, RULE, b.on(0), 1.5)
        c.text(pos(10**e), 528, lab, 18, color=MUTED, a=b.on(0), anchor="m")
    for i, n in enumerate([*OTHERS, "@tevm/logger"]):
        own = n == "@tevm/logger"
        q = b.on(1 if own else 0, 0.2 + i * 0.1 * (not own), 0.7)
        y = 162 + i * 60
        v = DL[n]["weekly"]
        lab = f"{v:,}" if own else f"{v / 1e6:.1f}M"
        c.text(226, y + 7, n, 22, "monob" if own else "mono", a=q, anchor="r")
        x = pos(v)
        c.dot(x, y, 9, GREEN if own else INK, q)
        c.rect(x + 14, y - 14, width(lab, "bold", 22) + 12, 28, BG, q, 0)
        c.text(x + 20, y + 8, lab, 22, "bold", a=q)
    c.text(690, 562, "weekly npm downloads, log scale", 20, color=MUTED, a=b.on(0), anchor="m")
    r = b.on(2)
    c.rect(560, 434, 560, 56, PALE, r)
    c.text(840, 470, "createLogger() returns a pino logger", 24, "bold", GREEN, r, "m")
    source(c, "registry.npmjs.org search metadata, counts updated 23 to 24 Dec 2026, read 25 Dec 2026", b.on(0))


def gap(c, b):
    heading(c, "What you install is older than what is on main")
    cards = [
        ("npm install, latest tag", "1.0.0-next.148", "4 Oct 2025", "pino ^9.12.0", 0),
        ("npm, rc tag", "1.0.0-rc.151", "22 May 2026", "pino ^10.3.1", 0),
        ("GitHub main", "1.0.0", "19 Dec 2026", "pino ^10.4.0", 1),
    ]
    for i, (where, ver, day, dep, beat) in enumerate(cards):
        q = b.on(beat, i * 0.3 if beat == 0 else 0)
        x = 64 + i * 400
        c.rect(x, 140, 352, 236, CARD, q, 10, GREEN if i == 2 else RULE, 3 if i == 2 else 1.5)
        c.text(x + 26, 186, where, 22, color=MUTED, a=q)
        c.text(x + 26, 244, ver, 31, "monob", a=q)
        c.text(x + 26, 300, day, 24, a=q)
        c.text(x + 26, 342, dep, 22, "mono", MUTED, q)
    c.arrow(420, 258, 460, 258, p=b.on(0, 0.3))
    q = b.on(2)
    c.line(840, 130, 840, 440, RED, q, 4)
    c.text(840, 478, "Release gate", 28, "bold", RED, q, "m")
    c.text(840, 514, "npm trusted publishing must be set up first", 24, a=q, anchor="m")
    source(c, "npm dist-tags, package.json and .smithers/prompts/gardening.md at 4be8db0", b.on(0))


def unknowns(c, b):
    heading(c, "What this video could not measure")
    items = [
        ("GitHub stars, forks, issue counts", "GitHub API not available to this session"),
        ("Download history", "npm downloads API not reachable from here"),
        ("People using it", "npm counts downloads, not people"),
    ]
    for i, (s, why) in enumerate(items):
        q = b.on(0, i * 0.4)
        y = 168 + i * 84
        c.text(64, y, s, 28, "bold", a=q)
        c.text(600, y, why, 24, color=MUTED, a=q)
        c.line(64, y + 30, 1216, y + 30, RULE, q)
    q = b.on(1)
    c.rect(64, 430, 1152, 120, GREEN, q, 10)
    c.text(96, 480, "Watch for one change", 24, color="#FFFFFF", a=q)
    c.text(96, 524, "npm's latest tag moving to 1.0.0", 34, "bold", "#FFFFFF", q)
    source(c, "Figures are left blank rather than estimated", b.on(0))


FILM = Film(
    "state",
    "tevm-logger: state",
    [
        (opening, [
            "@tevm/logger is the logging package shared across Tevm, an Ethereum node in JavaScript.",
            "This is where it stood on 25 December 2026.",
        ]),
        (origin, [
            "It began inside the Tevm monorepo, beside the packages that use it.",
            "It now has its own repository, under the same package name.",
        ]),
        (releases, [
            "npm lists 25 versions since May 2024, following Pino from 8 to 10.",
            "Releases slowed: 18 in 2024, 6 in 2025, 1 in 2026.",
            "The newest is a release candidate from May.",
        ]),
        (users, [
            "Five published Tevm packages declare it as a dependency.",
            "npm reports six dependents, so direct outside use looks small.",
            "Tevm Node creates the logger for you, from its loggingLevel option (default: warn).",
        ]),
        (adoption, [
            "npm counted 16,891 downloads in the last month.",
            "Siblings have similar totals, which suggests they install together.",
            "The latest week was slower, at 1,119. Downloads are not users.",
        ]),
        (competition, [
            "Four popular loggers each see tens of millions of downloads a week.",
            "@tevm/logger sees about a thousand.",
            "It does not compete with Pino. It wraps it.",
        ]),
        (gap, [
            "A plain npm install still gives you a build from October 2025.",
            "Version 1.0.0 is on main, but was not on npm when we checked.",
            "Maintenance notes hold the release until npm trusted publishing is configured.",
        ]),
        (unknowns, [
            "Some figures were out of reach, so they are left out.",
            "The next milestone is easy to check: npm's latest tag reaching 1.0.0.",
        ]),
    ],
)  # fmt: skip
