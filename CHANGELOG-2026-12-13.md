# K&C Royal Suite PMS — corrections (13 December 2026)

- **Service worker** now loads the live files first (network-first) and uses cache `kc-pms-shell-v2`. Previously it served the cached `index.html` forever, so fixes never appeared in the browser. Staff may need one hard refresh (Ctrl+Shift+R) after this version is first loaded.
- **Staff & Permissions page:** removed the outdated note saying staff accounts cannot be created in-app; the Create Staff card now sits under the page heading.
- **Passwords:** minimum password length is now **6 characters** everywhere (first-login change, Change Password button, Create Staff form and the Edge Function). The first-login password must differ from the temporary one.
- **Edge Function `kc-provision-staff`:** duplicate Staff IDs are rejected up front with a clear message before any Auth user is created. **Redeploy it** for this to take effect.
- **README:** corrected the outdated staff-creation statement.

No migration changed. No Supabase deployment, secret, or data change was performed.

- **Cinematic welcome screen:** animated gold frame, monogram draw-on, letter-by-letter “ROYAL SUITE” reveal with shimmer, drifting gold dust and light beams, then curtains part onto the login. Tap/Enter/Esc skips it; it auto-continues after about 6 seconds and is shortened for users with reduced-motion enabled. Cosmetic only.
- Service worker cache is now `kc-pms-shell-v3`.
- **Homepage (`home.html`):** public landing page using the hotel photos: cinematic hero, about, experiences, gallery with lightbox, visit section. Photos are optimised copies in `assets/img/`. Set `WHATSAPP_NUMBER` near the bottom of `home.html` to show an enquiry button. Staff reach the PMS through the Staff Login button (`index.html`).
- Startup splash now plays over the hotel front photo; the login screen has a Back to homepage link. Service worker cache is `kc-pms-shell-v4`.
- **Hotel name** updated to **K&C Royal Suites and Event Place** on the homepage, startup screen, page titles, app name and README.
- **Dashboard restructure:** new role-aware Dashboard (greeting, key figures, quick actions). Sidebar is grouped: Front Desk, Management, Owner Only, with a profile box (Change password, Log out, Homepage). Every tile, figure and button goes through one router (`kcGo`), supports browser Back/Forward and `#page` links, and scrolls to the exact section.
- **Role protection:** one access matrix. Owner Console (staff accounts, audit trail, go-live checklist) is built only for a signed-in Owner and removed on sign-out; other roles never get it in the page. Receptionists see only their own shift transactions and shift closures, and cannot export the full payment history. Auditors are read-only. Real enforcement remains Supabase policies and the Edge Function.
- **Fixes:** hidden menu buttons were not actually hidden (a CSS rule overrode the hidden attribute); Auditor had no way to log out; Reservations page was hidden from every role; Receptionist could not reach shift closure.
- **PWA:** icons (192, 512, maskable), install tags, shortcuts and a complete manifest. The staff app installs from `index.html`.
- **Merged with your updated SYSTEM.zip:** kept your Guest Folio page, noon auto check-out and Retain (migration 006), safety guards (migration 007), updated reservation engine and migration 004, floating theme (`css/kc-float.css`, `js/kc-float.js`), the clearer login message and `START-HERE.bat`. Added Guest Folio to the role matrix (all four roles; Auditor is read-only) and to the dashboard quick actions.
- Service worker cache is `kc-pms-shell-v12` and includes the PWA icons.
- **Log out button** now sits in the top-right of the header on every page and every role (previously it was buried at the bottom of the Guest Payments page, so Auditors and some roles could not find it).
- **Homepage button** added beside Log out in the header (opens home.html).
- **Login library bundled locally** (`js/vendor/supabase.js`, supabase-js 2.120.0). Sign-in no longer depends on esm.sh or jsDelivr being reachable, which fixes “Secure login is unavailable”.
- Build marker **v13** shown on the login card and under the header title, so you can tell which version is running.
