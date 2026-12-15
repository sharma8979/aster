# TestMaster â€” Architecture, Data Model & Roadmap

## 1. System architecture

```
                    â”Œâ”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€ Vercel â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
 Browser â”€â”€HTTPSâ”€â”€â–¶ â”‚ Next.js 16 (App Router)                                    â”‚
 (student/admin)    â”‚  â€¢ RSC pages + Route Handlers (REST under /api)            â”‚
                    â”‚  â€¢ Auth.js (JWT sessions) + proxy.ts optimistic gate       â”‚
                    â”‚  â€¢ server/services  â† business logic                       â”‚
                    â””â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                            â”‚ Prisma        â”‚ BullMQ enqueue   â”‚ S3 SDK (presigned)
                    â”Œâ”€â”€â”€â”€â”€â”€â”€â–¼â”€â”€â”€â”€â”€â”€â”  â”Œâ”€â”€â”€â”€â”€â–¼â”€â”€â”€â”€â”€â”€â”     â”Œâ”€â”€â”€â”€â”€â–¼â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                    â”‚ PostgreSQL   â”‚  â”‚ Redis      â”‚     â”‚ Cloudflare R2  â”‚
                    â””â”€â”€â”€â”€â”€â”€â”€â–²â”€â”€â”€â”€â”€â”€â”˜  â””â”€â”€â”€â”€â”€â”¬â”€â”€â”€â”€â”€â”€â”˜     â””â”€â”€â”€â”€â”€â–²â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
                            â”‚               â”‚ jobs             â”‚ read original
                    â”Œâ”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â–¼â”€â”€â”€â”€â”€â”€â”   â”Œâ”€â”€â”€â”€â”€â”€â”€â”´â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”
                    â”‚ Node worker (Railway/Render) â”‚â”€â”€â–¶â”‚ FastAPI extractor    â”‚
                    â”‚ BullMQ: extract, sweep-attemptsâ”‚  â”‚ PyMuPDF, pdfplumber, â”‚
                    â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜   â”‚ PaddleOCR, pandas    â”‚
                                                       â””â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”€â”˜
 Razorpay â”€â”€webhookâ”€â”€â–¶ /api/webhooks/razorpay (signature-verified, idempotent)
```

Layering rule (enforced by folder): **UI components â†’ route handlers/server actions â†’ `server/services` (business rules, transactions) â†’ Prisma**. Handlers never contain business logic; services never import React.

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
| Payments | Unlock only from Razorpay **webhook** or server-verified signature â†’ `Entitlement`. `WebhookEvent.id` PK makes processing idempotent. |

## 2. Database design (`apps/web/prisma/schema.prisma`)

Domains and the relationships that matter:

- **Catalogue:** `ExamCategory 1â”€* Examination 1â”€* TestSeries 1â”€* Test 1â”€* TestSection`. Deletes are `Restrict` upward (can't delete a category that has exams) â€” archive instead; `Test`â†’children cascade.
- **Question bank:** `Question 1â”€* QuestionOption`. `Test *â”€* Question` via `TestQuestion` (per-test `marks`/`negativeMarks` override, `sectionId`, unique `(testId, sortOrder)` and `(testId, questionId)`). `TestQuestionâ†’Question` is `Restrict`: a question used by a test can't be hard-deleted. `contentHash` supports duplicate detection; `sourceDocumentId/sourceQuestionNo/sourcePage` preserve provenance.
- **Document pipeline:** `Document 1â”€* DocumentProcessingJob`; job holds status, progress, intermediate `resultJson`, append-only `logs`. `Document 1â”€* Question` (SetNull on delete).
- **Attempts:** `TestAttempt (user, test)` â€” many per pair, each independent. `AttemptResponse` unique `(attemptId, testQuestionId)` makes autosave an idempotent upsert. `TestResult 1â”€1 TestAttempt` is computed server-side and stored with a `breakdown` JSON for analytics. `TestAttempt.version` is for optimistic concurrency on submit; `@@index([status, expiresAt])` serves the auto-submit sweeper.
- **Commerce:** `Purchase 1â”€* Payment`; `Entitlement` unique `(userId, seriesId)` is the *only* thing that grants premium access; `WebhookEvent` is the idempotency ledger.
- **Platform:** `Notification`, `AuditLog` (actor SetNull so history survives user removal), `PlatformSetting`, `Subscription` (optional).
- **Deviation:** the spec lists a `Role` model; roles are a Prisma **enum** (`STUDENT/ADMIN/SUPER_ADMIN`) because the set is fixed and hierarchical. Finer-grained permissions can be added as a table in Phase 3 if needed.

## 3. Project structure

```
TestMaster/
â”œâ”€ docker-compose.yml          # postgres + redis for local dev
â”œâ”€ docs/ARCHITECTURE.md
â””â”€ apps/
   â”œâ”€ web/                     # Next.js (this phase)
   â”‚  â”œâ”€ prisma/ schema.prisma, seed.ts
   â”‚  â”œâ”€ tests/                # vitest
   â”‚  â””â”€ src/
   â”‚     â”œâ”€ app/               # routes: (marketing), (auth), dashboard, admin, api/*
   â”‚     â”œâ”€ components/ui|layout|marketing   # design system
   â”‚     â”œâ”€ lib/               # auth/, db/, validation/, utils, rate-limit
   â”‚     â”œâ”€ server/            # services/ (business logic), actions
   â”‚     â”œâ”€ auth.ts, auth.config.ts, proxy.ts
   â”œâ”€ worker/                  # (Phase 5) BullMQ workers
   â””â”€ extractor/               # (Phase 5) FastAPI service
```

## 4. Roadmap

| Phase | Scope | Status |
|---|---|---|
| 1 | Setup, Prisma schema, Auth.js + RBAC, design tokens, UI primitives, docker-compose, seed | **Done** (see notes) |
| 2 | Landing page sections, catalogue pages, student/admin shells with sidebar | **Done** |
| 3 | REST APIs: catalogue, question bank, tests, users; Redis rate limiting; audit logging ([docs/API.md](API.md)) | **Done** (UI for these modules comes with the admin screens) |
| 4 | Test engine: start/autosave/submit/sweeper/evaluation/results, exam UI, solutions | **Done** |
| 5 | Upload → S3/R2 (or local disk in dev) → BullMQ → FastAPI extractor → admin review → import ([docs/EXTRACTION.md](EXTRACTION.md)) | **Done** |
| 6 | Razorpay orders, verify, webhooks, entitlements, receipts, refunds ([docs/PAYMENTS.md](PAYMENTS.md)) | **Done** |
| 7 | Analytics dashboards (Recharts) + rule-based recommendations: `/dashboard/analytics` (trend, subjects, weak/strong topics, next steps) and `/admin/analytics` (30-day activity, revenue, hardest questions) | **Done** |
| 8 | Security hardening (CSP/headers, origin checks, body caps), 75 unit tests, 5 HTTP smoke suites ([docs/SECURITY.md](SECURITY.md)) | **Done** |
| 9 | Dockerfiles, compose, GitHub Actions CI/CD, production env validation, deployment guide ([docs/DEPLOYMENT.md](DEPLOYMENT.md)) | **Done** |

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

