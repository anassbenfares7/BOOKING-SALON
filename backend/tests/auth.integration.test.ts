import assert from "node:assert/strict";
import { readFileSync, existsSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";
import express from "express";
import { after, before, beforeEach, test } from "node:test";
import type { AddressInfo } from "node:net";
import type { Server } from "node:http";
import { errorHandler } from "../src/middleware/error.middleware.js";

const backendDirectory = resolve(process.cwd());
const envTestPath = resolve(backendDirectory, ".env.test");
if (!existsSync(envTestPath)) {
  throw new Error("Missing backend/.env.test. Run the test database setup first.");
}

const testEnvironment = parse(readFileSync(envTestPath));
process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "integration-test-secret-that-is-at-least-32-characters";
process.env.PORT = "5050";
process.env.GEMINI_API_KEY = "";
process.env.GEMINI_MODEL = "";
const testDatabaseUrl =
  process.env.TEST_DATABASE_URL ??
  testEnvironment.TEST_DATABASE_URL?.replace(":5433/", ":5432/");
if (!testDatabaseUrl) throw new Error("TEST_DATABASE_URL is required");
process.env.TEST_DATABASE_URL = testDatabaseUrl;
process.env.DATABASE_URL = testDatabaseUrl;

const [
  { app },
  { testPrisma, cleanTestDatabase },
  { AssistantRequestTimeoutError, reportAssistantToolFailure, withAssistantDeadline },
  { searchSalonsForAssistant },
  { consumeAssistantRequest },
] = await Promise.all([
  import("../src/app.js"),
  import("../test-support/test-database.js"),
  import("../src/routes/assistant.routes.js"),
  import("../src/routes/salon.routes.js"),
  import("../src/lib/assistant-rate-limit.js"),
]);

let server: Server;
let baseUrl: string;

before(async () => {
  await cleanTestDatabase();
  await new Promise<void>((resolveListening) => {
    server = app.listen(0, "127.0.0.1", resolveListening);
  });
  const address = server.address() as AddressInfo;
  baseUrl = `http://127.0.0.1:${address.port}`;
});

beforeEach(async () => {
  await cleanTestDatabase();
});

after(async () => {
  await cleanTestDatabase();
  await testPrisma.$disconnect();
  await new Promise<void>((resolveClosed, rejectClosed) => {
    server.close((error) => error ? rejectClosed(error) : resolveClosed());
  });
});

async function request(
  path: string,
  options: { method?: string; body?: unknown; cookie?: string } = {}
) {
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
    headers: response.headers,
  };
}

test("client registration creates a client and authenticates with a secure cookie", async () => {
  const result = await request("/auth/register", {
    method: "POST",
    body: {
      name: "Test Client",
      email: "client-auth@example.test",
      password: "test-password",
      role: "CLIENT",
    },
  });

  assert.equal(result.status, 201);
  assert.equal(result.body.user.role, "CLIENT");
  assert.match(result.cookie ?? "", /^token=/);

  const me = await request("/auth/me", { cookie: result.cookie });
  assert.equal(me.status, 200);
  assert.equal(me.body.user.email, "client-auth@example.test");
  assert.equal(me.body.user.role, "CLIENT");
});

test("owner registration creates an owner and linked salon", async () => {
  const result = await request("/auth/register", {
    method: "POST",
    body: {
      name: "Test Owner",
      email: "owner-auth@example.test",
      password: "test-password",
      role: "OWNER",
      salonName: "Auth Test Salon",
      salonAddress: "1 Test Street",
    },
  });

  assert.equal(result.status, 201);
  assert.equal(result.body.user.role, "OWNER");
  assert.match(result.cookie ?? "", /^token=/);

  const salon = await testPrisma.salon.findUnique({
    where: { ownerId: result.body.user.id },
  });
  assert.equal(salon?.name, "Auth Test Salon");
  assert.equal(salon?.address, "1 Test Street");
});

test("duplicate email registration is rejected", async () => {
  const body = {
    name: "Test Client",
    email: "duplicate-auth@example.test",
    password: "test-password",
    role: "CLIENT",
  };
  assert.equal((await request("/auth/register", { method: "POST", body })).status, 201);

  const duplicate = await request("/auth/register", { method: "POST", body });
  assert.equal(duplicate.status, 409);
  assert.equal(duplicate.body.error, "Email already in use");
});

