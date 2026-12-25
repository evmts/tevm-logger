"""Snapshot the public npm registry figures used by the state video into data/facts.json.

Anonymous reads of registry.npmjs.org only. Figures move daily, so a re-run changes the
numbers on screen: re-read the captions in state.py before publishing a new snapshot.
"""
import datetime
import json
import pathlib
import urllib.parse
import urllib.request

REG = "https://registry.npmjs.org/"
FAMILY = ["@tevm/logger", "@tevm/node", "@tevm/common", "@tevm/blockchain", "@tevm/evm", "@tevm/state"]
OTHERS = ["pino", "consola", "winston", "loglevel", "bunyan"]


def get(path):
    with urllib.request.urlopen(REG + path, timeout=60) as r:
        return json.load(r)


def downloads(name):
    q = urllib.parse.urlencode({"text": name, "size": 20})
    for o in get("-/v1/search?" + q)["objects"]:
        if o["package"]["name"] == name:
            return {**o["downloads"], "dependents": int(o["dependents"]), "updated": o["updated"][:10]}
    raise SystemExit(f"{name}: not in registry search results")


def main():
    logger = get("@tevm%2flogger")
    versions = [
        {"v": v, "date": logger["time"][v][:10], "pino": m["dependencies"]["pino"]}
        for v, m in logger["versions"].items()
    ]
    declares = {}
    for name in FAMILY[1:] + ["@tevm/compiler"]:
        d = get(name.replace("/", "%2f"))
        m = d["versions"][d["dist-tags"]["latest"]]
        declares[name] = {"version": m["version"], "logger": m.get("dependencies", {}).get("@tevm/logger")}
    out = {
        "retrieved": datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%d"),
        "tags": logger["dist-tags"],
        "versions": versions,
        "declares": declares,
        "downloads": {n: downloads(n) for n in FAMILY + OTHERS},
    }
    path = pathlib.Path(__file__).parent.parent / "data" / "facts.json"
    path.write_text(json.dumps(out, indent=1) + "\n")
    print(path, out["retrieved"])


main()
