import "dotenv/config";
import { existsSync, readFileSync } from "node:fs";
import { resolve } from "node:path";
import { parse } from "dotenv";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../src/generated/prisma/client.js";

if (process.env.NODE_ENV !== "test") {
  throw new Error("Test database helpers require NODE_ENV=test");
}

let testDatabaseUrl = process.env.TEST_DATABASE_URL?.trim();
if (!testDatabaseUrl && existsSync(resolve(process.cwd(), ".env.test"))) {
  testDatabaseUrl = parse(readFileSync(resolve(process.cwd(), ".env.test"))).TEST_DATABASE_URL?.trim();
}
if (!testDatabaseUrl) {
  throw new Error("TEST_DATABASE_URL is required for integration tests");
}

const databaseUrl = new URL(testDatabaseUrl);
if (!databaseUrl.pathname.replace("/", "").endsWith("_test")) {
  throw new Error("Integration tests must use a database whose name ends with _test");
}

export const testPrisma = new PrismaClient({
  adapter: new PrismaPg({ connectionString: testDatabaseUrl }),
});

export async function cleanTestDatabase() {
  await testPrisma.reservation.deleteMany();
  await testPrisma.workingHours.deleteMany();
  await testPrisma.service.deleteMany();
  await testPrisma.salon.deleteMany();
  await testPrisma.user.deleteMany();
}