test("login succeeds with valid credentials and fails with invalid credentials", async () => {
  await request("/auth/register", {
    method: "POST",
    body: {
      name: "Login Client",
      email: "login-auth@example.test",
      password: "correct-password",
      role: "CLIENT",
    },
  });

  const success = await request("/auth/login", {
    method: "POST",
    body: { email: "login-auth@example.test", password: "correct-password" },
  });
  assert.equal(success.status, 200);
  assert.match(success.cookie ?? "", /^token=/);

  const wrongPassword = await request("/auth/login", {
    method: "POST",
    body: { email: "login-auth@example.test", password: "wrong-password" },
  });
  assert.equal(wrongPassword.status, 401);

  const unknownUser = await request("/auth/login", {
    method: "POST",
    body: { email: "unknown-auth@example.test", password: "test-password" },
  });
  assert.equal(unknownUser.status, 401);
});

test("auth/me rejects missing cookies and role-protected routes enforce roles", async () => {
  const unauthenticated = await request("/auth/me");
  assert.equal(unauthenticated.status, 401);
  const anonymousAssistant = await request("/assistant/chat", {
    method: "POST",
    body: { messages: [{ role: "user", text: "Find a haircut" }] },
  });
  assert.equal(anonymousAssistant.status, 401);

  const client = await request("/auth/register", {
    method: "POST",
    body: {
      name: "Role Client",
      email: "role-client@example.test",
      password: "test-password",
      role: "CLIENT",
    },
  });
  assert.equal(client.status, 201);
  assert.equal((await request("/owner/salon", { cookie: client.cookie })).status, 403);
  const unconfiguredAssistant = await request("/assistant/chat", {
    method: "POST",
    cookie: client.cookie,
    body: { messages: [{ role: "user", text: "Find a haircut" }] },
  });
  assert.equal(unconfiguredAssistant.status, 503);

  const owner = await request("/auth/register", {
    method: "POST",
    body: {
      name: "Role Owner",
      email: "role-owner@example.test",
      password: "test-password",
      role: "OWNER",
      salonName: "Role Salon",
      salonAddress: "2 Role Street",
    },
  });
  assert.equal(owner.status, 201);
  assert.equal((await request("/owner/salon", { cookie: owner.cookie })).status, 200);

  const logout = await request("/auth/logout", {
    method: "POST",
    cookie: owner.cookie,
  });
  assert.equal(logout.status, 200);
  assert.equal(logout.body.message, "Logged out successfully");
});

test("health endpoints report liveness and database readiness without authentication", async () => {
  const live = await request("/health/live");
  assert.equal(live.status, 200);
  assert.deepEqual(live.body, { status: "live" });
  assert.match(live.headers.get("x-request-id") ?? "", /^[0-9a-f-]{36}$/i);
  assert.equal(live.headers.get("x-content-type-options"), "nosniff");
  assert.equal(live.headers.get("x-frame-options"), "SAMEORIGIN");

  const ready = await request("/health/ready");
  assert.equal(ready.status, 200);
  assert.deepEqual(ready.body, { status: "ready" });
});

