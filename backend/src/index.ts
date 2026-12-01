import { readEnvironment } from "./config/env.js";
import { app } from "./app.js";
import { prisma } from "./lib/prisma.js";

const env = readEnvironment();

const PORT = env.PORT;

const server = app.listen(PORT, () => {
  console.log(`Server running on port ${PORT}`);
});

let isShuttingDown = false;

function shutdown(signal: NodeJS.Signals) {
  if (isShuttingDown) return;
  isShuttingDown = true;
  console.log(`Received ${signal}; shutting down gracefully`);

  const forceExitTimer = setTimeout(() => {
    console.error("Graceful shutdown timed out");
    process.exit(1);
  }, 10_000);
  forceExitTimer.unref();

  server.close((serverError) => {
    if (serverError) {
      console.error("HTTP server shutdown failed", serverError);
      process.exitCode = 1;
    }

    void prisma.$disconnect()
      .catch((error: unknown) => {
        console.error("Database shutdown failed", error);
        process.exitCode = 1;
      })
      .finally(() => clearTimeout(forceExitTimer));
  });
}

process.once("SIGINT", () => shutdown("SIGINT"));
process.once("SIGTERM", () => shutdown("SIGTERM"));
