# Payments (Phase 6)

Razorpay Standard Checkout, verified on the server. The browser is never trusted with the price, the result or access.

```
Buy click ─► POST /api/series/:id/checkout   price read from DB -> Razorpay Orders API -> Purchase(PENDING)+Payment(CREATED)
          ─► Razorpay Checkout (browser)     student pays
          ─► POST /api/payments/verify       HMAC(order_id|payment_id) with KEY_SECRET  ─┐
Razorpay  ─► POST /api/webhooks/razorpay     HMAC(raw body) with WEBHOOK_SECRET         ─┴► fulfilOrder()  (idempotent, row-locked)
                                                                                          Payment CAPTURED · Purchase COMPLETED · receipt no · Entitlement ACTIVE
```

The webhook is the safety net: if the student closes the tab after paying, access is still granted.
Verify and webhook may arrive in any order or at the same time; the payment row is locked (`SELECT … FOR UPDATE`) so exactly one of them does the work.

## Guarantees

| Risk | Defence |
|---|---|
| Client sets its own price | Checkout ignores any body; amount comes from `TestSeries.pricePaise`; the provider must echo it |
| Forged "payment succeeded" call | Constant-time HMAC check; wrong/garbled/non-hex signatures return 400, never 500 |
| Someone else's order | Verify looks the order up by buyer; other users get 404 |
| Webhook spoofing / tampering | HMAC over the raw bytes; 401 otherwise; body size capped |
| Replayed or duplicated webhooks | `WebhookEvent.id` = `x-razorpay-event-id` (unique); processed once; a stored-but-unfinished event is re-processed |
| Amount tampering | A captured amount different from the order amount is **not** fulfilled and is flagged + audit-logged |
| Double fulfilment under races | Row lock + status check; one receipt number from a DB sequence (`receipt_seq`) |
| Late "failed" event after success | Never downgrades CAPTURED; a retry that succeeds after a failure is still honoured |
| Refund double-counting | `Refund.id` = Razorpay refund id; totals are recomputed from refund rows, so webhook + dashboard refunds can't be counted twice |
| Who can move money | Refunds are **super-admin only**, need a reason, are audit-logged |
| Secrets | Only `RAZORPAY_KEY_ID` reaches the browser. `KEY_SECRET` / `WEBHOOK_SECRET` stay server-side |

## Access rules

* Entitlement is created on capture (`expiresAt = now + validityDays`, or lifetime). Re-buying after a refund re-activates it.
* A **full** refund sets the purchase to REFUNDED and the entitlement to REVOKED. A partial refund keeps access.
* Students see purchases + printable receipts at `/dashboard/purchases` and `/receipts/:id` (buyer or staff only).
* Admins see all payments, revenue and refunds at `/admin/payments`.

## Going live checklist

1. Razorpay Dashboard → API Keys: set `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` (test keys first).
2. Dashboard → Webhooks: URL `https://<your-domain>/api/webhooks/razorpay`, choose a secret → `RAZORPAY_WEBHOOK_SECRET`.
   Events: `payment.captured`, `payment.failed`, `order.paid`, `refund.created`, `refund.processed`, `refund.failed`.
3. Set `BUSINESS_NAME / BUSINESS_ADDRESS / BUSINESS_GSTIN` for receipts. Tax invoicing (GST breakup) is **not** generated; receipts state the amount as charged.
4. With keys empty the series page shows "Payments not available yet" and the API answers 503 - nothing breaks.
5. Do a ₹1-style test payment with test keys, confirm the receipt and the webhook delivery in the Razorpay dashboard.

## Testing without Razorpay

`apps/web/scripts/smoke-pay.mjs` starts a local stand-in for the Razorpay REST API on `:4010` and drives the real routes
(orders, signatures, webhooks incl. replays and races, refunds, pages) - 63 checks. Start the dev server with
`RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET / RAZORPAY_WEBHOOK_SECRET` set and `RAZORPAY_API_BASE=http://localhost:4010`
(see the header of the script). `RAZORPAY_API_BASE` is only a test/proxy seam; production uses the default.
This proves our logic, not Razorpay's behaviour: do the real test-mode payment from the checklist before launch.