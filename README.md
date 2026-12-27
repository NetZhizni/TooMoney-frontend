<div align="center">

<img src="public/favicon.svg" width="84" alt="TooMoney logo">

# TooMoney

**A family finance tracker that keeps working offline.**

Accounts, spending, budgets, receipts and recurring payments for the whole family.<br>
Everything is saved on your device first and syncs with your own server when there is a connection.

[**Try it in your browser →**](https://toomoney.web.app) &nbsp;·&nbsp; [Self-host](#self-hosting) &nbsp;·&nbsp; [Develop](#development) &nbsp;·&nbsp; [What's new](CHANGELOG.md) &nbsp;·&nbsp; [Українською](README.uk.md)

[![Version](https://img.shields.io/github/v/tag/NetZhizni/TooMoney-frontend?label=version&sort=semver)](CHANGELOG.md)
[![License: MIT](https://img.shields.io/badge/license-MIT-blue)](LICENSE)
![PWA](https://img.shields.io/badge/PWA-installable-5a0fc8)
![Languages](https://img.shields.io/badge/languages-21-2a78d6)
![Vue 3](https://img.shields.io/badge/Vue-3-42b883)

<img src="docs/media/en/hero.png" alt="TooMoney on a phone: spending by category, the transaction list, the monthly budget and the overview, in light and dark themes" width="100%">

</div>

## Why TooMoney

- **Works without a connection.** Every screen reads from a database on your device, so adding an expense on a plane, in a basement shop or with a weak signal is instant. Changes sync when the network comes back.
- **Made for a family.** Each person keeps their own accounts and cards. Anyone can look at another member's money (read-only) or at the whole family at once.
- **Any currency.** Accounts, categories and budgets each have their own currency. Amounts are converted at the day's rate when they're shown, and no conversion is ever stored.
- **Your data stays yours.** No ads, no analytics, no third-party account. Use it fully offline in one browser, or run your own server for the family.

## See it in action

<table>
<tr>
<td width="50%" valign="top">

### Add an expense in seconds

Tap a category, type the amount (the keypad does the arithmetic, so `120 + 65` is fine) and add a note. The donut and the totals update right away.

<img src="docs/media/en/add-expense.gif" alt="Adding a 185 UAH restaurant expense with the keypad and a note" width="300">

</td>
<td width="50%" valign="top">

### The family, one tap away

Look at your partner's accounts and spending, read-only, or at everyone together. Swiping the avatar up or down switches without opening the list.

<img src="docs/media/en/family.gif" alt="Switching the view to another family member and then to the whole family" width="300">

</td>
</tr>
<tr>
<td width="50%" valign="top">

### Five views of your money

Accounts, transactions, categories, budget and overview, for a day, a week, a month, a year or all time.

<img src="docs/media/en/tour.gif" alt="A tour of the transactions, budget, overview, accounts and categories pages" width="300">

</td>
<td width="50%" valign="top">

### Icons that find themselves

Thousands of icons and brand logos. Search works in all 21 languages of the app, so typing «кава» finds coffee icons and the Starbucks logo even in English.

<img src="docs/media/en/icons.gif" alt="Searching icons in Ukrainian and picking the Netflix logo for a new account" width="300">

</td>
</tr>
</table>

## Screenshots

| Transactions | Overview | Categories (dark) | Budget (dark) |
| :---: | :---: | :---: | :---: |
| <img src="docs/media/en/transactions.png" width="200" alt="Transaction list with a receipt and tags"> | <img src="docs/media/en/overview.png" width="200" alt="Overview with income, expenses and savings rate"> | <img src="docs/media/en/categories-dark.png" width="200" alt="Spending by category in the dark theme"> | <img src="docs/media/en/budget-dark.png" width="200" alt="Monthly budget in the dark theme"> |
| **Savings goals** | **Calculator keypad** | **Recurring payments** | **View as** |
| <img src="docs/media/en/accounts.png" width="200" alt="Savings accounts with goal progress"> | <img src="docs/media/en/form.png" width="200" alt="New transaction form with 120 + 65 typed on the keypad"> | <img src="docs/media/en/recurring.png" width="200" alt="Recurring payments awaiting confirmation and the month-end forecast"> | <img src="docs/media/en/family.png" width="200" alt="Choosing which family member to view"> |

<details>
<summary><b>On a desktop</b></summary>
<br>
<img src="docs/media/en/desktop.png" alt="TooMoney in a desktop browser with the side navigation">
</details>

## Features

**Accounts and transactions**
- Regular accounts, savings with a goal and a target date, and loans or money lent. Credit limits for cards that can go below zero.
- Expenses, income and transfers, including between accounts in different currencies and between family members.
- Currency exchanges settled in several amounts, such as dollars and hryvnias given for one sum in euros, kept together and compared with the day's rate.
- Categories with subcategories, tags across categories, notes, search across all time and filters.
- A calculator keypad, and a second amount when the category's currency differs from the account's.
- Deleted something by mistake? Undo brings it back.

**Receipts**
- Photograph a receipt and its lines are grouped into operations by category. The scan can also suggest new categories. *(Needs a server with a Gemini API key.)*
- A receipt in another currency keeps its own total and what your card was actually charged. Change given back into another account and parts paid with bonuses or a second card stay with the receipt.
- Operations entered by hand can be merged into a receipt later.

**Planning**
- Monthly budgets per category, each in its own currency, with a pace hint ("ahead of plan") and one-tap copy from the previous month.
- Recurring payments are booked automatically, or wait for you to confirm each one. A forecast shows the balance at the end of the month.

**Insight**
- A spending donut, daily and monthly charts, averages, the savings rate and a comparison with the previous period.
- Balance history for every account.

**Comfort**
- 21 languages, light and dark themes, your own number, date and currency formats.
- Material Design Icons and Simple Icons brand logos, with search in every language.
- Installable as an app on Android, iOS and desktop, with home-screen shortcuts for a new expense, income or receipt scan.

**Your data**
- Offline mode: no server and no sign-in, everything stays in this browser.
- Server mode: sync between devices and family members through your own backend, with Google sign-in.
- JSON backups (yours or the whole family's) and CSV export.

## Try it

1. Open **[toomoney.web.app](https://toomoney.web.app)**.
2. Pick a language and your main currency.
3. Choose **Work offline, without a server**, then **Start with a clean slate**.

Nothing leaves your browser in this mode: there's no account and no server. Only exchange rates are downloaded, from the free [currency-api](https://github.com/fawazahmed0/exchange-api). To look around with sample data, open Settings → Manage data → **Add demo data**. To keep the app on your phone, use **Install app** or **Add to Home Screen** in the browser menu.

## Self-hosting

A server adds sync between devices, the family and receipt scanning. It takes three parts:

| Part | What it is |
| --- | --- |
| **This app** | A static PWA served by nginx: `ghcr.io/netzhizni/toomoney-frontend`. It forwards `/api` to the backend. |
| **[Backend](https://github.com/NetZhizni/TooMoney-backend)** | Express and PostgreSQL: `ghcr.io/netzhizni/toomoney-backend`. Runs its database migrations on start. |
| **Firebase project** | Used only for Google sign-in. No data is stored there. |

A minimal `docker-compose.yml`:

```yaml
services:
  web:
    image: ghcr.io/netzhizni/toomoney-frontend:latest
    ports:
      - "8080:80"
    environment:
      API_UPSTREAM: backend:3100 # where nginx forwards /api (this is the default)
    depends_on: [backend]

  backend:
    image: ghcr.io/netzhizni/toomoney-backend:latest
    env_file: backend.env # PORT=3100, POSTGRES_*, the Firebase service account (GOOGLE_*),
                          # the Firebase web config (FIREBASE_WEB_*), optionally GEMINI_API_KEY
    depends_on: [db]

  db:
    image: postgres:17
    environment:
      POSTGRES_DB: toomoney
      POSTGRES_USER: toomoney
      POSTGRES_PASSWORD: change-me
    volumes:
      - db-data:/var/lib/postgresql/data

volumes:
  db-data:
```

The backend's [README](https://github.com/NetZhizni/TooMoney-backend#setup) explains where each variable comes from. Then:

1. Put the app behind HTTPS (any reverse proxy) and add its domain to **Authorized domains** in Firebase Authentication.
2. Open the app and enter its own address as the server.
3. Sign in with Google. **The first person to sign in becomes the family's owner.** The owner adds the other members by email in Settings → Family members.

The image has no build-time configuration, so the same image works for every deployment: each device picks its server inside the app. The app also runs on Firebase Hosting (see `.github/workflows/`), and it can be wrapped for Google Play: see [docs/android-twa.md](docs/android-twa.md).

## Development

Needs Node.js 26.14 or newer.

```bash
npm install
npm run dev          # http://localhost:8099, proxies /api to http://localhost:3100
npm run type-check   # the lint step: strict TypeScript, no ESLint
npm test             # Vitest, against a real Dexie database in fake-indexeddb
npm run build
```

Without the [backend](https://github.com/NetZhizni/TooMoney-backend) running, choose offline mode on the first screen: every feature except sync, the family and receipt scanning works without it.

### How it works

```mermaid
flowchart LR
  UI["Vue 3 pages<br>and components"] --> Stores["Pinia stores"]
  Stores <--> Dexie[("Dexie / IndexedDB<br>source of truth")]
  Dexie --> Outbox["Outbox"]
  Outbox -- "idempotent POSTs" --> API["Express API"]
  API -- "changes since …" --> Pull["Pull"]
  Pull --> Dexie
  API <--> PG[("PostgreSQL")]
  UI -. "Google sign-in" .-> Firebase["Firebase Auth"]
```

- The UI never waits on the network: every read and write goes to IndexedDB through [Dexie](https://dexie.org), and a write is queued in an outbox in the same transaction.
- Records have client-generated UUIDv7 ids, so a record created offline already has its final id. Upserts are idempotent, deletes are soft, and the last edit wins by the server's clock.
- Amounts are stored in their own currency. Conversions happen when they're displayed, from one cached snapshot of rates per day.

More in [docs/architecture.md](docs/architecture.md). UI work follows [DESIGN.md](DESIGN.md).

## Contributing

Bug reports, ideas and pull requests are welcome, in English or Ukrainian. Please read [CONTRIBUTING.md](CONTRIBUTING.md) first. Translations are a great first contribution: each language is one file in [src/i18n/locales](src/i18n/locales). To report a vulnerability, see [SECURITY.md](SECURITY.md).

The screenshots and animations in this README are generated: [scripts/readme-media](scripts/readme-media) recreates them after UI changes.

## Acknowledgements

[Material Design Icons](https://pictogrammers.com/library/mdi/), [Simple Icons](https://simpleicons.org) (brand logos are trademarks of their owners), [currency-api](https://github.com/fawazahmed0/exchange-api) for exchange rates, [Apache ECharts](https://echarts.apache.org), [Dexie.js](https://dexie.org), [Vue](https://vuejs.org) and [Vite](https://vite.dev).

## License

[MIT](LICENSE)
