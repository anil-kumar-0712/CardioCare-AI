# Model Card — CardioCare AI Heart Disease Risk Model

> **Research prototype. It gives a risk estimate, not a diagnosis, and has not been clinically validated.**
> Every number below comes from `ml-service/models/metrics.json`, which `training/train.py` produces. Rerun the script to reproduce them.

## Dataset
- **Name:** UCI Heart Disease, processed files.
  - Cleveland Clinic: 303 patients.
  - Hungarian Institute of Cardiology: 294.
  - University Hospital Zurich/Basel (Switzerland): 123.
  - VA Long Beach: 200.
  - **Total: 920 patients.**
- **Source:** Janosi, Steinbrunn, Pfisterer & Detrano (1988). UCI Machine Learning Repository. DOI [10.24432/C52P4X](https://doi.org/10.24432/C52P4X). Licence CC BY 4.0.
- **Population:** adults referred for coronary angiography in the 1980s, so these are people already suspected of heart disease. Disease prevalence is **55.3%** overall, varying by hospital from 36.1% (Hungarian) to 93.5% (Switzerland). The data contains far fewer women than men.

## Target
`num > 0`: angiographic coronary artery disease, meaning more than 50% narrowing in at least one major vessel.
This is **disease presence at the time of testing**. It is *not* a future 10-year risk, and *not* a severity grade.

## Features (10)
| Used | Why |
|---|---|
| age, sex, chest-pain type | Patient-reported |
| resting BP, cholesterol, fasting blood sugar > 120 | Routine check-up and lab report |
| resting ECG, max heart rate, exercise-induced angina, ST depression | ECG or treadmill stress-test report. These are optional in the app. |

**Dropped:**
- `slope`, `ca` (vessels seen on fluoroscopy) and `thal` (thallium scan). These need specialised imaging that app users won't have, and they are 34%, 66% and 53% missing.
- `num` severity levels 1–4. They were merged into a single yes/no target. CardioCare does **not** predict severity (see "Severity" below).

## Cleaning and preprocessing
- A cholesterol or BP value of `0` is treated as missing.
- Numeric gaps are filled with the training median; categorical gaps with the training mode. One-hot encoding is applied for Logistic Regression and Random Forest, plus scaling for Logistic Regression.
- All preprocessing sits inside an sklearn `Pipeline`, so it is fitted only on training folds (no leakage).
- Missing-value indicator columns are deliberately **not** added. Missingness depends on the hospital (for example, Switzerland recorded no cholesterol), so indicators would let the model learn the hospital rather than the patient.

## Validation design
1. **Held-out test set:** 20% (n = 184), stratified by hospital and outcome, and used once at the end.
2. **Model selection:** 5-fold stratified cross-validation on the training 80% only.
3. **Independent validation:** leave-one-hospital-out. The model trains on 3 hospitals and is tested on the 4th, which it has never seen.
4. **Calibration:** sigmoid calibration inside training cross-validation; reported with the Brier score and a calibration curve.

## Results

**Held-out test, n = 184:**

| Model | Accuracy | Precision | Recall | F1 | ROC-AUC | Brier |
|---|---|---|---|---|---|---|
| Logistic Regression (baseline) | 0.793 | 0.796 | 0.843 | 0.819 | 0.870 | 0.145 |
| Random Forest | 0.788 | 0.784 | 0.853 | 0.817 | 0.867 | 0.146 |
| **Random Forest + calibration (deployed)** | 0.783 | 0.782 | 0.843 | 0.811 | 0.863 | 0.146 |

**Leave-one-hospital-out ROC-AUC (Logistic Regression / calibrated Random Forest):**
- Cleveland: 0.861 / 0.860
- Hungarian: 0.889 / 0.882
- Switzerland: 0.733 / 0.766
- VA: 0.751 / 0.737

**Calibration curve, deployed-model type, held-out test (5 bins):**

| Mean predicted | 0.10 | 0.30 | 0.50 | 0.71 | 0.89 |
|---|---|---|---|---|---|
| Observed | 0.11 | 0.33 | 0.44 | 0.68 | 0.89 |

**Honest reading of the results:**
- The baseline Logistic Regression performed as well as Random Forest, and slightly better on the held-out test. Random Forest is kept as the main model because the project specification requires it.
- Performance drops on hospitals the model never saw (ROC-AUC 0.73–0.77 for Switzerland and VA). This is expected for a small dataset, and it shows the model must be validated locally before any real use.

## Risk categories (app display only)
- Below 30%: **low**
- 30–60%: **moderate**
- 60% and above: **high**

These are display bands chosen by the app, *not* clinical thresholds.

## Contributing factors
For each input the user provided, the app reports how much it moves the estimate compared with a **reference patient**, the dataset's median and most common values. The method is a two-ordering Shapley-style approximation, averaging "remove from user" and "add to reference".

Notes:
- The reference patient is male with asymptomatic chest pain, because those are the most common values in this referral dataset. Those two values therefore never appear as factors.
- The factors explain *the model*, not the cause of disease.

## Limitations
- Probabilities reflect a **high-prevalence referral population**. They will overstate risk for the general public.
- The data is from the 1980s and mostly men; there is no ethnicity or Indian-population data.
- Only 920 patients.
- Lifestyle factors (smoking, alcohol, activity, family history) are **not model inputs**. The app collects them for the profile, the diet and exercise plans, and the assistant only.

## Severity
Disease severity is **not predicted**. Module 4 only stores **doctor-confirmed** diagnoses and severity entered by the user from their medical records.

## Before any clinical use
- Prospective validation on the target population, such as Indian outpatients.
- Recalibration to local prevalence.
- Subgroup analysis by sex and age.
- Ethics approval and regulatory review.
