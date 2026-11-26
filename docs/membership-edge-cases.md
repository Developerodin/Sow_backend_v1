# Membership payment edge cases (Phase 1)

## Transaction record

Every subscribe attempt creates a `PaymentOrder` with status `created`. Paid activations set `paid` via conditional update (`created` only).

Audit rows live in `PaymentEvent`.

## Scenarios

| ID | Scenario | Expected (Phase 1) |
|----|----------|-------------------|
| E01 | Create order | `PaymentOrder` created; same `idempotencyKey` returns existing |
| E02 | Cancel Razorpay | Order stays `created` |
| E03 | `payment.failed` webhook | Order → `failed` |
| E04–E06 | Pay success | Single activation via `commitPaidMembership` (transaction or sequential fallback) |
| E08 | Webhook only | Same pipeline as verify |
| E09 | Unknown order in webhook | 200 + log, no crash |
| E10 | Bad verify signature (prod keys) | 400 |
| E13 | Local `pay_local_*` in production | Rejected unless `ALLOW_LOCAL_MEMBERSHIP_PAYMENT=true` |
| E14 | Refund webhook | Order → `refunded`; **membership unchanged** (admin handles manually) |
| E16 | Admin APIs without key | 401 (503 in production if key not configured) |

## Admin refund runbook

1. Issue refund in Razorpay Dashboard.
2. Webhook sets `PaymentOrder.status = refunded` and logs `PaymentEvent`.
3. Membership is **not** auto-revoked. If access must end, use `POST /membership/admin/grant` (with admin Bearer token) or manual DB update.

## Admin panel

- **Users tab:** `GET /membership/list` (membership status per B2B user).
- **Payment transactions tab:** `GET /membership/orders` (Razorpay `PaymentOrder` rows); **View** loads `GET /membership/orders/events?paymentOrderId=…`.
- Admin SPA: uses existing login token (`Authorization: Bearer` from `POST /v1/admin/login`) — no extra env key.

## Operations

- Configure Razorpay webhooks: `payment.captured`, `payment.failed`, `refund.created` (or `payment.refunded`).
- In production, membership admin routes require a valid admin JWT (same as `/v1/admin/login`).