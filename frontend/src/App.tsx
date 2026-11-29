import { useCallback, useEffect, useState, type FormEvent, type ReactNode } from "react";
import {
  api,
  formatDate,
  formatPrice,
  parseUtcDate,
  type Reservation,
  type Salon,
  type Service,
  type StaffMember,
  type User,
  type WorkingHour,
} from "./api";
import AssistantPage from "./AssistantPage";
import "./App.css";

type SessionState = User | null;
type Action = (path: string, method: string, body?: unknown, message?: string) => Promise<boolean>;

const TODAY_UTC = new Date().toISOString().slice(0, 10);

function usePathname() {
  const [pathname, setPathname] = useState(window.location.pathname);

  useEffect(() => {
    const onPopState = () => setPathname(window.location.pathname);
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const link = target.closest<HTMLAnchorElement>("a[data-route]");
      if (!link || link.origin !== window.location.origin || event.metaKey || event.ctrlKey) return;
      event.preventDefault();
      window.history.pushState({}, "", link.pathname);
      setPathname(link.pathname);
      window.scrollTo({ top: 0, behavior: "smooth" });
    };
    window.addEventListener("popstate", onPopState);
    document.addEventListener("click", onClick);
    return () => {
      window.removeEventListener("popstate", onPopState);
      document.removeEventListener("click", onClick);
    };
  }, []);

  const navigate = useCallback((path: string) => {
    window.history.pushState({}, "", path);
    setPathname(path);
    window.scrollTo({ top: 0, behavior: "smooth" });
  }, []);

  return { pathname, navigate };
}

function Button({
  children,
  variant = "primary",
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "outline" | "quiet" }) {
  return <button className={`button button-${variant}`} {...props}>{children}</button>;
}

function StatusPill({ status }: { status: Reservation["status"] }) {
  return <span className={`status status-${status.toLowerCase()}`}>{status.toLowerCase()}</span>;
}

function Notice({ children, tone = "error" }: { children: ReactNode; tone?: "error" | "success" }) {
  return <div className={`notice notice-${tone}`} role="status">{children}</div>;
}

function Shell({
  children,
  user,
  navigate,
  onLogout,
  globalError,
}: {
  children: ReactNode;
  user: SessionState;
  navigate: (path: string) => void;
  onLogout: () => void;
  globalError: string;
}) {
  return (
    <>
      <header className="topbar">
        <a className="brand" href="/" data-route aria-label="Serein home">
          <span className="brand-mark">s</span>
          <span>serein<span className="brand-dot">.</span></span>
        </a>
        <nav className="topnav" aria-label="Main navigation">
          <a href="/#salons" data-route>Explore salons</a>
          {user ? (
            <>
              {user.role === "CLIENT" && <button className="nav-link" onClick={() => navigate("/assistant")}>Ask Serein</button>}
              <button className="nav-link" onClick={() => navigate("/dashboard")}>My space</button>
              <button className="button button-outline button-small" onClick={onLogout}>Sign out</button>
            </>
          ) : (
            <>
              <a href="/login" data-route>Log in</a>
              <Button onClick={() => navigate("/register")}>Get started <span aria-hidden="true">↗</span></Button>
            </>
          )}
        </nav>
      </header>
      <main>{globalError && <div className="wrap"><Notice>{globalError}</Notice></div>}{children}</main>
      <footer className="footer">
        <a className="brand" href="/" data-route><span className="brand-mark">s</span><span>serein<span className="brand-dot">.</span></span></a>
        <span>Thoughtful appointments, beautifully simple.</span>
        <span>Made for your next good hair day.</span>
      </footer>
    </>
  );
}

