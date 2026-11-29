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

Client, owner, and staff reservation lists accept an optional `status` (`PENDING`, `CONFIRMED`, `CANCELLED`, or `COMPLETED`) and `sort` (`asc` or `desc`, default `asc`) query parameter. Each list is scoped to the authenticated client, the owner's salon, or the staff member's assigned reservations, respectively.

Clients can cancel their own future `PENDING` or `CONFIRMED` reservations. Owners and assigned staff can cancel pending or confirmed reservations in their scope. Cancellation changes the status to `CANCELLED` and keeps the reservation in history. Owners and assigned staff can confirm pending reservations and complete confirmed reservations.

Reservation status transitions are limited to `PENDING` to `CONFIRMED` or `CANCELLED`, and `CONFIRMED` to `COMPLETED` or `CANCELLED`. `COMPLETED` and `CANCELLED` reservations are terminal.

The availability and reservation APIs interpret `date` as a UTC calendar date and `startTime` as UTC `HH:mm`. Reservation start times must match the 15-minute slots returned by availability.

Owners can list and inspect staff in their salon, update a staff member's name/email or `isActive` state, and deactivate staff with `DELETE /staff/:id`. Deactivation preserves reservation history, prevents the account from logging in or booking new appointments, and can be reversed by setting `isActive` to `true` with `PATCH /staff/:id`.

Owners can retrieve their salon profile and associated staff and services with `GET /owner/salon`. They can update the salon's `name` and/or `address` with `PATCH /owner/salon`; the endpoint only modifies the authenticated owner's salon.

Anyone can discover salons with `GET /salons` or retrieve one by ID with `GET /salons/:id`. Both endpoints include public salon details and the salon's services, ordered by name.

Staff can retrieve their own weekly schedule with `GET /staff/working-hours`. The existing `PUT /staff/working-hours` updates one day; `PUT /staff/working-hours/week` replaces the complete schedule using a `{ "workingHours": [...] }` body. Sending an empty array clears the schedule.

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

JWT_SECRET=your-secret-here

DATABASE_URL=postgresql://user:password@localhost:5432/booking_salon

CLIENT_URL=http://localhost:5173
```

### 3. Run migrations

```bash
npx prisma migrate dev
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

Invalid request payloads return `400` with a common JSON shape:

```json
{
  "error": "Validation failed",
  "details": ["price must be a finite non-negative number"]
}
```

Unexpected server errors are logged by the API and return a generic JSON `500` response.

## Project Structure

```text
backend/
├── prisma/
│   └── schema.prisma       # Data model & migrations
│
├── src/
│   ├── routes/             # Auth, staff, services,
│   │                        # working hours, reservations
│   │
│   ├── middleware/         # requireAuth, requireRole
│   │
│   ├── lib/                # Shared helpers (Prisma client, etc.)
│   │
│   └── index.ts            # App entry point
│
└── ...
```
