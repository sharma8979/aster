# TestMaster — Architecture, Data Model & Roadmap

## 1. System architecture

```
                    ┌────────────────────────── Vercel ──────────────────────────┐
 Browser ──HTTPS──▶ │ Next.js 16 (App Router)                                    │
 (student/admin)    │  • RSC pages + Route Handlers (REST under /api)            │
                    │  • Auth.js (JWT sessions) + proxy.ts optimistic gate       │
                    │  • server/services  ← business logic                       │
                    └───────┬───────────────┬──────────────────┬─────────────────┘
                            │ Prisma        │ BullMQ enqueue   │ S3 SDK (presigned)
                    ┌───────▼──────┐  ┌─────▼──────┐     ┌─────▼──────────┐
                    │ PostgreSQL   │  │ Redis      │     │ Cloudflare R2  │
                    └───────▲──────┘  └─────┬──────┘     └─────▲──────────┘
                            │               │ jobs             │ read original
                    ┌───────┴───────────────▼──────┐   ┌───────┴──────────────┐
                    │ Node worker (Railway/Render) │──▶│ FastAPI extractor    │
                    │ BullMQ: extract, sweep-attempts│  │ PyMuPDF, pdfplumber, │
                    └──────────────────────────────┘   │ PaddleOCR, pandas    │
                                                       └──────────────────────┘
 Razorpay ──webhook──▶ /api/webhooks/razorpay (signature-verified, idempotent)
```

Layering rule (enforced by folder): **UI components → route handlers/server actions → `server/services` (business rules, transactions) → Prisma**. Handlers never contain business logic; services never import React.

### Key decisions
| Decision | Rationale |
|---|---|
| Monolith in `apps/web` + two satellites (`apps/worker`, `apps/extractor`) | One deploy for 95% of the product; heavy/slow work isolated. |
| Auth.js v5, **JWT** sessions, credentials provider | Edge-friendly for `proxy.ts`; role embedded in token. Suspended users are re-checked at login and in guards for sensitive actions. |
| `proxy.ts` is *optimistic only* | Per Next.js 16 guidance; real authz is `requireRole()` / `getApiUser()` in the data layer. |
| `cacheComponents` **disabled** | Nearly every route is per-user; enabling it forces `<Suspense>` around all session/DB reads. Opt in per-route later for catalogue pages. |
| Money as integer paise | No float rounding. |
| Server-authoritative timer | `TestAttempt.expiresAt` is set on the server at start; every autosave/submit is validated against it; a BullMQ sweeper auto-submits expired attempts. Client clock is display-only. |
| No answers to client during exam | Exam API returns options without `isCorrect`; evaluation happens in a service from DB data; solutions endpoint requires a SUBMITTED attempt. |
| Extracted questions land as `PENDING_REVIEW` | Only `APPROVED` questions can be attached to a test; publishing a test re-checks this. |
| Payments | Unlock only from Razorpay **webhook** or server-verified signature → `Entitlement`. `WebhookEvent.id` PK makes processing idempotent. |

## 2. Database design (`apps/web/prisma/schema.prisma`)

Domains and the relationships that matter:

- **Catalogue:** `ExamCategory 1─* Examination 1─* TestSeries 1─* Test 1─* TestSection`. Deletes are `Restrict` upward (can't delete a category that has exams) — archive instead; `Test`→children cascade.
- **Question bank:** `Question 1─* QuestionOption`. `Test *─* Question` via `TestQuestion` (per-test `marks`/`negativeMarks` override, `sectionId`, unique `(testId, sortOrder)` and `(testId, questionId)`). `TestQuestion→Question` is `Restrict`: a question used by a test can't be hard-deleted. `contentHash` supports duplicate detection; `sourceDocumentId/sourceQuestionNo/sourcePage` preserve provenance.
- **Document pipeline:** `Document 1─* DocumentProcessingJob`; job holds status, progress, intermediate `resultJson`, append-only `logs`. `Document 1─* Question` (SetNull on delete).
- **Attempts:** `TestAttempt (user, test)` — many per pair, each independent. `AttemptResponse` unique `(attemptId, testQuestionId)` makes autosave an idempotent upsert. `TestResult 1─1 TestAttempt` is computed server-side and stored with a `breakdown` JSON for analytics. `TestAttempt.version` is for optimistic concurrency on submit; `@@index([status, expiresAt])` serves the auto-submit sweeper.
- **Commerce:** `Purchase 1─* Payment`; `Entitlement` unique `(userId, seriesId)` is the *only* thing that grants premium access; `WebhookEvent` is the idempotency ledger.
- **Platform:** `Notification`, `AuditLog` (actor SetNull so history survives user removal), `PlatformSetting`, `Subscription` (optional).
- **Deviation:** the spec lists a `Role` model; roles are a Prisma **enum** (`STUDENT/ADMIN/SUPER_ADMIN`) because the set is fixed and hierarchical. Finer-grained permissions can be added as a table in Phase 3 if needed.

## 3. Project structure

```
TestMaster/
├─ docker-compose.yml          # postgres + redis for local dev
├─ docs/ARCHITECTURE.md
└─ apps/
   ├─ web/                     # Next.js (this phase)
   │  ├─ prisma/ schema.prisma, seed.ts
   │  ├─ tests/                # vitest
   │  └─ src/
   │     ├─ app/               # routes: (marketing), (auth), dashboard, admin, api/*
   │     ├─ components/ui|layout|marketing   # design system
   │     ├─ lib/               # auth/, db/, validation/, utils, rate-limit
   │     ├─ server/            # services/ (business logic), actions
   │     ├─ auth.ts, auth.config.ts, proxy.ts
   ├─ worker/                  # (Phase 5) BullMQ workers
   └─ extractor/               # (Phase 5) FastAPI service
```

## 4. Roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 | Setup, Prisma schema, Auth.js + RBAC, design tokens, UI primitives, docker-compose, seed | **Done** (see notes) |
| 2 | Landing page sections, catalogue pages, student/admin shells with sidebar | Next |
| 3 | REST APIs: catalogue, question bank, tests, users; Redis rate limiting; audit logging | |
| 4 | Test engine: start/autosave/submit/sweeper/evaluation/results | |
| 5 | Upload → R2 → BullMQ → FastAPI extraction → review UI → approve | |
| 6 | Razorpay orders, verify, webhooks, entitlements, receipts, refunds | |
| 7 | Analytics dashboards (Recharts) + recommendations | |
| 8 | Unit/integration/e2e tests, security pass | |
| 9 | Dockerfiles, GitHub Actions, deployment, monitoring | |

## 5. Run locally

```powershell
docker compose up -d                       # postgres + redis
cd apps/web
copy .env.example .env                     # set AUTH_SECRET (npx auth secret) and SEED_SUPER_ADMIN_PASSWORD
npm install
npx prisma migrate dev --name init
npm run db:seed
npm run dev                                # http://localhost:3000
npm test ; npm run typecheck ; npm run lint
```
