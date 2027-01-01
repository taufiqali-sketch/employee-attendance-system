# Employee Attendance Management System

## Public website

GitHub Pages is configured to deploy the `main` branch from the repository root. Commits pushed to `main` publish automatically.

The URL will be `https://taufiqali-sketch.github.io/employee-attendance-system/`.

## Setup

The pages use the Supabase project `vufwhzisiuutlwzwpqat`. Only the publishable key belongs in the browser code. Never put a secret or `service_role` key in HTML or this repository.

1. Deploy the `manage-users` function from `supabase/functions/manage-users`.
2. In Supabase, open **Authentication > Sign In / Providers > Email** and turn off **Allow new users to sign up**. The pages have no sign-up form, but the sign-up API stays open until this is off. Admins can still add users.
3. Create the first account under **Authentication > Users > Add user**, then make it an admin in the SQL Editor:

   ```sql
   update auth.users
   set raw_app_meta_data = raw_app_meta_data || '{"role": "admin"}'
   where email = 'you@example.com';
   ```

4. Run [`schema.sql`](schema.sql). It is safe to run again and does not change existing records. It adds a first station, Head Office (HQ), if there are none. It closes public access, so do this after the first admin exists.

## Accounts and roles

Admins add accounts and assign roles in the **Users** tab. An account without a role can do nothing. Admins and HR sign in with an email address, operators with a username. Internally a username is stored as `username@operator.local`, because Supabase needs an email-shaped ID; no mail is sent to it.

| Role | Access |
|---|---|
| Admin | Everything, including users |
| HR | All attendance and recruitment data, and CV files |
| Operator | Kiosk only: reads employees, shifts and attendance; records today's check-ins and check-outs, at its own station if it has one |

Each account has a name and a department. Admins and HR can change their own name and password under **My Account**. Only admins can change departments, or anything on an operator account.

The database enforces these roles, and a change takes effect immediately. Admins cannot change their own access, so one always remains. Operators can read whole employee records, including CNIC.

There is no "forgot password" email. An admin sets a new password in the **Users** tab.

## Stations

Admins and HR manage stations in the **Stations** tab. A station with staff or past check-ins cannot be deleted; make it inactive instead.

Each station can have one or more shifts, and stations can share them. With none chosen, every shift is available. Each employee has one shift, picked from those at their station.

Every check-in stores the station where it was made, so reports stay right after someone moves. An admin can lock an operator account to a station in the **Users** tab, and the database then refuses check-ins for any other station. Visiting staff can still check in there. An open kiosk picks up a station change within about five minutes.

When updating the site, run `schema.sql` and deploy `manage-users` before pushing the pages.

## CV files

`cv-reader.js` reads the text of PDF, Word, RTF and TXT files in the browser and fills in the candidate's name and details. No CV is sent to another service. Scans and pictures have no text to read, so their details are typed in by hand. PDFs are read with [PDF.js](https://mozilla.github.io/pdf.js/) 6.5.438, kept in `lib/pdfjs`.

CVs are stored in the private `cvs` bucket, up to 10 MB each. A CV can also be a link, for example to Google Drive. The file then stays there: its sharing settings decide who can open it, and the app cannot read its details.

Uploading a CV for someone already listed keeps every detail a person has changed and updates the rest. The previous details and file stay under **Earlier versions** in Review, up to 10 per candidate. Deleting a candidate deletes all their files.