function HomePage({
  salons,
  loading,
  error,
  user,
  navigate,
}: {
  salons: Salon[];
  loading: boolean;
  error: string;
  user: SessionState;
  navigate: (path: string) => void;
}) {
  return (
    <>
      <section className="hero wrap">
        <div className="hero-copy">
          <div className="eyebrow"><span className="eyebrow-line" /> YOUR TIME, WELL SPENT</div>
          <h1>A little more<br />you time<span className="accent">.</span></h1>
          <p>Find your new favorite salon. Choose your service, your stylist, and a time that feels right.</p>
          <div className="hero-actions">
            <Button onClick={() => document.getElementById("salons")?.scrollIntoView({ behavior: "smooth" })}>
              Find your salon <span aria-hidden="true">↓</span>
            </Button>
            {!user && <a className="text-link" href="/register" data-route>Own a salon? Join us <span>↗</span></a>}
          </div>
          <div className="hero-note"><span className="sparkle">✳</span> A better way to book the care you deserve</div>
        </div>
        <div className="hero-art" aria-label="Salon booking illustration">
          <div className="art-orbit orbit-one" />
          <div className="art-orbit orbit-two" />
          <div className="art-sun" />
          <div className="art-leaf leaf-one" />
          <div className="art-leaf leaf-two" />
          <div className="art-stem" />
          <div className="art-card">
            <div className="art-card-label">YOUR NEXT APPOINTMENT</div>
            <div className="art-date">A fresh start<span>.</span></div>
            <div className="art-card-rule" />
            <div className="art-card-row"><span className="art-avatar">✳</span><span><b>Atelier Olive</b><small>Cut &amp; finish · 45 min</small></span><span className="art-check">✓</span></div>
          </div>
          <div className="art-caption">beautifully booked</div>
        </div>
        <div className="hero-index">01 — FIND · BOOK · GLOW</div>
      </section>

      <section className="intro-strip">
        <div className="wrap intro-inner">
          <span>GOOD HAIR DAYS START HERE</span>
          <p>Discover local talent, with time saved for the good stuff.</p>
          <span className="intro-star">✳</span>
        </div>
      </section>

      <section className="salons-section wrap" id="salons">
        <div className="section-heading">
          <div>
            <div className="eyebrow"><span className="eyebrow-line" /> THE NEIGHBORHOOD EDIT</div>
            <h2>Find your <em>place.</em></h2>
          </div>
          <p>Meet the people who make every visit feel like your own.</p>
        </div>
        {error && <Notice>{error}</Notice>}
        {loading ? (
          <div className="loading-grid" aria-label="Loading salons"><span /><span /><span /></div>
        ) : salons.length === 0 ? (
          <div className="empty-state"><span className="empty-icon">✳</span><h3>Your next favorite is on its way.</h3><p>There are no salons listed just yet. Check back soon.</p></div>
        ) : (
          <div className="salon-grid">
            {salons.map((salon, index) => (
              <article className={`salon-card salon-card-${index % 3}`} key={salon.id}>
                <button className="salon-card-image" onClick={() => navigate(`/salons/${salon.id}`)} aria-label={`View ${salon.name}`}>
                  <span className="salon-card-number">0{index + 1}</span>
                  <span className="salon-card-decoration">{index % 3 === 1 ? "◌" : "✳"}</span>
                  <span className="salon-card-arrow">↗</span>
                </button>
                <div className="salon-card-body">
                  <span className="card-kicker">{salon.services.length} SERVICES · {salon.staff.length} STYLISTS</span>
                  <h3>{salon.name}</h3>
                  <p>{salon.address}</p>
                  <button className="text-link" onClick={() => navigate(`/salons/${salon.id}`)}>Explore salon <span>→</span></button>
                </div>
              </article>
            ))}
          </div>
        )}
      </section>
      <section className="closing-band">
        <span className="closing-decoration">✳</span>
        <p>Make room for a little <em>you.</em></p>
        <a href="#salons" className="closing-link">Find a chair <span>↗</span></a>
      </section>
    </>
  );
}

