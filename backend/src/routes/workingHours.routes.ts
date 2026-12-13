/// <reference path="../types/express.d.ts" />

import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { sendValidationError } from "../lib/http.js";
import {
  isUuid,
  validateWeeklyWorkingHoursInput,
  validateWorkingHoursInput,
} from "../lib/validation.js";

const router = Router();

router.get("/staff/working-hours", requireAuth, requireRole("STAFF"), async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const workingHours = await prisma.workingHours.findMany({
    where: { staffId: req.userId },
    orderBy: { dayOfWeek: "asc" },
  });
  return res.json({ workingHours });
});

router.get("/working-hours/:staffId", async (req, res) => {
  const { staffId } = req.params;
  if (!isUuid(staffId)) {
    return sendValidationError(res, ["staffId must be a valid UUID"]);
  }

  const staff = await prisma.user.findFirst({
    where: { id: staffId, role: "STAFF", isActive: true },
    select: { id: true },
  });
  if (!staff) {
    return res.status(404).json({ error: "Staff member not found" });
  }

  const hours = await prisma.workingHours.findMany({
    where: { staffId },
    orderBy: { dayOfWeek: "asc" },
  });
  res.json(hours);
});

router.put("/staff/working-hours/week", requireAuth, requireRole("STAFF"), async (req, res) => {
  const validation = validateWeeklyWorkingHoursInput(req.body);
  if (!validation.valid) return sendValidationError(res, validation.issues);
  if (!req.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const staffId = req.userId;
  const workingHours = await prisma.$transaction(async (tx) => {
    await tx.workingHours.deleteMany({ where: { staffId } });
    if (validation.value.workingHours.length > 0) {
      await tx.workingHours.createMany({
        data: validation.value.workingHours.map((hours) => ({ ...hours, staffId })),
      });
    }
    return tx.workingHours.findMany({
      where: { staffId },
      orderBy: { dayOfWeek: "asc" },
    });
  });

  return res.json({ message: "Weekly working hours saved", workingHours });
});

router.put("/staff/working-hours", requireAuth, requireRole("STAFF"), async (req, res) => {
  const validation = validateWorkingHoursInput(req.body);
  if (!validation.valid) return sendValidationError(res, validation.issues);

  if (!req.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const { dayOfWeek, startTime, endTime } = validation.value;
  const hours = await prisma.workingHours.upsert({
    where: { staffId_dayOfWeek: { staffId: req.userId, dayOfWeek } },
    update: { startTime, endTime },
    create: { staffId: req.userId, dayOfWeek, startTime, endTime },
  });
  res.status(200).json({ message: "Working hours saved", hours });
});

export default router;
