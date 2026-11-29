import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";
import { after, before, beforeEach, test } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";

const envTestPath = resolve(process.cwd(), ".env.test");
if (!existsSync(envTestPath)) throw new Error("Missing backend/.env.test");

const testEnvironment = parse(readFileSync(envTestPath));
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "reservation-test-secret-that-is-at-least-32-characters";
process.env.PORT = "5052";
const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  testEnvironment.TEST_DATABASE_URL?.replace(":5433/", ":5432/");
if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required");
process.env.TEST_DATABASE_URL = testDatabaseUrl;
process.env.DATABASE_URL = testDatabaseUrl;

const [{ app }, { testPrisma, cleanTestDatabase }] = await Promise.all([
  import("../src/app.js"),
  import("../test-support/test-database.js"),
]);

let server: Server;
let baseUrl: string;

before(async () => {
  await cleanTestDatabase();
  await new Promise<void>((resolveListening) => {
    server = app.listen(0, "127.0.0.1", resolveListening);
  });
  baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});

beforeEach(cleanTestDatabase);

after(async () => {
  await cleanTestDatabase();
  await testPrisma.$disconnect();
  await new Promise<void>((resolveClosed, rejectClosed) => {
    server.close((error) => error ? rejectClosed(error) : resolveClosed());
  });
});

async function request(path: string, options: {
  method?: string;
  body?: unknown;
  cookie?: string;
  headers?: Record<string, string>;
} = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body === undefined ? {} : { "content-type": "application/json" }),
      ...(options.cookie ? { cookie: options.cookie } : {}),
      ...options.headers,
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  return {
    status: response.status,
    body: await response.json(),
    cookie: response.headers.get("set-cookie")?.split(";")[0],
  };
}

test("booking retries with the same idempotency key return one reservation", async () => {
  const context = await createBookingContext();
  const client = await registerClient("reservation-idempotent-client@example.test");
  const booking = {
    staffId: context.staffId,
    serviceId: context.serviceId,
    date: context.date,
    startTime: "09:00",
  };
  const options = {
    method: "POST",
    cookie: client.cookie,
    headers: { "Idempotency-Key": "reservation-request-0001" },
    body: booking,
  };
  const [first, retry] = await Promise.all([
    request("/reservations", options),
    request("/reservations", options),
  ]);
  assert.deepEqual([first.status, retry.status].sort(), [200, 201]);
  assert.equal(first.body.reservation.id, retry.body.reservation.id);

  const changedRequest = await request("/reservations", {
    ...options,
    body: { ...booking, startTime: "10:00" },
  });
  assert.equal(changedRequest.status, 409);

  const history = await request("/reservations", { cookie: client.cookie });
  assert.equal(history.body.reservations.length, 1);
});

async function registerOwner() {
  return request("/auth/register", {
    method: "POST",
    body: {
      name: "Reservation Owner",
      email: "reservation-owner@example.test",
      password: "test-password",
      role: "OWNER",
      salonName: "Reservation Salon",
      salonAddress: "Reservation Street",
    },
  });
}

async function registerClient(email: string, name = "Reservation Client") {
  return request("/auth/register", {
    method: "POST",
    body: { name, email, password: "test-password", role: "CLIENT" },
  });
}

async function createBookingContext() {
  const owner = await registerOwner();
  assert.equal(owner.status, 201);

  const staff = await request("/staff", {
    method: "POST",
    cookie: owner.cookie,
    body: {
      name: "Reservation Staff",
      email: "reservation-staff@example.test",
      password: "staff-password",
    },
  });
  assert.equal(staff.status, 201);

  const service = await request("/owner/services/", {
    method: "POST",
    cookie: owner.cookie,
    body: {
      name: "60 Minute Service",
      description: "Reservation test service",
      duration: 60,
      price: 50,
    },
  });
  assert.equal(service.status, 201);

  const staffLogin = await request("/auth/login", {
    method: "POST",
    body: { email: "reservation-staff@example.test", password: "staff-password" },
  });
  assert.equal(staffLogin.status, 200);

  const future = new Date();
  future.setUTCDate(future.getUTCDate() + 7);
  const date = future.toISOString().slice(0, 10);
  const dayOfWeek = future.getUTCDay();

  const hours = await request("/staff/working-hours/week", {
    method: "PUT",
    cookie: staffLogin.cookie,
    body: {
      workingHours: [{ dayOfWeek, startTime: "09:00", endTime: "17:00" }],
    },
  });
  assert.equal(hours.status, 200);

  return {
    owner,
    staffId: staff.body.user.id,
    serviceId: service.body.service.id,
    staffCookie: staffLogin.cookie!,
    date,
  };
}