function SalonPage({
  salonId,
  user,
  navigate,
  onReservation,
}: {
  salonId: string;
  user: SessionState;
  navigate: (path: string) => void;
  onReservation: () => void;
}) {
  const [result, setResult] = useState<{ id: string; salon?: Salon; error?: string } | null>(null);

  useEffect(() => {
    let active = true;
    api<{ salon: Salon }>(`/salons/${salonId}`)
      .then(({ salon: found }) => {
        if (active) {
          setResult({ id: salonId, salon: found });
        }
      })
      .catch((cause: Error) => { if (active) setResult({ id: salonId, error: cause.message }); });
    return () => { active = false; };
  }, [salonId]);

  const loading = result?.id !== salonId;
  if (loading) return <div className="wrap page-state">Loading salon details...</div>;
  const salon = result?.salon;
  if (!salon) return <div className="wrap page-state"><Notice>{result?.error || "Salon not found"}</Notice><a className="text-link" href="/" data-route>← Back to salons</a></div>;

  return (
    <section className="salon-detail wrap">
      <a className="back-link" href="/" data-route>← All salons</a>
      <div className="detail-hero">
        <div className="detail-art"><span>✳</span><small>YOUR LOCAL BEAUTY SPOT</small></div>
        <div className="detail-copy">
          <div className="eyebrow"><span className="eyebrow-line" /> SALON PROFILE</div>
          <h1>{salon.name}<span className="accent">.</span></h1>
          <p>{salon.address}</p>
          <div className="detail-stats"><span><b>{salon.services.length}</b> services</span><span><b>{salon.staff.length}</b> stylists</span></div>
        </div>
      </div>
      <div className="detail-columns">
        <section>
          <div className="section-label">THE MENU <span>{salon.services.length} ITEMS</span></div>
          {salon.services.length ? salon.services.map((service) => (
            <div className="menu-row" key={service.id}>
              <div><h3>{service.name}</h3><p>{service.description || "A little time for yourself."}</p><small>{service.duration} MIN</small></div>
              <strong>{formatPrice(service.price)}</strong>
            </div>
          )) : <p className="muted">No services listed yet.</p>}
        </section>
        <aside className="booking-card">
          <div className="booking-card-top"><span className="booking-card-icon">✳</span><span>MAKE IT YOURS</span></div>
          <h2>Ready for a<br /><em>reset?</em></h2>
          <p>Choose your service, stylist, and a time that works for you.</p>
          {user?.role === "CLIENT" ? (
            <BookingForm salon={salon} onReservation={onReservation} />
          ) : user ? (
            <Notice>Booking is available to client accounts.</Notice>
          ) : (
            <Button onClick={() => navigate("/login")}>Log in to book <span>↗</span></Button>
          )}
        </aside>
      </div>
    </section>
  );
}

function BookingForm({ salon, onReservation }: { salon: Salon; onReservation: () => void }) {
  const initialDate = TODAY_UTC;
  const [serviceId, setServiceId] = useState(salon.services[0]?.id ?? "");
  const [staffId, setStaffId] = useState(salon.staff[0]?.id ?? "");
  const [date, setDate] = useState(initialDate);
  const [slots, setSlots] = useState<string[]>([]);
  const [selectedTime, setSelectedTime] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [busy, setBusy] = useState(false);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());

  async function checkAvailability() {
    if (!serviceId || !staffId || !date) {
      setError("Choose a service, stylist, and date first.");
      return;
    }
    setBusy(true);
    setError("");
    setSuccess("");
    setSelectedTime("");
    try {
      const query = new URLSearchParams({ serviceId, staffId, date });
      const result = await api<{ slots: string[] }>(`/availability?${query}`);
      setSlots(result.slots);
      if (!result.slots.length) setError("No times available on this date. Try another day.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not check availability.");
    } finally {
      setBusy(false);
    }
  }

  async function book() {
    if (!selectedTime) return;
    setBusy(true);
    setError("");
    try {
      await api("/reservations", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: { staffId, serviceId, date, startTime: selectedTime },
      });
      setSuccess(`Your request for ${formatDate(date)} at ${selectedTime} UTC was sent.`);
      setSlots([]);
      setSelectedTime("");
      setIdempotencyKey(crypto.randomUUID());
      onReservation();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Booking could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="booking-form">
      {!salon.services.length || !salon.staff.length ? (
        <Notice>This salon needs to add services and active stylists before accepting bookings.</Notice>
      ) : (
        <>
          <label>Service<select value={serviceId} onChange={(event) => { setServiceId(event.target.value); setSlots([]); setSelectedTime(""); setIdempotencyKey(crypto.randomUUID()); }}>
            {salon.services.map((service) => <option value={service.id} key={service.id}>{service.name} · {service.duration} min</option>)}
          </select></label>
          <label>Stylist<select value={staffId} onChange={(event) => { setStaffId(event.target.value); setSlots([]); setSelectedTime(""); setIdempotencyKey(crypto.randomUUID()); }}>
            {salon.staff.map((staff) => <option value={staff.id} key={staff.id}>{staff.name}</option>)}
          </select></label>
          <label>Date<input type="date" value={date} min={TODAY_UTC} onChange={(event) => { setDate(event.target.value); setSlots([]); setSelectedTime(""); setIdempotencyKey(crypto.randomUUID()); }} /></label>
          <Button variant="outline" onClick={checkAvailability} disabled={busy}>{busy ? "Checking..." : "Show available times"}</Button>
          {slots.length > 0 && <div className="slot-grid" aria-label="Available appointment times">
            {slots.map((slot) => <button key={slot} className={`slot-button ${selectedTime === slot ? "selected" : ""}`} onClick={() => { if (selectedTime !== slot) setIdempotencyKey(crypto.randomUUID()); setSelectedTime(slot); }}>{slot}</button>)}
          </div>}
          {selectedTime && <Button onClick={book} disabled={busy}>{busy ? "Sending request..." : `Request ${selectedTime} UTC`}</Button>}
        </>
      )}
      {error && <Notice>{error}</Notice>}
      {success && <Notice tone="success">{success}</Notice>}
    </div>
  );
}

