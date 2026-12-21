# CardioCare AI — System Architecture

CardioCare AI is a heart-health app. It estimates heart-disease risk from symptoms and test values, tracks health readings, gives preventive diet and exercise plans, and answers heart-health questions with a personalised RAG assistant.

> **It is a prototype for education and research, not a medical device.** The model gives a *risk estimate*, never a diagnosis.

## 1. High-level design

```
┌────────────────────────┐    HTTPS/JSON + JWT      ┌──────────────────────────────┐
│  Mobile app (Expo RN)  │ ───────────────────────▶ │  API server (Node/Express)   │
│  expo-router, charts,  │ ◀─────────────────────── │  auth · validation · authz   │
│  local notifications   │                          │  business logic · RAG        │
└────────────────────────┘                          └──────┬──────────┬────────────┘
                                                           │          │
                                    internal HTTP (key)    │          │  Mongoose
                                                           ▼          ▼
                                       ┌──────────────────────┐  ┌──────────────────────┐
                                       │ ML service (FastAPI) │  │ MongoDB / Atlas      │
                                       │ scikit-learn model   │  │ app data + vectors   │
                                       │ (joblib)             │  │ (Atlas Vector Search)│
                                       └──────────────────────┘  └──────────────────────┘
                                                           │
                                                           ▼
                                                 ┌──────────────────┐
                                                 │ Google Gemini    │
                                                 │ chat + embeddings│
                                                 └──────────────────┘
```

**Request flow for a risk assessment:**
React Native → `POST /api/risk/assess` (Express validates input and checks the JWT) → `POST /predict` (FastAPI validates the input and runs the model) → probability and contributing factors → Express stores a `RiskAssessment` → the result goes back to the app.

**Request flow for the assistant (personalised RAG):**
1. The app sends `POST /api/assistant/chat`.
2. Express embeds the question with Gemini.
3. It searches the `KnowledgeChunks` vectors. Atlas `$vectorSearch` is used when the index exists; otherwise cosine similarity runs in-process.
4. It loads the user's own context: health profile, latest readings, latest assessment, confirmed conditions and active plans.
5. Gemini answers, grounded only on the retrieved chunks and the user context, with citations and safety rules.
6. The question and answer are saved to `ChatHistory`.

## 2. Folder structure

```
CardioCare-AI/
├── docker-compose.yml        # mongo + ml-service + backend (local, no cloud)
├── docs/
│   ├── ARCHITECTURE.md
│   └── MODEL_CARD.md         # dataset, target, metrics, limitations
├── ml-service/               # Python: training + FastAPI inference
│   ├── data/                 # download script + raw UCI files
│   ├── training/train.py     # full ML workflow, writes model + metrics
│   ├── models/               # model.joblib, metadata.json, metrics.json
│   ├── app/                  # FastAPI app (schemas, predictor, main)
│   ├── tests/
│   ├── requirements.txt
│   └── Dockerfile
├── backend/                  # Node.js + Express REST API
│   ├── src/
│   │   ├── config/           # env, db
│   │   ├── models/           # 11 Mongoose collections
│   │   ├── middleware/       # auth, validate, errors, rate limits
│   │   ├── routes/           # one router per module
│   │   ├── services/         # ml client, mailer, gemini, rag, planners, analytics
│   │   └── utils/
│   ├── knowledge/            # curated heart-health articles for RAG
│   ├── scripts/              # ingest knowledge into vector store
│   ├── uploads/              # local report storage (stands in for S3 for now)
│   └── Dockerfile
└── mobile/                   # Expo + expo-router app
    ├── app/                  # screens (file-based routing)
    ├── src/                  # api client, theme, components, context
    └── app.json
```

## 3. Modules and where they live

| # | Module | Backend route | Mobile screens |
|---|---|---|---|
| 1 | Authentication (register, email OTP, login, forgot/reset password, JWT) | `/api/auth` | onboarding, login, register, verify, forgot, reset |
| 2 | Health profile | `/api/profile` | profile |
| 3 | AI risk prediction | `/api/risk` → ML service | assess, result, history |
| 4 | Disease history and severity (clinician-confirmed only) | `/api/records/conditions` | medical history |
| 5 | AI health assistant (Gemini + RAG) | `/api/assistant` | assistant tab |
| 6 | Diet recommendations | `/api/plans/diet` | diet |
| 7 | Exercise recommendations | `/api/plans/exercise` | exercise |
| 8 | Health monitoring | `/api/readings` | monitor tab |
| 9 | Reminders and notifications | `/api/reminders`, `/api/notifications` | reminders, notifications |
| 10 | Emergency assistance | `/api/emergency` | emergency |
| 11 | Medical reports and doctor sharing | `/api/records/files` | reports |
| 12 | Progress and analytics | `/api/analytics` | analytics |

## 4. Security and privacy

- Passwords and OTPs are hashed with bcrypt. OTPs expire after 10 minutes and allow 5 attempts.
- JWT access tokens are short-lived (15 min), with a rotating refresh token whose hash is stored server-side.
- Every query is scoped by `userId` taken from the token, never from the request body.
- Input is validated with zod in Express and pydantic in FastAPI.
- Helmet and rate limits are applied, with stricter limits on auth and OTP.
- The ML service is internal only and requires an `X-Internal-Key` header.
- Report files are stored outside the web root. Sharing uses an expiring, revocable token link.
- No secrets live in code; everything is in `.env`.

## 5. Deployment (current: local / Docker, no AWS)

`docker compose up` runs MongoDB, the ML service and the backend. The mobile app runs with Expo Go on a phone on the same Wi-Fi. Later, cloud deployment swaps local uploads for S3 and adds Nginx, EC2 and FCM push, without changing app code.
