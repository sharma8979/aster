# TestMaster

Online examination and mock-test platform for competitive exams (SSC, Banking, UPSC, Railways and more).

**Stack:** Next.js 16 (App Router) · TypeScript · Tailwind CSS 4 · Prisma · PostgreSQL · Auth.js · Redis/BullMQ (planned) · FastAPI extractor (planned) · Razorpay (planned)

Architecture, data model and roadmap: [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)

## Status

All 9 phases are implemented: schema, auth + roles, catalogue and admin screens, the timed exam engine with results and solutions (LaTeX supported), document extraction with admin review, Razorpay payments with receipts and refunds, student/admin analytics, security hardening, and Docker/CI/deployment. Docs: docs/ARCHITECTURE.md, API.md, EXTRACTION.md, PAYMENTS.md, SECURITY.md, DEPLOYMENT.md.

## Run locally

```powershell
docker compose up -d                 # Postgres + Redis
cd apps/web
copy .env.example .env               # then set AUTH_SECRET and SEED_SUPER_ADMIN_PASSWORD
npm install
npx prisma migrate dev
npm run db:seed
npm run dev                          # http://localhost:3000
```

Never commit `.env`; it is gitignored.
