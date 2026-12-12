# Contributing

Thanks for helping. This is the online shop, till (POS) and staff dashboard for
Laxmi Hari, a hardware shop in Mombasa. It runs on Cloudflare Workers with a D1
database. Bug fixes, design polish and features from the
[Next steps](README.md#next-steps) list are all welcome.

## Find something to work on

- Issues labelled [`good first issue`](https://github.com/tueely/laxmihari/labels/good%20first%20issue)
  are small and self-contained.
- [`help wanted`](https://github.com/tueely/laxmihari/labels/help%20wanted)
  issues are bigger.
- Comment on an issue before you start, so two people don't fix the same thing.
- For a new feature, open an issue first to agree on the approach.

## Run it on your machine

You don't need a Cloudflare account or any access to the live site. Everything
runs locally: the Worker, and a D1 database loaded with a sample catalogue.

Requires Node 22 or later.

```sh
git clone https://github.com/<you>/laxmihari.git
cd laxmihari
npm install
cp .dev.vars.example .dev.vars    # set SESSION_SECRET and a 4-digit OWNER_PIN of your own
npm run db:migrate:local          # creates the tables and loads the sample catalogue
npm run dev                       # http://localhost:5173
```

- **Website:** http://localhost:5173
- **Till and dashboard:** press **Staff** (or go to `/login`) and enter the
  `OWNER_PIN` you put in `.dev.vars`. You're signed in as the owner and can see
  everything. Add a manager or cashier under **Dashboard → Team** to test other
  roles.
- **Charts and reports with data:** run
  `npm run db:demo:generate && npm run db:demo:local` to add about a month of
  sales.
- **Start again:** stop `npm run dev`, then run `npm run db:reset:local`.

Never sign in to or test against https://laxmihari.tuee.ly. It's a real shop's
live system, and wrong PIN attempts there can lock out its staff. Every issue
can be reproduced on your local copy.

## Where things are

| Path | What's in it |
| --- | --- |
| `app/routes/site/` | The public website: home, shop, product, checkout, order status |
| `app/routes/pos/` | The till |
| `app/routes/dashboard/` | Staff dashboard pages |
| `app/components/` | Shared UI (`ui/` is shadcn/ui, `site/`, `staff/` and `pos/` are ours) |
| `app/lib/*.server.ts` | Server-only logic: database queries, auth, orders, stock, reports |
| `app/lib/*.ts` | Code shared by server and browser: money, search, roles |
| `app/app.css` | Theme: colours, fonts and Tailwind setup |
| `migrations/` | Database schema and sample catalogue |
| `app/routes.ts` | Every URL and the file that serves it |

## Making a change

1. Fork the repo and create a branch: `fix/overview-spacing`, `feat/shelf-labels`.
2. Keep the change focused on one issue.
3. Match the style around you. Styling uses Tailwind and the theme colours in
   `app/app.css` (`navy`, `brand`, `steel`, `line` …), not new hex values.
4. Check on a phone-sized screen as well as a desktop if you touched a page.
5. Run `npm run typecheck`. It must pass; CI runs it on every pull request.
6. Open a pull request that links the issue (`Fixes #12`). For anything visual,
   add before and after screenshots.

### Things to keep as they are

- **Money is whole cents.** Store and calculate amounts as integers. Prices
  include VAT. Format with the helpers in `app/lib/money.ts`.
- **Permissions are checked on the server.** Hiding a button isn't enough.
  Every loader and action that needs a permission checks it (see
  `app/lib/auth.server.ts` and `app/lib/roles.ts`).
- **Schema changes go in a new migration** in `migrations/`, never by editing an
  old one. The live database has already run the old ones.
- **No secrets in the code.** Secrets go in `.dev.vars` locally, which git
  ignores.

## AI-assisted pull requests

They're welcome, but you're responsible for what you submit. Run it, check it
works on your local copy, and say in the pull request that a tool helped.

## Reporting bugs

Use the bug report form when you
[open an issue](https://github.com/tueely/laxmihari/issues/new/choose). Don't
post real customer names, phone numbers or orders. Describe the steps on the
sample data instead.

Report security problems privately, as described in [SECURITY.md](SECURITY.md),
not in a public issue.

## Behaviour

Be kind and assume good intent. Harassment or personal attacks get you removed
from the project.

## Licence

By contributing, you agree that your work is released under the
[MIT licence](LICENSE).
