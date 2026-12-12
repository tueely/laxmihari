# Laxmi Hari: shop, online ordering and till

[![CI](https://github.com/tueely/laxmihari/actions/workflows/ci.yml/badge.svg)](https://github.com/tueely/laxmihari/actions/workflows/ci.yml)
[![MIT licence](https://img.shields.io/badge/licence-MIT-blue.svg)](LICENSE)
[![Good first issues](https://img.shields.io/github/issues/tueely/laxmihari/good%20first%20issue?label=good%20first%20issues&color=7057ff)](https://github.com/tueely/laxmihari/labels/good%20first%20issue)

Online ordering for collection, an in-store till (POS) and staff dashboards for
Laxmi Hari Limited, an electrical and hardware shop in Mombasa. Live at
**https://laxmihari.tuee.ly**.

Most of Laxmi Hari's trade happens at the counter, so the till and the stock it
keeps are the heart of this. The website sells from the same stock: a sale at
the till changes what the website shows straight away, and an online order is
paid for at the till when the customer collects it.

No delivery and no online payment yet. Customers order online, collect from
the counter and pay there by cash, M-Pesa or card.

## Who uses what

| Area | Address | For | Sign-in |
| --- | --- | --- | --- |
| **Website** | `/`, `/shop`, `/p/…`, `/checkout`, `/order/…`, `/orders` | Browsing the price list, ordering for collection, following an order | None. "Your orders" is remembered per device with a cookie |
| **Till** | `/pos` | Ringing up sales (tap, search or scan), taking payment for online orders, receipts and refunds | 4-digit PIN |
| **Dashboard** | `/dashboard` | Online orders, sales and receipts, reports and cash-up, products and prices, stock, aisles, the team, shop settings, activity | 4-digit PIN |

Staff sign in from the **Staff** button in the website's header (or `/login`,
or the till's own lock screen). Everyone has their own PIN; the name on it goes
on the receipts they ring up and in the activity log.

### Roles

| Role | Always | The owner can also allow |
| --- | --- | --- |
| **Owner** | Everything, including the team and what managers can do | |
| **Manager** | The till, online orders, the dashboard overview | Sales and reports, products and prices, stock, refunds, discounts, adding cashiers, shop settings, cost prices and profit |
| **Cashier** | The till and online orders | Discounts, refunds, stock |

The owner switches these on or off under **Dashboard → Team**; changes apply at
once. When a cashier without refunds or discounts needs one, the till asks for
a manager's or the owner's PIN on the spot and logs who approved it. The owner
can look at the dashboard as a manager sees it (**Manager view**).

The **owner code** is the `OWNER_PIN` secret. It always signs in as the owner
and can't be removed or changed from inside the app; the owner can add
themselves under Team with a PIN of their own if they want one they can change.

## Stack

- React Router 7 (server-rendered) on Cloudflare Workers
- Cloudflare D1 (SQLite) for everything: catalogue, stock, orders and sales, staff, sessions, uploaded photos
- Tailwind CSS 4 and shadcn/ui; Archivo (variable width) for type
- A Workers rate limiter for search and basket checks

## Run it locally

Requires Node 22 or later. You don't need a Cloudflare account: the Worker and
its database both run on your machine.

```sh
npm install
cp .dev.vars.example .dev.vars    # then set SESSION_SECRET and a 4-digit OWNER_PIN
npm run db:migrate:local          # creates the tables and loads the sample catalogue
npm run dev
```

Open http://localhost:5173, press **Staff** and enter the `OWNER_PIN` from `.dev.vars`.

| Command | What it does |
| --- | --- |
| `npm run typecheck` | Generates route and Worker types, then runs TypeScript |
| `npm run db:reset:local` | Wipes the local database and reloads the sample catalogue |
| `npm run db:seed:generate` | Rewrites `migrations/0002_seed.sql` from `scripts/seed.mjs` |
| `npm run db:demo:generate` | Writes about a month of demo sales to `seed/demo-sales.sql` (see "Demo data") |
| `npm run db:demo:local` / `db:demo:remote` | Loads them into the local or production database |
| `npm run deploy` | Builds and deploys to laxmihari.tuee.ly |
| `npm run db:migrate:remote` | Applies new migrations to the production database |

Stop `npm run dev` before `db:reset:local`; the dev server keeps the old database open.

## How it works

### Prices, VAT and money

Prices include VAT (16%, set under Shop settings). Amounts are stored in cents
as whole numbers. Every receipt shows the VAT inside the total.

### The website

- **Search** understands how tradespeople type specs: `2.5mm2`, `2,5 mm`, `20a mcb`
  all find the same things. The same rules run in SQL for the website and in the
  browser for the till (`app/lib/search.ts`).
- **Stock** shows as "In stock", "Only 3 left" or "Out of stock". Products whose
  stock isn't counted always show as available.
- **Checkout** asks when the customer will collect: as soon as possible (about 30
  minutes) or a time in the next few days, inside opening hours and holidays.
  Orders can't take more than the counted stock; the stock is held as soon as
  the order is placed.
- **Your orders** lists the orders placed on that device. Each order's page
  updates by itself, and a strip across the top of the site follows an open
  order and turns green when it's ready.
- Customers whose name starts with "Test" make test orders: they never count in
  the figures, and Shop settings deletes them in one go.

### Online orders (Dashboard → Online orders)

New → Picking → Ready for collection, with a printable pick list that shows each
item's shelf. The dashboard checks for new orders every 20 seconds, plays a
chime (can be switched off) and shows the count in the tab title. Ordering can
be paused from the same page on a busy day. Cancelling an order puts its stock
back. Customers pay at the till when they collect, which closes the order.

### The till (`/pos`)

- **Sale:** tap products, search, or scan a barcode (a USB or Bluetooth scanner
  types the code and presses Enter; an exact barcode or code match goes straight
  into the sale). The sale in progress is kept on the device, so a refresh or a
  locked till doesn't lose it.
- **Payment:** cash (with change and quick note buttons), M-Pesa (code),
  card, other, or split across several. A double tap or a dropped connection
  can't record a sale twice.
- **Collect:** online orders waiting at the counter; take payment and hand over.
- **Receipts:** find any sale by receipt number, name, phone or order code;
  print it again, send it by WhatsApp, or refund some or all of it (with or
  without putting the items back in stock).
- Receipts print on 80 mm thermal rolls from the browser's print dialog. Each
  receipt also has a link (`/r/…`) for the customer's phone.
- The till locks itself after 30 minutes without a tap.

### Stock (Dashboard → Stock)

Sales, online orders, cancellations and refunds change stock by themselves.
Staff use the Stock page to **receive a delivery**, **count a shelf** or **write
off** damaged goods: scan or search products into a list, enter the numbers,
save them together. Every change is in the history with who made it. The till
lets a sale go below zero (the goods are on the counter, so the count was
wrong) and says so.

### Reports and cash-up (Dashboard → Reports)

Takings per day, the end-of-day **cash-up** (cash taken minus cash refunds, per
person, to compare with the drawer), payment methods, best sellers, aisles,
people and, with cost prices, gross profit. Any dates; prints on A4. Sales
lists download as CSV from Sales and receipts.

### Security

- PINs are stored salted and hashed. 8 wrong PINs from one connection in 15
  minutes locks that connection out for a while; 40 in a day pauses PIN sign-in
  on devices that haven't signed in before.
- Sessions last 30 days, or 12 hours without use. A changed PIN or a paused
  person is signed out everywhere at once.
- Every page and action checks permissions on the server; the pages only hide
  what someone can't use.

## Demo data

```sh
npm run db:demo:generate && npm run db:demo:remote
```

About 600 till sales and online orders over the last 30 days, a few refunds,
and four open online orders for the board. All are marked as tests, so
**Shop settings → Test sales → Delete test sales** removes them. Generate the
file right before loading it, as the dates count back from today. Load it into
production only for a demo, and delete it afterwards.

## What to check with Laxmi Hari

Everything in the sample catalogue is a placeholder until the shop confirms it.
The site shows a "Preview" strip and asks search engines not to index it until
**Shop settings → Website → Sample details** is switched off.

- Phone, WhatsApp, email, street address and the map search
- Opening hours and holidays
- KRA PIN and registered name for the receipts
- M-Pesa till or paybill number (shown at the till when a customer pays by M-Pesa)
- The products, prices, cost prices, stock counts and shelf locations
  (`scripts/seed.mjs`, or edit them in the dashboard)
- Their logo and photos of the shop (the aisle photos are from Unsplash; see `/credits`)

## Next steps

- **Camera scanning:** scan QR codes and barcodes with a phone or tablet camera
  at the till and on the stock page (scanners that type already work), and
  print shelf labels with QR codes.
- **M-Pesa (Daraja):** send an STK push to the customer's phone from the till
  and mark the sale paid when it arrives, and let customers pay online.
- **KRA eTIMS:** KRA requires businesses to issue their invoices through eTIMS.
  The receipts here aren't eTIMS invoices yet; connect the till to eTIMS
  (KRA's OSCU or VSCU integration) so each sale is registered and the receipt
  carries KRA's QR code.
- SMS or WhatsApp messages when an order is ready
- A till that keeps working through internet outages (offline sales that sync)
- Delivery, and trade accounts with credit terms

## Capacity and running cost

One D1 database and one Worker. Each open till checks for new orders every 30
seconds and each open dashboard every 20 seconds, which is well within
Cloudflare's limits. The Workers Paid plan ($5 a month) is recommended for a
shop that relies on the till: the free plan caps CPU time per request and
requests per day.

## Contributing

Contributions are welcome, from bug fixes to the next steps above. Start with a
[good first issue](https://github.com/tueely/laxmihari/labels/good%20first%20issue)
and read [CONTRIBUTING.md](CONTRIBUTING.md) for setup and conventions. Report
security problems privately; see [SECURITY.md](SECURITY.md).

## Licence

[MIT](LICENSE). The sample aisle photos are from Unsplash under the Unsplash
licence (see `/credits`).