function AuthPage({ mode, onAuthenticated }: { mode: "login" | "register"; onAuthenticated: (user: User) => void }) {
  const [role, setRole] = useState<"CLIENT" | "OWNER">("CLIENT");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setBusy(true);
    const form = new FormData(event.currentTarget);
    const body: Record<string, string> = {
      email: String(form.get("email") ?? ""),
      password: String(form.get("password") ?? ""),
    };
    if (mode === "register") {
      body.name = String(form.get("name") ?? "");
      body.role = role;
      if (role === "OWNER") {
        body.salonName = String(form.get("salonName") ?? "");
        body.salonAddress = String(form.get("salonAddress") ?? "");
      }
    }
    try {
      const result = await api<{ user: User }>(`/auth/${mode}`, { method: "POST", body });
      onAuthenticated(result.user);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Please check your details and try again.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="auth-page wrap">
      <div className="auth-aside">
        <div className="eyebrow"><span className="eyebrow-line" /> A LITTLE TIME FOR YOU</div>
        <h1>Your next<br />good day<span className="accent">.</span></h1>
        <p>Find the right chair, the right hands, and a time that is all yours.</p>
        <div className="auth-aside-mark">✳</div>
      </div>
      <form className="auth-card" onSubmit={submit}>
        <div className="eyebrow">{mode === "login" ? "WELCOME BACK" : "COME ON IN"}</div>
        <h2>{mode === "login" ? "Good to see you." : "Let's get started."}</h2>
        <p className="muted">{mode === "login" ? "Sign in to pick up where you left off." : "Create your account in just a moment."}</p>
        {mode === "register" && <div className="role-toggle" aria-label="Account type">
          <button type="button" className={role === "CLIENT" ? "active" : ""} onClick={() => setRole("CLIENT")}>I'm booking</button>
          <button type="button" className={role === "OWNER" ? "active" : ""} onClick={() => setRole("OWNER")}>I own a salon</button>
        </div>}
        {mode === "register" && <label>Your name<input name="name" autoComplete="name" required placeholder="Your full name" /></label>}
        <label>Email address<input name="email" type="email" autoComplete="email" required placeholder="you@example.com" /></label>
        <label>Password<input name="password" type="password" autoComplete={mode === "login" ? "current-password" : "new-password"} required minLength={8} placeholder="At least 8 characters" /></label>
        {mode === "register" && role === "OWNER" && <>
          <label>Salon name<input name="salonName" required placeholder="Your salon" /></label>
          <label>Salon address<input name="salonAddress" required placeholder="Street, city" /></label>
        </>}
        {error && <Notice>{error}</Notice>}
        <Button type="submit" disabled={busy}>{busy ? "One moment..." : mode === "login" ? "Sign in" : "Create account"} <span>↗</span></Button>
        <p className="auth-switch">{mode === "login" ? "New here?" : "Already have an account?"}{" "}
          <a href={mode === "login" ? "/register" : "/login"} data-route>{mode === "login" ? "Create an account" : "Sign in"}</a>
        </p>
      </form>
    </section>
  );
}

