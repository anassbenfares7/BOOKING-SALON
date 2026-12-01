import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/prisma/client.js";
import { readEnvironment } from "../config/env.js";
import { getErrorType, logError, logInfo } from "./logger.js";

const env = readEnvironment();
const adapter = new PrismaPg({ connectionString: env.DATABASE_URL });

export const prisma = new PrismaClient({ adapter });

try {
  await prisma.$connect();
  logInfo("database.connected");
} catch (error) {
  logError("database.connection_failed", { errorType: getErrorType(error) });
  process.exit(1);
}
