const API_URL = (
  import.meta.env.VITE_API_URL?.trim() ||
  (import.meta.env.DEV ? "http://localhost:5000" : "/api")
).replace(/\/$/, "");

export type User = {
  id: string;
  name: string;
  email: string;
  role: "CLIENT" | "STAFF" | "OWNER";
};

export type Service = {
  id: string;
  name: string;
  description: string | null;
  price: string | number;
  duration: number;
};

export type Salon = {
  id: string;
  name: string;
  address: string;
  staff: { id: string; name: string; email?: string; isActive?: boolean }[];
  services: Service[];
};

export type Reservation = {
  id: string;
  date: string;
  startTime: string;
  priceAtBooking: string | number;
  status: "PENDING" | "CONFIRMED" | "CANCELLED" | "COMPLETED";
  client?: { id: string; name: string };
  staff: { id: string; name: string };
  service: {
    id: string;
    name: string;
    duration: number;
    salon: { id: string; name: string; address: string };
  };
};

export type StaffMember = {
  id: string;
  name: string;
  email: string;
  isActive: boolean;
};

export type WorkingHour = {
  id?: string;
  dayOfWeek: number;
  startTime: string;
  endTime: string;
};

type ApiOptions = Omit<RequestInit, "body"> & { body?: unknown };

export async function api<T>(path: string, options: ApiOptions = {}): Promise<T> {
  const response = await fetch(`${API_URL}${path}`, {
    ...options,
    credentials: "include",
    headers: {
      Accept: "application/json",
      ...(options.body === undefined ? {} : { "Content-Type": "application/json" }),
      ...options.headers,
    },
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });

  const payload: unknown = await response.json().catch(() => ({}));
  if (!response.ok) {
    const message =
      typeof payload === "object" && payload !== null && "error" in payload &&
      typeof payload.error === "string"
        ? payload.error
        : `Request failed (${response.status})`;
    throw new Error(message);
  }
  return payload as T;
}

export function formatPrice(price: string | number): string {
  return new Intl.NumberFormat("fr-MA", { style: "currency", currency: "MAD", maximumFractionDigits: 0 })
    .format(Number(price));
}

export function parseUtcDate(date: string): Date {
  return new Date(`${date.slice(0, 10)}T00:00:00Z`);
}

export function formatDate(date: string): string {
  return new Intl.DateTimeFormat(undefined, {
    weekday: "short",
    month: "short",
    day: "numeric",
    timeZone: "UTC",
  }).format(parseUtcDate(date));
}
