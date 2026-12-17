import React, { useCallback, useEffect, useRef, useState } from 'react';
import { motion } from 'motion/react';
import { Headset, Loader2, SendHorizontal, Sparkles, TicketCheck, UserRound } from 'lucide-react';
import { Sheet } from './Sheet';
import { supportApi, type ChatLine, type SupportAction, type SupportCredentials } from '../support/client';

interface Msg {
  id: string;
  from: 'user' | 'bot' | 'staff';
  text: string;
  steps?: string[];
  actions?: SupportAction[];
  quick?: string[];
}

interface Player extends SupportCredentials {
  username: string;
}

const CHAT_KEY = 'apex_support_chat';
const SEEN_KEY = 'apex_support_seen';

const ACTION_LABEL: Record<SupportAction, string> = {
  deposit: 'Open Deposit',
  withdraw: 'Open Withdraw',
  play: 'Play WinGo',
  invite: 'My invite code',
  offers: 'See offers',
  login: 'Sign in',
  register: 'Register',
  install: 'Install guide',
  ticket: 'Talk to staff',
};

const STARTERS = ['My deposit is not added', 'My withdrawal is pending', 'What is turnover?', 'How do I play?', 'Bonuses'];

const welcome = (name?: string): Msg => ({
  id: 'welcome',
  from: 'bot',
  text: `Hi${name ? ` ${name}` : ''}! I'm the Apex support assistant, here 24/7. Tell me what's wrong, or pick a topic below. I can check your own deposits, withdrawals and turnover.`,
  quick: STARTERS,
});

const newId = () => Math.random().toString(36).slice(2, 10);

const readStored = (): { msgs: Msg[]; lastIntent: string } | null => {
  try {
    return JSON.parse(sessionStorage.getItem(CHAT_KEY) || 'null');
  } catch {
    return null;
  }
};

const readSeen = (): Record<string, string> => {
  try {
    return JSON.parse(localStorage.getItem(SEEN_KEY) || '{}');
  } catch {
    return {};
  }
};

/** History sent with each message so a follow-up ("still not added") keeps its topic. */
const transcript = (msgs: Msg[]): ChatLine[] =>
  msgs
    .filter((m) => m.id !== 'welcome')
    .slice(-8)
    .map((m) => ({ from: m.from === 'user' ? 'user' : 'bot', text: m.steps?.length ? `${m.text} ${m.steps.join(' ')}` : m.text }));

