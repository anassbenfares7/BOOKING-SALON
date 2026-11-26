import assert from "node:assert/strict";
import { afterEach, test } from "node:test";
import { readEnvironment } from "../src/config/env.js";

const originalEnvironment = {
  NODE_ENV: process.env.NODE_ENV,
  PORT: process.env.PORT,
  JWT_SECRET: process.env.JWT_SECRET,
  DATABASE_URL: process.env.DATABASE_URL,
  CLIENT_URL: process.env.CLIENT_URL,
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
  process.env.DATABASE_URL = "postgresql://localhost/booking_salon";
  process.env.CLIENT_URL = "http://localhost:5173";

  assert.deepEqual(readEnvironment(), {
    NODE_ENV: "test",
    PORT: 5050,
    JWT_SECRET: "a".repeat(32),
    DATABASE_URL: "postgresql://localhost/booking_salon",
    CLIENT_URL: "http://localhost:5173",
  });
});
