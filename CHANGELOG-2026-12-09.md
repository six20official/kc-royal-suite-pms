# K&C Royal Suite PMS — controlled updates (9 December 2026)

## Existing application fixes retained

- Accommodation receipts with zero recorded payment are blocked.
- Room occupancy is no longer inferred from a zero-payment receipt.
- Debt settlement accepts a validated partial amount.
- Shift closure records the staff ID consistently and clears login fields after sign-out.
- Existing interface, embedded historical records, room list/rates and Supabase configuration are preserved.

## Reservation and guest folio rebuild — feature branch only

Migration `202612090004_reservation_payment_verification.sql` and `js/reservation-engine.js` now use the existing normalized database:

- Reservations link to existing `guests` and `rooms`.
- Accommodation payments use existing `payments` records.
- Check-in creates `guest_stays` and marks the room occupied only after full confirmed accommodation payment and room-readiness checks.
- Guest folio charges and payments are recorded in new `guest_folio_charges` and `guest_folio_payments` tables.
- Checkout checks confirmed folio payments against all active extra charges.
- Checkout marks the room vacant/dirty and creates a housekeeping task.
- Owner/Manager inspection approval is required before the room becomes ready.
- Cash is recorded as received; POS and transfers require review by a different Owner/Manager.
- Legacy browser receipt saving is blocked for a guest already checked in, preventing a local-only receipt from bypassing the cloud folio.

## Safety and remaining work

- Migration 004 has NOT been applied to the live Supabase project.
- No production data, staff accounts, room setup or existing operational tables were deleted.
- Existing localStorage receipts/settlements are not automatically migrated into guest folios; a separate reviewed reconciliation/import is still required.
- The new UI and migration still require static review and live Supabase testing before real hotel use.
- Close Shift is not yet fully integrated with the cloud guest folio and reservation ledgers.
- Do not merge, deploy or apply migration 004 until the owner approves after testing.

**This branch is not yet ready for live hotel transactions.**