test("availability follows UTC working-hours boundaries and slot alignment", async () => {
  const context = await createBookingContext();

  const availability = await request(
    `/availability?staffId=${context.staffId}&serviceId=${context.serviceId}&date=${context.date}`
  );
  assert.equal(availability.status, 200);
  assert.ok(availability.body.slots.length > 0);
  assert.equal(availability.body.slots[0], "09:00");
  assert.equal(availability.body.slots.at(-1), "16:00");

  const pastDate = "2020-01-01";
  const pastAvailability = await request(
    `/availability?staffId=${context.staffId}&serviceId=${context.serviceId}&date=${pastDate}`
  );
  assert.equal(pastAvailability.status, 200);
  assert.deepEqual(pastAvailability.body.slots, []);

  const client = await registerClient("reservation-boundary-client@example.test");
  assert.equal(client.status, 201);

  const past = await request("/reservations", {
    method: "POST",
    cookie: client.cookie,
    body: { staffId: context.staffId, serviceId: context.serviceId, date: pastDate, startTime: "09:00" },
  });
  assert.equal(past.status, 400);

  const outside = await request("/reservations", {
    method: "POST",
    cookie: client.cookie,
    body: { staffId: context.staffId, serviceId: context.serviceId, date: context.date, startTime: "08:45" },
  });
  assert.equal(outside.status, 400);

  const offGrid = await request("/reservations", {
    method: "POST",
    cookie: client.cookie,
    body: { staffId: context.staffId, serviceId: context.serviceId, date: context.date, startTime: "09:10" },
  });
  assert.equal(offGrid.status, 400);
});

test("overlapping and concurrent reservations are prevented", async () => {
  const context = await createBookingContext();
  const clientA = await registerClient("reservation-concurrent-a@example.test", "Concurrent A");
  const clientB = await registerClient("reservation-concurrent-b@example.test", "Concurrent B");

  const bookingA = await request("/reservations", {
    method: "POST",
    cookie: clientA.cookie,
    body: {
      staffId: context.staffId,
      serviceId: context.serviceId,
      date: context.date,
      startTime: "09:00",
    },
  });
  assert.equal(bookingA.status, 201);

  const overlap = await request("/reservations", {
    method: "POST",
    cookie: clientB.cookie,
    body: {
      staffId: context.staffId,
      serviceId: context.serviceId,
      date: context.date,
      startTime: "09:30",
    },
  });
  assert.equal(overlap.status, 409);

  const concurrent = await Promise.all([
    request("/reservations", {
      method: "POST",
      cookie: clientA.cookie,
      body: { staffId: context.staffId, serviceId: context.serviceId, date: context.date, startTime: "10:00" },
    }),
    request("/reservations", {
      method: "POST",
      cookie: clientB.cookie,
      body: { staffId: context.staffId, serviceId: context.serviceId, date: context.date, startTime: "10:00" },
    }),
  ]);
  assert.deepEqual(
    concurrent.map((result) => result.status).sort(),
    [201, 409]
  );

  const availability = await request(
    `/availability?staffId=${context.staffId}&serviceId=${context.serviceId}&date=${context.date}`
  );
  assert.equal(availability.status, 200);
  assert.equal(availability.body.slots.includes("09:00"), false);
  assert.equal(availability.body.slots.includes("09:30"), false);
  assert.equal(availability.body.slots.includes("10:00"), false);
});

test("client cancellation frees a slot and manager transitions are enforced", async () => {
  const context = await createBookingContext();
  const client = await registerClient("reservation-transition-client@example.test");

  const created = await request("/reservations", {
    method: "POST",
    cookie: client.cookie,
    body: {
      staffId: context.staffId,
      serviceId: context.serviceId,
      date: context.date,
      startTime: "11:00",
    },
  });
  assert.equal(created.status, 201);
  const reservationId = created.body.reservation.id;

  const confirmed = await request(`/reservations/${reservationId}/confirm`, {
    method: "PATCH",
    cookie: context.owner.cookie,
  });
  assert.equal(confirmed.status, 200);
  assert.equal(confirmed.body.reservation.status, "CONFIRMED");

  const completed = await request(`/reservations/${reservationId}/complete`, {
    method: "PATCH",
    cookie: context.staffCookie,
  });
  assert.equal(completed.status, 200);
  assert.equal(completed.body.reservation.status, "COMPLETED");

  const terminalCancellation = await request(`/reservations/${reservationId}/cancel`, {
    method: "PATCH",
    cookie: context.owner.cookie,
  });
  assert.equal(terminalCancellation.status, 409);

  const cancelledBooking = await request("/reservations", {
    method: "POST",
    cookie: client.cookie,
    body: {
      staffId: context.staffId,
      serviceId: context.serviceId,
      date: context.date,
      startTime: "12:00",
    },
  });
  assert.equal(cancelledBooking.status, 201);
  const cancelledId = cancelledBooking.body.reservation.id;

  const cancelled = await request(`/reservations/${cancelledId}/cancel`, {
    method: "PATCH",
    cookie: client.cookie,
  });
  assert.equal(cancelled.status, 200);
  assert.equal(cancelled.body.reservation.status, "CANCELLED");

  const availability = await request(
    `/availability?staffId=${context.staffId}&serviceId=${context.serviceId}&date=${context.date}`
  );
  assert.equal(availability.body.slots.includes("12:00"), true);

  const invalidConfirm = await request(`/reservations/${cancelledId}/confirm`, {
    method: "PATCH",
    cookie: context.owner.cookie,
  });
  assert.equal(invalidConfirm.status, 409);
});
