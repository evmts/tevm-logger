"""Engineering video: one child.info() call, from the package's own source to a line on stdout.

File and line references come from data/trace.json, which evidence/trace.mjs recorded from
live stack traces. Code excerpts are from evmts/tevm-logger at 4be8db0 only; Pino is named, not quoted.
"""
import json
import math
import re

from kit import BG, BLUE, CARD, GREEN, HERE, INK, MUTED, PALE, RED, RULE, Film, heading, source, width

T = json.loads((HERE / "data" / "trace.json").read_text())
TIME = json.loads((HERE / "data" / "timing.json").read_text())
LEVELS = ["trace", "debug", "info", "warn", "error", "fatal"]


def line_of(stack, fn):
    """'lib/tools.js:69' for the named function in a recorded stack."""
    for f in T[stack]:
        m = re.match(r"(?:Pino\.)?(\w+).*\(pino/(.+)\)", f)
        if m[1] == fn:
            return m[2]
    raise KeyError(fn)


def request(c, b):
    p = b.on(0)
    c.text(64, 170 + 14 * (1 - p), "One log call,", 72, "bold", a=p)
    c.text(64, 252 + 14 * (1 - p), "followed to stdout", 72, "bold", GREEN, p)
    c.rect(64, 316, 1152, 82, CARD, p, 10, RULE)
    c.text(92, 366, "child.info({ method: 'eth_call' }, 'handling %s', 'request')", 26, "monob", a=p)
    q = b.on(1)
    c.arrow(104, 410, 104, 456, p=q)
    c.rect(64, 468, 1152, 82, INK, q, 10)
    s = '{"level":30, … ,"name":"rpc","requestId":"abc","method":"eth_call","msg":"handling request"}'
    c.text(92, 516, s, 20, "mono", "#FFFFFF", q)
    source(c, f"Recorded run: src/createLogger.js at 4be8db0, pino 10.4.0, Node {T['node']}", p)


SRC = [
    (43, "export const createLogger = (options) => {"),
    (44, "  const pinoLogger = pino({"),
    (45, "    name: options.name,"),
    (46, "    level: options.level,"),
    (47, "  })"),
    (48, "  return pinoLogger"),
    (49, "}"),
]


def factory(c, b):
    heading(c, "All of the package's own logic")
    c.rect(64, 120, 760, 400, CARD, b.on(0), 10, RULE)
    c.rect(76, 246, 736, 100, PALE, b.on(1), 6)
    for i, (n, s) in enumerate(SRC):
        a = b.on(0, i * 0.08)
        c.text(120, 172 + i * 50, str(n), 18, "mono", MUTED, a, "r")
        c.text(144, 172 + i * 50, s, 24, "monob" if n in (45, 46) else "mono", a=a)
    c.text(64, 560, "src/createLogger.js", 22, "mono", MUTED, b.on(0))
    q = b.on(1)
    c.arrow(836, 296, 896, 296, GREEN, q)
    c.text(916, 288, "Only two options", 28, "bold", a=q)
    c.text(916, 324, "are forwarded", 28, "bold", a=q)
    r = b.on(2)
    c.text(916, 402, "The return value", 24, color=MUTED, a=r)
    c.text(916, 434, "is the pino logger", 24, color=MUTED, a=r)
    c.text(916, 466, "itself.", 24, color=MUTED, a=r)
    source(c, "Excerpt: evmts/tevm-logger at 4be8db0, lines 43 to 49, tabs shown as two spaces", b.on(0))


def construct(c, b):
    heading(c, "The level check happens before you log")
    c.text(64, 142, "createLogger({ name: 'rpc', level: 'info' })", 24, "mono", a=b.on(0))
    for i, n in enumerate(LEVELS):
        q = b.on(0, 0.2 + i * 0.1)
        y = 176 + i * 56
        off = i < 2
        r = b.on(1, i * 0.1)
        c.rect(64, y, 1152, 46, CARD, q, 6, RULE)
        c.text(92, y + 31, f"logger.{n}", 23, "monob", a=q)
        c.text(330, y + 31, str((i + 1) * 10), 23, "mono", MUTED, q)
        c.arrow(420, y + 23, 520, y + 23, RED if off else GREEN, r)
        c.text(544, y + 31, "noop" if off else "LOG", 23, "monob", RED if off else GREEN, r)
        c.text(660, y + 31, "an empty function" if off else "formats and writes", 23, color=MUTED, a=r)
    c.text(64, 560, "Below the threshold, the call does no formatting at all.", 26, "bold", a=b.on(2))
    source(c, "Observed: logger.debug.name is noop, logger.info.name is LOG. Set in pino lib/levels.js.", b.on(0))


