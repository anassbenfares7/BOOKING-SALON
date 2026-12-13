/// <reference path="../types/express.d.ts" />

import { Router } from "express";
import bcrypt from "bcryptjs";
import { prisma } from "../lib/prisma.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { sendValidationError } from "../lib/http.js";
import {
  isUuid,
  validateStaffInput,
  validateStaffUpdateInput,
} from "../lib/validation.js";

const router = Router();

router.get("/", requireAuth, requireRole("OWNER"), async (req, res) => {
    if (!req.salonId) {
        return res.status(400).json({ error: "No salon found for this account" });
    }

    const staff = await prisma.user.findMany({
        where: { role: "STAFF", salonId: req.salonId },
        orderBy: [{ isActive: "desc" }, { name: "asc" }],
        select: { id: true, name: true, email: true, isActive: true, createdAt: true },
    });
    return res.json({ staff });
});

router.get("/:id", requireAuth, requireRole("OWNER"), async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return sendValidationError(res, ["id must be a valid UUID"]);
    if (!req.salonId) {
        return res.status(400).json({ error: "No salon found for this account" });
    }

    const staff = await prisma.user.findFirst({
        where: { id, role: "STAFF", salonId: req.salonId },
        select: {
            id: true,
            name: true,
            email: true,
            isActive: true,
            createdAt: true,
            workingHours: {
                orderBy: { dayOfWeek: "asc" },
                select: { dayOfWeek: true, startTime: true, endTime: true },
            },
        },
    });
    if (!staff) return res.status(404).json({ error: "Staff member not found" });
    return res.json({ staff });
});

router.post("/", requireAuth, requireRole("OWNER"), async (req, res) => {
    const validation = validateStaffInput(req.body);
    if (!validation.valid) return sendValidationError(res, validation.issues);
    const { name, email, password } = validation.value;

    const existingUser = await prisma.user.findUnique({ where: { email } });
    if (existingUser) {
        return res.status(409).json({ error: "Email already in use" });
    }

    const passwordHash = await bcrypt.hash(password, 10);
    
    if (!req.salonId) {
        return res.status(400).json({ error: "No salon found for this account" });
    }

    const user = await prisma.user.create({
        data: {name, email, passwordHash, role: "STAFF", salonId: req.salonId},
    });

    
    res.status(201).json({
    message: "STAFF is created successfully",
    user: { id: user.id, name: user.name, email: user.email, role: user.role },
    });

})

router.patch("/:id", requireAuth, requireRole("OWNER"), async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return sendValidationError(res, ["id must be a valid UUID"]);
    const validation = validateStaffUpdateInput(req.body);
    if (!validation.valid) return sendValidationError(res, validation.issues);
    if (!req.salonId) {
        return res.status(400).json({ error: "No salon found for this account" });
    }

    const existingStaff = await prisma.user.findFirst({
        where: { id, role: "STAFF", salonId: req.salonId },
        select: { email: true },
    });
    if (!existingStaff) {
        return res.status(404).json({ error: "Staff member not found" });
    }

    if (validation.value.email && validation.value.email !== existingStaff.email) {
        const existingUser = await prisma.user.findUnique({
            where: { email: validation.value.email },
            select: { id: true },
        });
        if (existingUser) {
            return res.status(409).json({ error: "Email already in use" });
        }
    }

    const result = await prisma.user.updateMany({
        where: { id, role: "STAFF", salonId: req.salonId },
        data: validation.value,
    });
    if (result.count !== 1) {
        return res.status(404).json({ error: "Staff member not found" });
    }

    const staff = await prisma.user.findFirst({
        where: { id, role: "STAFF", salonId: req.salonId },
        select: { id: true, name: true, email: true, isActive: true, createdAt: true },
    });
    if (!staff) return res.status(404).json({ error: "Staff member not found" });
    return res.json({ message: "Staff member updated", staff });
});

router.delete("/:id", requireAuth, requireRole("OWNER"), async (req, res) => {
    const { id } = req.params;
    if (!isUuid(id)) return sendValidationError(res, ["id must be a valid UUID"]);
    if (!req.salonId) {
        return res.status(400).json({ error: "No salon found for this account" });
    }

    const result = await prisma.user.updateMany({
        where: { id, role: "STAFF", salonId: req.salonId, isActive: true },
        data: { isActive: false },
    });
    if (result.count === 0) {
        const staff = await prisma.user.findFirst({
            where: { id, role: "STAFF", salonId: req.salonId },
            select: { id: true },
        });
        if (!staff) return res.status(404).json({ error: "Staff member not found" });
        return res.status(409).json({ error: "Staff member is already deactivated" });
    }

    return res.json({
        message: "Staff member deactivated",
        staff: { id, isActive: false },
    });
});

export default router;