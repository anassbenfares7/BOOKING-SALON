/// <reference path="./types/express.d.ts" />

import { readEnvironment } from "./config/env.js";
import { app } from "./app.js";
import { prisma } from "./lib/prisma.js";
import { getErrorType, logError, logInfo } from "./lib/logger.js";

const env = readEnvironment();

const PORT = env.PORT;

const server = app.listen(PORT, () => {
  logInfo("api.started", { port: PORT });
});

let isShuttingDown = false;

function shutdown(signal: NodeJS.Signals) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  logInfo("api.shutdown_started", { signal });

  const forceExitTimer = setTimeout(() => {
    logError("api.shutdown_timed_out", { signal });
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  server.close((serverError) => {
    if (serverError) {
      logError("api.http_shutdown_failed", { errorType: getErrorType(serverError) });
      process.exitCode = 1;
    }

    void prisma.$disconnect()
      .catch((error: unknown) => {
        logError("api.database_shutdown_failed", { errorType: getErrorType(error) });
        process.exitCode = 1;
      })
      .finally(() => clearTimeout(forceExitTimer));
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
