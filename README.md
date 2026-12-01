# Booking Salon

A multi-tenant salon booking API. Each salon has an owner, staff members with their own working hours, and services clients can book.

Built as a learning project to practice a production-style **Express + Prisma backend** with **role-based access control**.

## Status

> 🚧 **Development build**
> The backend, responsive frontend, MCP tools, Gemini assistant, and local n8n workflow are available for development and testing. Production hosting is the remaining roadmap phase.

## Tech Stack

* **Backend:** Node.js, Express 5, TypeScript
* **Database:** PostgreSQL via Prisma ORM 7 (driver adapters)
* **Auth:** JWT (httpOnly cookies) + bcrypt password hashing
* **Frontend:** React, TypeScript, Vite
* **AI/workflows:** Google Gemini function calling, MCP over stdio, n8n with Docker Compose

## Data Model

* **Salon** — owned by one `User` (role `OWNER`), has staff and services
* **User** — `CLIENT`, `STAFF`, or `OWNER`, optionally linked to a salon
* **Service** — belongs to a salon, has a price and duration
* **WorkingHours** — per staff member, per day of week
* **Reservation** — links a client, a staff member, and a service, with a status (`PENDING`, `CONFIRMED`, `CANCELLED`, `COMPLETED`)

Full schema: [`backend/prisma/schema.prisma`](backend/prisma/schema.prisma)

## API Overview

|  Method  | Route                     |     Access    |
| :------: | ------------------------- | :-----------: |
|  `POST`  | `/auth/register`          |     Public    |
|  `POST`  | `/auth/login`             |     Public    |
|   `POST`  | `/auth/logout`            | Authenticated |
|   `GET`  | `/auth/me`                | Authenticated |
|   `GET`  | `/staff`                  |     Owner     |
|  `POST`  | `/staff`                  |     Owner     |
|   `GET`  | `/staff/:id`              |     Owner     |
| `PATCH`  | `/staff/:id`              |     Owner     |
| `DELETE` | `/staff/:id`              |     Owner     |
| `GET`  | `/owner/salon`            |     Owner     |
| `PATCH`| `/owner/salon`            |     Owner     |
| `GET`  | `/salons`                 |     Public    |
| `GET`  | `/salons/:id`             |     Public    |
|   `GET`  | `/services/:salonId`      |     Public    |
|  `POST`  | `/owner/services/`        |     Owner     |
|   `PUT`  | `/owner/services/:id`     |     Owner     |
| `DELETE` | `/owner/services/:id`     |     Owner     |
|   `GET`  | `/working-hours/:staffId` |     Public    |
|   `GET`  | `/staff/working-hours`    |     Staff     |
|   `PUT`  | `/staff/working-hours`    |     Staff     |
|   `PUT`  | `/staff/working-hours/week` |   Staff     |
|   `GET`  | `/reservations`             |     Client    |
|   `GET`  | `/owner/reservations`       |     Owner     |
|   `GET`  | `/staff/reservations`       |     Staff     |
|  `POST`  | `/reservations`             |     Client    |
| `PATCH` | `/reservations/:id/cancel`  | Client/Owner/Staff |
| `PATCH` | `/reservations/:id/confirm` | Owner/Staff |
| `PATCH` | `/reservations/:id/complete`| Owner/Staff |
| `POST` | `/assistant/chat` | Client |
| `GET` | `/health/live` | Public |
| `GET` | `/health/ready` | Public |
|   `GET`  | `/`                       |     Public    |

## Authentication

All authenticated routes use a JWT stored in the HTTP-only `token` cookie. Register or log in first, then send the cookie automatically by an HTTP client with credential/cookie support.

### `POST /auth/register`

Register a client:

```json
{
  "name": "Example Client",
  "email": "client@example.com",
  "password": "strong-password",
  "role": "CLIENT"
}
```

Register an owner:

```json
{
  "name": "Example Owner",
  "email": "owner@example.com",
  "password": "strong-password",
  "role": "OWNER",
  "salonName": "Example Salon",
  "salonAddress": "123 Example Street"
}
```

The response is `201` with `{ "user": { "id", "name", "email", "role" } }` and sets `token`. A duplicate email returns `409`.

### `POST /auth/login`

```json
{
  "email": "owner@example.com",
  "password": "strong-password"
}
```