def child(c, b):
    heading(c, "A child is a thin layer over its parent")
    p, q = b.on(0), b.on(1)
    c.rect(700, 150, 516, 320, CARD, p, 10, GREEN, 3)
    c.text(728, 198, "logger", 28, "monob", GREEN, p)
    for i, s in enumerate(["level methods", "output stream", "clock and serializers"]):
        c.text(728, 248 + i * 40, s, 24, a=p)
    c.text(728, 400, "bound text", 20, "bold", MUTED, p)
    c.text(728, 434, '"pid":…,"hostname":…,"name":"rpc"', 21, "mono", GREEN, p)
    c.rect(64, 150, 516, 320, CARD, q, 10, BLUE, 3)
    c.text(92, 198, "child", 28, "monob", BLUE, q)
    c.text(92, 248, "logger.child({ requestId: 'abc' })", 22, "mono", a=q)
    c.text(92, 400, "bound text, ready to paste", 20, "bold", MUTED, q)
    c.text(92, 434, 'parent\'s text + "requestId":"abc"', 21, "mono", BLUE, q)
    r = b.on(1, 0.5)
    c.arrow(580, 224, 694, 224, INK, r)
    c.text(638, 208, "prototype", 19, color=MUTED, a=r, anchor="m")
    c.text(64, 532, "Nothing is written back to the parent.", 28, "bold", a=b.on(2))
    source(c, "Observed: Object.getPrototypeOf(child) === logger. See child() in pino lib/proto.js.", p)


def pipeline(c, b):
    heading(c, "Inside the call")
    stops = [
        ("LOG", line_of("writeStack", "LOG"), "splits object,", "message, values"),
        ("write", line_of("serializeStack", "write"), "reads the clock,", "calls asJson"),
        ("_asJson", line_of("serializeStack", "_asJson"), "joins the text", "into one line"),
        ("stream.write", line_of("writeStack", "write"), "sends the line", "to stdout"),
    ]
    bw, gap = 258, 40
    for i, (n, where, l1, l2) in enumerate(stops):
        q = b.on(0, i * 0.12)
        x = 64 + i * (bw + gap)
        now = b.between(i, i + 1) if i < 3 else (1.0 if b.t >= b.starts[3] else 0)
        c.rect(x, 124, bw, 176, PALE if now else CARD, q, 10, GREEN if now else RULE, 3 if now else 1.5)
        c.text(x + 20, 166, n, 26, "monob", a=q)
        c.text(x + 20, 196, where, 18, "mono", MUTED, q)
        c.text(x + 20, 242, l1, 23, a=q)
        c.text(x + 20, 272, l2, 23, a=q)
        if i:
            c.arrow(x - gap + 3, 212, x - 4, 212, p=q)
    # What the record looks like after each stop.
    c.text(64, 356, "What exists after this step", 22, "bold", MUTED, b.on(0))
    c.rect(64, 374, 1152, 190, CARD, b.on(0), 10, RULE)
    states = [
        [("object   ", MUTED), ("{ method: 'eth_call' }", INK)],
        [("message  ", MUTED), ("'handling request'", INK)],
        [("time     ", MUTED), (str(T["record"]["time"]), INK)],
    ]
    if b.t < b.starts[2]:
        for i, parts in enumerate(states):
            c.runs(96, 424 + i * 50, parts, 25, a=b.on(0 if i < 2 else 1, 0.3))
    else:
        pieces = [
            [('{"level":30', INK), (f',"time":{T["record"]["time"]}', INK)],
            [(',"pid":…,"hostname":…,"name":"rpc"', GREEN), (',"requestId":"abc"', BLUE)],
            [(',"method":"eth_call"', INK), (',"msg":"handling request"}', INK), ("\\n", MUTED)],
        ]
        for i, parts in enumerate(pieces):
            c.runs(96, 424 + i * 50, parts, 25, a=b.on(2, i * 0.45))
        c.text(1190, 548, f"{T['bytes']} bytes", 24, "bold", GREEN, b.on(3), "r")
    source(c, "Stack frames recorded live from pino 10.4.0; pid and hostname values left out", b.on(0))


