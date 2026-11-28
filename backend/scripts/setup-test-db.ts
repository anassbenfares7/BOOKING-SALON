import "dotenv/config";
import { existsSync, readFileSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { parse } from "dotenv";
import { resolve } from "node:path";

const backendDirectory = resolve(process.cwd());
const envTestPath = resolve(backendDirectory, ".env.test");

if (!existsSync(envTestPath)) {
  throw new Error("Missing backend/.env.test. Copy backend/.env.test.example and configure local test credentials.");
}

const testEnvironment = parse(readFileSync(envTestPath));
const required = [
  "TEST_POSTGRES_USER",
  "TEST_POSTGRES_PASSWORD",
  "TEST_POSTGRES_DB",
  "TEST_POSTGRES_PORT",
  "TEST_DATABASE_URL",
] as const;

const missing = required.filter((name) => !testEnvironment[name]?.trim());
if (missing.length > 0) {
  throw new Error(`Missing test environment variables: ${missing.join(", ")}`);
}

const databaseUrl = new URL(testEnvironment.TEST_DATABASE_URL);
if (!databaseUrl.pathname.replace("/", "").endsWith("_test")) {
  throw new Error("TEST_DATABASE_URL must point to an isolated database whose name ends with _test");
}

function run(command: string, args: string[], environment: NodeJS.ProcessEnv = process.env) {
  const result = spawnSync(command, args, {
    cwd: backendDirectory,
    env: environment,
    stdio: "inherit",
    shell: process.platform === "win32",
  });
  if (result.error) throw result.error;
  if (result.status !== 0) process.exit(result.status ?? 1);
}

run("docker", [
  "compose",
  "--env-file",
  ".env.test",
  "-f",
  "docker-compose.test.yml",
  "down",
  "-v",
]);

run("docker", [
  "compose",
  "--env-file",
  ".env.test",
  "-f",
  "docker-compose.test.yml",
  "up",
  "-d",
  "--wait",
  "--wait-timeout",
  "60",
]);

run("npx", [
  "prisma",
  "migrate",
  "deploy",
  "--schema",
  "prisma/schema.prisma",
], {
  ...process.env,
  ...testEnvironment,
  NODE_ENV: "test",
  DATABASE_URL: testEnvironment.TEST_DATABASE_URL,
});

console.log("Test database is running and has a clean, migrated schema.");
