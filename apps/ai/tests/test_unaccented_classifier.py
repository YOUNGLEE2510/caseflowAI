"""Regression tests for unaccented Vietnamese classification (including đ -> d)."""
import pytest
from apps.ai.models.classifier import classify_text, normalize_vietnamese_plain


def test_normalize_vietnamese_plain_converts_d_stroke():
    assert normalize_vietnamese_plain("Ổ điện cạnh giường nóng ran, có mùi khét") == "o dien canh giuong nong ran, co mui khet"
    assert normalize_vietnamese_plain("Đèn hành lang chập chờn") == "den hanh lang chap chon"


@pytest.mark.parametrize(
    ("text", "expected_label"),
    [
        ("o cam canh giuong nong ran, co mui khet", "electrical"),
        ("wifi phong ngu yeu qua, phong khach thi binh thuong", "internet"),
        ("phong em mat nuoc tu sang, mo voi nao cung khong co", "water"),
        ("dieu hoa chay ma khong mat, cuc nong khong quay", "appliances"),
        ("khoa cua het pin, em dang dung ngoai khong vao duoc", "access_security"),
    ],
)
def test_unaccented_vietnamese_cases_classify_accurately(text: str, expected_label: str):
    result = classify_text(text)
    assert result["label"] == expected_label
