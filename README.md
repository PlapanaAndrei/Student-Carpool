# StudentCarpool

University carpooling web application for accredited Romanian universities (e.g., University of Bucharest — `@s.unibuc.ro`), built with SvelteKit 2, Svelte 5, PostgreSQL, Drizzle ORM, and Socket.IO.

## Features

- **Institutional Authentication & Security**
  - University email registration and verification (`@s.unibuc.ro`, `@stud.upb.ro`, and other Romanian institutional domains)
  - Password login (`scrypt`), password reset, email magic links, and WebAuthn Passkeys (`@simplewebauthn`)
  - Multi-device session management with instant revocation across HTTP and active Socket.IO connections
- **Rides & Bookings**
  - Publish, edit, and delete rides as a driver with seat capacity and departure validation
  - Search (diacritic-insensitive), filter by university or available seats, and sort by departure, price, or seats
  - Atomic seat reservation (`SELECT ... FOR UPDATE`), driver accept/reject workflow, and passenger cancellation
- **Real-Time Ride Chat (`/chat`)**
  - Dedicated per-ride chat rooms powered by Socket.IO with live typing indicators, online presence, read receipts, and unread counters
  - Responsive inbox + thread view for desktop and mobile
- **Multi-Channel Notifications (`/notifications`)**
  - Real-time dropdown, full notification center with filters and pagination, and interactive live toasts with inline Accept/Decline actions
  - Automated departure reminders, chat notification batching, configurable quiet hours, optional SMTP email alerts, and Web Push (`static/sw.js`)
- **Analytics Dashboard (`/analytics`)**
  - KPI overview (rides, bookings, acceptance rate, shared cost, estimated CO₂ savings), daily activity & peak-hour SVG charts, university and route breakdowns
  - Platform vs. personal scope, date-range filters, RFC-4180 CSV exports, and print/PDF layout
- **Localization & Theme (`/settings`)**
  - Bilingual English & Romanian UI via Paraglide v2 (`messages/en.json`, `messages/ro.json`)
  - Light, OLED Dark, and System theme modes with `color-scheme` synchronization

## Tech Stack

- **Framework:** SvelteKit 2 (`@sveltejs/adapter-node`), Svelte 5, TypeScript, Tailwind CSS v4
- **Database:** PostgreSQL 16 (`compose.yaml`), Drizzle ORM (`drizzle-orm`, `postgres`)
- **Real-Time:** Socket.IO (`socket.io`, `socket.io-client`)
- **Auth & Delivery:** `@simplewebauthn/server` & `@simplewebauthn/browser`, `nodemailer`, `web-push`
- **i18n & UI:** `@inlang/paraglide-js`, `@lucide/svelte`
- **Testing:** Vitest (`vitest`), `svelte-check`

## Prerequisites

- **Node.js** 20+ and **npm**
- **Docker** (with Compose) or a local **PostgreSQL 16** instance

## Local Setup

1. **Install dependencies**

   ```bash
   npm install
   ```

2. **Configure environment variables**

   ```bash
   cp .env.example .env
   ```

   Adjust `DATABASE_URL` or `ORIGIN` in `.env` if needed. SMTP and VAPID keys are optional in development (when `SMTP_HOST` is empty, verification/reset/magic links are printed to the server console).

3. **Start PostgreSQL**

   ```bash
   npm run db:start
   ```

   This starts PostgreSQL 16 via `compose.yaml` on `localhost:5432` with database `student_carpool`.

4. **Push the database schema**

   ```bash
   npm run db:push
   ```

5. **Run the development server**

   ```bash
   npm run dev
   ```

   The app (including Socket.IO on `/socket.io`) runs at `http://localhost:5173`.

## Environment Variables

See [`.env.example`](./.env.example) for defaults:

| Variable | Required | Description |
| --- | --- | --- |
| `DATABASE_URL` | Yes | PostgreSQL connection string (e.g. `postgresql://postgres:postgres@localhost:5432/student_carpool`) |
| `ORIGIN` | Yes (prod) | Canonical app origin used for email links, Socket.IO CORS, and WebAuthn `rpID` (default `http://localhost:5173`) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `SMTP_FROM` | Optional | SMTP credentials for transactional & alert emails; omitted in dev to log links to console |
| `VAPID_PUBLIC_KEY`, `VAPID_PRIVATE_KEY`, `VAPID_SUBJECT` | Optional | Web Push keys (generate with `npx web-push generate-vapid-keys`) |

## Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start Vite dev server with SvelteKit, Paraglide, and Socket.IO |
| `npm run build` | Build production bundle (`@sveltejs/adapter-node`) |
| `npm run preview` | Preview production build locally |
| `npm run test` | Run Vitest unit & integration test suite |
| `npm run test:watch` | Run Vitest in watch mode |
| `npm run check` | Run `svelte-kit sync` and `svelte-check` type & a11y diagnostics |
| `npm run db:start` | Start PostgreSQL 16 container via `docker compose up -d` |
| `npm run db:push` | Push Drizzle schema (`src/lib/server/db/schema.carpool.ts`) to PostgreSQL |
| `npm run db:generate` | Generate Drizzle SQL migration files |
| `npm run db:migrate` | Apply Drizzle migrations |
| `npm run db:studio` | Open Drizzle Studio database inspector |

## Project Structure

```text
├── compose.yaml                # PostgreSQL 16 local Docker service
├── drizzle.config.ts           # Drizzle Kit configuration
├── messages/                   # Paraglide i18n catalogs (en.json, ro.json)
├── static/sw.js                # Service Worker for Web Push notifications
├── tdd/                        # Core TDD booking domain tests
├── docs/                       # Requirements, Product Backlog, Sprint Backlog, AI Log
└── src/
    ├── hooks.server.ts         # Session auth, Paraglide middleware, reminder scheduler
    ├── lib/
    │   ├── client/             # Socket.IO client & theme manager
    │   ├── components/         # Modal, Switch, RideChat, NotificationBell, ToastStack
    │   ├── domain/             # Pure business logic & unit tests
    │   ├── i18n/               # Error & notification localization helpers
    │   └── server/             # DB schema, auth, passkeys, chat, notifications, analytics, realtime
    └── routes/                 # SvelteKit pages & REST API endpoints (/api/*)
```

## Documentation

- [Requirements Specification](./docs/01_requirements.md)
- [Product Backlog](./docs/02_product_backlog.md)
- [AI Usage Traceability Log](./docs/03_AI_LOG.md)
- [Sprint Backlog](./docs/04_sprint_backlog.md)
