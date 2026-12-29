set -eu
python3 verify/smt/run_smt_suite.py --check
scratch=$(mktemp -d)
trap 'rm -rf "$scratch"' EXIT
mkdir -p "$scratch/verify/smt" "$scratch/src"
cp verify/smt/{model_pins.json,run_smt_suite.py} "$scratch/verify/smt/"
cp src/{createLogger.js,LogOptions.ts} "$scratch/src/"
cp pnpm-lock.yaml "$scratch/"
(
    cd "$scratch"
    # A broken copy or a checker startup failure must fail this test.
    python3 verify/smt/run_smt_suite.py --check
    expected='wrapper, level declaration or resolved serializer dependency drift'
    for source in src/createLogger.js src/LogOptions.ts pnpm-lock.yaml; do
        cp "$source" original
        echo '// simulated drift' >> "$source"
        status=0
        output=$(python3 verify/smt/run_smt_suite.py --check 2>&1) || status=$?
        if [ "$status" -ne 1 ] || [ "$output" != "$expected" ]; then
            printf 'Expected pin drift for %s, got exit %s with %s\n' "$source" "$status" "$output" >&2
            exit 1
        fi
        mv original "$source"
    done
)
