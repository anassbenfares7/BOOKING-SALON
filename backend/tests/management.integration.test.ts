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
process.env.JWT_SECRET = "management-test-secret-that-is-at-least-32-characters";
process.env.PORT = "5051";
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

async function request(path: string, options: { method?: string; body?: unknown; cookie?: string } = {}) {
  const response = await fetch(`${baseUrl}${path}`, {
    method: options.method ?? "GET",
    headers: {
      ...(options.body === undefined ? {} : { "content-type": "application/json" }),
      ...(options.cookie ? { cookie: options.cookie } : {}),
    },
    ...(options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
  });
  const setCookie = response.headers.get("set-cookie");
  return {
    status: response.status,
    body: await response.json(),
    cookie: setCookie?.split(";")[0],
  };
}

async function registerOwner(name: string, email: string) {
  return request("/auth/register", {
    method: "POST",
    body: {
      name,
      email,
      password: "test-password",
      role: "OWNER",
      salonName: `${name} Salon`,
      salonAddress: `${name} Address`,
    },
  });
}

async function createStaff(ownerCookie: string, name: string, email: string) {
  return request("/staff", {
    method: "POST",
    cookie: ownerCookie,
    body: { name, email, password: "staff-password" },
  });
}

async function createService(ownerCookie: string, name: string) {
  return request("/owner/services/", {
    method: "POST",
    cookie: ownerCookie,
    body: { name, description: `${name} description`, duration: 30, price: 25 },
  });
}

test("owner role is required for staff and service management", async () => {
  const client = await request("/auth/register", {
    method: "POST",
    body: { name: "Client", email: "management-client@example.test", password: "test-password", role: "CLIENT" },
  });

  assert.equal((await request("/staff", { cookie: client.cookie })).status, 403);
  assert.equal((await request("/owner/services/", {
    method: "POST",
    cookie: client.cookie,
    body: { name: "Forbidden", description: "Forbidden", duration: 30, price: 10 },
  })).status, 403);
  assert.equal((await request("/staff", {})).status, 401);
});

test("staff CRUD stays scoped to the owner's salon", async () => {
  const ownerA = await registerOwner("Owner A", "management-owner-a@example.test");
  const ownerB = await registerOwner("Owner B", "management-owner-b@example.test");
  assert.equal(ownerA.status, 201);
  assert.equal(ownerB.status, 201);

  const staff = await createStaff(ownerA.cookie!, "Staff A", "management-staff-a@example.test");
  assert.equal(staff.status, 201);
  const staffId = staff.body.user.id;

  const staffB = await createStaff(ownerB.cookie!, "Staff B", "management-staff-b@example.test");
  assert.equal(staffB.status, 201);

  const ownerAList = await request("/staff", { cookie: ownerA.cookie });
  assert.equal(ownerAList.status, 200);
  assert.deepEqual(ownerAList.body.staff.map((member: { id: string }) => member.id), [staffId]);
  const salonA = await testPrisma.salon.findUnique({ where: { ownerId: ownerA.body.user.id } });
  assert.ok(salonA);
  const publicSalon = await request(`/salons/${salonA.id}`);
  assert.equal(publicSalon.status, 200);
  assert.deepEqual(publicSalon.body.salon.staff, [{ id: staffId, name: "Staff A" }]);

  assert.equal((await request(`/staff/${staffId}`, { cookie: ownerB.cookie })).status, 404);
  assert.equal((await request(`/staff/${staffId}`, {
    method: "PATCH",
    cookie: ownerB.cookie,
    body: { name: "Hijacked" },
  })).status, 404);
  assert.equal((await request(`/staff/${staffId}`, {
    method: "DELETE",
    cookie: ownerB.cookie,
  })).status, 404);

  const updated = await request(`/staff/${staffId}`, {
    method: "PATCH",
    cookie: ownerA.cookie,
    body: { name: "  Updated Staff  ", isActive: true },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.staff.name, "Updated Staff");

  const deactivated = await request(`/staff/${staffId}`, {
    method: "DELETE",
    cookie: ownerA.cookie,
  });
  assert.equal(deactivated.status, 200);
  assert.equal(deactivated.body.staff.isActive, false);

  assert.equal((await request("/auth/login", {
    method: "POST",
    body: { email: "management-staff-a@example.test", password: "staff-password" },
  })).status, 403);

  const publicHours = await request(`/working-hours/${staffId}`);
  assert.equal(publicHours.status, 404);
});

test("service CRUD stays scoped to the owner's salon", async () => {
  const ownerA = await registerOwner("Owner A", "management-service-a@example.test");
  const ownerB = await registerOwner("Owner B", "management-service-b@example.test");

  const serviceA = await createService(ownerA.cookie!, "Owner A Cut");
  assert.equal(serviceA.status, 201);
  const serviceId = serviceA.body.service.id;

  const salonA = await testPrisma.salon.findUnique({ where: { ownerId: ownerA.body.user.id } });
  const salonB = await testPrisma.salon.findUnique({ where: { ownerId: ownerB.body.user.id } });
  assert.ok(salonA);
  assert.ok(salonB);

  const publicServices = await request(`/services/${salonA.id}`);
  assert.equal(publicServices.status, 200);
  assert.equal(publicServices.body.length, 1);

  assert.equal((await request(`/owner/services/${serviceId}`, {
    method: "PUT",
    cookie: ownerB.cookie,
    body: { name: "Hijacked" },
  })).status, 404);
  assert.equal((await request(`/owner/services/${serviceId}`, {
    method: "DELETE",
    cookie: ownerB.cookie,
  })).status, 404);

  const updated = await request(`/owner/services/${serviceId}`, {
    method: "PUT",
    cookie: ownerA.cookie,
    body: { name: "  Updated Cut  ", price: 35 },
  });
  assert.equal(updated.status, 200);
  assert.equal(updated.body.service.name, "Updated Cut");
  assert.equal(Number(updated.body.service.price), 35);

  assert.equal((await request(`/owner/services/${serviceId}`, {
    method: "DELETE",
    cookie: ownerA.cookie,
  })).status, 200);
  assert.equal((await request(`/services/${salonA.id}`)).body.length, 0);
});

test("working-hours CRUD is staff-scoped and weekly updates are atomic", async () => {
  const owner = await registerOwner("Schedule Owner", "management-schedule-owner@example.test");
  const staff = await createStaff(owner.cookie!, "Schedule Staff", "management-schedule-staff@example.test");
  const staffId = staff.body.user.id;

  const login = await request("/auth/login", {
    method: "POST",
    body: { email: "management-schedule-staff@example.test", password: "staff-password" },
  });
  assert.equal(login.status, 200);
  const staffReservations = await request("/staff/reservations", { cookie: login.cookie });
  assert.equal(staffReservations.status, 200);
  assert.deepEqual(staffReservations.body.reservations, []);

  const initial = await request("/staff/working-hours", { cookie: login.cookie });
  assert.equal(initial.status, 200);
  assert.deepEqual(initial.body.workingHours, []);

  const invalid = await request("/staff/working-hours/week", {
    method: "PUT",
    cookie: login.cookie,
    body: {
      workingHours: [
        { dayOfWeek: 1, startTime: "09:00", endTime: "17:00" },
        { dayOfWeek: 1, startTime: "10:00", endTime: "18:00" },
      ],
    },
  });
  assert.equal(invalid.status, 400);

  assert.deepEqual((await request("/staff/working-hours", { cookie: login.cookie })).body.workingHours, []);

  const replaced = await request("/staff/working-hours/week", {
    method: "PUT",
    cookie: login.cookie,
    body: {
      workingHours: [
        { dayOfWeek: 3, startTime: "10:00", endTime: "18:00" },
        { dayOfWeek: 1, startTime: "09:00", endTime: "17:00" },
      ],
    },
  });
  assert.equal(replaced.status, 200);
  assert.deepEqual(replaced.body.workingHours.map((hours: { dayOfWeek: number }) => hours.dayOfWeek), [1, 3]);

  const updatedDay = await request("/staff/working-hours", {
    method: "PUT",
    cookie: login.cookie,
    body: { dayOfWeek: 1, startTime: "08:30", endTime: "16:30" },
  });
  assert.equal(updatedDay.status, 200);

  const publicHours = await request(`/working-hours/${staffId}`);
  assert.equal(publicHours.status, 200);
  assert.deepEqual(publicHours.body.map((hours: { dayOfWeek: number }) => hours.dayOfWeek), [1, 3]);

  assert.equal((await request("/staff/working-hours/week", {
    method: "PUT",
    cookie: owner.cookie,
    body: { workingHours: [] },
  })).status, 403);

  const cleared = await request("/staff/working-hours/week", {
    method: "PUT",
    cookie: login.cookie,
    body: { workingHours: [] },
  });
  assert.equal(cleared.status, 200);
  assert.deepEqual(cleared.body.workingHours, []);
});
