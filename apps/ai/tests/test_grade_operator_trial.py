import csv

import pytest

from apps.ai.evaluation.analyze_study import analyse_timing
from apps.ai.evaluation.grade_operator_trial import grade

HEADER = "participant,scenario_group,condition,started_at,confirmed_at,classification_correct,duplicate_jobs,false_links,case_code,final_category,final_priority,ai_category,ai_priority"


def _key(tmp_path, status="locked"):
    path = tmp_path / "key.csv"
    path.write_text("scenario_id,category,priority,status\n"
                    f"G1-01,electrical,urgent,{status}\nG1-02,water,high,{status}\nG2-01,internet,normal,{status}\n", encoding="utf-8")
    return path


def _export(tmp_path, rows):
    path = tmp_path / "export.csv"
    path.write_text("﻿" + HEADER + "\n" + "\n".join(rows) + "\n", encoding="utf-8")
    return path


def test_fills_category_and_priority_correctness(tmp_path):
    export = _export(tmp_path, [
        "p01,g1,manual,2026-12-14T09:00:00+07:00,2026-12-14T09:01:10+07:00,,0,0,PL-P01-G1-01,electrical,urgent,,",
        "p01,g1,manual,2026-12-14T09:02:00+07:00,2026-12-14T09:03:00+07:00,,0,0,PL-P01-G1-02,electrical,high,,",
        "p01,g2,assisted,2026-12-14T09:10:00+07:00,2026-12-14T09:10:40+07:00,,0,0,PL-P01-G2-01,internet,urgent,internet,normal",
    ])
    graded, summary = grade(export, _key(tmp_path))
    assert [row["classification_correct"] for row in graded] == ["true", "false", "true"]
    assert [row["priority_correct"] for row in graded] == ["true", "true", "false"]
    assert summary["rows"] == 3 and summary["category_correct"] == 2 and summary["priority_correct"] == 2
    assert summary["per_participant_condition"] == {"p01/assisted": 1, "p01/manual": 2}


def test_graded_file_feeds_the_timing_analysis(tmp_path):
    export = _export(tmp_path, ["p02,g1,assisted,2026-12-14T09:00:00+07:00,2026-12-14T09:00:50+07:00,,0,0,PL-P02-G1-01,electrical,urgent,electrical,urgent"])
    graded, _ = grade(export, _key(tmp_path))
    out = tmp_path / "timing.csv"
    with out.open("w", encoding="utf-8-sig", newline="") as stream:
        writer = csv.DictWriter(stream, fieldnames=list(graded[0]))
        writer.writeheader()
        writer.writerows(graded)
    report = analyse_timing(out)
    assert report["conditions"]["assisted"]["attempts"] == 1


def test_refuses_an_answer_key_that_is_not_locked(tmp_path):
    export = _export(tmp_path, ["p01,g1,manual,2026-12-14T09:00:00+07:00,2026-12-14T09:01:00+07:00,,0,0,PL-P01-G1-01,electrical,urgent,,"])
    with pytest.raises(ValueError, match="lock every row"):
        grade(export, _key(tmp_path, status="draft_for_owner_review"))
    graded, summary = grade(export, _key(tmp_path, status="draft_for_owner_review"), allow_draft=True)
    assert graded[0]["classification_correct"] == "true" and summary["answer_key_locked"] is False


@pytest.mark.parametrize("row, message", [
    ("p01,g1,manual,2026-12-14T09:00:00+07:00,2026-12-14T09:01:00+07:00,,0,0,CF-2026-0001,electrical,urgent,,", "not a pilot case code"),
    ("p02,g1,manual,2026-12-14T09:00:00+07:00,2026-12-14T09:01:00+07:00,,0,0,PL-P01-G1-01,electrical,urgent,,", "belongs to p01"),
    ("p01,g2,manual,2026-12-14T09:00:00+07:00,2026-12-14T09:01:00+07:00,,0,0,PL-P01-G2-07,electrical,urgent,,", "not in the answer key"),
])
def test_rejects_rows_that_do_not_match_the_trial(tmp_path, row, message):
    with pytest.raises(ValueError, match=message):
        grade(_export(tmp_path, [row]), _key(tmp_path))


def test_rejects_the_same_case_confirmed_twice(tmp_path):
    row = "p01,g1,manual,2026-12-14T09:00:00+07:00,2026-12-14T09:01:00+07:00,,0,0,PL-P01-G1-01,electrical,urgent,,"
    with pytest.raises(ValueError, match="twice"):
        grade(_export(tmp_path, [row, row]), _key(tmp_path))
