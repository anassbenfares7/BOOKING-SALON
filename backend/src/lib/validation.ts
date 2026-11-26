export type ValidationResult<T> =
  | { valid: true; value: T }
  | { valid: false; issues: string[] };

export type RegistrationInput = {
  name: string;
  email: string;
  password: string;
} & (
  | { role: "CLIENT" }
  | { role: "OWNER"; salonName: string; salonAddress: string }
);

export type LoginInput = {
  email: string;
  password: string;
};

export type StaffInput = {
  name: string;
  email: string;
  password: string;
};

export type StaffUpdateInput = {
  name?: string;
  email?: string;
  isActive?: boolean;
};

export type SalonUpdateInput = {
  name?: string;
  address?: string;
};

export type CreateServiceInput = {
  name: string;
  description: string;
  duration: number;
  price: number;
};

export type ServiceInput = {
  name?: string;
  description?: string | null;
  duration?: number;
  price?: number;
};

export type WorkingHoursInput = {
  dayOfWeek: number;
  startTime: string;
  endTime: string;
};

export type WeeklyWorkingHoursInput = {
  workingHours: WorkingHoursInput[];
};

export type ReservationInput = {
  staffId: string;
  serviceId: string;
  date: string;
  startTime: string;
};

export type ReservationListQuery = {
  status?: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  sort: "asc" | "desc";
};

type ReservationStatusFilter = NonNullable<ReservationListQuery["status"]>;

type JsonObject = Record<string, unknown>;

function isJsonObject(value: unknown): value is JsonObject {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function invalid<T>(issues: string[]): ValidationResult<T> {
  return { valid: false, issues };
}

function valid<T>(value: T): ValidationResult<T> {
  return { valid: true, value };
}

function isNonEmptyString(value: unknown): value is string {
  return typeof value === "string" && value.trim().length > 0;
}

function isPositiveInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value > 0;
}

function isDayOfWeek(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 6;
}

function isNonNegativeFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

function isEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

export function isUuid(value: unknown): value is string {
  return typeof value === "string" &&
    /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
}

export function parseTimeMinutes(value: unknown): number | null {
  if (typeof value !== "string") return null;
  const match = /^([01]\d|2[0-3]):([0-5]\d)$/.exec(value);
  if (!match) return null;
  return Number(match[1]) * 60 + Number(match[2]);
}

export function parseDateOnly(value: unknown): Date | null {
  if (typeof value !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(value)) return null;
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime()) || parsed.toISOString().slice(0, 10) !== value) return null;
  return parsed;
}

export function validateRegistrationInput(input: unknown): ValidationResult<RegistrationInput> {
  if (!isJsonObject(input)) return invalid(["Request body must be a JSON object"]);

  const issues: string[] = [];
  const name = isNonEmptyString(input.name) ? input.name.trim() : "";
  const email = isNonEmptyString(input.email) ? input.email.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";

  if (!name) issues.push("name must be a non-empty string");
  if (!email || !isEmail(email)) issues.push("email must be a valid email address");
  if (!password.trim()) issues.push("password must be a non-empty string");
  if (input.role !== "CLIENT" && input.role !== "OWNER") {
    issues.push("role must be CLIENT or OWNER");
  }

  const salonName = isNonEmptyString(input.salonName) ? input.salonName.trim() : "";
  const salonAddress = isNonEmptyString(input.salonAddress) ? input.salonAddress.trim() : "";
  if (input.role === "OWNER" && !salonName) issues.push("salonName must be a non-empty string for owner registration");
  if (input.role === "OWNER" && !salonAddress) issues.push("salonAddress must be a non-empty string for owner registration");

  if (
    issues.length > 0 ||
    (input.role !== "CLIENT" && input.role !== "OWNER")
  ) {
    return invalid(issues);
  }

  if (input.role === "OWNER") {
    if (!salonName || !salonAddress) return invalid(issues);
    return valid({ name, email, password, role: input.role, salonName, salonAddress });
  }
  return valid({ name, email, password, role: input.role });
}

export function validateLoginInput(input: unknown): ValidationResult<LoginInput> {
  if (!isJsonObject(input)) return invalid(["Request body must be a JSON object"]);

  const email = isNonEmptyString(input.email) ? input.email.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const issues: string[] = [];

  if (!email || !isEmail(email)) issues.push("email must be a valid email address");
  if (!password.trim()) issues.push("password must be a non-empty string");
  if (issues.length > 0) return invalid(issues);

  return valid({ email, password });
}

