import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";

const testEnvPath = resolve(process.cwd(), ".env.test");
if (!existsSync(testEnvPath)) {
  throw new Error("Missing backend/.env.test. Copy backend/.env.test.example and set the local test database credentials.");
}

const testEnvironment = parse(readFileSync(testEnvPath));
const databaseUrl = process.env.TEST_DATABASE_URL?.trim() || testEnvironment.TEST_DATABASE_URL?.trim();
if (!databaseUrl) {
  throw new Error("TEST_DATABASE_URL is required for the backend test suite");
}

const parsedDatabaseUrl = new URL(databaseUrl);
if (!parsedDatabaseUrl.pathname.replace(/^\/+/, "").endsWith("_test")) {
  throw new Error("Backend tests must use a database whose name ends with _test");
}
if (parsedDatabaseUrl.port === "5433") {
  parsedDatabaseUrl.port = "5432";
}

process.env.NODE_ENV = "test";
process.env.JWT_SECRET = "integration-test-secret-that-is-at-least-32-characters";
process.env.TEST_DATABASE_URL = parsedDatabaseUrl.toString();
process.env.DATABASE_URL = parsedDatabaseUrl.toString();
process.env.GEMINI_API_KEY = "";
process.env.GEMINI_MODEL = "";
