# Forms by Agent Casper

A Google Forms style builder at **form.agentcasper.work**. Static site (GitHub Pages, no build step) + Supabase (auth, forms, responses).

- Build: questions (short, paragraph, multiple choice, checkboxes, dropdown, linear scale, email, number, date, time, title/description), required, "Other", drag or arrows to reorder, duplicate, autosave.
- Share: Publish, then `form.agentcasper.work/f/<slug>`.
- Responses: summary charts, individual table, delete, CSV download.
- Settings: accepting responses, one response per browser, confirmation message, delete form.

## Setup
1. Create a Supabase project. Run `schema.sql` in its SQL editor, then `insert into public.builders(email) values ('<your email, lowercase>');`
2. Supabase > Authentication > URL Configuration: Site URL `https://form.agentcasper.work`, add `https://form.agentcasper.work/**` and `http://localhost:8080/**` to Redirect URLs.
3. Put the project URL and anon key in `config.js`.
4. DNS (Cloudflare): `CNAME form -> andcern-xl.github.io`, DNS only (grey cloud).

## Security
Row level security does all the work: only builders create forms, owners see only their own forms and responses, anyone can read an open form and submit to it, and a trigger rejects responses to closed forms or with missing required answers.

## Local
`npx serve -s . -l 8080` (the `-s` flag serves index.html for /f/... and /edit/... paths, like 404.html does on Pages).

`index.html` and `404.html` must stay identical (Pages serves 404.html for app paths).
