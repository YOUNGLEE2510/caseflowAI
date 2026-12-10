"""Read optional reviewed examples from server-only configuration, never from a request."""
import json
from ..config import CATEGORY_NAMES


def parse_reviewed_training(value: str) -> list[tuple[str, str]]:
    if not value.strip():
        return []
    if len(value.encode("utf-8")) > 200_000:
        raise ValueError("Reviewed training configuration exceeds the size limit")
    try:
        rows = json.loads(value)
    except (ValueError, TypeError):
        raise ValueError("Reviewed training configuration must be valid JSON") from None
    if not isinstance(rows, list) or not 1 <= len(rows) <= 1000:
        raise ValueError("Reviewed training configuration needs 1–1000 examples")
    result, seen = [], set()
    for row in rows:
        if not isinstance(row, dict) or set(row) != {"text", "label"}:
            raise ValueError("Reviewed examples need only text and label")
        text, label = row["text"], row["label"]
        if not isinstance(text, str) or not 3 <= len(text.strip()) <= 5000 or not isinstance(label, str) or label not in CATEGORY_NAMES:
            raise ValueError("Reviewed example has invalid text or category")
        text = text.strip()
        key = " ".join(text.casefold().split())
        if key in seen:
            raise ValueError("Reviewed examples contain duplicate text")
        seen.add(key)
        result.append((text, label))
    return result
