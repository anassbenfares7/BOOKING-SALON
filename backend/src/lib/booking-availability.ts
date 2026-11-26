export type MinuteInterval = { start: number; end: number };
export type WorkingHoursMinutes = { start: number; end: number };
export type SlotUnavailableReason =
  | "past"
  | "outside-working-hours"
  | "off-grid"
  | "overlapping-booking";

export const BOOKING_SLOT_STEP_MINUTES = 15;

export function isAppointmentAtOrBeforeNow(date: Date, startMinutes: number, now: Date): boolean {
  const timestamp = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    Math.floor(startMinutes / 60),
    startMinutes % 60
  );
  return timestamp <= now.getTime();
}

export function excludeExpiredIntervals(
  date: Date,
  booked: MinuteInterval[],
  now: Date
): MinuteInterval[] {
  return booked.filter((interval) => !isAppointmentAtOrBeforeNow(date, interval.end, now));
}

export function getSlotUnavailableReason(
  date: Date,
  start: number,
  duration: number,
  workingHours: WorkingHoursMinutes,
  booked: MinuteInterval[],
  now: Date
): SlotUnavailableReason | null {
  if (isAppointmentAtOrBeforeNow(date, start, now)) return "past";
  if (start < workingHours.start || start + duration > workingHours.end) {
    return "outside-working-hours";
  }
  if ((start - workingHours.start) % BOOKING_SLOT_STEP_MINUTES !== 0) return "off-grid";
  if (booked.some((interval) => interval.start < start + duration && interval.end > start)) {
    return "overlapping-booking";
  }
  return null;
}

export function getAvailableSlots(
  date: Date,
  workingHours: WorkingHoursMinutes,
  duration: number,
  booked: MinuteInterval[],
  now: Date
): string[] {
  const slots: string[] = [];
  for (
    let start = workingHours.start;
    start + duration <= workingHours.end;
    start += BOOKING_SLOT_STEP_MINUTES
  ) {
    if (getSlotUnavailableReason(date, start, duration, workingHours, booked, now) !== null) continue;
    const hours = String(Math.floor(start / 60)).padStart(2, "0");
    const minutes = String(start % 60).padStart(2, "0");
    slots.push(`${hours}:${minutes}`);
  }
  return slots;
}
