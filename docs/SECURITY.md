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
* **`npm audit` (prod deps) reports 0 vulnerabilities.** zod was upgraded to 4.x, and `package.json` `overrides` pin `effect` and `deepmerge-ts` (used by the Prisma CLI) to patched versions. Re-run `npm audit` before each release; if Prisma pins older versions again, the overrides can be removed once Prisma ships the fix.
* **Two-factor authentication (TOTP) is available, optional for every account.** Users turn it on in Settings (authenticator app + 10 one-time recovery codes). The secret is AES-256-GCM encrypted with a key derived from `AUTH_SECRET` (so rotating `AUTH_SECRET` also invalidates stored secrets: affected users would need a super admin reset), codes cannot be replayed, wrong codes are rate limited (8 / 15 min / user), and turning it off needs the password plus a code. A super admin can reset a user who lost both phone and codes (`POST /api/admin/users/:id/2fa-reset`, audited, signs that user out). It is not *enforced* for staff yet.
* **Emailed one-time codes (6 digits).** New sign-ups must enter a code sent to their address at their first sign-in (this proves they own it); accounts created before this feature are not affected. Users can also switch on an emailed code at *every* sign-in in Settings (the authenticator app, if on, is used instead). Codes are single-use, expire after 10 minutes, are stored only as a hash and are locked after 5 wrong guesses; sending is limited to 5 per 10 minutes per user. If the server cannot deliver email (production without `SMTP_HOST`) the sign-up code is skipped and the option cannot be enabled, so nobody gets locked out. Needs working SMTP in production.
* **Password reset and e-mail verification exist.** Reset/verify links are one-time, expire (1 h / 24 h), and only a SHA-256 of the token is stored. A password change or reset signs the user out everywhere (`User.sessionVersion`), and suspending a user ends their session at once. Mail is sent through `SMTP_*` (see `.env.example`); without `SMTP_HOST` in production the mail is **not delivered**, so set it before launch. Registration does not *require* a verified address yet.
* **Rate limits fail open** if Redis is down (availability over lock-out); logins are still hashed with bcrypt. Run Redis with persistence/monitoring in production.
* **Browser end-to-end tests are not included.** Behaviour is covered by HTTP-level smoke suites against the real server; the exam timer/palette UI has been rendered server-side only. Do a manual pass (or add Playwright) before launch.
* Scanned-PDF OCR, diagrams in extracted PDFs and GST invoices are out of scope (see EXTRACTION.md / PAYMENTS.md).

## Reporting

Add a `SECURITY.md` contact address for your own deployment before going public.