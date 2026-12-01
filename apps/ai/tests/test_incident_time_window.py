from datetime import datetime, timedelta, timezone

import pytest

from apps.ai.related import RelatedRequest, rank_related


@pytest.mark.parametrize("extra_seconds, expected", [(0, ["other"]), (1, [])])
def test_related_reports_across_timezones_at_48_hour_boundary(extra_seconds, expected):
    received = datetime.fromisoformat("2026-12-01T08:20:00+07:00")
    source = dict(id="current", title="Quạt hút tầng hầm", text="Quạt hút tầng hầm rung mạnh",
                  propertyCode="RIVER", createdAt=received)
    earlier = received.astimezone(timezone.utc) - timedelta(hours=48, seconds=extra_seconds)
    candidate = dict(source, id="other", createdAt=earlier)
    request = RelatedRequest(source=source, items=[source, candidate])
    assert [match["id"] for match in rank_related(request)["matches"]] == expected
