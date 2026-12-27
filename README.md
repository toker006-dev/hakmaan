# HAKMAAN · ແຮກໝານ

QR ordering and a point of sale for small food shops in Laos. A guest scans the QR at the counter, orders and pays on the phone, and waits for a pickup number. The shop runs the kitchen, the counter and the cash drawer from one POS page. One Admin looks after all shops.

**Live:** https://hakmaan.tokerrrzdev006.workers.dev

| Who | Where | Try it |
| --- | --- | --- |
| Guest | `/s/<shop>` | [Duck rice](https://hakmaan.tokerrrzdev006.workers.dev/s/lungkham) · [Coffee](https://hakmaan.tokerrrzdev006.workers.dev/s/phudoi) (can order while a POS of the shop is open) |
| Shop | `/pos` | Needs a sign-in |
| HAKMAAN | `/admin` | Needs a sign-in and an authenticator app |

The whole interface is in Lao.

| Menu | Cart | Pickup number | Ready |
| --- | --- | --- | --- |
| ![Menu](screenshots/menu.png) | ![Cart](screenshots/cart.png) | ![Order](screenshots/order.png) | ![Ready](screenshots/ready.png) |

![Selling at the counter](screenshots/pos-sell.png)
![Orders](screenshots/pos-orders.png)
![Sales of the month](screenshots/pos-sales.png)
![Admin](screenshots/admin.png)

## What it does

- **Guest:** menu with options and notes, cart, simulated payment, live order status, history on the phone without an account.
- **POS:** counter sales with cash and change or QR, phone orders with sound, pickup status, part refunds, swapping a dish after payment, menu and shop settings, staff with PINs, opening float and cash count, sales by day, week and month.
- **Admin:** adds shops, sends the owner a one-time link to set a password, prints the QR, resets PINs, cancels lost devices, suspends and deletes shops. Admin cannot see orders or sales.

## What is simulated

- **Payment.** "Demo Bank" and the QR at the counter take no money, and say so on the screen.
- **Printing.** Slips are shown on the screen. A button on the POS simulates a printer without paper.
- **Sample shops.** `lungkham` and `phudoi` have made-up sales history.
- **E-mail addresses** end in `.test` and receive nothing.

## How it is built

Next.js and TypeScript on Cloudflare Workers, Postgres, Auth, Realtime and Storage from Supabase, Tailwind CSS. Everything runs on free plans.

- **Postgres decides.** Prices, totals, pickup numbers, shop state, PINs and permissions are worked out in database functions. The browser sends what was chosen, never what it costs.
- **No table is reachable from outside.** Tables live in a private schema. Browsers may only call the functions in `public`, and each one works out the shop from the device, session or order key it was given.
- **Repeating is safe.** Every order, sale, refund and swap carries a key made once on the device, so a double press or a lost answer never counts twice. Pickup numbers come from a locked row, so they neither repeat nor skip.
- **Live updates carry no data.** A ping says "something changed" and the receiver asks again through the normal checks.
- **Pages are plain files.** `next build` writes them to `out/` and Cloudflare sends them without running code, so the free plan's 10 ms of CPU time per request is never in the way. A small Worker (`worker/`) only points shop links to their page, and does the jobs that need the secret key: pictures and logins.

| Folder | What is in it |
| --- | --- |
| `supabase/migrations` | Tables, rules and all functions |
| `src/customer`, `src/pos`, `src/admin` | The three apps |
| `src/lib`, `src/ui`, `src/styles` | Shared code, parts and design tokens |
| `src/app` | Pages |
| `worker` | The small server part |
| `scripts` | Sample shops, admin sign-in, server key |
| `tests/db`, `tests/unit`, `tests/screens` | Database rules, colours, and the real app in a browser |

## Run it

Needs Node 24. The app talks to the hosted database; its address and public key are in `src/lib/config.ts`.

```bash
npm install
npm run preview   # the site as it is deployed, on http://localhost:8787
```

While editing, `npm run dev` reloads by itself on port 3000. Start `npm run dev:api` next to it for picture uploads and the Admin forms.

Checks that need no account:

```bash
npm run typecheck
npm run lint
npm test
npm run build
```

`npm test` runs the real migrations in a Postgres inside Node, so Docker is not needed.

With access to the Supabase project (`npx supabase login`):

```bash
npm run server:key      # the key for pictures and logins, for Cloudflare and .env.local
npm run samples:reset   # both sample shops back to the start; sign-ins go to .env.demo
npm run admin:login     # sets the Admin password; the authenticator is set up at the next sign-in
npm run test:screens    # browser tests with a temporary shop that is removed afterwards
```

The browser tests use Microsoft Edge. Set `BROWSER_CHANNEL=chrome` for Chrome, and `BASE_URL=https://…` to test a deployed site.

## Deploy it yourself

1. Make a Supabase project, put its URL and publishable key in `src/lib/config.ts`, then run `npx supabase db push --db-url <connection string>`.
2. In Supabase Auth, turn sign-ups off and authenticator apps (TOTP) on.
3. Connect the repository to a Cloudflare Worker named `hakmaan`. Build command `npm run cf:build`, deploy command `npm run cf:deploy`. Every push to `main` is deployed.
4. Put the site address in `src/lib/config.ts`. QR codes use it.
5. Run `npm run server:key`, `npm run samples:reset` and `npm run admin:login`.

## Limits

- The free database sleeps after a week without visitors and has to be woken up in the Supabase dashboard.
- There is no limit on how many simulated orders one phone can place, because no money moves. Real payments would need one.
- One currency (kip) and one language (Lao).
