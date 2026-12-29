# Employee Attendance Management System

## Public website

This static site can be published with GitHub Pages:

The deployment workflow attempts to enable GitHub Pages automatically. If that is blocked by repository permissions, open **Settings → Pages**, set **Build and deployment → Source** to **GitHub Actions**, then run **Actions → Deploy static website → Run workflow**.

The URL will be `https://taufiqali-sketch.github.io/employee-attendance-system/`.

## Shared real-time data setup

The app is currently in local-only mode until it is connected to a Supabase project.

1. Create a Supabase project.
2. In its **SQL Editor**, run the contents of [`schema.sql`](schema.sql).
3. In `index.html`, set `CLOUD_CONFIG.url` to the project URL and `CLOUD_CONFIG.anonKey` to the project's anon/public key.
4. Commit and push the change. All visitors to the published site will then share the database and receive live updates.

Only the anon/public key belongs in this browser app. Never put a `service_role` key in HTML or a public repository.

## Public access warning

This configuration intentionally allows anyone with the site URL to read, add, change, and delete every record, without signing in. The database is not private or protected from vandalism. Do not store CNICs, passwords, or other sensitive personal information in it. The app does not collect CNICs.
