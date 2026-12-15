# Security notes (Phase 8)

## What is enforced, and where it is tested

| Area | Control | Verified by |
|---|---|---|
| Authentication | Auth.js credentials, bcrypt hashes, JWT session cookie `HttpOnly` + `SameSite=Lax` (`Secure` on https) | `smoke-security.mjs` |
| Brute force | Redis rate limit per email+IP on login (even the correct password is refused while throttled), per-IP on register | `smoke-security.mjs`, `smoke-api.ps1` |
| Authorisation | `route(minRole, …)` wrapper on every API handler; page guards (`requireRole`) + `proxy.ts`; roles are in the token, ownership checked in services (other users' attempts/orders/receipts return 404) | `smoke-security.mjs` walks **every** `route.ts` and asserts anonymous = 401 and student = 401/403 on all `/api/admin/*`; engine/pay/docs smoke suites cover ownership |
| Mass assignment | Zod schemas whitelist fields; registration always creates STUDENT | `smoke-security.mjs` |
| CSRF | Cookies are `SameSite=Lax`; in addition every mutating `route()` call rejects a browser `Origin` that is not the app's own host (`lib/origin.ts`) | `tests/security.test.ts`, `smoke-security.mjs` |
| Input limits | JSON bodies capped at 1 MB, uploads at 25 MB, page sizes capped, array sizes bounded in schemas | `smoke-security.mjs` |
| Injection | Prisma parameterised queries; raw SQL only through tagged templates (`$queryRaw\`…\``) | `smoke-security.mjs` (SQLi-style input) |
| XSS | React escapes all output; the only injected HTML is KaTeX output with `trust:false`; CSP restricts script/frame/object/base sources | `smoke-security.mjs`, `tests/math.test.ts` |
| Clickjacking / sniffing | CSP `frame-ancestors 'none'`, `X-Frame-Options: DENY`, `nosniff`, `Referrer-Policy`, `Permissions-Policy`, HSTS in production | `smoke-security.mjs` |
| Answer secrecy | Exam payload is an explicit projection with no `isCorrect`/explanations until submission | `smoke-engine.mjs` |
| Payments | Server-side price, HMAC verification, idempotent webhooks, refunds super-admin only | `smoke-pay.mjs`, `tests/payments.test.ts` |
| Uploads | Type sniffed from bytes, server-generated storage keys, path-traversal guard, extractor behind a shared secret | `smoke-docs.mjs`, `tests/security.test.ts` |
| Audit | Admin writes, payments, refunds, uploads and imports are recorded in `audit_logs` (same transaction as the change) | admin audit page |
| Secrets | Only in environment variables; `.env` is git-ignored; browsers receive only the Razorpay key id | review + `smoke-pay.mjs` |

## Known limits / accepted risks (please read)

* **CSP allows `'unsafe-inline'` scripts.** Next.js injects inline bootstrap scripts; a nonce-based policy would force all pages to render dynamically. Everything else in the policy is strict.
* **`npm audit` (prod deps) reports 5 "high":**
  * `zod` 3.x - memory exhaustion on *oversized constrained collections*. Mitigated: request bodies are capped at 1 MB and every array in our schemas has a `.max()`. Upgrading to zod 4 is a breaking change; schedule it as a separate task.
  * `prisma` → `@prisma/config` → `effect`, `deepmerge-ts` - these are used by the Prisma **CLI** (migrate/generate) at build time, not by the running server. Run `prisma` only in trusted CI/build stages.
* **No password reset / e-mail verification / 2FA yet.** Registration does not verify the e-mail address. Add these before opening sign-ups to the public (needs an e-mail provider).
* **Rate limits fail open** if Redis is down (availability over lock-out); logins are still hashed with bcrypt. Run Redis with persistence/monitoring in production.
* **Browser end-to-end tests are not included.** Behaviour is covered by HTTP-level smoke suites against the real server; the exam timer/palette UI has been rendered server-side only. Do a manual pass (or add Playwright) before launch.
* Scanned-PDF OCR, diagrams in extracted PDFs and GST invoices are out of scope (see EXTRACTION.md / PAYMENTS.md).

## Reporting

Add a `SECURITY.md` contact address for your own deployment before going public.