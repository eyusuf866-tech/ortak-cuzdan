from copy import deepcopy

from sqlalchemy.orm import Session

from app.models import Setting

DEFAULTS: dict[str, dict] = {
    "institution": {
        "name": "Beylikdüzü Belediyesi",
        "subtitle": "YKS ve LGS Hazırlık Kursları",
        "logo_path": None,
    },
    "alert_thresholds": {
        "consecutive_decline_exams": 3,
        "significant_drop_net": 8.0,
        "significant_drop_z": 0.5,
        "stagnation_exams": 5,
        "stagnation_min_gain": 2.0,
        "subject_decline_exams": 3,
        "absence_consecutive": 2,
        "high_blank_ratio": 0.35,
        "high_wrong_ratio": 0.45,
        "volatility_std": 10.0,
        "goal_gap_exams": 3,
        "below_average_z": -1.0,
        "outstanding_gain_net": 10.0,
        "outstanding_gain_z": 0.8,
        "steady_improvement_exams": 4,
        "min_participants_for_z": 10,
    },
    "ai": {"monthly_call_limit": 500, "enabled": True, "max_output_tokens": 2500},
    "retention": {"import_files_days": 365, "audit_days": 730, "deleted_students_days": 90},
}


def get_setting(db: Session, key: str) -> dict:
    row = db.get(Setting, key)
    base = deepcopy(DEFAULTS.get(key, {}))
    if row:
        base.update(row.value or {})
    return base


def set_setting(db: Session, key: str, value: dict, user_id: str | None) -> dict:
    row = db.get(Setting, key)
    merged = {**get_setting(db, key), **value}
    if row:
        row.value = merged
        row.updated_by = user_id
    else:
        db.add(Setting(key=key, value=merged, updated_by=user_id))
    return merged