Returns `200` with `{ "message", "user" }` and sets `token`. Invalid credentials return `401`; a deactivated account returns `403`.

### `POST /auth/logout`

Clears the authenticated browser's `token` cookie.

### `GET /auth/me`

Requires authentication. Returns the current user ID, name, email, and role.

## Salon discovery

### `GET /salons`

Public. Returns all salons and each salon's services:

```json
{
  "salons": [
    {
      "id": "uuid",
      "name": "Example Salon",
      "address": "123 Example Street",
      "services": [
        {
          "id": "uuid",
          "name": "Haircut",
          "description": "Standard cut",
          "price": "25",
          "duration": 30
        }
      ]
    }
  ]
}
```

### `GET /salons/:id`

Public. Returns one salon in the same shape under `{ "salon": ... }`, including active staff IDs/names needed to check availability. Invalid UUIDs return `400`; unknown salons return `404`.

### `GET /owner/salon`

Owner only. Returns the owner's salon plus its staff and services.

### `PATCH /owner/salon`

Owner only. Provide at least one field:

```json
{
  "name": "Updated Salon",
  "address": "Updated Address"
}
```

Fields are optional but at least one must be present. Unknown or out-of-scope salons return `404`.

## Staff management

### `GET /staff`

Owner only. Lists staff assigned to the owner's salon.

### `POST /staff`

Owner only.

```json
{
  "name": "Example Stylist",
  "email": "stylist@example.com",
  "password": "strong-password"
}
```

Returns `201`. Duplicate emails return `409`.

### `GET /staff/:id`

Owner only. Returns the matching staff member and their working hours. Other-salon staff are not visible.

### `PATCH /staff/:id`

Owner only. Provide at least one field:

```json
{
  "name": "Updated Name",
  "email": "updated@example.com",
  "isActive": false
}
```

An inactive staff account cannot log in or authenticate and cannot receive new bookings.

### `DELETE /staff/:id`

Owner only. Soft-deactivates the staff member. The account and reservation history remain available for reporting. Deactivation is also reversible through `PATCH /staff/:id` with `"isActive": true`.

## Services

### `GET /services/:salonId`

Public. Returns services associated with the given salon UUID.

### `POST /owner/services/`

Owner only.

```json
{
  "name": "Haircut",
  "description": "Standard haircut",
  "duration": 30,
  "price": 25
}
```

`duration` must be a positive integer in minutes. `price` must be a finite non-negative number.

### `PUT /owner/services/:id`

Owner only. Same partial/complete update fields. At least one service field must be present. Updating another owner's service returns `404`.

### `DELETE /owner/services/:id`

Owner only. Deletes a service from the owner's salon. Another owner's service returns `404`.

## Working hours

### `GET /working-hours/:staffId`

Public. Returns an active staff member's schedule ordered by `dayOfWeek`. An inactive or unknown staff member returns `404`.

### `GET /staff/working-hours`

Staff only. Returns the authenticated staff member's complete weekly schedule.

### `PUT /staff/working-hours`

Staff only. Updates or creates one day:

```json
{
  "dayOfWeek": 1,
  "startTime": "09:00",
  "endTime": "17:00"
}
```

### `PUT /staff/working-hours/week`

Staff only. Atomically replaces the complete schedule:

```json
{
  "workingHours": [
    { "dayOfWeek": 1, "startTime": "09:00", "endTime": "17:00" },
    { "dayOfWeek": 3, "startTime": "10:00", "endTime": "18:00" }
  ]
}
```

Send `{ "workingHours": [] }` to clear the schedule. Duplicate days and invalid ranges return `400`.

`dayOfWeek` is `0` for Sunday through `6` for Saturday. Times use strict `HH:mm` 24-hour UTC values.

## Availability and reservations

### `GET /availability`

Public. Example:

```text
/availability?staffId=uuid&serviceId=uuid&date=2026-12-01
```

Returns `{ "date": "2026-12-01", "slots": ["09:00", "09:15"] }`. A past date or no working hours returns an empty `slots` array.

### `POST /reservations`

Client only.

```json
{
  "staffId": "staff-uuid",
  "serviceId": "service-uuid",
  "date": "2026-12-01",
  "startTime": "09:15"
}
```

