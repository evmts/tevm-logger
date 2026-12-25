"""Product video: install, write, run, check. Every record shown was captured in data/product.json."""
import json

from kit import BLUE, CARD, GREEN, HERE, INK, MUTED, PALE, RED, RULE, Film, heading, source

P = json.loads((HERE / "data" / "product.json").read_text())
APP, VAR = P["app"], P["variants"]
SKIP = ("time", "pid", "hostname")
PAPER = "#FFFFFF"


def record(c, x, y, row, size, a, dim=()):
    """One JSON record with the three machine fields left out; name green, child binding blue."""
    keys = [k for k in row if k not in SKIP]
    parts = [("{", INK)]
    for i, k in enumerate(keys):
        v = row[k]
        if k == "err":
            v = "{…}"
        else:
            v = json.dumps(v)
        color = {"name": GREEN, "requestId": BLUE, "err": RED}.get(k, INK)
        parts += [(f'"{k}":{v}', MUTED if k in dim else color), ("," if i < len(keys) - 1 else "}", INK)]
    return c.runs(x, y, parts, size, a=a)


def terminal(c, y, h, a=1.0):
    c.rect(64, y, 1152, h, INK, a, 10)


def goal(c, b):
    p = b.on(0)
    c.text(64, 190 + 14 * (1 - p), "Follow one request", 72, "bold", a=p)
    c.text(64, 272 + 14 * (1 - p), "through a shared log", 72, "bold", GREEN, p)
    q = b.on(1)
    c.rect(64, 360, 1152, 180, CARD, q, 10, RULE)
    for i, row in enumerate(APP):
        r = b.on(1, 0.2 + i * 0.25)
        record(c, 92, 408 + i * 50, row, 19.5, r)
    source(c, "Captured output. time, pid and hostname are left out here for width.", q)


def install(c, b):
    heading(c, "1. Install")
    p = b.on(0)
    terminal(c, 130, 190, p)
    cmd = "npm install @tevm/logger"
    n = int(len(cmd) * min(1, max(0, (b.t - 0.4) / 1.3)))
    c.text(96, 196, "$ " + cmd[:n], 30, "mono", PAPER, p)
    c.text(96, 262, "added 14 packages", 26, "mono", "#A9D8C6", b.on(0, 1.9, 0.2))
    rows = [("Installed", P["package"]), ("Brings in", f"pino {P['pino']}"), ("Run on", f"Node {P['node']}")]
    for i, (k, v) in enumerate(rows):
        q = b.on(1, i * 0.25)
        c.text(64, 394 + i * 62, k, 26, color=MUTED, a=q)
        c.text(250, 394 + i * 62, v, 26, "monob", a=q)
        c.line(64, 412 + i * 62, 1216, 412 + i * 62, RULE, q)
    source(c, "Run on 25 Dec 2026 with npm's latest tag. 1.0.0 was not yet on npm.", p)


CODE = [
    [("import { createLogger } from '@tevm/logger'", INK)],
    [],
    [("const logger = createLogger({ ", INK), ("name: 'rpc'", GREEN), (", level: 'info' })", INK)],
    [("const child = logger.child({ ", INK), ("requestId: 'abc'", BLUE), (" })", INK)],
    [],
    [("child.debug('filtered')", INK)],
    [("child.info({ method: 'eth_call' }, 'handling %s', 'request')", INK)],
    [("child.error({ err: new TypeError('invalid request') }, 'request failed')", INK)],
    [("logger.info('ready')", INK)],
]


def write(c, b):
    heading(c, "2. Write app.mjs")
    c.rect(64, 120, 1152, 456, CARD, b.on(0), 10, RULE)
    beat = [0, 0, 0, 1, 1, 2, 2, 2, 2]
    marks = {0: (2, 2), 1: (3, 3), 2: (5, 8)}
    for k, (lo, hi) in marks.items():
        on = b.between(k, k + 1) * b.on(k)
        c.rect(76, 134 + lo * 47, 1128, 47 * (hi - lo + 1), PALE, on, 6)
    for i, parts in enumerate(CODE):
        a = b.on(beat[i], 0.08 * i if beat[i] == 0 else 0.1 * (i - 3 * beat[i] + 1))
        c.text(116, 166 + i * 47, str(i + 1), 18, "mono", MUTED, a, "r")
        c.runs(140, 166 + i * 47, parts, 22, a=a)
    source(c, "Same calls as test/logger.e2e.spec.ts at 4be8db0", b.on(0))


def run(c, b):
    heading(c, "3. Run it")
    p = b.on(0)
    terminal(c, 116, 64, p)
    c.text(92, 157, "$ node app.mjs", 24, "mono", PAPER, p)
    calls = ["child.debug", "child.info", "child.error", "logger.info"]
    for i, name in enumerate(calls):
        q = b.on(0, 0.5 + i * 0.3)
        y = 222 + i * 92
        c.text(64, y, name, 22, "monob", a=q)
        c.arrow(76, y + 12, 76, y + 42, RED if i == 0 else MUTED, q)
        if i == 0:
            c.text(100, y + 42, "nothing written: debug is below info", 22, "bold", RED, q)
        else:
            end = record(c, 100, y + 42, APP[i - 1], 19, q)
        c.line(64, y + 58, 1216, y + 58, RULE, q)
    c.text(end + 30, 222 + 3 * 92 + 42, "no requestId here", 22, "bold", BLUE, b.on(2))
    source(c, "Captured output. time, pid and hostname left out; err shortened.", p)


