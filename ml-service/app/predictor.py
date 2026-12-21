"""Loads the trained model and turns app-friendly inputs into a risk estimate."""
from __future__ import annotations

import json
from functools import lru_cache
from pathlib import Path

import joblib
import numpy as np
import pandas as pd

from .schemas import PredictionInput

MODELS = Path(__file__).resolve().parents[1] / "models"

# App field -> (dataset column, human label, encoder)
CP = {"typical_angina": "1", "atypical_angina": "2", "non_anginal": "3", "asymptomatic": "4"}
ECG = {"normal": "0", "st_t_abnormality": "1", "lv_hypertrophy": "2"}
FIELD_MAP = {
    "age": ("age", "Age", lambda v: float(v)),
    "sex": ("sex", "Sex", lambda v: "1" if v == "male" else "0"),
    "chest_pain_type": ("cp", "Chest pain type", lambda v: CP[v]),
    "resting_bp": ("trestbps", "Resting blood pressure", lambda v: float(v)),
    "cholesterol": ("chol", "Cholesterol", lambda v: float(v)),
    "fasting_blood_sugar_high": ("fbs", "Fasting blood sugar > 120", lambda v: "1" if v else "0"),
    "resting_ecg": ("restecg", "Resting ECG", lambda v: ECG[v]),
    "max_heart_rate": ("thalach", "Max heart rate (exercise)", lambda v: float(v)),
    "exercise_angina": ("exang", "Chest pain on exercise", lambda v: "1" if v else "0"),
    "st_depression": ("oldpeak", "ST depression", lambda v: float(v)),
}

# App-defined display bands (NOT clinical thresholds) — documented in MODEL_CARD.md
BANDS = [(0.30, "low"), (0.60, "moderate"), (1.01, "high")]

DISCLAIMER = ("This is an educational risk estimate from a research model trained on hospital "
              "patients referred for heart testing. It is not a diagnosis. Please consult a doctor.")


class Predictor:
    def __init__(self) -> None:
        self.model = joblib.load(MODELS / "model.joblib")
        self.meta = json.loads((MODELS / "metadata.json").read_text())
        self.features: list[str] = self.meta["features"]
        self.reference: dict = self.meta["reference_patient"]

    def _row(self, data: PredictionInput) -> tuple[dict, list[str]]:
        row = {c: np.nan for c in self.features}
        missing = []
        for field, (col, _label, enc) in FIELD_MAP.items():
            v = getattr(data, field)
            if v is None:
                missing.append(field)
            else:
                row[col] = enc(v)
        return row, missing

    def _proba(self, rows: list[dict]) -> np.ndarray:
        df = pd.DataFrame(rows, columns=self.features)
        for c in ("sex", "cp", "fbs", "restecg", "exang"):
            df[c] = df[c].astype(object)
        return self.model.predict_proba(df)[:, 1]

    def predict(self, data: PredictionInput) -> dict:
        row, missing = self._row(data)
        p = float(self._proba([row])[0])

        # Contributing factors (two-ordering Shapley-style approximation), for provided inputs only:
        #   a) remove: user's estimate minus estimate with this input reset to the reference value
        #   b) add:    reference patient with only this input set to the user's value, minus reference
        # impact = mean(a, b). Reference = dataset median / most common value.
        provided = [(f, *FIELD_MAP[f]) for f in FIELD_MAP if f not in missing]
        ref = {c: self.reference[c] for c in self.features}
        removed, added = [], []
        for _f, col, _label, _enc in provided:
            removed.append({**row, col: ref[col]})
            added.append({**ref, col: row[col]})
        factors = []
        if provided:
            probs = self._proba(removed + added + [ref])
            n = len(provided)
            p_ref = float(probs[-1])
            for i, (field, col, label, _enc) in enumerate(provided):
                impact = round(float((p - probs[i]) + (probs[n + i] - p_ref)) / 2, 3)
                if abs(impact) < 0.01:
                    continue
                factors.append({
                    "feature": field, "label": label, "value": str(getattr(data, field)),
                    "impact": impact, "direction": "increases" if impact > 0 else "decreases",
                })
        factors.sort(key=lambda x: abs(x["impact"]), reverse=True)

        category = next(name for cut, name in BANDS if p < cut)
        return {
            "probability": round(p, 3),
            "risk_category": category,
            "contributing_factors": factors[:6],
            "missing_inputs": missing,
            "model_version": self.meta["model_version"],
            "disclaimer": DISCLAIMER,
        }


@lru_cache
def get_predictor() -> Predictor:
    return Predictor()
