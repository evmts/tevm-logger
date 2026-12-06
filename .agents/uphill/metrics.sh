set -eu
metric() {
    if python3 "$2" ${3:+"$3"}; then result=pass; else result=fail; fi
    echo "$1 $2 $result" >> "$UPHILL_METRICS"
}
metric audit-current scripts/check-safety-audit.py
metric model-current verify/smt/run_smt_suite.py --check