The staff, service, salon, UTC date/time, working-hours bounds, grid alignment, past-time rule, and overlapping reservations are checked before creation. Concurrent attempts are guarded with a PostgreSQL advisory lock for the staff member.

An optional `Idempotency-Key` header makes a client's booking retry safe. Keys must contain 8-128 letters, digits, dots, underscores, colons, or hyphens. Replaying a key with the same booking returns the original reservation; reusing it for different booking details returns `409`.

### `GET /reservations`

Client only. Lists the authenticated client's reservations.

### `GET /owner/reservations`

Owner only. Lists reservations for services in the owner's salon.

### `GET /staff/reservations`

Staff only. Lists reservations assigned to the authenticated staff member.

The three reservation list routes accept:

```text
?status=CONFIRMED&sort=desc
```

`status` is `PENDING`, `CONFIRMED`, `CANCELLED`, or `COMPLETED`. `sort` is `asc` or `desc` and defaults to `asc`.

### `PATCH /reservations/:id/cancel`

Client, owner, or assigned staff may cancel:

- A client can cancel their own future `PENDING` or `CONFIRMED` reservation.
- An owner can cancel a pending/confirmed reservation in their salon.
- An assigned staff member can cancel a pending/confirmed reservation assigned to them.
- `COMPLETED` and `CANCELLED` reservations are terminal and cannot be changed to `CANCELLED`.

### `PATCH /reservations/:id/confirm`

Owner or assigned staff only. Changes `PENDING` to `CONFIRMED`.

### `PATCH /reservations/:id/complete`

Owner or assigned staff only. Changes `CONFIRMED` to `COMPLETED`.

Reservation transitions are limited to:

```text
PENDING -> CONFIRMED or CANCELLED
CONFIRMED -> COMPLETED or CANCELLED
COMPLETED -> no transitions
CANCELLED -> no transitions
```

## HTTP and error behavior

Dates and reservation times use UTC semantics:

- `date` is a `YYYY-MM-DD` UTC calendar date.
- `startTime` is a strict 24-hour `HH:mm` UTC time.
- Booking slots use 15-minute increments.
- A service is not eligible for a slot unless the full service duration fits inside staff working hours.
- Cancelled and completed reservations do not block availability.
- Past and overlapping intervals are excluded from availability.

The API returns validation failures as:

```json
{
  "error": "Validation failed",
  "details": ["field must be valid"]
}
```

Common status codes:

| Status | Meaning |
| --- | --- |
| `400` | Invalid payload, date, time, schedule, or slot |
| `401` | Missing or invalid authentication |
| `403` | Authenticated, but the role or account state is not permitted |
| `404` | Resource is unknown or outside the caller's scope |
| `409` | Duplicate email, slot conflict, or invalid status transition |
| `500` | Unexpected server error |

Invalid JSON and oversized JSON bodies are handled as `400`. Unexpected server failures are logged and returned as `{ "error": "Internal server error" }`.

### Health and shutdown

`GET /health/live` returns `200` while the API process is serving requests. `GET /health/ready` returns `200` only when PostgreSQL responds to a query, otherwise `503`; use readiness for deployment health checks. Responses include an `X-Request-ID` for correlating failures. API operational events are emitted as structured JSON without raw exception messages or request credentials. The production server handles `SIGINT` and `SIGTERM` by stopping new HTTP requests and disconnecting Prisma, with a bounded shutdown timeout.
Express sends standard security headers through Helmet.

## Getting Started

### 1. Install dependencies

```bash
cd backend
npm install
```

### 2. Create the environment file

Create a `.env` file inside `backend/`:

```env
NODE_ENV=development
PORT=5000

JWT_SECRET=replace-with-a-random-secret-at-least-32-characters

DATABASE_URL=postgresql://user:password@localhost:5432/booking_salon

CLIENT_URL=http://localhost:5173
```

### 3. Run migrations

```bash
npx prisma migrate dev     # Local development
npx prisma migrate deploy  # Existing/deployed database
```

### Database backup and restore

Install PostgreSQL client tools matching the database major version or newer. Run backups from a trusted administrative shell with `DATABASE_URL` supplied through a secret-aware environment; do not paste it into commands, commit it, or run these commands on a shared machine.

