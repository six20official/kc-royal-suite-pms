# K&C Royal Suite PMS — controlled fixes (9 December 2026)

This working revision preserves the existing UI, embedded historical records, room list, room rates, Supabase configuration, and migration files.

## Fixes applied
- New accommodation and accommodation-plus-swimming receipts are blocked when the recorded payment amount is zero. The alert explains that a reservation alone does not authorise check-in.
- Accommodation room occupancy is no longer inferred from a zero-payment receipt.
- Debt settlement now accepts a partial amount, validates that it is greater than zero and does not exceed the outstanding balance, and records the remaining balance.
- Shift closures now write the closed state under the same staff ID key used when the shift was opened. The closure history also records the staff ID.
- Shift closure awaits Supabase sign-out and clears both login fields.

## Important limitations not addressed in this pass
- Reservation and check-in are not yet separate first-class workflows in the interface/database.
- Payments, guest records, settlements, and shift history still use browser localStorage; they are not yet synchronised to Supabase.
- The close-shift button still uses the browser-side outstanding-bill check; it does not yet call the database `kc_close_shift` RPC.
- Bank transfer and POS payments are recorded but are not independently verified by a payment provider.
- This is a source-code revision only; it has not been deployed or tested against the live Supabase project or physical receipt printer.

## Safety
Keep a copy of the previous project ZIP and export the existing payment history before replacing the deployed version. Apply and test this revision in a separate staging copy first.
