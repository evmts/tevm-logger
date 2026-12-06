set -eu
python3 verify/smt/run_smt_suite.py --check
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/verify/smt" "$scratch/src"
cp verify/smt/{model_pins.json,run_smt_suite.py} "$scratch/verify/smt/"
cp src/{createLogger.js,LogOptions.ts} "$scratch/src/"
cp pnpm-lock.yaml "$scratch/"
echo '// simulated drift' >> "$scratch/src/createLogger.js"
if (cd "$scratch" && python3 verify/smt/run_smt_suite.py --check); then
    echo 'unexpected pin acceptance' >&2
    exit 1
fi