test("unexpected errors log structured metadata without exposing error details", async () => {
  const errorApp = express();
  errorApp.use((_req, res, next) => {
    res.locals.requestId = "test-request-id";
    res.setHeader("X-Request-ID", "test-request-id");
    next();
  });
  errorApp.get("/failure", (_req, _res, next) => {
    next(new Error("sensitive diagnostic detail"));
  });
  errorApp.use(errorHandler);

  const errorServer = errorApp.listen(0, "127.0.0.1");
  await new Promise<void>((resolveListening, rejectListening) => {
    errorServer.once("listening", resolveListening);
    errorServer.once("error", rejectListening);
  });
  const address = errorServer.address() as AddressInfo;
  const originalWrite = process.stderr.write.bind(process.stderr);
  let logOutput = "";
  process.stderr.write = ((chunk: string | Uint8Array) => {
    logOutput += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stderr.write;

  let response: Response;
  try {
    response = await fetch(`http://127.0.0.1:${address.port}/failure`);
  } finally {
    process.stderr.write = originalWrite;
    await new Promise<void>((resolveClosed, rejectClosed) => {
      errorServer.close((error) => error ? rejectClosed(error) : resolveClosed());
    });
  }

  assert.equal(response.status, 500);
  assert.deepEqual(await response.json(), { error: "Internal server error" });
  assert.equal(logOutput.includes("sensitive diagnostic detail"), false);
  const log = JSON.parse(logOutput) as Record<string, unknown>;
  assert.equal(log.event, "api.unhandled_error");
  assert.equal(log.errorType, "Error");
  assert.equal(log.requestId, response.headers.get("x-request-id"));
});

test("assistant tool failures return safe text and log only correlated error metadata", () => {
  const originalWrite = process.stderr.write.bind(process.stderr);
  let logOutput = "";
  process.stderr.write = ((chunk: string | Uint8Array) => {
    logOutput += typeof chunk === "string" ? chunk : Buffer.from(chunk).toString("utf8");
    return true;
  }) as typeof process.stderr.write;

  let result: ReturnType<typeof reportAssistantToolFailure>;
  try {
    result = reportAssistantToolFailure(new Error("database URL contains sensitive details"), "assistant-test-id");
  } finally {
    process.stderr.write = originalWrite;
  }

  assert.equal(result.error.includes("database URL"), false);
  assert.equal(logOutput.includes("database URL contains sensitive details"), false);
  const log = JSON.parse(logOutput) as Record<string, unknown>;
  assert.equal(log.event, "assistant.tool_failed");
  assert.equal(log.errorType, "Error");
  assert.equal(log.requestId, "assistant-test-id");
});

test("assistant deadline aborts its model request and surfaces a timeout error", async () => {
  const signal = AbortSignal.timeout(5);
  await assert.rejects(
    withAssistantDeadline(signal, (requestSignal) => new Promise<never>((_resolve, reject) => {
      requestSignal.addEventListener("abort", () => reject(requestSignal.reason), { once: true });
    })),
    AssistantRequestTimeoutError
  );
});

test("assistant rate limit allows ten concurrent requests and rejects the rest", async () => {
  const user = await testPrisma.user.create({
    data: {
      name: "Rate Limit Client",
      email: "assistant-rate-limit@example.test",
      passwordHash: "test-only",
      role: "CLIENT",
    },
  });

  const results = await Promise.all(
    Array.from({ length: 12 }, () => consumeAssistantRequest(user.id))
  );
  const allowed = results.filter((result) => result.allowed);
  const rejected = results.filter((result) => !result.allowed);

  assert.equal(allowed.length, 10);
  assert.equal(rejected.length, 2);
  assert.ok(rejected.every((result) => result.remaining === 0 && result.retryAfterSeconds > 0));
});

test("assistant chat returns 429 and Retry-After after the client limit is reached", async () => {
  const client = await request("/auth/register", {
    method: "POST",
    body: {
      name: "Rate Limit Route Client",
      email: "assistant-rate-limit-route@example.test",
      password: "test-password",
      role: "CLIENT",
    },
  });
  assert.equal(client.status, 201);

  await Promise.all(Array.from({ length: 10 }, () => consumeAssistantRequest(client.body.user.id)));
  const limited = await request("/assistant/chat", {
    method: "POST",
    cookie: client.cookie,
    body: { messages: [{ role: "user", text: "Find a haircut" }] },
  });

  assert.equal(limited.status, 429);
  assert.equal(limited.headers.get("ratelimit-limit"), "10");
  assert.equal(limited.headers.get("ratelimit-remaining"), "0");
  assert.ok(Number(limited.headers.get("retry-after")) > 0);
});

test("assistant salon search applies case-insensitive filtering and bounds the result set", async () => {
  for (let index = 1; index <= 21; index += 1) {
    const suffix = String(index).padStart(2, "0");
    await testPrisma.user.create({
      data: {
        name: `Catalog Owner ${suffix}`,
        email: `assistant-catalog-${suffix}@example.test`,
        passwordHash: "test-only",
        role: "OWNER",
        ownedSalon: {
          create: {
            name: `Assistant Catalog ${suffix}`,
            address: "Test-only address",
          },
        },
      },
    });
  }

  const salons = await searchSalonsForAssistant("assistant catalog");
  assert.equal(salons.length, 20);
  assert.equal(salons[0]?.name, "Assistant Catalog 01");
  assert.equal(salons[19]?.name, "Assistant Catalog 20");

  const exactMatch = await searchSalonsForAssistant("catalog 21");
  assert.deepEqual(exactMatch.map((salon) => salon.name), ["Assistant Catalog 21"]);

  const targetSalon = await testPrisma.salon.findFirstOrThrow({
    where: { name: "Assistant Catalog 21" },
    select: { id: true },
  });
  await Promise.all([
    testPrisma.service.create({
      data: { salonId: targetSalon.id, name: "Searchable Balayage", price: 30, duration: 45 },
    }),
    testPrisma.user.create({
      data: {
        name: "Searchable Stylist",
        email: "assistant-searchable-stylist@example.test",
        passwordHash: "test-only",
        role: "STAFF",
        salonId: targetSalon.id,
      },
    }),
  ]);

  const serviceMatch = await searchSalonsForAssistant("balayage");
  assert.equal(serviceMatch[0]?.name, "Assistant Catalog 21");
  assert.equal(serviceMatch[0]?.services[0]?.name, "Searchable Balayage");

  const staffMatch = await searchSalonsForAssistant("searchable stylist");
  assert.equal(staffMatch[0]?.name, "Assistant Catalog 21");
  assert.equal(staffMatch[0]?.staff[0]?.name, "Searchable Stylist");
});
