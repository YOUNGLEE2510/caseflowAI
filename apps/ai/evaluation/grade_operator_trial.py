"""Grade an Operator Trial export against the owner's locked answer key.

The study export (Users page -> "Xuất dữ liệu thử nghiệm") leaves classification_correct empty.
This fills it by comparing final_category with the answer key, and adds priority_correct for
final_priority. Case codes such as PL-P01-G1-03 map to the answer-key row G1-03.

The answer key must have status "locked" on every row; pass --allow-draft only for a dry run,
never for numbers that go into a report.

Example
  python -m apps.ai.evaluation.grade_operator_trial \
      docs/study/private/operator_trial_2026-12-14/caseflow-study.csv \
      docs/study/private/operator_trial_2026-12-14/answer_key_locked.csv \
      --output docs/study/private/operator_trial_2026-12-14/timing.csv
"""
from __future__ import annotations

import argparse
import csv
import json
import sys
import re
from collections import Counter
from pathlib import Path

CASE_CODE = re.compile(r"^PL-(P\d{2})-(G[12]-\d{2})$", re.IGNORECASE)
EXPORT_COLUMNS = {"participant", "scenario_group", "condition", "started_at", "confirmed_at", "case_code", "final_category", "final_priority"}


def _read(path: Path) -> list[dict[str, str]]:
    with path.open(encoding="utf-8-sig", newline="") as stream:
        return [{key.strip(): (value or "").strip() for key, value in row.items()} for row in csv.DictReader(stream)]


def load_answer_key(path: Path, allow_draft: bool = False) -> dict[str, dict[str, str]]:
    rows = _read(path)
    if not rows or not {"scenario_id", "category", "priority", "status"}.issubset(rows[0]):
        raise ValueError("Answer key needs columns scenario_id,category,priority,status")
    key: dict[str, dict[str, str]] = {}
    for index, row in enumerate(rows, start=2):
        scenario = row["scenario_id"].upper()
        if scenario in key:
            raise ValueError(f"Answer key line {index}: duplicate scenario {scenario}")
        if row["status"] != "locked" and not allow_draft:
            raise ValueError(f"Answer key line {index}: {scenario} is {row['status']!r}; lock every row (status=locked) before grading")
        key[scenario] = {"category": row["category"], "priority": row["priority"]}
    return key


def grade(export_path: Path, key_path: Path, allow_draft: bool = False) -> tuple[list[dict[str, str]], dict]:
    key = load_answer_key(key_path, allow_draft)
    rows = _read(export_path)
    if not rows:
        raise ValueError("The export has no rows")
    missing = EXPORT_COLUMNS - set(rows[0])
    if missing:
        raise ValueError(f"The export is missing columns: {', '.join(sorted(missing))}")
    graded, seen = [], set()
    for index, row in enumerate(rows, start=2):
        match = CASE_CODE.match(row["case_code"])
        if not match:
            raise ValueError(f"Line {index}: {row['case_code']!r} is not a pilot case code like PL-P01-G1-03")
        participant, scenario = match.group(1).lower(), match.group(2).upper()
        if participant != row["participant"].lower():
            raise ValueError(f"Line {index}: case {row['case_code']} belongs to {participant}, not {row['participant']}")
        if scenario not in key:
            raise ValueError(f"Line {index}: {scenario} is not in the answer key")
        if (row["participant"].lower(), scenario) in seen:
            raise ValueError(f"Line {index}: {row['participant']} confirmed {scenario} twice")
        seen.add((row["participant"].lower(), scenario))
        expected = key[scenario]
        graded.append({**row,
                       "classification_correct": str(row["final_category"] == expected["category"]).lower(),
                       "priority_correct": str(row["final_priority"] == expected["priority"]).lower(),
                       "expected_category": expected["category"], "expected_priority": expected["priority"]})
    counts = Counter((row["participant"], row["condition"]) for row in graded)
    summary = {
        "rows": len(graded),
        "answer_key_locked": not allow_draft,
        "per_participant_condition": {f"{p}/{c}": n for (p, c), n in sorted(counts.items())},
        "category_correct": sum(row["classification_correct"] == "true" for row in graded),
        "priority_correct": sum(row["priority_correct"] == "true" for row in graded),
    }
    return graded, summary


def main() -> None:
    parser = argparse.ArgumentParser(description="Grade an Operator Trial export against the locked answer key")
    parser.add_argument("export", type=Path)
    parser.add_argument("answer_key", type=Path)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--allow-draft", action="store_true", help="dry run only: accept an answer key that is not locked yet")
    args = parser.parse_args()
    graded, summary = grade(args.export, args.answer_key, args.allow_draft)
    args.output.parent.mkdir(parents=True, exist_ok=True)
    with args.output.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(graded[0]))
        writer.writeheader()
        writer.writerows(graded)
    if hasattr(sys.stdout, "reconfigure"):
        sys.stdout.reconfigure(encoding="utf-8")
    print(json.dumps(summary, ensure_ascii=False, indent=2))


if __name__ == "__main__":
    main()
