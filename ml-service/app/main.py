"""CardioCare AI — ML inference service (internal; called only by the Node backend)."""
import json
import os
import secrets

from dotenv import load_dotenv
from fastapi import Depends, FastAPI, Header, HTTPException

from .predictor import MODELS, get_predictor
from .schemas import PredictionInput, PredictionOutput

load_dotenv()
INTERNAL_KEY = os.getenv("ML_INTERNAL_KEY", "")

app = FastAPI(title="CardioCare ML Service", version="1.0.0",
              docs_url="/docs" if os.getenv("ENV", "dev") == "dev" else None)


def require_key(x_internal_key: str = Header(default="")) -> None:
    if not INTERNAL_KEY or not secrets.compare_digest(x_internal_key, INTERNAL_KEY):
        raise HTTPException(status_code=401, detail="Invalid internal key")


@app.get("/health")
def health():
    p = get_predictor()
    return {"status": "ok", "model_version": p.meta["model_version"]}


@app.get("/model-info", dependencies=[Depends(require_key)])
def model_info():
    p = get_predictor()
    metrics = json.loads((MODELS / "metrics.json").read_text())
    return {"metadata": p.meta, "held_out_test": metrics["held_out_test"],
            "leave_one_site_out": metrics["leave_one_site_out"]}


@app.post("/predict", response_model=PredictionOutput, dependencies=[Depends(require_key)])
def predict(data: PredictionInput):
    return get_predictor().predict(data)
