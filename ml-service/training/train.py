"""CardioCare AI — heart-disease risk model training.

Workflow: collection -> exploration -> cleaning -> missing values -> encoding ->
feature selection -> training -> evaluation -> comparison -> export.

Run:  python training/train.py
Writes: models/model.joblib, models/metadata.json, models/metrics.json, models/eda.json

Every number written to metrics.json is computed here; nothing is hard-coded.
"""
from __future__ import annotations

import json
import warnings
from datetime import datetime, timezone
from pathlib import Path

import joblib
import numpy as np
import pandas as pd
import sklearn
from sklearn.calibration import CalibratedClassifierCV, calibration_curve
from sklearn.compose import ColumnTransformer
from sklearn.ensemble import RandomForestClassifier
from sklearn.impute import SimpleImputer
from sklearn.linear_model import LogisticRegression
from sklearn.metrics import (accuracy_score, brier_score_loss, f1_score, precision_score,
                             recall_score, roc_auc_score)
from sklearn.model_selection import GridSearchCV, StratifiedKFold, train_test_split
from sklearn.pipeline import Pipeline
from sklearn.preprocessing import OneHotEncoder, StandardScaler

warnings.filterwarnings("ignore", message=".*sklearn.utils.parallel.delayed.*")  # joblib/sklearn internal

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
OUT = ROOT / "models"
SEED = 42

COLUMNS = ["age", "sex", "cp", "trestbps", "chol", "fbs", "restecg", "thalach",
           "exang", "oldpeak", "slope", "ca", "thal", "num"]
SITES = {"cleveland": "processed.cleveland.data", "hungarian": "processed.hungarian.data",
         "switzerland": "processed.switzerland.data", "va": "processed.va.data"}

# ---- Feature selection (documented in MODEL_CARD.md) --------------------------------
# Kept: values a patient can report or read from a routine BP/lipid/sugar/ECG/stress-test report.
# Dropped: slope, ca, thal -> need specialised imaging (fluoroscopy / thallium scan) and are
# missing for most non-Cleveland patients (see eda.json), so they would not be available in-app.
NUMERIC = ["age", "trestbps", "chol", "thalach", "oldpeak"]
CATEGORICAL = ["sex", "cp", "fbs", "restecg", "exang"]
FEATURES = NUMERIC + CATEGORICAL


def load() -> pd.DataFrame:
    frames = []
    for site, fname in SITES.items():
        df = pd.read_csv(RAW / fname, header=None, names=COLUMNS, na_values="?")
        df["site"] = site
        frames.append(df)
    return pd.concat(frames, ignore_index=True)


def clean(df: pd.DataFrame) -> pd.DataFrame:
    df = df.copy()
    # Physiologically impossible zeros are missing values in this dataset.
    df.loc[df["chol"] == 0, "chol"] = np.nan
    df.loc[df["trestbps"] == 0, "trestbps"] = np.nan
    # Target: num 0 = no disease (<50% diameter narrowing), 1-4 = disease present.
    df["target"] = (df["num"] > 0).astype(int)
    for c in CATEGORICAL:
        df[c] = df[c].map(lambda v: str(int(round(v))) if pd.notna(v) else np.nan).astype(object)
    return df


def explore(df: pd.DataFrame) -> dict:
    return {
        "rows": int(len(df)),
        "rows_per_site": df["site"].value_counts().to_dict(),
        "prevalence_overall": round(float(df["target"].mean()), 3),
        "prevalence_per_site": df.groupby("site")["target"].mean().round(3).to_dict(),
        "missing_fraction": df[COLUMNS[:-1]].isna().mean().round(3).to_dict(),
        "numeric_summary": df[NUMERIC].describe().round(1).to_dict(),
    }


def preprocessor(scale: bool) -> ColumnTransformer:
    num_steps = [("impute", SimpleImputer(strategy="median"))]
    if scale:
        num_steps.append(("scale", StandardScaler()))
    cat = Pipeline([("impute", SimpleImputer(strategy="most_frequent")),
                    ("onehot", OneHotEncoder(handle_unknown="ignore"))])
    return ColumnTransformer([("num", Pipeline(num_steps), NUMERIC), ("cat", cat, CATEGORICAL)])


def make_lr() -> Pipeline:
    return Pipeline([("prep", preprocessor(scale=True)),
                     ("clf", LogisticRegression(max_iter=2000, C=1.0))])


def make_rf(**kw) -> Pipeline:
    return Pipeline([("prep", preprocessor(scale=False)),
                     ("clf", RandomForestClassifier(random_state=SEED, n_jobs=-1, **kw))])


def scores(y, p, threshold=0.5) -> dict:
    yhat = (p >= threshold).astype(int)
    return {
        "accuracy": round(accuracy_score(y, yhat), 3),
        "precision": round(precision_score(y, yhat, zero_division=0), 3),
        "recall": round(recall_score(y, yhat, zero_division=0), 3),
        "f1": round(f1_score(y, yhat, zero_division=0), 3),
        "roc_auc": round(roc_auc_score(y, p), 3) if len(set(y)) > 1 else None,
        "brier": round(brier_score_loss(y, p), 3),
        "n": int(len(y)),
    }


