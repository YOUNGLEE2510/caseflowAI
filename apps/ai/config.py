"""
Cấu hình chung cho AI service: taxonomy, training data, thresholds.

CATEGORY_NAMES map key nội bộ → tên hiển thị tiếng Việt.
Khi thêm danh mục mới cần cập nhật cả CATEGORY_NAMES và training_samples.json.
"""
import json
import os
from pathlib import Path

CATEGORY_NAMES = {
    "water": "Cấp thoát nước", "electrical": "Điện", "internet": "Internet",
    "appliances": "Thiết bị căn hộ", "access_security": "Ra vào và an ninh",
    "general_support": "Hỗ trợ chung",
}

_data_dir = Path(__file__).parent / "data"
TRAINING_EXAMPLES = json.loads((_data_dir / "rental_core.json").read_text(encoding="utf-8"))
_extra = json.loads((_data_dir / "rental_train_extra.json").read_text(encoding="utf-8"))
for _label, _examples in _extra.items():
    if not _label.startswith("_"):
        TRAINING_EXAMPLES[_label] = TRAINING_EXAMPLES[_label] + _examples

DOMAIN_PROFILE = os.getenv("DOMAIN_PROFILE", "rental")
if DOMAIN_PROFILE != "rental":
    raise ValueError("Unknown domain profile")
if set(TRAINING_EXAMPLES) != set(CATEGORY_NAMES):
    raise ValueError("Training taxonomy mismatch")
