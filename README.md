# Employee Attendance Management System

## Public website

GitHub Pages is configured to deploy the `main` branch from the repository root. Commits pushed to `main` publish automatically.

The URL will be `https://taufiqali-sketch.github.io/employee-attendance-system/`.

## Shared real-time data setup

The original attendance page is preserved and connects to the public Supabase project `vufwhzisiuutlwzwpqat`. Run the current [`schema.sql`](schema.sql) in that project's **SQL Editor**. Run it again if you previously ran an older version; the current schema also enables shared shift settings. The Supabase client is loaded without blocking the page, and reports a visible error with a **Retry** button if its CDN cannot be reached. Database requests time out after 15 seconds. When connected, the page header shows **Shared cloud connected — live updates on**.

Only the anon/public key belongs in this browser app. Never put a `service_role` key in HTML or a public repository.

## Public access warning

This configuration intentionally allows anyone with the site URL to read, add, change, and delete every shared record, without server-side authentication. The original page includes a CNIC field, so any CNIC entered is publicly readable. Do not enter real CNICs, passwords, or other sensitive personal information. The username/password screen is client-side only and does not protect the public database from direct access or vandalism.
