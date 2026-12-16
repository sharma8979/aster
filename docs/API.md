# Admin REST API (Phase 3)

All routes live under `/api/admin`, require a signed-in session (cookie), and return JSON.
`ADMIN` = admin or super admin. Writes are rate-limited (120/min/user, Redis-backed; 429 + `Retry-After`), reads 600/min.

**Errors:** `{ "error": string, "code": "validation"|"not_found"|"conflict"|"forbidden"|"bad_request", "details"?: any }`
with status 400 / 401 / 403 / 404 / 409 / 429 / 500. Success: 200 (201 for POST).
**Lists** accept `page`, `pageSize` (≤100), `q` and return `{ items, page, pageSize, total, totalPages }`.
Every mutation writes an `AuditLog` row in the same transaction.

| Resource | Endpoints | Notes |
|---|---|---|
| Categories | `GET/POST /categories`, `GET/PATCH/DELETE /categories/:id` | DELETE archives if it has examinations, else hard-deletes (`{archived}`) |
| Examinations | `GET/POST /examinations` (`?categoryId`), `GET/PATCH/DELETE /examinations/:id` | same archive rule |
| Test series | `GET/POST /series` (`?examinationId&status`), `GET/PATCH/DELETE /series/:id` | free ⇒ price 0, paid ⇒ ≥ 100 paise; can't be created published; publishing needs ≥1 published test; DELETE archives if purchased/entitled/attempted |
| Questions | `GET/POST /questions` (`?status&subject&topic&difficulty&q`), `GET/PATCH/DELETE /questions/:id` | exact-duplicate detection (409 `details.duplicateOf`, override with `allowDuplicate`); shape rules per type; scoring fields lock once answered in attempts; DELETE archives if used in a test |
| Tests | `GET/POST /tests`, `GET/PATCH/DELETE /tests/:id` | `GET` includes correct answers (admin only) |
| Test structure | `PUT /tests/:id/structure` | atomically replaces sections + ordered questions; only **approved** questions; recomputes `totalMarks`; blocked while published or once attempted |
| Publish | `POST /tests/:id/publish`, `DELETE /tests/:id/publish` | publish validates readiness (409 with `details[]`); unpublishing a series' last live test drafts the series |
| Passes | `GET/POST /plans`, `PATCH/DELETE /plans/:id` | admin. All-Access Pass plans (price, duration, bullets, status). Deleting a plan that has been sold archives it. See [PAYMENTS.md](PAYMENTS.md#all-access-pass) |
| Payments | `GET /payments` (`?status`), `POST /payments/:id/refund` | list is admin; **refund is super-admin only** (`{amountPaise?, reason}`; default = remaining amount). Full refund revokes access. See [PAYMENTS.md](PAYMENTS.md) |
| Users | `GET /users` (`?role&status&q`), `PATCH /users/:id`, `POST /users` | admins may only suspend/activate students; role changes, other staff and `POST` (create admin) are super-admin only; nobody can change their own role/status |
| Documents | `GET/POST /documents`, `GET/DELETE /documents/:id`, `POST /documents/:id/retry`, `POST /documents/:id/import` | `POST` is multipart (`file`); type is sniffed from bytes (PDF/DOCX/XLSX/CSV/TXT/MD, ≤25 MB); returns `{id, jobId, duplicateOf}` and the job is processed by the worker. `GET :id` returns status, logs and extracted candidates. `import` takes reviewed `items` and/or `rejectKeys`, is all-or-nothing, skips exact duplicates and serialises concurrent imports. The import response includes `placed`: every approved question the import stands for (new ones and exact duplicates already in the bank) with options and correct answers, which the test builder adds to the test. See [EXTRACTION.md](EXTRACTION.md) |
Public registration is `POST /api/auth/register` (always creates a STUDENT and sends a verification e-mail).

Account recovery (public, same-origin + per-IP rate limited): `POST /api/auth/forgot-password` `{email}` (always answers the same way), `POST /api/auth/reset-password` `{token, newPassword}`, `POST /api/auth/verify-email` `{token}`. Signed-in: `POST /api/account/verify-email` (resend the link), `PATCH /api/account/profile`, `POST /api/account/password` (signs the user out of every session). Two-factor (signed in, all re-check the password): `POST /api/account/2fa/setup` `{password}` → `{secret, otpauthUri}`, `POST /api/account/2fa/enable` `{code}` → `{recoveryCodes}` (shown once), `POST /api/account/2fa/disable` and `POST /api/account/2fa/recovery` `{password, code}`; sign-in accepts an optional `code` (authenticator or recovery code); super admin: `POST /api/admin/users/:id/2fa-reset`. Email codes: registration returns `{otpRequired}`; the sign-in step (`code` field) accepts the emailed 6-digit code; `PATCH /api/account/email-otp` `{enabled, password}` turns the every-sign-in code on or off. Pages: `/forgot-password`, `/reset-password?token=`, `/verify-email?token=`.

Regression suite: `powershell -File apps/web/scripts/smoke-api.ps1` (dev server + seeded DB; cleans up after itself).

## Student / public payment endpoints (Phase 6)

| Endpoint | Notes |
|---|---|
| `POST /api/series/:id/checkout` | Signed-in user. Creates (or reuses) a Razorpay order; amount always from the database. Returns `{keyId, orderId, amount, ...}`. 409 if already owned, 400 if free, 503 if payments unconfigured. |
| `POST /api/plans/:id/checkout` | Signed-in user. Same as series checkout but for an All-Access Pass; 409 if a lifetime pass is held or a pass has more than 14 days left. |
| `POST /api/payments/verify` | Signed-in buyer relays Razorpay's `razorpay_order_id/payment_id/signature`; HMAC-checked; idempotent. |
| `POST /api/webhooks/razorpay` | No session; authenticated by `x-razorpay-signature` over the raw body; idempotent by `x-razorpay-event-id`. |