function Dashboard({ user, onSessionUpdated }: { user: User; onSessionUpdated: () => void }) {
  const [reservations, setReservations] = useState<Reservation[]>([]);
  const [salon, setSalon] = useState<(Salon & { staff: StaffMember[]; createdAt: string }) | null>(null);
  const [staff, setStaff] = useState<StaffMember[]>([]);
  const [services, setServices] = useState<Service[]>([]);
  const [hours, setHours] = useState<WorkingHour[]>([]);
  const [tab, setTab] = useState("overview");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    try {
      if (user.role === "OWNER") {
        const [profile, bookings] = await Promise.all([
          api<{ salon: Salon & { staff: StaffMember[]; createdAt: string } }>("/owner/salon"),
          api<{ reservations: Reservation[] }>("/owner/reservations"),
        ]);
        setSalon(profile.salon);
        setStaff(profile.salon.staff);
        setServices(profile.salon.services);
        setReservations(bookings.reservations);
      } else if (user.role === "STAFF") {
        const [schedule, bookings] = await Promise.all([
          api<{ workingHours: WorkingHour[] }>("/staff/working-hours"),
          api<{ reservations: Reservation[] }>("/staff/reservations"),
        ]);
        setHours(schedule.workingHours);
        setReservations(bookings.reservations);
      } else {
        const bookings = await api<{ reservations: Reservation[] }>("/reservations");
        setReservations(bookings.reservations);
      }
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not load your workspace.");
    } finally {
      setLoading(false);
    }
  }, [user.role]);

  useEffect(() => {
    let active = true;
    void Promise.resolve().then(() => active ? load() : undefined);
    return () => { active = false; };
  }, [load]);

  const mutate: Action = async (path, method, body, successMessage = "Changes saved.") => {
    setError("");
    setNotice("");
    try {
      await api(path, { method, body });
      setNotice(successMessage);
      await load();
      onSessionUpdated();
      return true;
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The change could not be saved.");
      return false;
    }
  };

  const navItems = user.role === "OWNER"
    ? [["overview", "Overview"], ["bookings", "Bookings"], ["people", "Team & services"], ["profile", "Salon profile"]]
    : user.role === "STAFF"
      ? [["overview", "Overview"], ["bookings", "My bookings"], ["schedule", "My schedule"]]
      : [["overview", "Overview"], ["bookings", "My appointments"]];

  return (
    <section className="dashboard wrap">
      <div className="dashboard-heading">
        <div>
          <div className="eyebrow"><span className="eyebrow-line" /> YOUR SEREIN SPACE · {user.role}</div>
          <h1>Hello, {user.name.split(" ")[0]}<span className="accent">.</span></h1>
          <p className="muted">{user.role === "OWNER" ? salon?.name ?? "Your salon workspace" : "Everything for your next appointment, in one place."}</p>
        </div>
        <div className="dashboard-avatar">{user.name.slice(0, 1).toUpperCase()}</div>
      </div>
      <nav className="dashboard-tabs" aria-label="Dashboard sections">
        {navItems.map(([id, label]) => <button key={id} className={tab === id ? "active" : ""} onClick={() => setTab(id)}>{label}</button>)}
      </nav>
      {error && <Notice>{error}</Notice>}
      {notice && <Notice tone="success">{notice}</Notice>}
      {loading ? <div className="page-state">Getting your space ready...</div> : (
        <>
          {tab === "overview" && <Overview user={user} reservations={reservations} salon={salon} setTab={setTab} />}
          {tab === "bookings" && <ReservationList reservations={reservations} user={user} onAction={mutate} />}
          {tab === "people" && user.role === "OWNER" && <OwnerPeople staff={staff} services={services} onAction={mutate} />}
          {tab === "profile" && user.role === "OWNER" && salon && <SalonProfile salon={salon} onAction={mutate} />}
          {tab === "schedule" && user.role === "STAFF" && <Schedule hours={hours} onAction={mutate} />}
        </>
      )}
    </section>
  );
}

