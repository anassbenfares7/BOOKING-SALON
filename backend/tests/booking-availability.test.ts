import assert from "node:assert/strict";
import { test } from "node:test";
import {
  excludeExpiredIntervals,
  getAvailableSlots,
  getSlotUnavailableReason,
  isAppointmentAtOrBeforeNow,
  type MinuteInterval,
  type WorkingHoursMinutes,
} from "../src/lib/booking-availability.js";

const bookingDate = new Date(Date.UTC(2035, 0, 3));
const workingHours: WorkingHoursMinutes = { start: 9 * 60, end: 11 * 60 };

test("compares appointment date and time using UTC", () => {
  assert.equal(
    isAppointmentAtOrBeforeNow(bookingDate, 9 * 60, new Date("2035-01-03T08:59:00.000Z")),
    false
  );
  assert.equal(
    isAppointmentAtOrBeforeNow(bookingDate, 9 * 60, new Date("2035-01-03T09:00:00.000Z")),
    true
  );
  assert.equal(
    isAppointmentAtOrBeforeNow(bookingDate, 23 * 60, new Date("2035-01-04T00:00:00.000Z")),
    true
  );
});

test("drops bookings whose UTC interval has already ended", () => {
  const now = new Date("2035-01-03T09:30:00.000Z");
  const booked: MinuteInterval[] = [
    { start: 8 * 60, end: 9 * 60 },
    { start: 9 * 60 + 15, end: 9 * 60 + 45 },
    { start: 10 * 60, end: 10 * 60 + 30 },
  ];
  assert.deepEqual(excludeExpiredIntervals(bookingDate, booked, now), booked.slice(1));
});

test("generates only future, in-hours slots that do not overlap bookings", () => {
  const booked: MinuteInterval[] = [{ start: 9 * 60 + 30, end: 10 * 60 }];
  const slots = getAvailableSlots(
    bookingDate,
    workingHours,
    30,
    booked,
    new Date("2035-01-03T08:00:00.000Z")
  );
  assert.deepEqual(slots, ["09:00", "10:00", "10:15", "10:30"]);
});

test("returns no slots for a past UTC date", () => {
  const yesterday = new Date(Date.UTC(2035, 0, 2));
  assert.deepEqual(
    getAvailableSlots(yesterday, workingHours, 30, [], new Date("2035-01-03T00:00:00.000Z")),
    []
  );
});

test("validates booking boundaries and the availability slot grid", () => {
  const now = new Date("2035-01-03T08:00:00.000Z");
  const booked: MinuteInterval[] = [{ start: 9 * 60 + 30, end: 10 * 60 }];

  assert.equal(getSlotUnavailableReason(bookingDate, 9 * 60, 30, workingHours, booked, now), null);
  assert.equal(
    getSlotUnavailableReason(bookingDate, 10 * 60 + 30, 30, workingHours, booked, now),
    null
  );
  assert.equal(
    getSlotUnavailableReason(bookingDate, 10 * 60 + 31, 30, workingHours, booked, now),
    "outside-working-hours"
  );
  assert.equal(
    getSlotUnavailableReason(bookingDate, 9 * 60 + 1, 30, workingHours, booked, now),
    "off-grid"
  );
  assert.equal(
    getSlotUnavailableReason(bookingDate, 9 * 60 + 15, 30, workingHours, booked, now),
    "overlapping-booking"
  );
  assert.equal(
    getSlotUnavailableReason(
      bookingDate,
      9 * 60 + 15,
      30,
      workingHours,
      [],
      new Date("2035-01-03T09:15:00.000Z")
    ),
    "past"
  );
});
