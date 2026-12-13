import express from "express";
import cors from "cors";
import cookieParser from "cookie-parser";
import helmet from "helmet";
import { randomUUID } from "node:crypto";
import { readEnvironment } from "./config/env.js";
import authRoutes from "./routes/auth.routes.js";
import staffRoutes from "./routes/staff.routes.js";
import servicesRoutes from "./routes/services.routes.js";
import workingHoursRoutes from "./routes/workingHours.routes.js";
import reservationsRoutes from "./routes/reservations.routes.js";
import salonRoutes from "./routes/salon.routes.js";
import assistantRoutes from "./routes/assistant.routes.js";
import { errorHandler } from "./middleware/error.middleware.js";
import { prisma } from "./lib/prisma.js";
import { getErrorType, logError } from "./lib/logger.js";

const env = readEnvironment();

export const app = express();

app.use((_req, res, next) => {
  const requestId = randomUUID();
  res.locals.requestId = requestId;
  res.setHeader("X-Request-ID", requestId);
  next();
});
app.use(helmet());
app.use(cors({
  origin: env.NODE_ENV === "production" ? env.CLIENT_URL : true,
  credentials: true,
}));
app.use(express.json());
app.use(cookieParser());

app.get("/", (req, res) => {
  res.json({ message: "Salon booking API is running" });
});

app.get("/health/live", (_req, res) => {
  res.json({ status: "live" });
});

app.get("/health/ready", async (_req, res) => {
  try {
    await prisma.$queryRaw`SELECT 1`;
    return res.json({ status: "ready" });
  } catch (error) {
    logError("api.readiness_check_failed", { errorType: getErrorType(error) });
    return res.status(503).json({ status: "not_ready" });
  }
});

app.use(workingHoursRoutes);
app.use(salonRoutes);
app.use(reservationsRoutes);
app.use(assistantRoutes);
app.use("/staff", staffRoutes);
app.use("/auth", authRoutes);
app.use(servicesRoutes);

app.use((req, res) => {
  res.status(404).json({ error: "Route not found" });
});
app.use(errorHandler);

export default app;
