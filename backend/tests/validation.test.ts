import assert from "node:assert/strict";
import { test } from "node:test";
import {
  validateLoginInput,
  validateRegistrationInput,
  validateReservationInput,
  validateReservationListQuery,
  validateSalonUpdateInput,
  validateServiceInput,
  validateStaffInput,
  validateStaffUpdateInput,
  validateWeeklyWorkingHoursInput,
  validateWorkingHoursInput,
} from "../src/lib/validation.js";
import { canTransitionReservationStatus } from "../src/lib/reservation-status.js";

test("validates registration roles, email, and owner salon details", () => {
  const invalidRegistration = validateRegistrationInput({
    name: "Example",
    email: "not-an-email",
    password: "password",
    role: "STAFF",
  });
  assert.equal(invalidRegistration.valid, false);

  const missingSalon = validateRegistrationInput({
    name: "Example Owner",
    email: "owner@example.test",
    password: "password",
    role: "OWNER",
  });
  assert.equal(missingSalon.valid, false);

  const validClient = validateRegistrationInput({
    name: "Example Client",
    email: "Client@Example.test",
    password: "password",
    role: "CLIENT",
  });
  assert.deepEqual(validClient, {
    valid: true,
    value: {
      name: "Example Client",
      email: "Client@Example.test",
      password: "password",
      role: "CLIENT",
    },
  });
});

test("requires valid credentials for login and staff creation", () => {
  assert.equal(validateLoginInput({ email: "bad", password: "secret" }).valid, false);
  assert.equal(
    validateStaffInput({ name: "Staff", email: "staff@example.test", password: 123 }).valid,
    false
  );
  assert.equal(
    validateStaffInput({ name: "Staff", email: "staff@example.test", password: "secret" }).valid,
    true
  );
});

test("validates partial staff profile and activation updates", () => {
  assert.deepEqual(validateStaffUpdateInput({ name: "  Stylist  ", isActive: false }), {
    valid: true,
    value: { name: "Stylist", isActive: false },
  });
  assert.deepEqual(validateStaffUpdateInput({ email: "  stylist@example.test  " }), {
    valid: true,
    value: { email: "stylist@example.test" },
  });
  assert.equal(validateStaffUpdateInput({}).valid, false);
  assert.equal(validateStaffUpdateInput({ name: " " }).valid, false);
  assert.equal(validateStaffUpdateInput({ email: "invalid" }).valid, false);
  assert.equal(validateStaffUpdateInput({ isActive: "false" }).valid, false);
});

test("validates partial salon profile updates", () => {
  assert.deepEqual(validateSalonUpdateInput({ name: "  New Name  " }), {
    valid: true,
    value: { name: "New Name" },
  });
  assert.deepEqual(validateSalonUpdateInput({ address: "  123 Main St  " }), {
    valid: true,
    value: { address: "123 Main St" },
  });
  assert.equal(validateSalonUpdateInput({}).valid, false);
  assert.equal(validateSalonUpdateInput({ ownerId: "another-owner" }).valid, false);
  assert.equal(validateSalonUpdateInput({ name: " " }).valid, false);
  assert.equal(validateSalonUpdateInput({ address: null }).valid, false);
});

test("validates service duration and finite non-negative prices", () => {
  const service = { name: "Cut", description: "Haircut", duration: 30, price: 0 };
  assert.equal(validateServiceInput(service).valid, true);
  assert.equal(validateServiceInput({ ...service, duration: 0 }).valid, false);
  assert.equal(validateServiceInput({ ...service, duration: 30.5 }).valid, false);
  assert.equal(validateServiceInput({ ...service, price: -1 }).valid, false);
  assert.equal(validateServiceInput({ ...service, price: Number.POSITIVE_INFINITY }).valid, false);
  assert.equal(validateServiceInput({}, true).valid, false);
  assert.deepEqual(validateServiceInput({ description: null }, true), {
    valid: true,
    value: { description: null },
  });
});