export function validateStaffInput(input: unknown): ValidationResult<StaffInput> {
  if (!isJsonObject(input)) return invalid(["Request body must be a JSON object"]);

  const name = isNonEmptyString(input.name) ? input.name.trim() : "";
  const email = isNonEmptyString(input.email) ? input.email.trim() : "";
  const password = typeof input.password === "string" ? input.password : "";
  const issues: string[] = [];

  if (!name) issues.push("name must be a non-empty string");
  if (!email || !isEmail(email)) issues.push("email must be a valid email address");
  if (!password.trim()) issues.push("password must be a non-empty string");
  if (issues.length > 0) return invalid(issues);

  return valid({ name, email, password });
}

export function validateStaffUpdateInput(input: unknown): ValidationResult<StaffUpdateInput> {
  if (!isJsonObject(input)) return invalid(["Request body must be a JSON object"]);

  const issues: string[] = [];
  const value: StaffUpdateInput = {};
  const hasName = Object.prototype.hasOwnProperty.call(input, "name");
  const hasEmail = Object.prototype.hasOwnProperty.call(input, "email");
  const hasIsActive = Object.prototype.hasOwnProperty.call(input, "isActive");

  if (!hasName && !hasEmail && !hasIsActive) {
    issues.push("At least one staff field must be provided");
  }
  if (hasName) {
    if (!isNonEmptyString(input.name)) issues.push("name must be a non-empty string");
    else value.name = input.name.trim();
  }
  if (hasEmail) {
    if (!isNonEmptyString(input.email) || !isEmail(input.email.trim())) {
      issues.push("email must be a valid email address");
    } else {
      value.email = input.email.trim();
    }
  }
  if (hasIsActive) {
    if (typeof input.isActive !== "boolean") issues.push("isActive must be a boolean");
    else value.isActive = input.isActive;
  }

  return issues.length > 0 ? invalid(issues) : valid(value);
}

export function validateSalonUpdateInput(input: unknown): ValidationResult<SalonUpdateInput> {
  if (!isJsonObject(input)) return invalid(["Request body must be a JSON object"]);

  const issues: string[] = [];
  const value: SalonUpdateInput = {};
  const hasName = Object.prototype.hasOwnProperty.call(input, "name");
  const hasAddress = Object.prototype.hasOwnProperty.call(input, "address");

  if (!hasName && !hasAddress) {
    issues.push("At least one salon field must be provided");
  }
  if (hasName) {
    if (!isNonEmptyString(input.name)) issues.push("name must be a non-empty string");
    else value.name = input.name.trim();
  }
  if (hasAddress) {
    if (!isNonEmptyString(input.address)) issues.push("address must be a non-empty string");
    else value.address = input.address.trim();
  }

  return issues.length > 0 ? invalid(issues) : valid(value);
}

export function validateServiceInput(input: unknown): ValidationResult<CreateServiceInput>;
export function validateServiceInput(input: unknown, partial: true): ValidationResult<ServiceInput>;
export function validateServiceInput(
  input: unknown,
  partial = false
): ValidationResult<CreateServiceInput | ServiceInput> {
  if (!isJsonObject(input)) return invalid(["Request body must be a JSON object"]);

  const issues: string[] = [];
  const value: ServiceInput = {};
  const fields = ["name", "description", "duration", "price"] as const;
  const provided = fields.filter((field) => Object.prototype.hasOwnProperty.call(input, field));

  if (partial && provided.length === 0) {
    issues.push("At least one service field must be provided");
  }

  if (!partial || provided.includes("name")) {
    if (!isNonEmptyString(input.name)) issues.push("name must be a non-empty string");
    else value.name = input.name.trim();
  }

  if (!partial || provided.includes("description")) {
    if (partial && input.description === null) value.description = null;
    else if (!isNonEmptyString(input.description)) issues.push("description must be a non-empty string");
    else value.description = input.description.trim();
  }

  if (!partial || provided.includes("duration")) {
    if (!isPositiveInteger(input.duration)) {
      issues.push("duration must be a positive integer number of minutes");
    } else {
      value.duration = input.duration;
    }
  }

  if (!partial || provided.includes("price")) {
    if (!isNonNegativeFiniteNumber(input.price)) {
      issues.push("price must be a finite non-negative number");
    } else {
      value.price = input.price;
    }
  }

  if (issues.length > 0) return invalid(issues);
  if (partial) return valid(value);

  if (
    typeof value.name !== "string" ||
    typeof value.description !== "string" ||
    typeof value.duration !== "number" ||
    typeof value.price !== "number"
  ) {
    return invalid(["name, description, duration, and price are required"]);
  }
  return valid({
    name: value.name,
    description: value.description,
    duration: value.duration,
    price: value.price,
  });
}