def read(c, b):
    heading(c, "4. Read a record")
    row = APP[0]
    p = b.on(0)
    c.rect(64, 120, 1152, 84, CARD, p, 10, RULE)
    record(c, 88, 171, row, 19.5, p)
    rows = [
        ("level", "30", "info. 40 is warn, 50 is error", INK, 0),
        ("name", "rpc", "which component wrote it", GREEN, 0),
        ("requestId", "abc", "bound once on the child logger", BLUE, 1),
        ("method", "eth_call", "the object you passed first", INK, 1),
        ("msg", "handling request", "%s filled in from the last argument", INK, 1),
    ]
    for i, (k, v, why, col, beat) in enumerate(rows):
        q = b.on(beat, 0.3 + 0.2 * (i % 3))
        y = 266 + i * 64
        c.text(64, y, k, 25, "monob", col, q)
        c.text(270, y, v, 25, "mono", a=q)
        c.text(620, y, why, 25, color=MUTED, a=q)
        c.line(64, y + 21, 1216, y + 21, RULE, q)
    source(c, "Record 1 of 3, captured on 25 Dec 2026", p)


def verify(c, b):
    heading(c, "5. Tell that it worked")
    p = b.on(0)
    terminal(c, 120, 150, p)
    c.text(92, 178, "$ node app.mjs | node check.mjs", 26, "mono", PAPER, p)
    c.text(92, 232, P["check"], 26, "mono", "#A9D8C6", b.on(0, 0.9, 0.2))
    tests = [
        "Exactly 3 records, so debug was dropped",
        "Levels are 30, 50, 30",
        "requestId is abc, abc, then missing",
        "The error kept its type, TypeError",
    ]
    for i, s in enumerate(tests):
        q = b.on(1, i * 0.25)
        y = 334 + i * 58
        c.dot(78, y - 8, 8, GREEN, q)
        c.text(108, y, s, 28, a=q)
    source(c, "evidence/check.mjs. It exits non-zero if a record is missing; that was tested too.", p)


def order(c, b):
    heading(c, "Put the object first")
    for i, (call, row, col, note) in enumerate(
        [
            ("logger.info({ port: 8545 }, 'listening')", VAR[0], GREEN, "port is a field"),
            ("logger.info('listening', { port: 8545 })", VAR[1], RED, "port is gone, with no warning"),
        ]
    ):
        q = b.on(i)
        y = 122 + i * 232
        c.rect(64, y, 1152, 208, CARD, q, 10, col, 2.5)
        c.text(92, y + 50, call, 26, "monob", a=q)
        c.arrow(104, y + 68, 104, y + 106, p=b.on(i, 0.3))
        r = b.on(i, 0.6)
        record(c, 92, y + 138, row, 22, r)
        c.text(92, y + 182, note, 24, "bold", col, r)
    source(c, "Captured with pino 9.14.0. The docs also say object first.", b.on(0))


def louder(c, b):
    heading(c, "Turn up one child, not everything")
    p = b.on(0)
    c.rect(64, 120, 1152, 76, CARD, p, 10, RULE)
    c.text(92, 167, "child.level = 'debug'", 28, "monob", BLUE, p)
    for i, (call, beat) in enumerate([("child.debug('now visible')", 1), ("logger.debug('parent still hidden')", 1)]):
        q = b.on(beat, i * 0.6)
        y = 270 + i * 150
        c.text(64, y, call, 26, "mono", a=q)
        c.arrow(84, y + 18, 84, y + 54, RED if i else MUTED, q)
        if i:
            c.text(108, y + 62, "nothing written", 24, "bold", RED, q)
        else:
            record(c, 108, y + 62, VAR[2], 22, q)
    source(c, "Captured output of evidence/variants.mjs", p)


def recap(c, b):
    heading(c, "What to keep")
    rows = [
        ("createLogger({ name, level })", "once per component", GREEN),
        ("logger.child({ requestId })", "once per request", BLUE),
        ("child.info({ field }, 'message')", "object first", INK),
    ]
    for i, (code, why, col) in enumerate(rows):
        q = b.on(0, i * 0.35)
        y = 130 + i * 142
        c.rect(64, y, 1152, 118, CARD, q, 10, RULE)
        c.text(96, y + 70, code, 28, "monob", col, q)
        c.text(1184, y + 70, why, 28, a=q, anchor="r")
    source(c, "Rerun: evidence/app.mjs, check.mjs and variants.mjs", b.on(0))


FILM = Film(
    "product",
    "tevm-logger: product",
    [
        (goal, [
            "Several parts of a program write to one log. Which lines belong to one request?",
            "@tevm/logger can tag them for you. Here is the whole loop.",
        ]),
        (install, [
            "Install the package from npm.",
            "npm's latest tag gave us 1.0.0-next.148. We ran it on Node 26.",
        ]),
        (write, [
            "Create one logger with a name and a minimum level.",
            "Make a child for the request. Its requestId goes on every line it writes.",
            "Then log: three calls on the child, one on the parent.",
        ]),
        (run, [
            "Run it. Four calls write three records.",
            "The debug call disappears because the level is info.",
            "The parent's record has no requestId.",
        ]),
        (read, [
            "Each record is one line of JSON. Levels are numbers: 30 means info.",
            "Your bindings, your fields and the finished message are all there.",
        ]),
        (verify, [
            "Do not judge by eye. Pipe the output into a small checker.",
            "It confirms the count, the levels, the request tags and the error type.",
        ]),
        (order, [
            "One mistake to avoid. The object goes before the message.",
            "Swap them and the field is silently lost.",
        ]),
        (louder, [
            "To debug one request, raise the level on that child.",
            "The child speaks up. The parent stays quiet.",
        ]),
        (recap, [
            "One logger per component, one child per request, and the object first.",
        ]),
    ],
)  # fmt: skip
