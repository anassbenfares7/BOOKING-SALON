/// <reference path="../types/express.d.ts" />

import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import { requireRole } from "../middleware/role.middleware.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { sendValidationError } from "../lib/http.js";
import { isUuid, validateServiceInput } from "../lib/validation.js";

const router = Router();

router.get("/services/:salonId", async (req, res) => {
  const { salonId } = req.params;
  if (!isUuid(salonId)) {
    return sendValidationError(res, ["salonId must be a valid UUID"]);
  }

  const services = await prisma.service.findMany({ where: { salonId } });
  res.json(services);
});

router.post("/owner/services/", requireAuth, requireRole("OWNER"), async (req, res) => {
  const validation = validateServiceInput(req.body);
  if (!validation.valid) return sendValidationError(res, validation.issues);

  if (!req.salonId) {
    return res.status(400).json({ error: "No salon found for this account" });
  }

  const service = await prisma.service.create({
    data: { ...validation.value, salonId: req.salonId },
  });
  res.status(201).json({
    message: "Service created successfully",
    service,
  });
});

router.put("/owner/services/:id", requireAuth, requireRole("OWNER"), async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return sendValidationError(res, ["id must be a valid UUID"]);
  }

  const validation = validateServiceInput(req.body, true);
  if (!validation.valid) return sendValidationError(res, validation.issues);

  const service = await prisma.service.findUnique({ where: { id } });
  if (!service || service.salonId !== req.salonId) {
    return res.status(404).json({ error: "Service not found" });
  }

  const updated = await prisma.service.update({
    where: { id },
    data: validation.value,
  });
  res.status(200).json({ message: "Service updated successfully", service: updated });
});

router.delete("/owner/services/:id", requireAuth, requireRole("OWNER"), async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return sendValidationError(res, ["id must be a valid UUID"]);
  }

  const service = await prisma.service.findUnique({ where: { id } });
  if (!service || service.salonId !== req.salonId) {
    return res.status(404).json({ error: "Service not found" });
  }

  await prisma.service.delete({ where: { id } });
  res.status(200).json({ message: "Service deleted successfully" });
});

export default router;
