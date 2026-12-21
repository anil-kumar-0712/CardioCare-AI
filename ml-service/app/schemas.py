from typing import Literal, Optional

from pydantic import BaseModel, ConfigDict, Field


class PredictionInput(BaseModel):
    """Inputs a patient can report or read from routine BP / lipid / sugar / ECG / stress-test reports.
    Optional fields may be omitted; the model imputes them with training-data medians/modes."""
    model_config = ConfigDict(extra="forbid")

    age: int = Field(..., ge=18, le=100)
    sex: Literal["male", "female"]
    chest_pain_type: Literal["typical_angina", "atypical_angina", "non_anginal", "asymptomatic"]
    resting_bp: int = Field(..., ge=70, le=250, description="Resting systolic BP, mm Hg")
    cholesterol: Optional[int] = Field(None, ge=80, le=700, description="Serum total cholesterol, mg/dL")
    fasting_blood_sugar_high: Optional[bool] = Field(None, description="Fasting blood sugar > 120 mg/dL")
    resting_ecg: Optional[Literal["normal", "st_t_abnormality", "lv_hypertrophy"]] = None
    max_heart_rate: Optional[int] = Field(None, ge=60, le=220, description="Max heart rate on exercise test")
    exercise_angina: Optional[bool] = Field(None, description="Chest pain during exercise")
    st_depression: Optional[float] = Field(None, ge=-3, le=7, description="ST depression (oldpeak), mm")


class Factor(BaseModel):
    feature: str
    label: str
    value: Optional[str]
    impact: float = Field(..., description="Change in probability vs. the dataset reference patient")
    direction: Literal["increases", "decreases"]


class PredictionOutput(BaseModel):
    probability: float
    risk_category: Literal["low", "moderate", "high"]
    contributing_factors: list[Factor]
    missing_inputs: list[str]
    model_version: str
    disclaimer: str
