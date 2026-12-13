/// <reference path="../types/express.d.ts" />

import { Router } from "express";
import { prisma } from "../lib/prisma.js";
import type { Prisma } from "../generated/prisma/client.js";
import { requireAuth } from "../middleware/auth.middleware.js";
import { requireRole } from "../middleware/role.middleware.js";
import { sendValidationError } from "../lib/http.js";
import { ApiError } from "../middleware/error.middleware.js";
import { canTransitionReservationStatus } from "../lib/reservation-status.js";
import {
  BOOKING_SLOT_STEP_MINUTES,
  excludeExpiredIntervals,
  getAvailableSlots,
  getSlotUnavailableReason,
  isAppointmentAtOrBeforeNow,
  type MinuteInterval,
} from "../lib/booking-availability.js";
import {
  isUuid,
  parseDateOnly,
  parseTimeMinutes,
  validateReservationListQuery,
  validateReservationInput,
} from "../lib/validation.js";

const router = Router();

const managedReservationSelect = {
  id: true,
  date: true,
  startTime: true,
  priceAtBooking: true,
  status: true,
  createdAt: true,
  client: { select: { id: true, name: true } },
  staff: { select: { id: true, name: true } },
  service: {
    select: {
      id: true,
      name: true,
      description: true,
      duration: true,
      salon: { select: { id: true, name: true, address: true } },
    },
  },
} satisfies Prisma.ReservationSelect;

async function getBookingContext(staffId: string, serviceId: string, bookingDate: Date) {
  const [staff, service, hours] = await Promise.all([
    prisma.user.findUnique({
      where: { id: staffId },
      select: { role: true, salonId: true, isActive: true },
    }),
    prisma.service.findUnique({ where: { id: serviceId } }),
    prisma.workingHours.findUnique({
      where: { staffId_dayOfWeek: { staffId, dayOfWeek: bookingDate.getUTCDay() } },
    }),
  ]);

  if (!staff || staff.role !== "STAFF" || !staff.isActive) {
    throw new ApiError(404, "Staff member not found");
  }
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
): Promise<MinuteInterval[]> {
  const reservations = await db.reservation.findMany({
    where: { staffId, date: bookingDate, status: { in: ["PENDING", "CONFIRMED"] } },
    select: { startTime: true, service: { select: { duration: true } } },
  });

  return reservations.map((reservation) => {
    const start = parseTimeMinutes(reservation.startTime);
    if (start === null) throw new Error("Invalid reservation time stored in database");
    return { start, end: start + reservation.service.duration };
  });
}

export async function findAvailableSlots(staffId: string, serviceId: string, date: string) {
  const bookingDate = parseDateOnly(date);
  if (!bookingDate) throw new ApiError(400, "date must be a valid date in YYYY-MM-DD format");

  const { service, workingHours } = await getBookingContext(staffId, serviceId, bookingDate);
  if (!workingHours) return [];

  const intervals = await getBookedIntervals(prisma, staffId, bookingDate);
  return getAvailableSlots(
    bookingDate,
    workingHours,
    service.duration,
    excludeExpiredIntervals(bookingDate, intervals, new Date()),
    new Date()
  );
}

function throwForUnavailableSlot(reason: ReturnType<typeof getSlotUnavailableReason>): void {
  switch (reason) {
    case "past":
      throw new ApiError(400, "Cannot book a time in the past");
    case "outside-working-hours":
      throw new ApiError(400, "Outside this staff member's working hours");
    case "off-grid":
      throw new ApiError(
        400,
        `Start time must align with ${BOOKING_SLOT_STEP_MINUTES}-minute booking slots`
      );
    case "overlapping-booking":
      throw new ApiError(409, "This time slot is no longer available");
  }
}

