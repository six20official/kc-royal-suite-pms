# K&C Royal Suite PMS

Single-property hotel management system for K&C Royal Suite, Abule Egba / Oja-Oba, Lagos.

## Product direction

- Keep the existing plain HTML, CSS and JavaScript application (no React/Vite conversion).
- Responsive for desktop and mobile browsers; installable as a PWA.
- Offline-first local operation with later Supabase synchronisation.
- Receptionist handles both front desk and cashier operations.
- Manager/Admin controls approvals and oversight.
- No seven-day trial or automatic expiry lock.

## Current status

The initial HTML baseline and PWA shell are being added first. Supabase database/authentication and robust offline synchronisation are staged separately so they can be tested without risking the existing payment and receipt workflow.

## Supabase configuration

Project URL: `https://wycocdfmsbsnlzwqechx.supabase.co`

Set the publishable/anon key in `js/config.js`. Never put a service-role/secret key in browser code. Enable Row Level Security before connecting staff accounts.

## Run locally

Serve this folder through a local web server (not `file://`) so the service worker can register. For example, use VS Code Live Server or `python -m http.server 8080`.

## Important

The current imported HTML contains historical sample/imported payment records and a browser-local data model. Do not assume those records are already in Supabase. Back up/export the existing records before any migration or device replacement.