export function validateWorkingHoursInput(input: unknown): ValidationResult<WorkingHoursInput> {
  if (!isJsonObject(input)) return invalid(["Request body must be a JSON object"]);

  const issues: string[] = [];
  const dayOfWeek = input.dayOfWeek;
  const startTime = input.startTime;
  const endTime = input.endTime;
  const startMinutes = parseTimeMinutes(startTime);
  const endMinutes = parseTimeMinutes(endTime);

  if (!isDayOfWeek(dayOfWeek)) {
    issues.push("dayOfWeek must be an integer from 0 to 6");
  }
  if (startMinutes === null) issues.push("startTime must use HH:MM 24-hour format");
  if (endMinutes === null) issues.push("endTime must use HH:MM 24-hour format");
  if (startMinutes !== null && endMinutes !== null && startMinutes >= endMinutes) {
    issues.push("endTime must be later than startTime");
  }

  if (issues.length > 0 || typeof dayOfWeek !== "number" || typeof startTime !== "string" || typeof endTime !== "string") {
    return invalid(issues);
  }

  return valid({ dayOfWeek, startTime, endTime });
}

export function validateWeeklyWorkingHoursInput(
  input: unknown
): ValidationResult<WeeklyWorkingHoursInput> {
  if (!isJsonObject(input)) return invalid(["Request body must be a JSON object"]);
  if (!Array.isArray(input.workingHours)) {
    return invalid(["workingHours must be an array"]);
  }
  if (input.workingHours.length > 7) {
    return invalid(["workingHours cannot contain more than seven days"]);
  }

  const issues: string[] = [];
  const seenDays = new Set<number>();
  const workingHours: WorkingHoursInput[] = [];
  input.workingHours.forEach((entry, index) => {
    const validation = validateWorkingHoursInput(entry);
    if (!validation.valid) {
      issues.push(...validation.issues.map((issue) => `workingHours[${index}]: ${issue}`));
      return;
    }
    if (seenDays.has(validation.value.dayOfWeek)) {
      issues.push(`workingHours[${index}]: dayOfWeek must not be duplicated`);
      return;
    }
    seenDays.add(validation.value.dayOfWeek);
    workingHours.push(validation.value);
  });

  return issues.length > 0 ? invalid(issues) : valid({ workingHours });
}

export function validateReservationInput(input: unknown): ValidationResult<ReservationInput> {
  if (!isJsonObject(input)) return invalid(["Request body must be a JSON object"]);

  const issues: string[] = [];
  const staffId = input.staffId;
  const serviceId = input.serviceId;
  const date = input.date;
  const startTime = input.startTime;

  if (!isUuid(staffId)) issues.push("staffId must be a valid UUID");
  if (!isUuid(serviceId)) issues.push("serviceId must be a valid UUID");
  if (parseDateOnly(date) === null) issues.push("date must be a valid date in YYYY-MM-DD format");
  if (parseTimeMinutes(startTime) === null) issues.push("startTime must use HH:MM 24-hour format");

  if (
    issues.length > 0 ||
    typeof staffId !== "string" ||
    typeof serviceId !== "string" ||
    typeof date !== "string" ||
    typeof startTime !== "string"
  ) {
    return invalid(issues);
  }

  return valid({ staffId, serviceId, date, startTime });
}

export function validateReservationListQuery(input: unknown): ValidationResult<ReservationListQuery> {
  if (!isJsonObject(input)) return invalid(["Query parameters are invalid"]);

  const issues: string[] = [];
  const statuses: readonly ReservationStatusFilter[] = ["PENDING", "CONFIRMED", "CANCELLED", "COMPLETED"];
  const status = input.status;
  const validStatus = statuses.find((candidate) => candidate === status);
  const sort = input.sort === undefined ? "asc" : input.sort;
  const validSort = sort === "asc" || sort === "desc" ? sort : undefined;

  if (status !== undefined && validStatus === undefined) {
    issues.push("status must be PENDING, CONFIRMED, CANCELLED, or COMPLETED");
  }
  if (validSort === undefined) {
    issues.push("sort must be asc or desc");
  }
  if (issues.length > 0) return invalid(issues);

  if (validSort === undefined) return invalid(issues);
  if (validStatus === undefined) return valid({ sort: validSort });
  return valid({ status: validStatus, sort: validSort });
}