router.get("/availability", async (req, res) => {
  const { staffId, serviceId, date } = req.query;
  const issues: string[] = [];

  if (!isUuid(staffId)) issues.push("staffId must be a valid UUID");
  if (!isUuid(serviceId)) issues.push("serviceId must be a valid UUID");
  if (parseDateOnly(date) === null) issues.push("date must be a valid date in YYYY-MM-DD format");
  if (issues.length > 0) return sendValidationError(res, issues);

  if (typeof staffId !== "string" || typeof serviceId !== "string" || typeof date !== "string") {
    return sendValidationError(res, ["staffId, serviceId, and date are required"]);
  }

  const slots = await findAvailableSlots(staffId, serviceId, date);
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

async function respondWithManagedReservations(
  req: import("express").Request,
  res: import("express").Response,
  scope: Prisma.ReservationWhereInput
) {
  const validation = validateReservationListQuery(req.query);
  if (!validation.valid) return sendValidationError(res, validation.issues);
  const { status, sort } = validation.value;

  const reservations = await prisma.reservation.findMany({
    where: { ...scope, ...(status ? { status } : {}) },
    orderBy: [{ date: sort }, { startTime: sort }, { createdAt: "desc" }],
    select: managedReservationSelect,
  });
  return res.json({ reservations });
}

router.get("/owner/reservations", requireAuth, requireRole("OWNER"), async (req, res) => {
  if (!req.salonId) {
    return res.status(400).json({ error: "No salon found for this account" });
  }
  return respondWithManagedReservations(req, res, {
    service: { is: { salonId: req.salonId } },
  });
});

router.get("/staff/reservations", requireAuth, requireRole("STAFF"), async (req, res) => {
  if (!req.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }
  return respondWithManagedReservations(req, res, { staffId: req.userId });
});

function getManagerScope(
  userId: string,
  userRole: string,
  salonId: string | null
): Prisma.ReservationWhereInput {
  if (userRole === "OWNER" && salonId) {
    return { service: { is: { salonId } } };
  }
  return { staffId: userId };
}

async function transitionReservationStatus(
  id: string,
  nextStatus: "CONFIRMED" | "COMPLETED" | "CANCELLED",
  scope: Prisma.ReservationWhereInput
) {
  const where = { id, ...scope };
  const reservation = await prisma.reservation.findFirst({
    where,
    select: { status: true },
  });
  if (!reservation) {
    throw new ApiError(404, "Reservation not found");
  }
  if (!canTransitionReservationStatus(reservation.status, nextStatus)) {
    if (nextStatus === "CANCELLED" && reservation.status === "CANCELLED") {
      throw new ApiError(409, "Reservation is already cancelled");
    }
    if (nextStatus === "CANCELLED" && reservation.status === "COMPLETED") {
      throw new ApiError(409, "Completed reservations cannot be cancelled");
    }
    throw new ApiError(
      409,
      `Reservation cannot transition from ${reservation.status} to ${nextStatus}`
    );
  }

  const result = await prisma.reservation.updateMany({
    where: {
      ...where,
      status: reservation.status,
    },
    data: { status: nextStatus },
  });
  if (result.count !== 1) {
    throw new ApiError(409, "Reservation status changed; reload and try again");
  }
  return { id, status: nextStatus };
}

router.patch("/reservations/:id/confirm", requireAuth, requireRole("OWNER", "STAFF"), async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) return sendValidationError(res, ["id must be a valid UUID"]);
  if (!req.userId || !req.userRole) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const reservation = await transitionReservationStatus(
    id,
    "CONFIRMED",
    getManagerScope(req.userId, req.userRole, req.salonId ?? null)
  );
  return res.json({ message: "Reservation confirmed", reservation });
});

router.patch("/reservations/:id/complete", requireAuth, requireRole("OWNER", "STAFF"), async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) return sendValidationError(res, ["id must be a valid UUID"]);
  if (!req.userId || !req.userRole) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const reservation = await transitionReservationStatus(
    id,
    "COMPLETED",
    getManagerScope(req.userId, req.userRole, req.salonId ?? null)
  );
  return res.json({ message: "Reservation completed", reservation });
});