def main() -> None:
    OUT.mkdir(exist_ok=True)
    df = clean(load())
    eda = explore(df)
    (OUT / "eda.json").write_text(json.dumps(eda, indent=2, default=str))
    print(f"Loaded {eda['rows']} rows; prevalence {eda['prevalence_overall']}")

    X, y = df[FEATURES], df["target"].to_numpy()

    # ---- 1) Held-out test set, stratified by site AND outcome; touched once at the end.
    strat = df["site"] + "_" + df["target"].astype(str)
    X_tr, X_te, y_tr, y_te = train_test_split(X, y, test_size=0.2, stratify=strat, random_state=SEED)

    # ---- 2) Model selection with CV on the training split only (no leakage).
    cv = StratifiedKFold(5, shuffle=True, random_state=SEED)
    rf_grid = GridSearchCV(make_rf(), {"clf__n_estimators": [300],
                                       "clf__max_depth": [4, 6, None],
                                       "clf__min_samples_leaf": [3, 10]},
                           scoring="roc_auc", cv=cv, n_jobs=-1).fit(X_tr, y_tr)
    best_rf = {k.replace("clf__", ""): v for k, v in rf_grid.best_params_.items()}
    lr_cv = GridSearchCV(make_lr(), {"clf__C": [1.0]}, scoring="roc_auc", cv=cv).fit(X_tr, y_tr)
    print("CV ROC-AUC  LR", round(lr_cv.best_score_, 3), " RF", round(rf_grid.best_score_, 3), best_rf)

    # ---- 3) Fit final candidates; RF additionally calibrated (sigmoid, CV inside train only).
    lr = make_lr().fit(X_tr, y_tr)
    rf_raw = make_rf(**best_rf).fit(X_tr, y_tr)
    rf_cal = CalibratedClassifierCV(make_rf(**best_rf), method="sigmoid", cv=5).fit(X_tr, y_tr)

    test = {
        "logistic_regression": scores(y_te, lr.predict_proba(X_te)[:, 1]),
        "random_forest": scores(y_te, rf_raw.predict_proba(X_te)[:, 1]),
        "random_forest_calibrated": scores(y_te, rf_cal.predict_proba(X_te)[:, 1]),
    }
    prob_true, prob_pred = calibration_curve(y_te, rf_cal.predict_proba(X_te)[:, 1], n_bins=5)

    # ---- 4) Independent validation: leave-one-hospital-out (train 3 sites, test the 4th).
    loso = {}
    for site in SITES:
        tr, te = df["site"] != site, df["site"] == site
        m_lr = make_lr().fit(X[tr], y[tr])
        m_rf = CalibratedClassifierCV(make_rf(**best_rf), method="sigmoid", cv=5).fit(X[tr], y[tr])
        loso[site] = {"logistic_regression": scores(y[te], m_lr.predict_proba(X[te])[:, 1]),
                      "random_forest_calibrated": scores(y[te], m_rf.predict_proba(X[te])[:, 1])}

    # ---- 5) Final model: calibrated RF refit on all data for deployment.
    final = CalibratedClassifierCV(make_rf(**best_rf), method="sigmoid", cv=5).fit(X, y)

    reference = {c: float(X[c].median()) for c in NUMERIC}
    reference.update({c: str(X[c].mode()[0]) for c in CATEGORICAL})

    metrics = {
        "generated_at": datetime.now(timezone.utc).isoformat(),
        "split": "80/20 stratified by site and outcome; test set used once",
        "cv_roc_auc_train": {"logistic_regression": round(lr_cv.best_score_, 3),
                             "random_forest": round(rf_grid.best_score_, 3)},
        "rf_best_params": best_rf,
        "held_out_test": test,
        "calibration_curve_rf_calibrated": {"mean_predicted": prob_pred.round(3).tolist(),
                                            "observed_fraction": prob_true.round(3).tolist()},
        "leave_one_site_out": loso,
        "deployed_model": "random_forest_calibrated (refit on all 920 rows)",
    }
    (OUT / "metrics.json").write_text(json.dumps(metrics, indent=2))

    metadata = {
        "model_version": datetime.now(timezone.utc).strftime("%Y%m%d%H%M"),
        "algorithm": "RandomForestClassifier + sigmoid calibration",
        "sklearn_version": sklearn.__version__,
        "dataset": "UCI Heart Disease (Cleveland, Hungarian, Switzerland, VA Long Beach), n=920",
        "dataset_doi": "10.24432/C52P4X",
        "target": "Angiographic coronary artery disease present (num > 0, >50% vessel narrowing)",
        "features": FEATURES,
        "reference_patient": reference,
        "held_out_roc_auc": test["random_forest_calibrated"]["roc_auc"],
        "intended_use": "Educational risk estimate for adults; NOT a diagnosis.",
    }
    (OUT / "metadata.json").write_text(json.dumps(metadata, indent=2))
    joblib.dump(final, OUT / "model.joblib")

    print(json.dumps(test, indent=2))
    print("Leave-one-site-out ROC-AUC:",
          {s: (v["logistic_regression"]["roc_auc"], v["random_forest_calibrated"]["roc_auc"]) for s, v in loso.items()})


if __name__ == "__main__":
    main()
