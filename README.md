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

4. Run [`schema.sql`](schema.sql). It is safe to run again and does not change existing records. It closes public access, so do this after the first admin exists.

## Accounts and roles

Admins add accounts and assign roles in the **Users** tab. An account without a role can do nothing. Admins and HR sign in with an email address, operators with a username. Internally a username is stored as `username@operator.local`, because Supabase needs an email-shaped ID; no mail is sent to it.

| Role | Access |
|---|---|
| Admin | Everything, including users |
| HR | All attendance and recruitment data, and CV files |
| Operator | Kiosk only: reads employees, shifts and attendance; records today's check-ins and check-outs |

The database enforces these roles, and a change takes effect immediately. Admins cannot change their own access, so one always remains. Operators can read whole employee records, including CNIC.

There is no "forgot password" email. An admin sets a new password in the **Users** tab.

## CV files

CVs are stored in the private `cvs` bucket, up to 10 MB each. Deleting a candidate, or replacing their CV, deletes the stored file.
