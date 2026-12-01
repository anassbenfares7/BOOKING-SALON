import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { readEnvironment } from "../src/config/env.js";

const originalEnvironment = {
  NODE_ENV: process.env.NODE_ENV,
  PORT: process.env.PORT,
  JWT_SECRET: process.env.JWT_SECRET,
  DATABASE_URL: process.env.DATABASE_URL,
  CLIENT_URL: process.env.CLIENT_URL,
  GEMINI_API_KEY: process.env.GEMINI_API_KEY,
  GEMINI_MODEL: process.env.GEMINI_MODEL,
};

function restoreEnvironment() {
  for (const [name, value] of Object.entries(originalEnvironment)) {
    if (value === undefined) {
      delete process.env[name];
    } else {
      process.env[name] = value;
    }
  }
}

afterEach(restoreEnvironment);

test("requires a JWT secret", () => {
  delete process.env.JWT_SECRET;
  process.env.DATABASE_URL = "postgresql://localhost/booking_salon";

  assert.throws(() => readEnvironment(), /Missing required environment variable: JWT_SECRET/);
});

test("rejects a JWT secret shorter than 32 characters", () => {
  process.env.JWT_SECRET = "too-short";
  process.env.DATABASE_URL = "postgresql://localhost/booking_salon";

  assert.throws(() => readEnvironment(), /JWT_SECRET must contain at least 32 characters/);
});

test("loads validated configuration", () => {
  process.env.NODE_ENV = "test";
  process.env.PORT = "5050";
  process.env.JWT_SECRET = "a".repeat(32);
  process.env.DATABASE_URL = "postgresql://localhost/booking_salon_test";
  process.env.CLIENT_URL = "http://localhost:5173";
  delete process.env.GEMINI_API_KEY;
  delete process.env.GEMINI_MODEL;

  assert.deepEqual(readEnvironment(), {
    NODE_ENV: "test",
    PORT: 5050,
    JWT_SECRET: "a".repeat(32),
    DATABASE_URL: "postgresql://localhost/booking_salon_test",
    CLIENT_URL: "http://localhost:5173",
    GEMINI_API_KEY: undefined,
    GEMINI_MODEL: "gemini-3.5-flash-lite",
  });
});

test("rejects a non-test database in test mode", () => {
  process.env.NODE_ENV = "test";
  process.env.JWT_SECRET = "a".repeat(32);
  process.env.DATABASE_URL = "postgresql://localhost/booking_salon";

  assert.throws(() => readEnvironment(), /database name must end with _test/);
});

test("requires a secure exact frontend origin in production", () => {
  process.env.NODE_ENV = "production";
  process.env.PORT = "5050";
  process.env.JWT_SECRET = "a".repeat(32);
  process.env.DATABASE_URL = "postgresql://localhost/booking_salon";
  delete process.env.CLIENT_URL;
  assert.throws(() => readEnvironment(), /CLIENT_URL is required in production/);

  process.env.CLIENT_URL = "http://portfolio.example";
  assert.throws(() => readEnvironment(), /valid HTTPS origin/);

  process.env.CLIENT_URL = "https://portfolio.example/dashboard";
  assert.throws(() => readEnvironment(), /valid HTTPS origin/);

  process.env.CLIENT_URL = "https://portfolio.example";
  assert.equal(readEnvironment().CLIENT_URL, "https://portfolio.example");
});