/** The customer service chat: the assistant answers at once, and hands anything it can't solve to staff as a ticket. */
export const SupportChat: React.FC<{
  open: boolean;
  onClose: () => void;
  player: Player | null;
  onAction: (a: Exclude<SupportAction, 'ticket'>) => void;
}> = ({ open, onClose, player, onAction }) => {
  const stored = useRef(readStored());
  const [msgs, setMsgs] = useState<Msg[]>(() => stored.current?.msgs ?? [welcome(player?.username)]);
  const [lastIntent, setLastIntent] = useState(stored.current?.lastIntent ?? '');
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [ticketOpen, setTicketOpen] = useState(false);
  const listRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    try {
      sessionStorage.setItem(CHAT_KEY, JSON.stringify({ msgs: msgs.slice(-40), lastIntent }));
    } catch {
      /* private mode: the chat just isn't kept */
    }
  }, [msgs, lastIntent]);

  useEffect(() => {
    listRef.current?.scrollTo({ top: listRef.current.scrollHeight, behavior: 'smooth' });
  }, [msgs, busy, ticketOpen]);

  // Staff replies to this player's tickets arrive as messages when the chat opens
  useEffect(() => {
    if (!open || !player) return;
    let live = true;
    supportApi
      .mine(player)
      .then(({ tickets }) => {
        if (!live) return;
        const seen = readSeen();
        const fresh = tickets.filter((t) => t.reply && seen[t.id] !== t.updatedAt);
        if (!fresh.length) return;
        fresh.forEach((t) => (seen[t.id] = t.updatedAt));
        localStorage.setItem(SEEN_KEY, JSON.stringify(seen));
        setMsgs((m) => [
          ...m,
          ...fresh.map((t) => ({ id: `staff-${t.id}-${t.updatedAt}`, from: 'staff' as const, text: `Ticket ${t.no}: ${t.reply}` })),
        ]);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  }, [open, player]);

  const send = useCallback(
    async (raw: string) => {
      const message = raw.trim();
      if (!message || busy) return;
      setInput('');
      setTicketOpen(false);
      const mine: Msg = { id: newId(), from: 'user', text: message };
      const next = [...msgs, mine];
      setMsgs(next);
      setBusy(true);
      try {
        const r = await supportApi.chat({
          message,
          history: transcript(msgs),
          lastIntent: lastIntent || undefined,
          ...(player ? { userId: player.userId, secret: player.secret } : {}),
        });
        setLastIntent(r.intent === 'unknown' ? lastIntent : r.intent);
        setMsgs((m) => [...m, { id: newId(), from: 'bot', text: r.text, steps: r.steps, actions: r.actions, quick: r.quick }]);
      } catch (err) {
        setMsgs((m) => [
          ...m,
          { id: newId(), from: 'bot', text: err instanceof Error ? err.message : 'Something went wrong. Please try again.', actions: ['ticket'] },
        ]);
      } finally {
        setBusy(false);
        inputRef.current?.focus();
      }
    },
    [busy, msgs, lastIntent, player]
  );

  const act = (a: SupportAction) => {
    if (a === 'ticket') return setTicketOpen(true);
    onAction(a);
  };

  const lastUserText = [...msgs].reverse().find((m) => m.from === 'user')?.text ?? '';
  const last = msgs[msgs.length - 1];

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2.5">
          <span className="relative grid h-9 w-9 place-items-center rounded-full bg-brand-100 text-brand-600">
            <Headset className="h-5 w-5" />
            <span className="absolute -right-0.5 -bottom-0.5 h-3 w-3 rounded-full border-2 border-[#140c33] bg-green-500" aria-hidden />
          </span>
          <span className="leading-tight">
            Customer service
            <span className="block text-[11px] font-semibold text-green-400">Online · replies instantly</span>
          </span>
        </span>
      }
    >
      <div className="flex h-[min(78vh,640px)] flex-col">
        <div ref={listRef} className="flex-1 space-y-3 overflow-y-auto px-4 py-4" aria-live="polite">
          {msgs.map((m) => (
            <Bubble key={m.id} m={m} onQuick={send} onAction={act} showChips={m === last && !busy && !ticketOpen} />
          ))}
          {busy && (
            <div className="flex items-center gap-2 text-xs text-ink-mute">
              <span className="flex gap-1 rounded-2xl rounded-bl-md bg-white/10 px-3 py-2.5" aria-label="Assistant is typing">
                {[0, 1, 2].map((i) => (
                  <motion.span
                    key={i}
                    className="h-1.5 w-1.5 rounded-full bg-ink-soft"
                    animate={{ opacity: [0.3, 1, 0.3] }}
                    transition={{ duration: 1, repeat: Infinity, delay: i * 0.18 }}
                  />
                ))}
              </span>
            </div>
          )}
          {ticketOpen && (
            <TicketForm
              player={player}
              initial={lastUserText}
              topic={lastIntent}
              transcript={transcript(msgs)}
              onCancel={() => setTicketOpen(false)}
              onDone={(no) => {
                setTicketOpen(false);
                setMsgs((m) => [
                  ...m,
                  {
                    id: newId(),
                    from: 'bot',
                    text: `Ticket ${no} is open. Our staff will review it and reply here in this chat${player ? '' : ' or on the contact you gave'}. You don't need to send it again.`,
                    quick: ['Anything else?'],
                  },
                ]);
              }}
            />
          )}
        </div>

        <form
          className="flex items-center gap-2 border-t border-white/10 bg-black/20 px-3 py-3"
          onSubmit={(e) => {
            e.preventDefault();
            send(input);
          }}
        >
          <label htmlFor="support-input" className="sr-only">
            Message
          </label>
          <input
            id="support-input"
            ref={inputRef}
            value={input}
            onChange={(e) => setInput(e.target.value)}
            maxLength={600}
            autoComplete="off"
            placeholder="Type your question… (English or বাংলা)"
            className="h-11 min-w-0 flex-1 rounded-full border border-white/10 bg-white/5 px-4 text-sm text-ink outline-none placeholder:text-ink-mute focus:border-brand-400/60"
          />
          <button
            type="submit"
            disabled={!input.trim() || busy}
            aria-label="Send"
            className="btn-brand grid h-11 w-11 shrink-0 place-items-center rounded-full disabled:opacity-40"
          >
            {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <SendHorizontal className="h-4 w-4" />}
          </button>
        </form>
      </div>
    </Sheet>
  );
};

