import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { sendValidationError } from "../lib/http.js";
import { ApiError } from "../middleware/error.middleware.js";
import {
  isUuid,
  parseDateOnly,
  parseTimeMinutes,
  validateReservationListQuery,
  validateReservationInput,
} from "../lib/validation.js";

const router = Router();

const SLOT_STEP_MINUTES = 15;

type Interval = { start: number; end: number };

function toTime(minutes: number): string {
  const h = String(Math.floor(minutes / 60)).padStart(2, "0");
  const m = String(minutes % 60).padStart(2, "0");
  return `${h}:${m}`;
}

function overlapsAny(start: number, end: number, booked: Interval[]): boolean {
  return booked.some((b) => b.start < end && b.end > start);
}

async function getBookingContext(staffId: string, serviceId: string, bookingDate: Date) {
  const [staff, service, hours] = await Promise.all([
    prisma.user.findUnique({ where: { id: staffId }, select: { role: true, salonId: true } }),
    prisma.service.findUnique({ where: { id: serviceId } }),
    prisma.workingHours.findUnique({
      where: { staffId_dayOfWeek: { staffId, dayOfWeek: bookingDate.getUTCDay() } },
    }),
  ]);

  if (!staff || staff.role !== "STAFF") throw new ApiError(404, "Staff member not found");
  if (!service) throw new ApiError(404, "Service not found");
  if (service.salonId !== staff.salonId) {
    throw new ApiError(400, "This service is not offered by this staff member's salon");
  }

  if (!hours) return { service, workingHours: null };

  const start = parseTimeMinutes(hours.startTime);
  const end = parseTimeMinutes(hours.endTime);
  if (start === null || end === null) throw new Error("Invalid working hours stored for staff");

  return { service, workingHours: { start, end } };
}

async function getBookedIntervals(
  db: Prisma.TransactionClient | typeof prisma,
  staffId: string,
  bookingDate: Date
): Promise<Interval[]> {
  const reservations = await db.reservation.findMany({
    where: { staffId, date: bookingDate, status: { not: "CANCELLED" } },
    select: { startTime: true, service: { select: { duration: true } } },
  });

  return reservations.map((reservation) => {
    const start = parseTimeMinutes(reservation.startTime);
    if (start === null) throw new Error("Invalid reservation time stored in database");
    return { start, end: start + reservation.service.duration };
  });
}

router.get("/availability", async (req, res) => {
  const { staffId, serviceId, date } = req.query;
  const issues: string[] = [];

  if (!isUuid(staffId)) issues.push("staffId must be a valid UUID");
  if (!isUuid(serviceId)) issues.push("serviceId must be a valid UUID");
  if (parseDateOnly(date) === null) issues.push("date must be a valid date in YYYY-MM-DD format");
  if (issues.length > 0) return sendValidationError(res, issues);

  const bookingDate = parseDateOnly(date);
  if (bookingDate === null || typeof staffId !== "string" || typeof serviceId !== "string" || typeof date !== "string") {
    return sendValidationError(res, ["staffId, serviceId, and date are required"]);
  }

  const { service, workingHours } = await getBookingContext(staffId, serviceId, bookingDate);
  if (!workingHours) {
    return res.json({ date, slots: [] });
  }

  const booked = await getBookedIntervals(prisma, staffId, bookingDate);
  const now = new Date();
  const slots: string[] = [];

  for (let start = workingHours.start; start + service.duration <= workingHours.end; start += SLOT_STEP_MINUTES) {
    const time = toTime(start);
    if (new Date(`${date}T${time}:00`) < now) continue;
    if (overlapsAny(start, start + service.duration, booked)) continue;
    slots.push(time);
  }

  res.json({ date, slots });
});

router.get("/reservations", requireAuth, requireRole("CLIENT"), async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const validation = validateReservationListQuery(req.query);
  if (!validation.valid) return sendValidationError(res, validation.issues);
  const { status, sort } = validation.value;

  const reservations = await prisma.reservation.findMany({
    where: {
      clientId: req.userId,
      ...(status ? { status } : {}),
    },
    orderBy: [
      { date: sort },
      { startTime: sort },
      { createdAt: "desc" },
    ],
    select: {
      id: true,
      date: true,
      startTime: true,
      priceAtBooking: true,
      status: true,
      createdAt: true,
      staff: {
        select: { id: true, name: true },
      },
      service: {
        select: {
          id: true,
          name: true,
          description: true,
          duration: true,
          salon: {
            select: { id: true, name: true, address: true },
          },
        },
      },
    },
  });

  res.json({ reservations });
});

router.patch("/reservations/:id/cancel", requireAuth, requireRole("CLIENT"), async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return sendValidationError(res, ["id must be a valid UUID"]);
  }
  if (!req.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const reservation = await prisma.reservation.findFirst({
    where: { id, clientId: req.userId },
    select: { id: true, date: true, startTime: true, status: true },
  });
  if (!reservation) {
    return res.status(404).json({ error: "Reservation not found" });
  }
  if (reservation.status === "CANCELLED") {
    throw new ApiError(409, "Reservation is already cancelled");
  }
  if (reservation.status === "COMPLETED") {
    throw new ApiError(409, "Completed reservations cannot be cancelled");
  }

  const appointmentDate = reservation.date.toISOString().slice(0, 10);
  if (new Date(`${appointmentDate}T${reservation.startTime}:00`) <= new Date()) {
    throw new ApiError(400, "Past reservations cannot be cancelled");
  }

  const result = await prisma.reservation.updateMany({
    where: {
      id,
      clientId: req.userId,
      status: { in: ["PENDING", "CONFIRMED"] },
    },
    data: { status: "CANCELLED" },
  });
  if (result.count !== 1) {
    throw new ApiError(409, "Reservation is no longer cancellable");
  }

  res.json({
    message: "Reservation cancelled",
    reservation: { id, status: "CANCELLED" },
  });
});

router.post("/reservations", requireAuth, requireRole("CLIENT"), async (req, res) => {
  const validation = validateReservationInput(req.body);
  if (!validation.valid) return sendValidationError(res, validation.issues);

  if (!req.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  const clientId = req.userId;
  const { staffId, serviceId, date, startTime } = validation.value;
  const bookingDate = parseDateOnly(date);
  const newStart = parseTimeMinutes(startTime);

  if (bookingDate === null || newStart === null) {
    return sendValidationError(res, ["date and startTime must be valid"]);
  }
  if (new Date(`${date}T${startTime}:00`) < new Date()) {
    return res.status(400).json({ error: "Cannot book a time in the past" });
  }

  const { service, workingHours } = await getBookingContext(staffId, serviceId, bookingDate);
  const newEnd = newStart + service.duration;

  if (!workingHours) {
    throw new ApiError(400, "This staff member does not work on this day");
  }
  if (newStart < workingHours.start || newEnd > workingHours.end) {
    throw new ApiError(400, "Outside this staff member's working hours");
  }

  const reservation = await prisma.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${staffId}))`;

    const booked = await getBookedIntervals(tx, staffId, bookingDate);
    if (overlapsAny(newStart, newEnd, booked)) {
      throw new ApiError(409, "This time slot is no longer available");
    }

    return tx.reservation.create({
      data: {
        clientId,
        staffId,
        serviceId,
        date: bookingDate,
        startTime,
        priceAtBooking: service.price,
        status: "PENDING",
      },
    });
  });

  res.status(201).json({ message: "Reservation created", reservation });
});

export default router;