```powershell
$backupFile = Join-Path $env:TEMP ("booking-salon-" + (Get-Date -Format "yyyyMMdd-HHmmss") + ".dump")
pg_dump --format=custom --no-owner --no-acl --file $backupFile $env:DATABASE_URL
pg_restore --list $backupFile
```

Encrypt the backup and store it outside the application host in access-controlled storage. Do not commit backup files. Schedule and monitor backups according to the required recovery point objective, and periodically test restores.

To restore, create a **new, empty** PostgreSQL database and provide its connection URI as `RESTORE_DATABASE_URL` in the trusted shell. Never restore over the active production database. From `backend/`, restore the dump and apply any migrations added after the backup:

```powershell
pg_restore --exit-on-error --no-owner --no-acl --dbname $env:RESTORE_DATABASE_URL $backupFile
$env:DATABASE_URL = $env:RESTORE_DATABASE_URL
npm run migrate:deploy
```

Validate the restored application against the new database, including `GET /health/ready` and representative booking workflows, before changing the deployed API's database configuration. Keep the previous database intact until validation and cutover are complete.

### 4. Start the development server

```bash
npm run dev
```

The API runs on:

`http://localhost:5000`

### Build and test

Run these commands from `backend/`:

```bash
npm test          # Run the automated tests
npm run typecheck # Check TypeScript without generating output
npm run build     # Compile the backend into backend/dist/
npm run migrate:deploy # Apply committed migrations to the configured database
npm start         # Start the compiled production server
```

The test suite uses Node's built-in test runner with `tsx` to execute TypeScript tests. The configuration tests do not connect to a database. The full `npm test` command preloads `.env.test` before application modules and disables external Gemini calls; it refuses database URLs whose database name does not end in `_test`. To run only the configuration tests without `.env.test`, use `node --import tsx --test tests/env.test.ts` from `backend/`.

Before running `npm test`, copy `backend/.env.test.example` to `backend/.env.test`, replace the local test password, and keep `.env.test` untracked. Docker Compose is required only for the `test:db:setup` helper; an already-running isolated PostgreSQL test database can be used by configuring `.env.test`.

```bash
cd backend
npm run test:db:setup # start isolated PostgreSQL and apply migrations
npm test
npm run test:db:down  # stop PostgreSQL and remove test data
```

Integration tests should use `TEST_DATABASE_URL` and import `cleanTestDatabase` from `test-support/test-database.ts` before and after each test. The cleanup helper refuses database names that do not end in `_test`, preventing accidental cleanup of the development database.

Authentication integration tests start the Express app on an ephemeral local port, verify client and owner registration, duplicate-email and login failures, `/auth/me`, cookies, and role-protected access, then remove their records.

Management integration tests cover owner-only staff and service routes, cross-salon denial, staff and service updates/deletion, deactivation, public staff schedules, and atomic weekly working-hours replacement.

Reservation integration tests cover UTC availability, past and outside-hours bookings, 15-minute slot alignment, overlaps, concurrent duplicate attempts, cancellation, and terminal status transitions.

### Frontend

The client application uses React, TypeScript, and Vite. In `frontend/`, create `.env.local` with the API URL if it differs from the development default:

```env
VITE_API_URL=http://localhost:5000
```

Then run:

```bash
npm install
npm run dev
npm run build
npm run lint
```

Vite runs at `http://localhost:5173` by default. The API's development CORS setting allows the local client origin. In production, `CLIENT_URL` must be the exact HTTPS frontend origin without a path; set `VITE_API_URL` to the HTTPS API URL.

Authentication uses an `HttpOnly`, `SameSite=Lax` cookie. The production frontend and API must therefore be HTTPS and same-site (for example, `app.example.com` and `api.example.com`) for browser requests to carry the session cookie. Different provider domains can silently break login/session requests even when CORS is configured. Do not switch to `SameSite=None` just to work around this; that requires explicit CSRF protection and may still be affected by third-party-cookie restrictions. Verify login, authenticated API requests, and logout in a real browser on the chosen deployment origins before release.

## Gemini booking assistant

The authenticated client page, **Ask Serein**, uses `POST /assistant/chat`. Configure `GEMINI_API_KEY` in the untracked `backend/.env`; `GEMINI_MODEL` is optional and defaults to `gemini-3.5-flash-lite`. Without a key, the API reports `503` and the rest of the app continues to work.

