import { useState, type FormEvent } from "react";
import { api, formatDate, formatPrice } from "./api";

type Message = { role: "user" | "model"; text: string };

type BookingProposal = {
  staffId: string;
  serviceId: string;
  date: string;
  startTime: string;
  salonName: string;
  serviceName: string;
  staffName: string;
  price: string;
  duration: number;
};

type AssistantResponse = {
  message: string;
  pendingBooking: BookingProposal | null;
};

const welcomeMessage: Message = {
  role: "model",
  text: "Tell me what kind of appointment you're looking for. I can check real salon services and UTC availability, then prepare a slot for you to review.",
};

export default function AssistantPage({ onBooked }: { onBooked: () => void }) {
  const [messages, setMessages] = useState<Message[]>([welcomeMessage]);
  const [draft, setDraft] = useState("");
  const [proposal, setProposal] = useState<BookingProposal | null>(null);
  const [idempotencyKey, setIdempotencyKey] = useState(() => crypto.randomUUID());
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function sendMessage(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const text = draft.trim();
    if (!text || busy) return;

    const conversation = [...messages, { role: "user" as const, text }];
    setMessages(conversation);
    setDraft("");
    setProposal(null);
    setNotice("");
    setError("");
    setBusy(true);
    try {
      const response = await api<AssistantResponse>("/assistant/chat", {
        method: "POST",
        body: { messages: conversation },
      });
      setMessages([...conversation, { role: "model", text: response.message }]);
      setProposal(response.pendingBooking);
      setIdempotencyKey(crypto.randomUUID());
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The assistant could not respond.");
    } finally {
      setBusy(false);
    }
  }

  async function confirmBooking() {
    if (!proposal || busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await api("/reservations", {
        method: "POST",
        headers: { "Idempotency-Key": idempotencyKey },
        body: {
          staffId: proposal.staffId,
          serviceId: proposal.serviceId,
          date: proposal.date,
          startTime: proposal.startTime,
        },
      });
      setProposal(null);
      setNotice(`Your request for ${formatDate(proposal.date)} at ${proposal.startTime} UTC was sent.`);
      setIdempotencyKey(crypto.randomUUID());
      onBooked();
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "The booking could not be completed.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="assistant-page wrap">
      <div className="assistant-heading">
        <div className="eyebrow"><span className="eyebrow-line" /> YOUR BOOKING CONCIERGE</div>
        <h1>A little help<br />finding your <em>time.</em></h1>
        <p>Ask about salons, services, stylists, or dates. I’ll check live availability before suggesting a slot.</p>
      </div>
      <div className="assistant-panel">
        <div className="assistant-messages" role="log" aria-live="polite" aria-label="Conversation">
          {messages.map((message, index) => (
            <div className={`assistant-message assistant-message-${message.role}`} key={`${message.role}-${index}`}>
              <span>{message.role === "user" ? "YOU" : "SEREIN"}</span>
              <p>{message.text}</p>
            </div>
          ))}
          {busy && <div className="assistant-typing" role="status">Checking the details...</div>}
        </div>
        {proposal && (
          <section className="assistant-proposal" aria-label="Booking confirmation">
            <div className="card-kicker">REVIEW BEFORE BOOKING</div>
            <h2>{proposal.serviceName} at {proposal.salonName}</h2>
            <p>{proposal.staffName} · {formatDate(proposal.date)} at {proposal.startTime} UTC</p>
            <p>{formatPrice(proposal.price)} · {proposal.duration} min</p>
            <button className="button" onClick={() => void confirmBooking()} disabled={busy}>
              Confirm this appointment
            </button>
          </section>
        )}
        {error && <div className="notice notice-error" role="alert">{error}</div>}
        {notice && <div className="notice notice-success" role="status">{notice}</div>}
        <form className="assistant-form" onSubmit={(event) => void sendMessage(event)}>
          <label htmlFor="assistant-message">What are you looking for?</label>
          <textarea
            id="assistant-message"
            value={draft}
            onChange={(event) => setDraft(event.target.value)}
            maxLength={2000}
            rows={3}
            placeholder="For example: a haircut next Monday afternoon..."
            required
          />
          <button className="button" type="submit" disabled={busy || !draft.trim()}>
            {busy ? "One moment..." : "Send message"}
          </button>
        </form>
        <p className="assistant-privacy">
          Don’t include personal or sensitive information. The AI Studio free tier may use prompts to improve Google products.
        </p>
      </div>
    </section>
  );
}