test("validates working-hour day and time boundaries", () => {
  assert.equal(
    validateWorkingHoursInput({ dayOfWeek: 7, startTime: "09:00", endTime: "17:00" }).valid,
    false
  );
  assert.equal(
    validateWorkingHoursInput({ dayOfWeek: 1, startTime: "9:00", endTime: "17:00" }).valid,
    false
  );
  assert.equal(
    validateWorkingHoursInput({ dayOfWeek: 1, startTime: "17:00", endTime: "09:00" }).valid,
    false
  );
  assert.equal(
    validateWorkingHoursInput({ dayOfWeek: 1, startTime: "09:00", endTime: "17:00" }).valid,
    true
  );
});

test("validates complete weekly working-hour schedules", () => {
  const schedule = [
    { dayOfWeek: 1, startTime: "09:00", endTime: "17:00" },
    { dayOfWeek: 3, startTime: "10:00", endTime: "18:00" },
  ];
  assert.deepEqual(validateWeeklyWorkingHoursInput({ workingHours: schedule }), {
    valid: true,
    value: { workingHours: schedule },
  });
  assert.deepEqual(validateWeeklyWorkingHoursInput({ workingHours: [] }), {
    valid: true,
    value: { workingHours: [] },
  });
  assert.equal(validateWeeklyWorkingHoursInput({}).valid, false);
  assert.equal(
    validateWeeklyWorkingHoursInput({
      workingHours: [schedule[0], { ...schedule[0], startTime: "12:00" }],
    }).valid,
    false
  );
  assert.equal(
    validateWeeklyWorkingHoursInput({
      workingHours: [{ dayOfWeek: 7, startTime: "09:00", endTime: "17:00" }],
    }).valid,
    false
  );
  assert.equal(
    validateWeeklyWorkingHoursInput({
      workingHours: [{ dayOfWeek: 2, startTime: "17:00", endTime: "09:00" }],
    }).valid,
    false
  );
});

test("validates reservation IDs, date, and start time", () => {
  const reservation = {
    staffId: "123e4567-e89b-12d3-a456-426614174000",
    serviceId: "123e4567-e89b-12d3-a456-426614174001",
    date: "2026-11-27",
    startTime: "09:15",
  };
  assert.equal(validateReservationInput(reservation).valid, true);
  assert.equal(validateReservationInput({ ...reservation, staffId: "staff" }).valid, false);
  assert.equal(validateReservationInput({ ...reservation, date: "2026-02-30" }).valid, false);
  assert.equal(validateReservationInput({ ...reservation, startTime: "24:00" }).valid, false);
});

test("validates reservation history filters and defaults to ascending order", () => {
  assert.deepEqual(validateReservationListQuery({}), {
    valid: true,
    value: { sort: "asc" },
  });
  assert.deepEqual(validateReservationListQuery({ status: "CONFIRMED", sort: "desc" }), {
    valid: true,
    value: { status: "CONFIRMED", sort: "desc" },
  });
  assert.equal(validateReservationListQuery({ status: "confirmed" }).valid, false);
  assert.equal(validateReservationListQuery({ sort: "latest" }).valid, false);
  assert.equal(validateReservationListQuery({ sort: ["asc", "desc"] }).valid, false);
});

test("allows only valid reservation status transitions", () => {
  assert.equal(canTransitionReservationStatus("PENDING", "CONFIRMED"), true);
  assert.equal(canTransitionReservationStatus("PENDING", "CANCELLED"), true);
  assert.equal(canTransitionReservationStatus("CONFIRMED", "COMPLETED"), true);
  assert.equal(canTransitionReservationStatus("CONFIRMED", "CANCELLED"), true);
  assert.equal(canTransitionReservationStatus("PENDING", "COMPLETED"), false);
  assert.equal(canTransitionReservationStatus("CONFIRMED", "PENDING"), false);
  assert.equal(canTransitionReservationStatus("CANCELLED", "PENDING"), false);
  assert.equal(canTransitionReservationStatus("CANCELLED", "CONFIRMED"), false);
  assert.equal(canTransitionReservationStatus("CANCELLED", "CANCELLED"), false);
  assert.equal(canTransitionReservationStatus("COMPLETED", "PENDING"), false);
  assert.equal(canTransitionReservationStatus("COMPLETED", "CONFIRMED"), false);
  assert.equal(canTransitionReservationStatus("COMPLETED", "CANCELLED"), false);
  assert.equal(canTransitionReservationStatus("COMPLETED", "COMPLETED"), false);
});