function Overview({
  user,
  reservations,
  salon,
  setTab,
}: {
  user: User;
  reservations: Reservation[];
  salon: Salon | null;
  setTab: (tab: string) => void;
}) {
  const upcoming = reservations.filter((item) => item.status === "PENDING" || item.status === "CONFIRMED").length;
  const stats = user.role === "OWNER"
    ? [["Active stylists", String(salon?.staff.filter((item) => item.isActive !== false).length ?? 0)], ["Services", String(salon?.services.length ?? 0)], ["Open appointments", String(upcoming)]]
    : user.role === "STAFF"
      ? [["My appointments", String(upcoming)], ["Total visits", String(reservations.length)], ["This week", String(reservations.filter((r) => r.status === "CONFIRMED").length)]]
      : [["Upcoming appointments", String(upcoming)], ["All appointments", String(reservations.length)], ["Your status", "Looking good"]];

  return (
    <div className="dashboard-content">
      <div className="stat-grid">{stats.map(([label, value]) => <article className="stat-card" key={label}><span>{label}</span><strong>{value}</strong><i>✳</i></article>)}</div>
      <div className="dashboard-lower">
        <section className="panel upcoming-panel">
          <div className="panel-heading"><div><span className="card-kicker">COMING UP</span><h2>{user.role === "CLIENT" ? "Your next visits" : "On the books"}</h2></div><button className="text-link" onClick={() => setTab("bookings")}>View all →</button></div>
          {reservations.filter((r) => r.status === "PENDING" || r.status === "CONFIRMED").slice(0, 3).map((reservation) => (
            <div className="mini-reservation" key={reservation.id}><span className="mini-date">{parseUtcDate(reservation.date).getUTCDate()}<small>{parseUtcDate(reservation.date).toLocaleString("en", { month: "short", timeZone: "UTC" })}</small></span><span className="mini-details"><b>{reservation.service.name}</b><small>{reservation.service.salon.name} · {reservation.startTime} UTC</small></span><StatusPill status={reservation.status} /></div>
          ))}
          {!upcoming && <div className="empty-inline"><span>✳</span><p>Nothing on the calendar just yet.</p></div>}
        </section>
        <aside className="side-note"><span className="side-note-icon">✳</span><span className="card-kicker">{user.role === "OWNER" ? "YOUR SALON" : "A LITTLE REMINDER"}</span><h2>{user.role === "OWNER" ? salon?.name : "Make a moment for yourself."}</h2><p>{user.role === "OWNER" ? salon?.address : "The best plans are the ones you make for you."}</p><button className="text-link" onClick={() => setTab(user.role === "OWNER" ? "profile" : "bookings")}>{user.role === "OWNER" ? "Edit profile →" : "See appointments →"}</button></aside>
      </div>
    </div>
  );
}

function ReservationList({
  reservations,
  user,
  onAction,
}: {
  reservations: Reservation[];
  user: User;
  onAction: Action;
}) {
  return (
    <section className="panel reservation-panel">
      <div className="panel-heading"><div><span className="card-kicker">THE LINEUP</span><h2>{user.role === "CLIENT" ? "Your appointments" : "Reservations"}</h2></div><span className="muted">{reservations.length} total</span></div>
      {!reservations.length ? <div className="empty-state compact"><span className="empty-icon">✳</span><h3>Nothing booked yet.</h3><p>Your next good hair day is waiting.</p><a className="text-link" href="/" data-route>Explore salons →</a></div> : (
        <div className="reservation-list">{reservations.map((item) => (
          <article className="reservation-row" key={item.id}>
            <span className="reservation-date">{formatDate(item.date)}<b>{item.startTime} UTC</b></span>
            <div className="reservation-main"><h3>{item.service.name}</h3><p>{item.service.salon.name} · {user.role === "CLIENT" ? item.staff.name : item.client?.name ?? "Guest"}</p><span>{formatPrice(item.priceAtBooking)} · {item.service.duration} min</span></div>
            <StatusPill status={item.status} />
            <div className="reservation-actions">
              {user.role !== "CLIENT" && item.status === "PENDING" && <Button variant="outline" onClick={() => void onAction(`/reservations/${item.id}/confirm`, "PATCH", undefined, "Reservation confirmed.")}>Confirm</Button>}
              {user.role !== "CLIENT" && item.status === "CONFIRMED" && <Button variant="outline" onClick={() => void onAction(`/reservations/${item.id}/complete`, "PATCH", undefined, "Reservation completed.")}>Complete</Button>}
              {item.status === "PENDING" || item.status === "CONFIRMED" ? <Button variant="quiet" onClick={() => void onAction(`/reservations/${item.id}/cancel`, "PATCH", undefined, "Reservation cancelled.")}>Cancel</Button> : null}
            </div>
          </article>
        ))}</div>
      )}
    </section>
  );
}

