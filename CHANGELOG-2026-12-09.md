# K&C Royal Suite PMS — controlled updates (9 December 2026)

## Existing application fixes

- Accommodation receipts with zero recorded payment are blocked.
- Room occupancy is no longer inferred from a zero-payment receipt.
- Debt settlement accepts a validated partial amount.
- Shift closure records the staff ID consistently and clears login fields after sign-out.
- Existing interface, embedded historical records, room list/rates and Supabase configuration are preserved.

## New database workflow prepared — migration 004

Added `supabase/migrations/202612090004_reservation_payment_verification.sql` on the feature branch.

- Separate reservation records; a reservation does not occupy a room.
- Rejects overlapping reserved or checked-in room/date ranges.
- Payment entries distinguish Cash (recorded received) from POS and Bank Transfer (pending verification).
- Only Owner/Manager can review POS or Bank Transfer, and cannot approve a payment they submitted.
- Verified accommodation payments must cover 100% of the accommodation amount before check-in.
- Check-out is separate and does not mark the room available; housekeeping clearance remains required.
- New records are protected by database role checks and audit entries.

## Not yet completed

- Migration 004 has not been applied to the live Supabase project.
- Added a new reservation panel to the HTML app and connected it to the new reservation/payment RPCs; this code has not yet been tested against the live database.
- Added reservation register, payment capture, pending POS/transfer review actions, and check-in/check-out controls.
- Auditor view is read-only in the new panel.
- Existing payments, settlements and shift records still use browser localStorage.
- Existing close-shift interface is not yet connected to the central database RPC.
- Full checkout folio settlement (including restaurant/swimming/other charges), housekeeping clearance and live end-to-end testing remain outstanding.

**This is not yet ready for live hotel transactions.** Do not assume the new database rules are active until migration 004 is applied and the interface integration is tested.
