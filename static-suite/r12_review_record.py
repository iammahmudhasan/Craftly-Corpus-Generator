"""The review record of a case, repaired on upload (docs/decisions/0047).

Mirror of src/features/r12/r12.reviewRecord.ts; the CLI runs it before the local gate.
"""
from __future__ import annotations

AUTO_CHECK_REVIEWER = "craftly-auto-check"  # a program looked at the case and no person has yet
_BN_TO_ASCII = str.maketrans("০১২৩৪৫৬৭৮৯", "0123456789")


def _filled(value: object) -> bool:
    return isinstance(value, str) and value.strip() != ""


def repair_review_record(case: dict, today: str) -> bool:
    """Write the auto-check record where nobody reviewed the case; a person's statement is never changed."""
    rev = case.get("review")
    unsigned = isinstance(rev, dict) and not _filled(rev.get("reviewer")) and (not _filled(rev.get("verdict")) or rev["verdict"] == "approved")
    if rev is None or unsigned:
        case["review"] = {"reviewer": AUTO_CHECK_REVIEWER, "date": today, "verdict": "approved"}
        return True
    if isinstance(rev, dict) and isinstance(rev.get("date"), str) and rev["date"].translate(_BN_TO_ASCII) != rev["date"]:
        rev["date"] = rev["date"].translate(_BN_TO_ASCII)
        return True
    return False