function OwnerPeople({
  staff,
  services,
  onAction,
}: {
  staff: StaffMember[];
  services: Service[];
  onAction: Action;
}) {
  const [formError, setFormError] = useState("");
  const [editingService, setEditingService] = useState<string | null>(null);
  async function submit(event: FormEvent<HTMLFormElement>, kind: "staff" | "service") {
    event.preventDefault();
    setFormError("");
    const formElement = event.currentTarget;
    const form = new FormData(formElement);
    const body = kind === "staff"
      ? { name: form.get("name"), email: form.get("email"), password: form.get("password") }
      : { name: form.get("serviceName"), description: form.get("description"), duration: Number(form.get("duration")), price: Number(form.get("price")) };
    try {
      const saved = await onAction(kind === "staff" ? "/staff" : "/owner/services/", "POST", body, kind === "staff" ? "Stylist added." : "Service added.");
      if (saved) formElement.reset();
    } catch (cause) {
      setFormError(cause instanceof Error ? cause.message : "Could not add this item.");
    }
  }

  async function updateService(event: FormEvent<HTMLFormElement>, serviceId: string) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    const updated = await onAction(`/owner/services/${serviceId}`, "PUT", {
      name: form.get("name"),
      description: form.get("description"),
      duration: Number(form.get("duration")),
      price: Number(form.get("price")),
    }, "Service updated.");
    if (updated) setEditingService(null);
  }

  return (
    <div className="manage-grid">
      <section className="panel manage-panel"><div className="panel-heading"><div><span className="card-kicker">YOUR PEOPLE</span><h2>Stylist roster</h2></div></div>
        {staff.map((member) => <div className="manage-row" key={member.id}><span className="manage-avatar">{member.name.slice(0, 1)}</span><span><b>{member.name}</b><small>{member.email}</small></span><span className={`active-dot ${member.isActive ? "is-active" : ""}`} title={member.isActive ? "Active" : "Inactive"} /><button className="text-link" onClick={() => void onAction(`/staff/${member.id}`, "PATCH", { isActive: !member.isActive }, member.isActive ? "Stylist deactivated." : "Stylist reactivated.")}>{member.isActive ? "Deactivate" : "Reactivate"}</button></div>)}
        <form className="inline-form" onSubmit={(event) => void submit(event, "staff")}><h3>Add a stylist</h3><label>Name<input name="name" required /></label><label>Email<input name="email" type="email" required /></label><label>Temporary password<input name="password" type="password" minLength={8} required /></label>{formError && <Notice>{formError}</Notice>}<Button type="submit">Add stylist</Button></form>
      </section>
      <section className="panel manage-panel"><div className="panel-heading"><div><span className="card-kicker">THE MENU</span><h2>Services</h2></div></div>
        {services.map((service) => editingService === service.id ? (
          <form className="service-edit-form" key={service.id} onSubmit={(event) => void updateService(event, service.id)}>
            <label>Name<input name="name" defaultValue={service.name} required /></label>
            <label>Description<input name="description" defaultValue={service.description ?? ""} required /></label>
            <div className="form-pair"><label>Minutes<input name="duration" type="number" min="1" defaultValue={service.duration} required /></label><label>Price<input name="price" type="number" min="0" step="0.01" defaultValue={Number(service.price)} required /></label></div>
            <div className="row-actions"><Button type="submit" variant="outline">Save</Button><Button type="button" variant="quiet" onClick={() => setEditingService(null)}>Cancel</Button></div>
          </form>
        ) : <div className="service-manage-row" key={service.id}><span><b>{service.name}</b><small>{service.duration} min</small></span><strong>{formatPrice(service.price)}</strong><div className="row-actions"><button className="text-link" onClick={() => setEditingService(service.id)}>Edit</button><button className="text-link danger-link" onClick={() => void onAction(`/owner/services/${service.id}`, "DELETE", undefined, "Service deleted.")}>Delete</button></div></div>)}
        <form className="inline-form" onSubmit={(event) => void submit(event, "service")}><h3>Add a service</h3><label>Service name<input name="serviceName" required /></label><label>Description<input name="description" required /></label><div className="form-pair"><label>Duration (min)<input name="duration" type="number" min="1" step="1" required /></label><label>Price<input name="price" type="number" min="0" step="0.01" required /></label></div>{formError && <Notice>{formError}</Notice>}<Button type="submit">Add service</Button></form>
      </section>
    </div>
  );
}

function SalonProfile({ salon, onAction }: { salon: Salon; onAction: Action }) {
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    await onAction("/owner/salon", "PATCH", { name: form.get("name"), address: form.get("address") }, "Salon profile updated.");
  }
  return <form className="panel profile-form" onSubmit={(event) => void submit(event)}><div className="panel-heading"><div><span className="card-kicker">THE FRONT DOOR</span><h2>Salon profile</h2></div></div><label>Salon name<input name="name" defaultValue={salon.name} required /></label><label>Address<input name="address" defaultValue={salon.address} required /></label><Button type="submit">Save changes</Button></form>;
}