def matrix(c, b):
    heading(c, "Which calls write a record")
    x0, y0, w, h = 230, 176, 100, 58
    for i, n in enumerate(LEVELS):
        c.text(x0 + i * w + w / 2, y0 - 14, n, 21, "mono", a=b.on(0), anchor="m")
        c.text(x0 - 18, y0 + i * h + 37, n, 21, "mono", a=b.on(0), anchor="r")
    c.text(x0, 128, "method called", 20, "bold", MUTED, b.on(0))
    c.text(64, y0 - 14, "level set", 20, "bold", MUTED, b.on(0))
    for i, row in enumerate(T["matrix"]):
        for j, n in enumerate(row):
            q = b.on(0, 0.2 + (i + j) * 0.09)
            c.rect(x0 + j * w + 2, y0 + i * h + 2, w - 4, h - 4, GREEN if n else CARD, q, 4, None if n else RULE)
            c.text(x0 + j * w + w / 2, y0 + i * h + 37, "1" if n else "0", 21, "monob", "#FFFFFF" if n else MUTED, q, "m")
    y = y0 + 2 * h
    c.rect(x0 - 3, y - 3, 6 * w + 6, h + 6, None, b.on(1), 6, INK, 3.5)
    q = b.on(0, 0.8)
    c.text(890, 262, f"{T['emitted']} of 36", 60, "bold", GREEN, q)
    c.text(890, 304, "pairs write a record", 24, a=q)
    r = b.on(1)
    c.text(890, 384, "Set to info:", 24, "bold", a=r)
    c.text(890, 418, "info and above get through", 24, a=r)
    source(c, "All 36 pairs run by evidence/trace.mjs, one call each", b.on(0))


def timing(c, b):
    heading(c, "What each step costs")
    x0, x1 = 300, 1120
    pos = lambda v: x0 + (x1 - x0) * math.log10(v) / 5
    for e, lab in enumerate(["1 ns", "10 ns", "100 ns", "1 µs", "10 µs", "100 µs"]):
        c.line(pos(10**e), 130, pos(10**e), 430, RULE, b.on(0), 1.5)
        c.text(pos(10**e), 460, lab, 20, color=MUTED, a=b.on(0), anchor="m")
    names = [("suppressed debug", 0), ("create child", 0), ("emitted info", 0), ("create logger", 1)]
    for i, (n, beat) in enumerate(names):
        o = TIME["ops"][n]
        q = b.on(beat, 0.2 + i * 0.12 * (beat == 0), 0.7)
        y = 170 + i * 70
        c.text(276, y + 8, n, 23, a=q, anchor="r")
        m = o["median"]
        lab = f"{m:.1f} ns" if m < 10 else f"{m:,.0f} ns" if m < 1000 else f"{m / 1000:.1f} µs"
        x = pos(m)
        c.rect(x + 14, y - 16, width(lab, "bold", 23) + 12, 32, BG, q, 0)
        c.dot(x, y, 10, GREEN if beat else INK, q)
        c.text(x + 20, y + 8, lab, 23, "bold", a=q)
    c.text(710, 494, "median time per call, log scale", 20, color=MUTED, a=b.on(0), anchor="m")
    ratio = TIME["ops"]["create logger"]["median"] / TIME["ops"]["create child"]["median"]
    c.text(64, 556, f"A new logger costs about {round(ratio, -1):.0f} times a new child.", 28, "bold", a=b.on(2))
    source(c, f"100 batches of 2,000 calls, Node {TIME['node']}, shared 4-core VM, stdout stubbed. Absolute times will vary.", b.on(0))


