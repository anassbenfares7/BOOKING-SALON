import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { sendValidationError } from "../lib/http.js";
import { isUuid, validateWorkingHoursInput } from "../lib/validation.js";

const router = Router();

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

  const hours = await prisma.workingHours.findMany({ where: { staffId } });
  res.json(hours);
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
