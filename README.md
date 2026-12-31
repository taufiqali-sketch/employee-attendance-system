# Employee Attendance Management System

## Public website

GitHub Pages is configured to deploy the `main` branch from the repository root. Commits pushed to `main` publish automatically.

The URL will be `https://taufiqali-sketch.github.io/employee-attendance-system/`.

## Setup

The pages use the Supabase project `vufwhzisiuutlwzwpqat`. Only the publishable key belongs in the browser code. Never put a secret or `service_role` key in HTML or this repository.

1. Deploy the `manage-users` function from `supabase/functions/manage-users`.
2. In Supabase, open **Authentication > Sign In / Providers > Email** and turn off **Confirm email**. Supabase's built-in email only reaches the project's own team; an admin approves accounts instead. Leave it on if you set up custom SMTP.
3. Create the first account under **Authentication > Users > Add user**, then make it an admin in the SQL Editor:

   ```sql
   update auth.users
   set raw_app_meta_data = raw_app_meta_data || '{"role": "admin"}'
   where email = 'you@example.com';
   ```

4. Run [`schema.sql`](schema.sql). It is safe to run again and does not change existing records. It closes public access, so do this after the first admin exists.

## Accounts and roles

Anyone can create an account, but it can do nothing until an admin gives it a role in the **Users** tab.

| Role | Access |
|---|---|
| Admin | Everything, including users |
| HR | All attendance and recruitment data, and CV files |
| Operator | Kiosk only: reads employees, shifts and attendance; records today's check-ins and check-outs |

The database enforces these roles, and a change takes effect immediately. Admins cannot change their own access, so one always remains. Operators can read whole employee records, including CNIC.

There is no "forgot password" email. An admin sets a new password in the **Users** tab.

## CV files

CVs are stored in the private `cvs` bucket, up to 10 MB each. Deleting a candidate, or replacing their CV, deletes the stored file.
