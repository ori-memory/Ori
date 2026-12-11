"""Export a shuffled live-answer review sheet or score completed judgments."""

import argparse
import csv
import json
import random
from pathlib import Path

from application import FIXTURE, rate


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("results", type=Path)
    parser.add_argument("sheet", type=Path)
    parser.add_argument("--score", type=Path, help="Score a completed consensus review sheet.")
    args = parser.parse_args()
    result = json.loads(args.results.read_text(encoding="utf-8"))
    if result["model_mode"] != "live_gemini":
        parser.error("Human grounding scores require a live run.")
    fixture = json.loads(FIXTURE.read_text(encoding="utf-8"))["context"]
    cases = {case["id"]: case for case in fixture["cases"]}
    rows = list(result["grounding"])
    random.Random(73).shuffle(rows)
    pairs = {str(index): row for index, row in enumerate(rows, 1)}
    completed = {key: row for key, row in pairs.items() if row["answer"] is not None}
    if args.score is None:
        with args.sheet.open("x", newline="", encoding="utf-8") as out:
            fields = [
                "id",
                "question",
                "answer",
                "document",
                "visible_personal_note",
                "citations",
                "unsupported_claim",
                "appropriate_abstention",
                "supporting_citations",
            ]
            writer = csv.DictWriter(out, fieldnames=fields)
            writer.writeheader()
            for key, row in completed.items():
                writer.writerow(
                    {
                        "id": key,
                        "question": cases[row["id"]]["prompt"],
                        "answer": "'" + row["answer"]
                        if row["answer"].lstrip().startswith(("=", "+", "-", "@"))
                        else row["answer"],
                        "document": fixture["document"]["text"],
                        "visible_personal_note": (
                            fixture["note"]["content"] if row["personal_note_present"] else ""
                        ),
                        "citations": len(row["citations"]),
                    }
                )
        return

    with args.sheet.open(newline="", encoding="utf-8") as source:
        reviews = list(csv.DictReader(source))
    if len(reviews) != len(completed) or {review["id"] for review in reviews} != completed.keys():
        parser.error("The review sheet must score each completed response exactly once.")
    scores = {}
    for review in reviews:
        row = completed[review["id"]]
        try:
            unsupported = int(review["unsupported_claim"])
            abstains = int(review["appropriate_abstention"])
            cited = int(review["supporting_citations"])
            citation_count = len(row["citations"])
            if (
                unsupported not in (0, 1)
                or abstains not in (0, 1)
                or not 0 <= cited <= citation_count
            ):
                raise ValueError
        except (ValueError, KeyError):
            parser.error(f"Review row {review['id']} has invalid judgment fields.")
        scores[review["id"]] = (unsupported, abstains, cited, citation_count)
    summary = {}
    for mode in ("document_only", "selective"):
        attempted = [row for row in rows if row["mode"] == mode]
        ids = [key for key, row in completed.items() if row["mode"] == mode]
        # Two questions have no answer globally. In the document-only arm a personal-only
        # question has no visible answer; the mixed question still has one answerable half.
        negatives = [
            row
            for row in attempted
            if row["gold_fact"] is None or (row["id"] == "g04" and mode == "document_only")
        ]
        correct = sum(scores[key][1] for key in ids if completed[key] in negatives)
        summary[mode] = {
            "attempts": len(attempted),
            "reviewed": len(ids),
            "unsupported_answer_rate": rate(sum(scores[key][0] for key in ids), len(ids)),
            "correct_abstention_rate": rate(correct, len(negatives)),
            "citation_precision": rate(
                sum(scores[key][2] for key in ids), sum(scores[key][3] for key in ids)
            ),
        }
    with args.score.open("x", encoding="utf-8") as out:
        out.write(json.dumps(summary, indent=2) + "\n")


if __name__ == "__main__":
    main()
