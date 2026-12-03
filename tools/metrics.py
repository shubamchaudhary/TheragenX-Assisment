"""Print recorded inference volume and latency without contacting a provider."""
import argparse
import json
from pathlib import Path
from statistics import median


def main():
    """Print attempts, token use and model time for every recording under --fixtures."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--fixtures", type=Path, default=Path("fixtures"))
    args = parser.parse_args()
    inputs = outputs = attempts = 0
    seconds = []
    docs = sorted(args.fixtures.rglob("*.json"))
    print(f"{'Recording':24} {'Attempts':>8} {'Input':>8} {'Output':>8} {'Model s':>9}")
    for doc in docs:
        record = json.loads(doc.read_text(encoding="utf-8"))
        calls = record["attempts"]
        body = calls[-1].get("body", {})
        if isinstance(body, str):
            body = json.loads(body)
        usage, timing = body.get("usage", {}), body.get("timings", {})
        input_tokens = usage.get("prompt_tokens", 0)
        output_tokens = usage.get("completion_tokens", 0)
        duration = None
        if "prompt_ms" in timing and "predicted_ms" in timing:
            duration = (timing["prompt_ms"] + timing["predicted_ms"]) / 1000
            seconds.append(duration)
        elapsed = f"{duration:.1f}" if duration is not None else "n/a"
        label = doc.relative_to(args.fixtures).with_suffix("").as_posix()
        print(f"{label:24} {len(calls):8} {input_tokens:8} {output_tokens:8} {elapsed:>9}")
        inputs += input_tokens
        outputs += output_tokens
        attempts += len(calls)
    print(f"{len(docs)} recordings, {attempts} attempts, {inputs} input and {outputs} completion tokens.")
    if seconds:
        print(f"Median model time {median(seconds):.1f} s; longest {max(seconds):.1f} s (excludes queue and HTTP).")


if __name__ == "__main__":
    main()
