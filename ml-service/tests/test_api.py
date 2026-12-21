import os

os.environ["ML_INTERNAL_KEY"] = "test-key"

from fastapi.testclient import TestClient  # noqa: E402

from app.main import app  # noqa: E402

client = TestClient(app)
H = {"X-Internal-Key": "test-key"}
BASE = {"age": 58, "sex": "male", "chest_pain_type": "asymptomatic", "resting_bp": 150}


def test_health():
    assert client.get("/health").json()["status"] == "ok"


def test_requires_key():
    assert client.post("/predict", json=BASE).status_code == 401


def test_predict_minimal_inputs():
    r = client.post("/predict", json=BASE, headers=H)
    assert r.status_code == 200
    body = r.json()
    assert 0 <= body["probability"] <= 1
    assert body["risk_category"] in {"low", "moderate", "high"}
    assert "cholesterol" in body["missing_inputs"]


def test_rejects_invalid_values():
    assert client.post("/predict", json={**BASE, "age": 5}, headers=H).status_code == 422
    assert client.post("/predict", json={**BASE, "unknown": 1}, headers=H).status_code == 422


def test_more_symptoms_do_not_lower_risk_in_this_example():
    low = client.post("/predict", headers=H, json={
        "age": 40, "sex": "female", "chest_pain_type": "non_anginal", "resting_bp": 118,
        "max_heart_rate": 175, "exercise_angina": False, "st_depression": 0}).json()
    high = client.post("/predict", headers=H, json={
        "age": 63, "sex": "male", "chest_pain_type": "asymptomatic", "resting_bp": 160,
        "max_heart_rate": 105, "exercise_angina": True, "st_depression": 2.5}).json()
    assert high["probability"] > low["probability"]
