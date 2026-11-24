"""Ask the running desk a fixed set of reviewer questions so their answers are recorded.

Start the desk with a live model first (see README, "Ask the report"), then run:
    python tools/record_assistant.py [--desk http://127.0.0.1:8080]

Each question is phrased exactly as the desk's suggestion chip, so a reviewer who clicks the
same chip later gets the recorded answer offline. Recordings land in fixtures/assistant/.
"""
import argparse
import json
import urllib.error
import urllib.request
from pathlib import Path

# (document, case index or None, field id or None, preferred kind for an extracted field).
# Like ui/AskPanel.tsx, an unknown field gets the "why_unknown" question and a conflict the
# "conflicting" one, whatever the preferred kind.
DEMOS = [
    ("D05", 0, "patient_age_years", "contradict"),
    ("D01", 0, "event_terms", "double_check"),
    ("D04", 1, "suspect_drug_dose_value", "why_unknown"),
    ("D07", 0, "seriousness_criteria", "contradict"),
    ("D03", 0, "concomitant_drugs", "double_check"),
    ("D08", None, None, "summary"),
]
TEMPLATES = {
    "contradict": "Does anything in the report contradict this {label}?",
    "double_check": "What should I double-check before accepting {label}?",
    "why_unknown": "Why is {label} unknown?",
    "conflicting": "What are the conflicting values for {label}?",
    "summary": "Summarize this report in three sentences.",
}


def main() -> None:
    parser = argparse.ArgumentParser()
    parser.add_argument("--desk", default="http://127.0.0.1:8080")
    parser.add_argument("--catalog", default="catalog/field_catalog.json")
    args = parser.parse_args()
    labels = {
        f["id"]: f["label"]
        for f in json.loads(Path(args.catalog).read_text(encoding="utf-8"))["fields"]
    }
    status = json.load(urllib.request.urlopen(f"{args.desk}/api/assistant"))
    print("Assistant:", "live " + status["model"] if status["live"] else "offline (recorded only)")
    for doc, case, field, kind in DEMOS:
        if field is not None:
            detail = json.load(urllib.request.urlopen(f"{args.desk}/api/documents/{doc}"))
            status = detail["extraction"]["cases"][case]["fields"][field]["status"]
            kind = {"unknown": "why_unknown", "conflict": "conflicting"}.get(status, kind)
        question = TEMPLATES[kind].format(label=labels.get(field, ""))
        body = json.dumps({"question": question, "caseIndex": case, "fieldId": field}).encode()
        request = urllib.request.Request(
            f"{args.desk}/api/documents/{doc}/ask",
            data=body,
            headers={"Content-Type": "application/json"},
            method="POST",
        )
        print(f"\n== {doc} - {question}")
        try:
            answer = json.load(urllib.request.urlopen(request, timeout=180))
        except urllib.error.HTTPError as failed:
            print(f"   HTTP {failed.code}: {json.loads(failed.read() or b'{}').get('message', '')}")
            continue
        print("  ", answer["answer"])
        for c in answer["citations"]:
            print(f"   [{c.get('passage', '-')}] {c['quote'][:100]}")
        if answer["dropped"]:
            print(f"   ({answer['dropped']} citation(s) dropped)")
        print("  ", "recorded" if answer["recorded"] else "live", "-", answer["model"])


if __name__ == "__main__":
    main()