router.patch("/reservations/:id/cancel", requireAuth, async (req, res) => {
  const { id } = req.params;
  if (!isUuid(id)) {
    return sendValidationError(res, ["id must be a valid UUID"]);
  }
  if (!req.userId) {
    return res.status(401).json({ error: "Not authenticated" });
  }

  const reservation = await prisma.reservation.findUnique({
    where: { id },
    select: {
      id: true,
      date: true,
      startTime: true,
      status: true,
      clientId: true,
      staffId: true,
      service: { select: { salonId: true } },
    },
  });
  if (!reservation) {
    return res.status(404).json({ error: "Reservation not found" });
  }
  const isClient = req.userRole === "CLIENT" && reservation.clientId === req.userId;
  const isOwner = req.userRole === "OWNER" && Boolean(req.salonId) && reservation.service.salonId === req.salonId;
  const isAssignedStaff = req.userRole === "STAFF" && reservation.staffId === req.userId;
  if (!isClient && !isOwner && !isAssignedStaff) {
    return res.status(404).json({ error: "Reservation not found" });
  }

  if (isClient) {
    const appointmentStart = parseTimeMinutes(reservation.startTime);
    if (appointmentStart === null) {
      throw new Error("Invalid reservation time stored in database");
    }
    if (isAppointmentAtOrBeforeNow(reservation.date, appointmentStart, new Date())) {
      throw new ApiError(400, "Past reservations cannot be cancelled");
    }
  }

  let scope: Prisma.ReservationWhereInput;
  if (isClient) {
    scope = { clientId: req.userId };
  } else if (isAssignedStaff) {
    scope = { staffId: req.userId };
  } else if (isOwner && req.salonId) {
    scope = { service: { is: { salonId: req.salonId } } };
  } else {
    return res.status(404).json({ error: "Reservation not found" });
  }
  const cancelledReservation = await transitionReservationStatus(id, "CANCELLED", scope);

  return res.json({
    message: "Reservation cancelled",
    reservation: cancelledReservation,
  });
});

router.post("/reservations", requireAuth, requireRole("CLIENT"), async (req, res) => {
  const validation = validateReservationInput(req.body);
  if (!validation.valid) return sendValidationError(res, validation.issues);

  const rawIdempotencyKey = req.header("Idempotency-Key");
  const idempotencyKey = rawIdempotencyKey?.trim();
  if (rawIdempotencyKey !== undefined && (!idempotencyKey || !/^[A-Za-z0-9._:-]{8,128}$/.test(idempotencyKey))) {
    return sendValidationError(res, ["Idempotency-Key must be 8-128 letters, digits, dots, underscores, colons, or hyphens"]);
  }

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
  const validBookingDate = bookingDate;

  async function findIdempotentReservation(db: Prisma.TransactionClient | typeof prisma) {
    if (!idempotencyKey) return null;
    const existing = await db.reservation.findUnique({
      where: { clientId_idempotencyKey: { clientId, idempotencyKey } },
    });
    if (
      existing &&
      (existing.staffId !== staffId ||
        existing.serviceId !== serviceId ||
      existing.date.getTime() !== validBookingDate.getTime() ||
        existing.startTime !== startTime)
    ) {
      throw new ApiError(409, "Idempotency-Key was already used for a different booking");
    }
    return existing;
  }

  const previousAttempt = await findIdempotentReservation(prisma);
  if (previousAttempt) {
    return res.status(200).json({ message: "Reservation already created", reservation: previousAttempt });
  }

  if (isAppointmentAtOrBeforeNow(validBookingDate, newStart, new Date())) {
    return res.status(400).json({ error: "Cannot book a time in the past" });
  }

  const { service, workingHours } = await getBookingContext(staffId, serviceId, validBookingDate);
  if (!workingHours) {
    throw new ApiError(400, "This staff member does not work on this day");
  }
  throwForUnavailableSlot(
    getSlotUnavailableReason(validBookingDate, newStart, service.duration, workingHours, [], new Date())
  );

  const reservation = await prisma.$transaction(async (tx) => {
    if (idempotencyKey) {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`idempotency:${clientId}:${idempotencyKey}`}))`;
    }
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${staffId}))`;

    const existing = await findIdempotentReservation(tx);
    if (existing) return { reservation: existing, replayed: true };

    const fetchedIntervals = await getBookedIntervals(tx, staffId, validBookingDate);
    const now = new Date();
    const booked = excludeExpiredIntervals(bookingDate, fetchedIntervals, now);
    throwForUnavailableSlot(
      getSlotUnavailableReason(validBookingDate, newStart, service.duration, workingHours, booked, now)
    );

    const created = await tx.reservation.create({
      data: {
        clientId,
        staffId,
        serviceId,
        date: validBookingDate,
        startTime,
        priceAtBooking: service.price,
        status: "PENDING",
        ...(idempotencyKey ? { idempotencyKey } : {}),
      },
    });
    return { reservation: created, replayed: false };
  });

  res.status(reservation.replayed ? 200 : 201).json({
    message: reservation.replayed ? "Reservation already created" : "Reservation created",
    reservation: reservation.reservation,
  });
});

export default router;