function Schedule({ hours, onAction }: { hours: WorkingHour[]; onAction: Action }) {
  const [error, setError] = useState("");
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = new FormData(event.currentTarget);
    try {
      await onAction("/staff/working-hours", "PUT", {
        dayOfWeek: Number(form.get("dayOfWeek")),
        startTime: form.get("startTime"),
        endTime: form.get("endTime"),
      }, "Working hours saved.");
      setError("");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save your schedule.");
    }
  }
  return (
    <div className="manage-grid">
      <section className="panel manage-panel"><div className="panel-heading"><div><span className="card-kicker">WHEN YOU'RE IN</span><h2>Your weekly hours</h2></div></div>
        {hours.length ? hours.map((item) => <div className="schedule-row" key={item.dayOfWeek}><b>{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"][item.dayOfWeek]}</b><span>{item.startTime} — {item.endTime}</span></div>) : <div className="empty-inline"><p>No hours set yet.</p></div>}
      </section>
      <form className="panel inline-form schedule-form" onSubmit={(event) => void submit(event)}><div className="panel-heading"><div><span className="card-kicker">UPDATE AVAILABILITY</span><h2>Add or update a day</h2></div></div><label>Day<select name="dayOfWeek" defaultValue="1">{["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"].map((day, index) => <option value={index} key={day}>{day}</option>)}</select></label><div className="form-pair"><label>Opens<input type="time" name="startTime" defaultValue="09:00" required /></label><label>Closes<input type="time" name="endTime" defaultValue="17:00" required /></label></div>{error && <Notice>{error}</Notice>}<Button type="submit">Save hours</Button><p className="muted">Times are interpreted as UTC. Save a day again to update it.</p></form>
    </div>
  );
}

function App() {
  const { pathname, navigate } = usePathname();
  const [user, setUser] = useState<SessionState>(null);
  const [sessionLoading, setSessionLoading] = useState(true);
  const [salons, setSalons] = useState<Salon[]>([]);
  const [salonsLoading, setSalonsLoading] = useState(true);
  const [salonsError, setSalonsError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [globalError, setGlobalError] = useState("");

  useEffect(() => {
    let active = true;
    api<{ user: User }>("/auth/me")
      .then((result) => { if (active) setUser(result.user); })
      .catch(() => { if (active) setUser(null); })
      .finally(() => { if (active) setSessionLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);

  useEffect(() => {
    let active = true;
    api<{ salons: Salon[] }>("/salons")
      .then((result) => { if (active) { setSalons(result.salons); setSalonsError(""); } })
      .catch((cause: Error) => { if (active) setSalonsError(cause.message); })
      .finally(() => { if (active) setSalonsLoading(false); });
    return () => { active = false; };
  }, [refreshKey]);

  async function logout() {
    try {
      await api("/auth/logout", { method: "POST" });
      setUser(null);
      setGlobalError("");
      navigate("/");
    } catch (cause) {
      setGlobalError(cause instanceof Error ? cause.message : "Could not sign out. Please try again.");
    }
  }

  function onAuthenticated(nextUser: User) {
    setUser(nextUser);
    navigate("/dashboard");
  }

  if (sessionLoading) return <div className="app-loading"><span className="brand-mark">s</span><p>Making a little space for you...</p></div>;
  const detailMatch = pathname.match(/^\/salons\/([^/]+)$/);
  return (
    <Shell user={user} navigate={navigate} onLogout={() => void logout()} globalError={globalError}>
      {pathname === "/login" || pathname === "/register" ? (
        <AuthPage mode={pathname === "/login" ? "login" : "register"} onAuthenticated={onAuthenticated} />
      ) : pathname === "/dashboard" ? (
        user ? <Dashboard user={user} onSessionUpdated={() => setRefreshKey((key) => key + 1)} /> : <AuthPage mode="login" onAuthenticated={onAuthenticated} />
      ) : pathname === "/assistant" ? (
        user?.role === "CLIENT"
          ? <AssistantPage onBooked={() => setRefreshKey((key) => key + 1)} />
          : user
            ? <section className="wrap page-state"><Notice>Booking assistance is available to client accounts.</Notice></section>
            : <AuthPage mode="login" onAuthenticated={onAuthenticated} />
      ) : detailMatch ? (
        <SalonPage salonId={decodeURIComponent(detailMatch[1])} user={user} navigate={navigate} onReservation={() => setRefreshKey((key) => key + 1)} />
      ) : (
        <HomePage salons={salons} loading={salonsLoading} error={salonsError} user={user} navigate={navigate} />
      )}
    </Shell>
  );
}

export default App;
