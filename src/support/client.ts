/** Client for /api/support (see api/support.ts): the support assistant, and the tickets it opens. */

export type SupportAction = 'deposit' | 'withdraw' | 'play' | 'invite' | 'offers' | 'login' | 'register' | 'install' | 'ticket';

export interface SupportReply {
  text: string;
  steps?: string[];
  actions?: SupportAction[];
  quick?: string[];
  intent: string;
  /** True when Gemini worded the reply. */
  ai: boolean;
}

export interface ChatLine {
  from: 'user' | 'bot';
  text: string;
}

export type TicketStatus = 'open' | 'answered' | 'closed';

export interface PlayerTicket {
  id: string;
  no: string;
  topic: string;
  message: string;
  status: TicketStatus;
  reply: string;
  createdAt: string;
  updatedAt: string;
}

export interface AdminTicket extends PlayerTicket {
  userId: string | null;
  username: string;
  contact: string;
  transcript: ChatLine[];
  repliedBy: string;
  ip: string;
  device: string;
}

export interface Unanswered {
  at: string;
  text: string;
  username: string;
}

export interface SupportAdminData {
  tickets: AdminTicket[];
  unknown: Unanswered[];
  counts: Record<TicketStatus, number>;
  ai: boolean;
}

export interface SupportCredentials {
  userId: string;
  secret: string;
}

export class SupportError extends Error {
  constructor(
    message: string,
    readonly status: number
  ) {
    super(message);
  }
}

const call = async <T>(action: string, init: { body?: unknown; adminKey?: string } = {}): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(`/api/support?${new URLSearchParams({ action })}`, {
      method: init.body ? 'POST' : 'GET',
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...(init.adminKey ? { 'x-admin-key': init.adminKey } : {}),
      },
      body: init.body ? JSON.stringify(init.body) : undefined,
      cache: 'no-store',
    });
  } catch {
    throw new SupportError("Can't reach support. Check your connection and try again.", 0);
  }
  if (!(res.headers.get('content-type') || '').includes('application/json')) throw new SupportError('Support is unavailable right now', 0);
  const data = await res.json();
  if (!res.ok) throw new SupportError(data?.error || 'Support request failed', res.status);
  return data as T;
};

export const supportApi = {
  chat: (input: { message: string; history: ChatLine[]; lastIntent?: string } & Partial<SupportCredentials>) =>
    call<SupportReply>('chat', { body: input }),
  ticket: (input: { message: string; topic?: string; contact?: string; username?: string; transcript: ChatLine[] } & Partial<SupportCredentials>) =>
    call<{ ticket: PlayerTicket }>('ticket', { body: input }),
  mine: (c: SupportCredentials) => call<{ tickets: PlayerTicket[] }>('mine', { body: c }),
  admin: (adminKey: string) => call<SupportAdminData>('admin', { adminKey }),
  update: (input: { id: string; status?: TicketStatus; reply?: string }, adminKey: string) =>
    call<{ ticket: AdminTicket }>('update', { body: input, adminKey }),
  forget: (at: string, adminKey: string) => call<{ removed: number }>('forget', { body: { at }, adminKey }),
};