const Bubble: React.FC<{ m: Msg; showChips: boolean; onQuick: (t: string) => void; onAction: (a: SupportAction) => void }> = ({ m, showChips, onQuick, onAction }) => {
  if (m.from === 'user')
    return (
      <div className="flex justify-end">
        <p className="max-w-[82%] whitespace-pre-line rounded-2xl rounded-br-md bg-brand-500 px-3.5 py-2.5 text-sm text-white">{m.text}</p>
      </div>
    );
  const staff = m.from === 'staff';
  return (
    <div className="flex items-end gap-2">
      <span className={`grid h-7 w-7 shrink-0 place-items-center rounded-full ${staff ? 'bg-gold-500/20 text-gold-300' : 'bg-brand-100 text-brand-600'}`} aria-hidden>
        {staff ? <UserRound className="h-4 w-4" /> : <Sparkles className="h-3.5 w-3.5" />}
      </span>
      <div className="min-w-0 max-w-[86%] space-y-2">
        <div className={`rounded-2xl rounded-bl-md px-3.5 py-2.5 text-sm leading-relaxed ${staff ? 'border border-gold-500/30 bg-gold-500/10 text-gold-200' : 'bg-white/10 text-ink'}`}>
          {staff && <span className="mb-0.5 block text-[11px] font-bold uppercase tracking-wider text-gold-300">Support staff</span>}
          <p className="whitespace-pre-line">{m.text}</p>
          {!!m.steps?.length && (
            <ol className="mt-2 space-y-1.5">
              {m.steps.map((s, i) => (
                <li key={i} className="flex gap-2 text-[13px] text-ink-soft">
                  <span className="grid h-5 w-5 shrink-0 place-items-center rounded-full bg-brand-100 text-[11px] font-bold text-brand-600">{i + 1}</span>
                  <span>{s}</span>
                </li>
              ))}
            </ol>
          )}
        </div>
        {!!m.actions?.length && (
          <div className="flex flex-wrap gap-1.5">
            {m.actions.map((a) => (
              <button
                key={a}
                type="button"
                onClick={() => onAction(a)}
                className={`inline-flex h-8 items-center gap-1 rounded-full px-3 text-xs font-bold transition active:scale-95 ${
                  a === 'ticket' ? 'border border-gold-500/40 bg-gold-500/15 text-gold-300' : 'btn-brand'
                }`}
              >
                {a === 'ticket' && <TicketCheck className="h-3.5 w-3.5" />}
                {ACTION_LABEL[a]}
              </button>
            ))}
          </div>
        )}
        {showChips && !!m.quick?.length && (
          <div className="flex flex-wrap gap-1.5">
            {m.quick.map((q) => (
              <button
                key={q}
                type="button"
                onClick={() => onQuick(q)}
                className="h-8 rounded-full border border-white/15 bg-white/5 px-3 text-xs font-semibold text-ink-soft transition hover:bg-white/10 active:scale-95"
              >
                {q}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
};

const TicketForm: React.FC<{
  player: Player | null;
  initial: string;
  topic: string;
  transcript: ChatLine[];
  onCancel: () => void;
  onDone: (no: string) => void;
}> = ({ player, initial, topic, transcript, onCancel, onDone }) => {
  const [message, setMessage] = useState(initial);
  const [contact, setContact] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError('');
    try {
      const { ticket } = await supportApi.ticket({
        message,
        topic,
        contact,
        transcript,
        ...(player ? { userId: player.userId, secret: player.secret, username: player.username } : {}),
      });
      onDone(ticket.no);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open the ticket');
    } finally {
      setBusy(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-2.5 rounded-2xl border border-gold-500/30 bg-gold-500/5 p-3.5">
      <p className="flex items-center gap-1.5 text-sm font-bold text-gold-300">
        <TicketCheck className="h-4 w-4" /> Send to our staff
      </p>
      <label className="block text-xs text-ink-mute">
        What happened? Include any TrxID or period number.
        <textarea
          value={message}
          onChange={(e) => setMessage(e.target.value)}
          rows={3}
          maxLength={1000}
          required
          className="mt-1 w-full resize-none rounded-xl border border-white/10 bg-black/30 p-2.5 text-sm text-ink outline-none focus:border-gold-400/60"
        />
      </label>
      {!player && (
        <label className="block text-xs text-ink-mute">
          Phone number or email, so staff can reach you
          <input
            value={contact}
            onChange={(e) => setContact(e.target.value)}
            inputMode="tel"
            maxLength={60}
            required
            className="mt-1 h-10 w-full rounded-xl border border-white/10 bg-black/30 px-2.5 text-sm text-ink outline-none focus:border-gold-400/60"
          />
        </label>
      )}
      {error && <p className="text-xs text-red-400">{error}</p>}
      <div className="flex gap-2">
        <button type="button" onClick={onCancel} className="h-10 flex-1 rounded-full border border-white/15 text-sm font-semibold text-ink-soft">
          Cancel
        </button>
        <button type="submit" disabled={busy || message.trim().length < 5} className="btn-brand h-10 flex-[2] rounded-full text-sm font-extrabold disabled:opacity-50">
          {busy ? 'Sending…' : 'Open ticket'}
        </button>
      </div>
    </form>
  );
};
