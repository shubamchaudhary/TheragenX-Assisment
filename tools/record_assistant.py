"""Ask the running desk a fixed set of reviewer questions so their answers are recorded.

Start the desk with a live model first (npm run live), then run:
    python tools/record_assistant.py [--desk http://127.0.0.1:8080]

Each question is phrased exactly as the desk's suggestion chip, so a reviewer who clicks the
same chip later gets the recorded answer offline. For D05 the first suggested follow-up is asked
too, with the first turn as history, as the desk does when that chip is clicked. Recordings land
in fixtures/assistant/. Against a desk without a model, the same run checks that every answer
replays from its recording.
"""
import argparse
import json
import urllib.error
import urllib.request
from pathlib import Path

# (document, case index or None, field id or None, preferred kind, follow-ups to record).
# Like ui/AskPanel.tsx, an unknown field gets the "why_unknown" question and a conflict the
# "conflicting" one, whatever the preferred kind.
DEMOS = [
    ("D05", 0, "patient_age_years", "contradict", 1),
    ("D01", 0, "event_terms", "double_check", 0),
    ("D04", 1, "suspect_drug_dose_value", "why_unknown", 0),
    ("D07", 0, "seriousness_criteria", "contradict", 0),
    ("D03", 0, "concomitant_drugs", "double_check", 0),
    ("D08", None, None, "summary", 0),
]
TEMPLATES = {
    "contradict": "Does anything in the report contradict this {label}?",
    "double_check": "What should I double-check before accepting {label}?",
    "why_unknown": "Why is {label} unknown?",
    "conflicting": "What are the conflicting values for {label}?",
    "summary": "Summarize this report in three sentences.",
}
MAX_HISTORY = 3


def ask(desk, doc, question, case, field, history):
    """Ask the running desk one question and print the answer, its citations and follow-ups.

    Returns the answer object, or None when the desk refuses the question.
    """
    body = json.dumps(
        {"question": question, "caseIndex": case, "fieldId": field, "history": history}
    ).encode()
    request = urllib.request.Request(
        f"{desk}/api/documents/{doc}/ask",
        data=body,
        headers={"Content-Type": "application/json"},
        method="POST",
    )
    suffix = f"  (follow-up {len(history)})" if history else ""
    print(f"\n== {doc} - {question}{suffix}")
    try:
        answer = json.load(urllib.request.urlopen(request, timeout=180))
    except urllib.error.HTTPError as failed:
        print(f"   HTTP {failed.code}: {json.loads(failed.read() or b'{}').get('message', '')}")
        return None
    for line in answer["answer"].splitlines():
        print("  ", line)
    for c in answer["citations"]:
        print(f"   [{c.get('passage', '-')}] {c['quote'][:100]}")
    if answer["dropped"]:
        print(f"   ({answer['dropped']} citation(s) not linked: {answer.get('unresolved')})")
    for q in answer.get("followups", []):
        print(f"   -> {q}")
    print("  ", "recorded" if answer["recorded"] else "live", "-", answer["model"])
    return answer


def main() -> None:
    """Ask each demo question and its first follow-ups, so the answers are recorded."""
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
    for doc, case, field, kind, followups in DEMOS:
        if field is not None:
            detail = json.load(urllib.request.urlopen(f"{args.desk}/api/documents/{doc}"))
            state = detail["extraction"]["cases"][case]["fields"][field]["status"]
            kind = {"unknown": "why_unknown", "conflict": "conflicting"}.get(state, kind)
        question = TEMPLATES[kind].format(label=labels.get(field, ""))
        history = []
        for _ in range(1 + followups):
            answer = ask(args.desk, doc, question, case, field, history)
            if not answer or not answer.get("followups"):
                break
            history = (history + [{"question": question, "answer": answer["answer"]}])[-MAX_HISTORY:]
            question = answer["followups"][0]


if __name__ == "__main__":
    main()
