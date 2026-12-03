"""Verify the field contract and exact Unicode evidence for every submitted output.

Usage: python tools/verify.py [--out out] [--compare other-output-directory]
"""
import argparse
import hashlib
import json
from collections import Counter
from pathlib import Path


def load(path):
    """Parse a UTF-8 JSON file."""
    return json.loads(path.read_text(encoding="utf-8"))


def transcript(fixtures, pdf):
    """The recorded transcript of a scanned report, checked against the PDF bytes."""
    record_path = fixtures / "transcripts" / f"{pdf.stem}.json"
    if pdf.suffix != ".pdf" or not record_path.exists():
        return None
    record = load(record_path)
    assert record["source_sha256"] == hashlib.sha256(pdf.read_bytes()).hexdigest(), pdf.stem
    body = record["attempts"][-1]["body"]
    body = json.loads(body) if isinstance(body, str) else body
    return body["choices"][0]["message"]["content"]


def verify(outputs, docs, catalog, fixtures=Path("fixtures")):
    """Check every output against the catalog and its source text.

    Every report needs an output; every case must list every catalog field; an extracted field needs
    a value, a confidence and provenance; and each quote must equal the source at its code-point
    offsets (the recorded transcript for a scanned PDF). Returns the counts printed in the summary
    line and stops with an AssertionError naming the document and field at the first problem.
    """
    fields = {spec["id"] for spec in load(catalog)["fields"]}
    paths = {p.stem: p for p in docs.rglob("*.pdf")}
    paths.update({p.stem: p for p in docs.rglob("*.txt")})
    names = {p.stem for p in outputs.glob("*.json")} - {"duplicates"}
    if names != paths.keys():
        raise ValueError(f"Unexpected document set: {names ^ paths.keys()}")
    stats = Counter()
    for name, path in sorted(paths.items()):
        result = load(outputs / f"{name}.json")
        assert result["document_id"] == name, name
        try:
            text = path.read_bytes().decode("utf-8") if path.suffix == ".txt" else None
        except UnicodeDecodeError:
            text = None
        if text is None:
            text = transcript(fixtures, path)
            if text is not None:
                assert "machine_transcribed" in result["flags"], name
                stats["transcribed"] += 1
        if text is None:
            assert result["cases"] == [] and "unsupported_format" in result["flags"], name
            text = ""
        stats["documents"] += 1
        for index, case in enumerate(result["cases"]):
            stats["cases"] += 1
            assert case["case_index"] == index and case["fields"].keys() == fields, name
            for key, field in case["fields"].items():
                status = field["status"]
                assert status in {"extracted", "unknown", "conflict"}, (name, key)
                stats[status] += 1
                if status == "extracted":
                    assert "value" in field and field["confidence"] in {"low", "medium", "high"}, (name, key)
                    assert field.get("provenance"), (name, key)
                else:
                    assert "value" not in field, (name, key)
                for span in field.get("provenance", []):
                    start, end = span["start"], span["end"]
                    assert 0 <= start < end <= len(text) and text[start:end] == span["quote"], (name, key, span)
                    stats["exact_spans"] += 1
    return stats


def main():
    """Run the checks, optionally compare with a second output folder, and print the counts."""
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--out", type=Path, default=Path("out"))
    parser.add_argument("--docs", type=Path, default=Path("documents"))
    parser.add_argument("--catalog", type=Path, default=Path("catalog/field_catalog.json"))
    parser.add_argument("--fixtures", type=Path, default=Path("fixtures"))
    parser.add_argument("--compare", type=Path)
    args = parser.parse_args()
    stats = verify(args.out, args.docs, args.catalog, args.fixtures)
    if args.compare:
        original = {p.name: load(p) for p in args.out.glob("*.json")}
        rebuilt = {p.name: load(p) for p in args.compare.glob("*.json")}
        assert original == rebuilt, "Replay differs from the output set or JSON values"
    print(" | ".join(f"{k}={v}" for k, v in stats.items()))


if __name__ == "__main__":
    main()