TEST = [
    (65, "expect(childRecord).toMatchObject({ name, requestId, msg: 'from-child' })"),
    (66, "expect(parentRecord).toMatchObject({ name, msg: 'from-parent' })"),
    (67, "expect(parentRecord).not.toHaveProperty('requestId')"),
]


def proof(c, b):
    heading(c, "How the project guards this path")
    c.rect(64, 120, 1152, 176, CARD, b.on(0), 10, RULE)
    c.rect(76, 236, 1128, 48, PALE, b.on(0, 0.8), 6)
    for i, (n, s) in enumerate(TEST):
        a = b.on(0, i * 0.12)
        c.text(116, 166 + i * 50, str(n), 18, "mono", MUTED, a, "r")
        c.text(140, 166 + i * 50, s, 22, "monob" if n == 67 else "mono", a=a)
    c.text(64, 332, "test/logger.fuzz.spec.ts, run with 200 random inputs", 22, color=MUTED, a=b.on(0))
    rows = [
        ("Run for this video", "17 of 17 upstream tests passed", GREEN, 1),
        ("Run for this video", "record parity with direct pino passed", GREEN, 1),
        ("Reported in the README", "Lean and Z3 models, not rerun here", MUTED, 2),
    ]
    for i, (who, what, col, beat) in enumerate(rows):
        q = b.on(beat, 0.25 * (i % 2))
        y = 402 + i * 62
        c.text(64, y, who, 24, "bold", col, q)
        c.text(400, y, what, 26, a=q)
        c.line(64, y + 21, 1216, y + 21, RULE, q)
    source(c, "Excerpt and tests: evmts/tevm-logger at 4be8db0, Node 26.15.1", b.on(0))


def owners(c, b):
    heading(c, "Where to look when something is off")
    cols = [
        ("tevm-logger", GREEN, ["The name and level options", "The Level and Logger types", "ESM and CommonJS builds"]),
        ("pino", BLUE, ["Filtering and child loggers", "JSON text and formatting", "Writing to stdout"]),
    ]
    for i, (n, col, items) in enumerate(cols):
        q = b.on(i)
        x = 64 + i * 592
        c.rect(x, 130, 560, 330, CARD, q, 10, col, 3)
        c.text(x + 32, 190, n, 34, "monob", col, q)
        for k, s in enumerate(items):
            c.text(x + 32, 262 + k * 62, s, 27, a=b.on(i, 0.2 + k * 0.15))
    c.text(640, 530, "A small seam: two options in, one pino logger out", 30, "bold", a=b.on(1, 0.6), anchor="m")
    source(c, "Summary of src/ at 4be8db0 and pino 10.4.0", b.on(0))


FILM = Film(
    "engineering",
    "tevm-logger: engineering",
    [
        (request, [
            "This is one real log call.",
            "It ends as one line of JSON. Here are the main steps.",
        ]),
        (factory, [
            "The package's own runtime code is one seven-line function.",
            "It hands a name and a level to Pino.",
            "Then it returns Pino's logger, unwrapped.",
        ]),
        (construct, [
            "At creation, Pino gives each level its own method.",
            "Levels under the threshold get an empty function.",
            "Filtering is settled before you log.",
        ]),
        (child, [
            "The parent holds the methods, the stream and ready-made JSON text.",
            "The child inherits all that and adds its own requestId text.",
            "The parent is left unchanged.",
        ]),
        (pipeline, [
            "Now the call. LOG separates the object and fills in the message.",
            "write stamps the time and asks for JSON.",
            "_asJson joins level, time, bound text, your field and the message.",
            "Then the finished line goes to stdout.",
        ]),
        (matrix, [
            "We ran every level against every threshold.",
            "At info, trace and debug write nothing.",
        ]),
        (timing, [
            "Skipped calls cost a few nanoseconds. Written ones cost far more.",
            "Building a new logger is the expensive step.",
            "So reuse the logger, and make one child per request.",
        ]),
        (proof, [
            "A property test checks that child fields never reach the parent.",
            "The upstream tests passed when we ran them.",
            "The formal models are reported by the project, not rerun here.",
        ]),
        (owners, [
            "Wrong name or level? Start in tevm-logger.",
            "Wrong JSON or output? Start in Pino.",
        ]),
    ],
)  # fmt: skip
