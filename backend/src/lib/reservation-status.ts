import type { ReservationStatus } from "../generated/prisma/enums.js";

const allowedTransitions: Record<ReservationStatus, readonly ReservationStatus[]> = {
  PENDING: ["CONFIRMED", "CANCELLED"],
  CONFIRMED: ["COMPLETED", "CANCELLED"],
  CANCELLED: [],
  COMPLETED: [],
};

export function canTransitionReservationStatus(
  currentStatus: ReservationStatus,
  nextStatus: ReservationStatus
): boolean {
  return allowedTransitions[currentStatus].includes(nextStatus);
}