Each authenticated client is limited to 10 assistant requests per minute. The PostgreSQL-backed counter is atomic and shared across API instances; excess requests receive `429` with a `Retry-After` header.

Gemini can discover public salons and check real availability. The assistant's model-call sequence has a 30-second deadline and returns `504` if it times out. It can prepare a proposal for a verified slot, but it cannot create or cancel reservations. The client must review the proposal and use the separate confirmation action, which submits through the normal client-authenticated booking API with an idempotency key. Do not send personal, confidential, or sensitive information to the model. Review Google AI Studio's current free-tier and data-use terms before using it with real customer data.

## MCP server

The backend exposes a stdio MCP server. Run it from `backend/` after installing backend dependencies and creating `backend/.env`:

```bash
npm run mcp
```

Configure an MCP client to launch that command with `backend/` as its working directory. `backend/.env` supplies `MCP_API_URL` (default `http://localhost:5000`) and `MCP_SESSION_COOKIE`. Set the latter to a valid, current client cookie in your local environment only; it authorizes booking/cancellation as that client. Never put a real cookie in a committed config or share it. The API remains responsible for authorization, availability checks, idempotency, and the PostgreSQL booking lock.

Available tools:

| Tool | Purpose |
| --- | --- |
| `list_salons` | Discover public salons, services, and active stylists |
| `check_availability` | Read live available UTC slots |
| `get_staff_schedule` | Read public staff working hours |
| `book_appointment` | Create a client reservation after explicit confirmation |
| `cancel_appointment` | Cancel an eligible reservation belonging to the configured client |

Booking requires `confirmed: true` and a stable idempotency key. Cancellation requires explicit confirmation. Both mutations use the configured client cookie and forward failures from the API.
MCP-to-API requests have a 10-second timeout; timeouts and API errors are returned as tool errors rather than successful results.

## Local n8n workflow

The local Compose setup binds the editor to `127.0.0.1`, persists n8n state in a Docker volume, and stores secrets only in an ignored `automation/.env`:

```powershell
Copy-Item automation\.env.example automation\.env
# Replace N8N_ENCRYPTION_KEY with a private random value; keep it stable for this n8n volume.
docker compose --env-file automation\.env -f automation\docker-compose.yml up -d
```

Open `http://localhost:5678`, create the local n8n owner account, then import `automation/workflows/salon-booking-confirmation.json`. The imported workflow is inactive by default. Configure:

1. The **Booking request** webhook's Header Auth credential with a private caller secret.
2. The **Create reservation** HTTP Header Auth credential with header name `Cookie` and value `token=<current-client-token>`. This fixed identity is the client whose bookings the workflow can create; use a dedicated test client. Do not place the token in workflow fields or export it.
3. If the API is not on port 5000, edit the API URLs in the two HTTP Request nodes. From n8n's container, `host.docker.internal` reaches the host on Docker Desktop.
4. Activate the workflow after testing; use its production webhook URL only on this local setup.

Send a `POST` with the webhook auth header and JSON fields `staffId`, `serviceId`, `date` (`YYYY-MM-DD`), `startTime` (`HH:mm` UTC), `confirmed`, and `idempotencyKey`. The workflow validates inputs and checks live availability. `confirmed: false` returns the exact slot for review without making a reservation. Only a separate, explicit resubmission with `confirmed: true` proceeds to the API. A stable key makes a retry safe; the booking API rechecks the slot atomically, so a race returns an API error rather than a false success.

This workflow is intended for local demos. Do not expose the n8n editor or webhook publicly without production-grade authentication, authorization, TLS, per-user identity, rate limits, and audit logging.

## Project Structure

```text
backend/
├── prisma/
│   └── schema.prisma       # Data model & migrations
│
├── src/
│   ├── app.ts              # Configurable Express app
│   ├── index.ts            # Server entry point
│   ├── routes/             # API route modules
│   ├── middleware/         # Auth, role, and error middleware
│   │
│   └── lib/                # Validation, Prisma, and booking helpers
├── test-support/           # Isolated test database helpers
├── tests/                  # Unit and integration tests
├── docker-compose.test.yml # Optional isolated PostgreSQL container
└── package.json
```
