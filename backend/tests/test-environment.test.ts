import assert from "node:assert/strict";
import { test } from "node:test";

test("test runner starts with isolated database and external AI disabled", () => {
  const databaseUrl = process.env.DATABASE_URL;
  assert.equal(process.env.NODE_ENV, "test");
  assert.ok(databaseUrl);
  assert.equal(databaseUrl, process.env.TEST_DATABASE_URL);
  assert.ok(new URL(databaseUrl).pathname.replace(/^\/+/, "").endsWith("_test"));
  assert.equal(process.env.GEMINI_API_KEY, "");
});
