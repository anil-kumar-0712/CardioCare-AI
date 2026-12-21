# CardioCare AI

A mobile app that gives a **heart-disease risk estimate** (not a diagnosis) from symptoms and test values, plus personalised diet and exercise plans, health monitoring, reminders, emergency SOS, medical records and an AI assistant that uses RAG over trusted sources. Everything runs locally; AWS is not used.

```
mobile/      React Native (Expo, Expo Router)        → the app
backend/     Node.js + Express + MongoDB (Mongoose)  → REST API, auth, RAG, plans
ml-service/  Python FastAPI + scikit-learn           → risk model (internal only)
docs/        ARCHITECTURE.md, MODEL_CARD.md
```

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the pieces connect and [docs/MODEL_CARD.md](docs/MODEL_CARD.md) for the honest model evaluation.

---

## 1. Prerequisites

| Tool | Version |
|---|---|
| Node.js | 20+ |
| Python | 3.11+ |
| MongoDB | Atlas free cluster, or local MongoDB / Docker |
| Expo Go | on your phone (Android / iOS), or use the web preview |
| Gemini API key | free from Google AI Studio (for the assistant only) |

## 2. ML service (port 8000)

```powershell
cd ml-service
python -m venv .venv
.venv\Scripts\activate
pip install -r requirements.txt
copy .env.example .env          # set ML_INTERNAL_KEY (same value as backend)
python data/download_data.py    # downloads UCI Heart Disease (4 sites, 920 rows)
python training/train.py        # trains + evaluates; writes models/ and metrics
uvicorn app.main:app --port 8000
pytest                          # 5 API tests
```

`training/train.py` prints the full evaluation: stratified 80/20 split, 5-fold CV tuning on the training split only, held-out test metrics, leave-one-hospital-out external validation and a calibration table. Nothing is tuned on the test set.

## 3. Backend API (port 4000)

```powershell
cd backend
npm install
copy .env.example .env          # fill MONGO_URI, JWT_ACCESS_SECRET, ML_INTERNAL_KEY, GEMINI_API_KEY
npm run dev
npm test                        # 12 end-to-end tests (uses <db>_test database)
npm run ingest                  # once, after GEMINI_API_KEY is set: embeds knowledge/ into MongoDB
```

Key environment variables (full list in `backend/.env.example`):

| Variable | Purpose |
|---|---|
| `MONGO_URI` | MongoDB connection string |
| `JWT_ACCESS_SECRET` | 64 random hex chars, e.g. `node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"` |
| `ML_SERVICE_URL`, `ML_INTERNAL_KEY` | where the risk model runs, and the shared secret |
| `GEMINI_API_KEY` | enables the assistant, the RAG search and report explanations |
| `SMTP_*` | real e-mail for OTP codes. Leave `SMTP_HOST` empty in development: codes are printed in the backend console as `[DEV MAIL] … : 123456` |
| `CORS_ORIGINS` | `http://localhost:8081` for the Expo web preview |
| `PUBLIC_BASE_URL` | base for report share links (use your PC IP for phones) |

**RAG search:** on Atlas, `npm run ingest` also creates the vector index `knowledge_vector_index`. On local MongoDB the backend falls back to in-app cosine search over the same embeddings, so it still works.

## 4. Mobile app (Expo)

```powershell
cd mobile
npm install
copy .env.example .env
npx expo start                  # scan the QR code with Expo Go
npx expo start --web            # or open in the browser at http://localhost:8081
```

On a real phone, `localhost` means the phone itself. Set `EXPO_PUBLIC_API_URL` in `mobile/.env` to your PC's Wi-Fi IP (find it with `ipconfig`, for example `http://192.168.1.10:4000`), keep the phone on the same Wi-Fi, and allow Node through Windows Firewall. Restart `npx expo start` after changing `.env`.

## 5. Docker alternative (no AWS)

```powershell
docker compose up --build       # mongo + ml-service + backend
```

Compose points the backend at the local `mongo` container. To keep using Atlas, remove the `MONGO_URI` override in `docker-compose.yml`. Run the mobile app separately as in step 4.

## 6. Modules and how to test them

| # | Module | Screen(s) | API | Quick test |
|---|---|---|---|---|
| 1 | Auth + OTP + JWT | Register, Verify, Login, Forgot/Reset | `/api/auth/*` | Register, copy the OTP from the backend console, verify, then log in |
| 2 | Health profile | Profile | `/api/profile` | Save DOB, height, weight and BP; BMI appears |
| 3 | Risk prediction | Check risk → Result, History | `/api/risk/*` → ML `/predict` | 3-step form; result shows %, band, factors and missing inputs |
| 4 | Disease history | Medical history → Conditions | `/api/records/conditions` | Add a condition; severity only as stated by a doctor |
| 5 | AI assistant (RAG) | Assistant | `/api/assistant/chat` | Needs `GEMINI_API_KEY` and `npm run ingest`; answers cite [1], [2] |
| 6 | Diet plan | Diet plan | `/api/plans/diet` | "Create my plan": calories, sodium and reasons from your profile |
| 7 | Exercise plan | Exercise plan | `/api/plans/exercise` | Create a plan, log 30 min, progress bar updates |
| 8 | Monitoring | Monitor, Add reading | `/api/readings` | Add 2+ BP readings to see the chart and AHA status |
| 9 | Reminders | Reminders | `/api/reminders` | Add a medicine reminder; notifications fire on a phone |
| 10 | Emergency SOS | Emergency | `/api/emergency/*` | Add a contact, press SOS (location + SMS on a phone) |
| 11 | Medical reports | Medical history → Reports | `/api/records/files` | Upload a PDF, share a 48 h link, use "Explain" (Gemini) |
| 12 | Analytics | Progress & reports | `/api/analytics/summary` | Week/month averages, trends, exercise and risk bars |

## 7. Safety and limitations

- The model estimates the **probability of significant coronary artery disease** for patients similar to the UCI training data (1980s hospital patients referred for angiography). It is **not** a diagnosis or a 10-year risk score, and it does not predict disease severity.
- Held-out ROC-AUC is about 0.86. External performance drops at some hospitals (0.73–0.77 for Switzerland and VA); see the model card.
- The assistant gives education only, shows an emergency banner for urgent symptoms, and cites its sources.
- Secrets live only in `.env` files, which are ignored by git. Never commit them.
