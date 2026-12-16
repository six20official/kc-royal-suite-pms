# K&C Royal Suite PMS: dashboard update (16 December 2026)

- **Dashboard layout** now matches the reference: navy backdrop, floating header, floating sidebar and main panel. The dashboard is "Hotel Dashboard" with the Room Activity card (four stat cards and the room grid) first, and sales in their own "Sales & occupancy" panel below. New file `css/kc-dashboard.css`.
- **Startup bug fixed:** the room progress bar had no `id="bookingProgressTrack"`, which crashed the page script and stopped the sidebar layout from building.
- **Payment popup** opens immediately after a reservation is saved (it no longer waits for, or depends on, the register refresh) and shows guest, room, stay, reference and amount due. "Pay later" returns to the reservation register; a successful check-in opens Guest Folio.
- **Room tile on the dashboard** now preselects that room in the reservation form and scrolls to it (the event was dispatched but nothing listened for it).
- **Section router `kcGo(page, elementId)`:** sidebar, dashboard figures and popups share it; the address bar follows the page (#folio, #reservations) so browser Back/Forward work. Dashboard figures are links: rooms and available rooms to Reservations, occupied and active guests to Guest Folio, sales to Transactions, outstanding balance to Accounts.
- **`js/kc-float.js`** was a stray copy of an old Supabase loader that threw "await is only valid" in the browser. Replaced with the real card-tilt script.
- **Supabase:** `index.html` now loads the bundled `js/vendor/supabase.js` before `supabase-client.js`, as the 13 December notes describe.
- Service worker cache is `kc-pms-shell-v16`. Do one hard refresh (Ctrl+Shift+R) after deploying.
- **Night/Day mode** (header button) fully styled for every new panel, room tile, sales card and the payment popup. Service worker cache is now `kc-pms-shell-v17`.
- Removed a duplicate "Staff & Shifts" sidebar button (the Owner console already adds its own). Night mode extended to the older pages (Staff & Permissions, summary cards, reservation form). Service worker cache is now `kc-pms-shell-v18`.
