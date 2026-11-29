# Booking Salon

A multi-tenant salon booking API. Each salon has an owner, staff members with their own working hours, and services clients can book.

Built as a learning project to practice a production-style **Express + Prisma backend** with **role-based access control**.

## Status

> 🚧 **Backend API in progress**
> Frontend not started yet.

## Tech Stack

* **Backend:** Node.js, Express 5, TypeScript
* **Database:** PostgreSQL via Prisma ORM 7 (driver adapters)
* **Auth:** JWT (httpOnly cookies) + bcrypt password hashing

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
```

The test suite uses Node's built-in test runner with `tsx` to execute TypeScript tests. The configuration tests do not require a running database.

For database integration tests, copy `backend/.env.test.example` to `backend/.env.test`, replace the local test password, and keep `.env.test` untracked. Docker Compose must be available.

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

Vite runs at `http://localhost:5173` by default. The API's development CORS setting allows the local client origin. In production, set the backend `CLIENT_URL` to the exact frontend origin and set `VITE_API_URL` to the HTTPS API URL.

## MCP and n8n integration plan

MCP and n8n integrations are planned for the AI automation phase. They should call the guarded API/domain services rather than connect directly to Prisma or insert reservations themselves.

Planned MCP tools:

| Tool | Purpose |
| --- | --- |
| `list_salons` | Discover public salons |
| `list_services` | Discover a salon's services |
| `check_availability` | Read available UTC slots |
| `get_staff_schedule` | Read public staff working hours |
| `book_appointment` | Create a client reservation through the same atomic booking rules |
| `cancel_appointment` | Cancel an authorized future reservation |

AI and workflow guardrails:

- Use the real availability response; never generate or promise a slot.
- Require the salon, service, staff member, UTC date, and exact `HH:mm` slot.
- Present a slot and ask for explicit confirmation before a mutating tool call.
- Bind booking and cancellation operations to an authenticated client identity.
- Propagate `400`, `404`, `409`, and auth errors instead of converting failures into success.
- Recheck availability inside the existing transaction.
- Keep the PostgreSQL advisory lock and UTC slot rules as the single source of truth.
- Store n8n credentials outside workflow JSON and use retries only for safe/idempotent reads or replayed mutations.
- Add audit logs and workflow identifiers for every AI-driven mutation.

n8n workflows should be modeled as:

```text
Webhook/request validation
  -> API authentication or secret validation
  -> MCP/API discovery call
  -> guardrail confirmation step
  -> checked booking API/MCP mutation
  -> verify the returned reservation
  -> success/error response
```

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
