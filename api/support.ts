/**
 * /api/support — the in-app customer service assistant, and the tickets it hands to staff.
 *
 * The assistant answers from a knowledge base written from the app's own rules (payouts, round
 * timing, deposit/withdrawal limits, turnover, referral and offer settings). Settings the admin can
 * change are read live on every answer, and a signed-in player's own requests, turnover and account
 * status are checked so the answer fits their situation, with the steps to fix it. When
 * GEMINI_API_KEY is set, Gemini rewrites the answer in the player's own words and language, but
 * only from the same facts; without it (or if it fails) the knowledge-base answer is sent as is.
 *
 *   POST ?action=chat    { message, history?, lastIntent?, userId?, secret? }
 *   POST ?action=ticket  { message, topic?, contact?, username?, transcript?, userId?, secret? }
 *   POST ?action=mine    { userId, secret }                 this player's tickets and staff replies
 *   GET  ?action=admin   header x-admin-key (support)       tickets and unanswered questions
 *   POST ?action=update  header x-admin-key (support)       { id, status?, reply? }
 *   POST ?action=forget  header x-admin-key (support)       { at } drop one unanswered question
 *
 * Storage: see _store.ts.
 */
import { randomUUID } from 'node:crypto';
import { getStore, metaFrom, type ClientMeta, type KV } from './_store.js';
import { authorizeAdmin } from './_adminAuth.js';
import { authUser, balancesOf } from './_wallet.js';
import { getProfile } from './_users.js';
import { handleDeposit, type DepositRequest, type WithdrawRequest } from './deposit.js';
import { handleOffers, ordinal } from './offers.js';
import { readReferralConfig, type ReferralConfig } from './referral.js';

/* ------------------------------------------------------------------ types */

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

/** Something the app can do for the player from a button under the answer. */
export type SupportAction = 'deposit' | 'withdraw' | 'play' | 'invite' | 'offers' | 'login' | 'register' | 'install' | 'ticket';

export interface Answer {
  text: string;
  /** A numbered checklist shown under the text: the way to solve the problem. */
  steps?: string[];
  /** Buttons that open the right screen. */
  actions?: SupportAction[];
  /** Suggested next questions. */
  quick?: string[];
}

interface ChatLine {
  from: 'user' | 'bot';
  text: string;
}

interface PublicOffer {
  kind: 'first_deposit' | 'nth_deposit' | 'deposit' | 'turnover' | 'cashback' | 'free';
  title: string;
  description: string;
  bonusType: 'fixed' | 'percent';
  bonusValue: number;
  maxBonus: number;
  minDeposit: number;
  target: number;
  depositNumber?: number;
  wagerMultiplier: number;
  endsAt: string | null;
  needsCode: boolean;
}

interface Turnover {
  deposited: number;
  staked: number;
  multiplier: number;
  bonusWager?: number;
  required: number;
  remaining: number;
  progress: number;
  unlocked: boolean;
}

interface Me {
  username: string;
  status: 'active' | 'blocked';
  blockReason: string;
  role: 'player' | 'agent';
  balance: number;
  unclaimed: number;
  turnover: Turnover | null;
  deposits: DepositRequest[];
  withdrawals: WithdrawRequest[];
}

interface Ctx {
  limits: { min: number; max: number; withdrawMin: number; withdrawMax: number };
  methods: string[];
  referral: ReferralConfig;
  offers: PublicOffer[];
  me: Me | null;
}

export interface Ticket {
  id: string;
  /** Short number the player can quote, e.g. T-1042. */
  no: string;
  userId: string | null;
  username: string;
  contact: string;
  topic: string;
  message: string;
  transcript: ChatLine[];
  status: 'open' | 'answered' | 'closed';
  reply: string;
  repliedBy: string;
  createdAt: string;
  updatedAt: string;
  ip: string;
  device: string;
}

interface Unanswered {
  at: string;
  text: string;
  username: string;
}

const K = {
  ticket: (id: string) => `sup:t:${id}`,
  tickets: 'sup:tickets',
  mine: (userId: string) => `sup:u:${userId}`,
  seq: 'sup:seq',
  unknown: 'sup:unknown',
  rate: (scope: string, who: string, slot: number) => `sup:rl:${scope}:${who}:${slot}`,
};

const MAX_MESSAGE = 600;
const MAX_HISTORY = 8;
/** Chat messages one address can send a minute, and tickets an hour. */
const CHAT_PER_MIN = 20;
const TICKETS_PER_HOUR = 4;
/** A pending request older than this is worth raising with staff. */
const ESCALATE_AFTER_MIN = 30;

/* ------------------------------------------------------------------ helpers */

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};
const text = (v: unknown, max: number) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, max);
const tk = (n: number) => `৳${Math.round(n).toLocaleString('en-US')}`;
const minutesSince = (iso: string) => Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
const ago = (iso: string) => {
  const m = minutesSince(iso);
  if (m < 1) return 'just now';
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 48) return `${h} h ago`;
  return `${Math.round(h / 24)} days ago`;
};
/** Last 4 characters only, so the chat never shows a full number or wallet address. */
const masked = (v: string) => (v.length > 4 ? `••••${v.slice(-4)}` : v);
const list = (xs: string[]) => (xs.length <= 1 ? xs.join('') : `${xs.slice(0, -1).join(', ')} or ${xs[xs.length - 1]}`);

const overLimit = async (kv: KV, scope: string, who: string, limit: number, windowSec: number) => {
  const slot = Math.floor(Date.now() / (windowSec * 1000));
  const key = K.rate(scope, who, slot);
  const n = await kv.incrbyGet(key, 1);
  if (n === 1) await kv.expire(key, windowSec + 5);
  return n > limit;
};

/* ------------------------------------------------------------------ context */

const OFFER_RULE = (o: PublicOffer) => {
  const pays = o.bonusType === 'percent' ? `${o.bonusValue}%${o.maxBonus > 0 ? ` up to ${tk(o.maxBonus)}` : ''}` : tk(o.bonusValue);
  const when =
    o.kind === 'first_deposit'
      ? `on your first deposit${o.minDeposit ? ` of ${tk(o.minDeposit)} or more` : ''}`
      : o.kind === 'nth_deposit'
        ? `on your ${ordinal(o.depositNumber || 2)} deposit${o.minDeposit ? ` of ${tk(o.minDeposit)} or more` : ''}`
      : o.kind === 'deposit'
        ? `on a deposit${o.minDeposit ? ` of ${tk(o.minDeposit)} or more` : ''}`
        : o.kind === 'turnover'
          ? `after you wager ${tk(o.target)} once you've joined`
          : o.kind === 'cashback'
            ? 'of your net loss after joining'
            : o.minDeposit
              ? `after depositing ${tk(o.minDeposit)} in total`
              : 'for every member';
  const wager = o.wagerMultiplier > 0 ? `; the bonus must be wagered ${o.wagerMultiplier}× before withdrawing` : '';
  const ends = o.endsAt ? `; ends ${new Date(o.endsAt).toUTCString().slice(5, 16)}` : '';
  return `${o.title}: ${pays} ${when}${wager}${ends}${o.needsCode ? ' (needs a promo code)' : ''}`;
};

const loadContext = async (kv: KV, input: Record<string, unknown>): Promise<Ctx> => {
  const [accounts, offers, referral] = await Promise.all([
    handleDeposit('GET', 'accounts', {}).catch(() => null),
    handleOffers('GET', 'list', {}).catch(() => null),
    readReferralConfig(kv),
  ]);
  const accBody = (accounts?.body ?? {}) as { accounts?: { method: string }[]; limits?: Ctx['limits'] };
  const ctx: Ctx = {
    limits: accBody.limits ?? { min: 100, max: 25_000, withdrawMin: 200, withdrawMax: 25_000 },
    methods: [...new Set((accBody.accounts ?? []).map((a) => a.method))],
    referral,
    offers: ((offers?.body as { offers?: PublicOffer[] } | undefined)?.offers ?? []).slice(0, 8),
    me: null,
  };
  if (!ctx.methods.length) ctx.methods = ['bKash', 'Nagad', 'USDT'];

  if (input.userId && input.secret && (await authUser(kv, input.userId, input.secret))) {
    const userId = String(input.userId);
    const [profile, [balance], mine] = await Promise.all([
      getProfile(kv, userId),
      balancesOf(kv, [userId]),
      handleDeposit('POST', 'mine', { userId, secret: input.secret }).catch(() => null),
    ]);
    const m = (mine?.status === 200 ? mine.body : {}) as {
      requests?: DepositRequest[];
      withdrawals?: WithdrawRequest[];
      unclaimed?: number;
      turnover?: Turnover;
    };
    ctx.me = {
      username: profile?.username ?? '',
      status: profile?.status ?? 'active',
      blockReason: profile?.blockReason ?? '',
      role: profile?.role ?? 'player',
      balance: balance ?? 0,
      unclaimed: m.unclaimed ?? 0,
      turnover: m.turnover ?? null,
      deposits: (m.requests ?? []).slice(0, 5),
      withdrawals: (m.withdrawals ?? []).slice(0, 5),
    };
  }
  return ctx;
};

/* ------------------------------------------------------------------ facts */

/**
 * Everything the assistant may state, in one place: the knowledge-base answers below use the same
 * numbers, and this text is what Gemini is allowed to answer from.
 */
const facts = (c: Ctx) => {
  const r = c.referral;
  return [
    'PRODUCT: Apex, a mobile web app. Main game: WinGo. Players are 18+ only. Currency: Bangladeshi Taka (৳).',
    'WINGO ROUNDS: four tables drawing every 30 seconds, 1 minute, 3 minutes and 5 minutes. Each round has a period number (date + table + sequence, Bangladesh time). Betting closes 5 seconds before each draw; a bet sent in the last 5 seconds is refused and not charged. One digit 0-9 is drawn per period and it is the same result for every player.',
    'COLOURS: 1,3,7,9 = green · 2,4,6,8 = red · 0 = red + violet · 5 = green + violet. SIZE: Big = 5-9, Small = 0-4.',
    'PAYOUTS (total returned = stake × multiplier, stake included): Big 1.94× · Small 1.94× · Green 1.94× · Red 1.94× · but Green when 5 is drawn and Red when 0 is drawn pay 1.5× (those numbers are also violet) · Violet 4.5× (on 0 or 5) · exact Number 9×. Example: ৳100 on Big that wins returns ৳194 (৳94 profit).',
    'BET RULES: stake = base amount (1, 5, 10, 20, 50 or 100) × quantity × multiplier (1, 5, 10, 20, 50, 100). At most 2 of the 3 bet types (size, colour, number) in the same round. Winnings are paid to the wallet automatically when the round settles. Results and the player\'s own bets are in the game\'s history tabs.',
    `DEPOSIT: methods ${list(c.methods)}. Min ${tk(c.limits.min)}, max ${tk(c.limits.max)} per request, whole Taka only. Steps: tap Deposit, pick a method and a receiving number, pay that number from your own ${list(c.methods.filter((m) => m !== 'USDT')) || 'mobile wallet'} app using the transaction type shown (Send Money or Cash Out), then submit the exact amount, the transaction ID (TrxID) from the receipt and the number you paid from. Staff check each payment against their own statement and then approve it; approved money is added to the wallet automatically. A TrxID can be used only once. Up to 3 deposits can wait for review at once. Always copy the receiving number fresh from the Deposit screen; numbers change.`,
    `WITHDRAW: to bKash, Nagad or USDT. Min ${tk(c.limits.withdrawMin)}, max ${tk(c.limits.withdrawMax)} per request, whole Taka. The amount leaves the wallet when requested; staff send the money by hand and add their payout TrxID, and status turns "paid". If staff reject it, the full amount returns to the wallet. Staff may instead set a task (wager a set amount and/or place a number of bets, sometimes with a bonus when done): the amount returns to the wallet, progress shows in the Withdraw sheet, and once the task is done the player requests the withdrawal again for staff to pay. Up to 2 withdrawals can wait at once. The account must not be suspended.`,
    `TURNOVER: before withdrawing, a player must wager ${r.turnoverMultiplier}× the total they have deposited (${Math.round(r.turnoverMultiplier * 100)}% of deposits), plus the wagering required by any claimed offer bonus. Progress is on the Withdraw screen. All bets count, won or lost.`,
    `REFERRAL: every player has an invite code and link (Account → Invite). ${
      r.bonusEnabled
        ? `When an invited friend makes their first approved deposit${r.minDepositForBonus > 0 ? ` of ${tk(r.minDepositForBonus)} or more` : ''}, the friend gets ${tk(r.refereeBonus)} and the inviter gets ${tk(r.referrerBonus)}.`
        : 'The referral deposit bonus is paused right now.'
    } The code must be entered when registering; it can't be added later.`,
    c.offers.length
      ? `OFFERS RUNNING NOW (Promotion tab): ${c.offers.map(OFFER_RULE).join(' | ')}.`
      : 'OFFERS: none running right now; new ones appear in the Promotion tab.',
    'ACCOUNT: register with a username and password. Accounts sign in on the device they were made on; a forgotten password can\'t be reset by email yet. A suspended account can\'t bet, deposit, claim offers or withdraw; only staff can lift it. Staff will never ask for a password, PIN or OTP.',
    'INSTALL: open the browser menu and choose "Add to Home screen" / "Install app".',
    'HUMAN HELP: the assistant can open a support ticket; staff answer it and the reply appears in this chat.',
  ].join('\n');
};

/* ------------------------------------------------------------------ answers */

const ASK_TICKET = 'Talk to a human';
const ticketOffer = (why: string): Answer => ({
  text: why,
  actions: ['ticket'],
});

const needLogin = (what: string): Answer => ({
  text: `Sign in and ask me again, and I'll check ${what} for you.`,
  actions: ['login'],
});

const blockedAnswer = (me: Me): Answer => ({
  text: `Your account is suspended${me.blockReason ? ` (reason: ${me.blockReason})` : ''}. While it is suspended you can't bet, deposit, claim offers or withdraw, and only our staff can review it.`,
  steps: [
    'Open a ticket below and explain your side; include any transaction IDs involved.',
    'Staff review the account and reply in this chat.',
    'Your balance stays as it is while the review runs.',
  ],
  actions: ['ticket'],
});

const howToDeposit = (c: Ctx): Answer => ({
  text: `You can deposit with ${list(c.methods)}, from ${tk(c.limits.min)} to ${tk(c.limits.max)} per request.`,
  steps: [
    'Tap Deposit, then choose a method and one of the receiving numbers shown.',
    'Copy the number fresh each time; numbers change, and money sent to an old number can\'t be traced quickly.',
    'In your bKash/Nagad app, pay that number with the transaction type shown on the card (Send Money or Cash Out). For USDT, send to the address on the network shown.',
    'Back in Apex, enter the exact amount, the TrxID from your payment receipt, and the number you paid from, then submit.',
    'Staff match it to their statement and approve it; the money is then added to your wallet automatically.',
  ],
  actions: ['deposit'],
  quick: ['My deposit is not added', 'What is turnover?'],
});

const depositStatus = (c: Ctx): Answer => {
  const me = c.me;
  if (!me) return { ...howToDeposit(c), text: 'I can check the status of your deposit once you\'re signed in. Meanwhile, here\'s how a deposit goes through:', actions: ['login', 'deposit'] };
  if (me.status === 'blocked') return blockedAnswer(me);
  if (me.unclaimed > 0)
    return {
      text: `Good news: ${tk(me.unclaimed)} has been approved and is waiting to go into your wallet. It's added automatically the next time the app syncs. Pull down to refresh or reopen the app.`,
      quick: ['Check my balance'],
    };
  const pending = me.deposits.filter((d) => d.status === 'pending');
  if (pending.length) {
    const lines = pending.map((d) => `${tk(d.amount)} via ${d.method}, TrxID ${d.trxId}, sent ${ago(d.createdAt)}`);
    const oldest = Math.max(...pending.map((d) => minutesSince(d.createdAt)));
    return {
      text: `Your deposit ${pending.length > 1 ? 'requests are' : 'request is'} waiting for staff review: ${lines.join('; ')}. Each payment is checked by hand against the receiving statement before approval.`,
      steps: [
        'Make sure the TrxID and amount you entered match your payment receipt exactly.',
        'Please don\'t submit the same payment again; a TrxID can only be used once.',
        oldest >= ESCALATE_AFTER_MIN
          ? `It has been waiting over ${ESCALATE_AFTER_MIN} minutes, so open a ticket below and staff will look at it directly.`
          : `If it's still pending after ${ESCALATE_AFTER_MIN} minutes, open a ticket here and staff will look at it directly.`,
      ],
      actions: oldest >= ESCALATE_AFTER_MIN ? ['ticket'] : undefined,
    };
  }
  const last = me.deposits[0];
  if (last?.status === 'rejected') return depositRejected(c);
  if (last?.status === 'approved' && minutesSince(last.reviewedAt ?? last.createdAt) < 24 * 60)
    return {
      text: `Your latest deposit of ${tk(last.amount)} (TrxID ${last.trxId}) was approved ${ago(last.reviewedAt ?? last.createdAt)}, and ${tk(last.credited)} was credited. Your wallet balance now is ${tk(me.balance)}.`,
      quick: ['Balance looks wrong', ASK_TICKET],
    };
  return {
    text: 'I don\'t see a deposit request from you that is waiting. If you paid but didn\'t submit the form, the money can\'t be matched to you yet.',
    steps: [
      'Tap Deposit and choose the same method and number you paid.',
      'Enter the exact amount, the TrxID from your receipt, and the number you paid from.',
      'Submit it; staff match it and approve it.',
      'If you sent money to a number not shown in the app, open a ticket with the TrxID.',
    ],
    actions: ['deposit', 'ticket'],
  };
};

const depositRejected = (c: Ctx): Answer => {
  const last = c.me?.deposits.find((d) => d.status === 'rejected');
  return {
    text: last
      ? `Your deposit of ${tk(last.amount)} (TrxID ${last.trxId}) was rejected${last.note ? `, with the note: "${last.note}"` : ''}. This usually means staff couldn't find a matching payment.`
      : 'A deposit is rejected when staff can\'t find a payment that matches what was submitted.',
    steps: [
      'Compare your receipt with what you submitted: TrxID, exact amount, and the number you paid from.',
      'Check that you paid the number shown in the app, with the transaction type it showed (Send Money or Cash Out).',
      'If the details were wrong, submit again with the correct TrxID. A TrxID that was already used can\'t be sent again.',
      'If everything was correct, open a ticket with the TrxID and a screenshot description of the receipt.',
    ],
    actions: ['deposit', 'ticket'],
  };
};

const howToWithdraw = (c: Ctx): Answer => ({
  text: `You can withdraw to bKash, Nagad or USDT, from ${tk(c.limits.withdrawMin)} to ${tk(c.limits.withdrawMax)} per request.`,
  steps: [
    `Finish your turnover first: wager ${c.referral.turnoverMultiplier}× what you've deposited (the Withdraw screen shows your progress).`,
    'Tap Withdraw, choose the method and enter your own account number (11 digits starting 01) or USDT address.',
    'Enter a whole amount and submit. It leaves your wallet straight away.',
    'Staff send the payment and add their TrxID. The request then shows as Paid. If it\'s rejected, the full amount comes back to your wallet.',
  ],
  actions: ['withdraw'],
  quick: ['My withdrawal is pending', 'What is turnover?'],
});

const turnoverLine = (t: Turnover) =>
  `You've deposited ${tk(t.deposited)}, so the rule asks for ${tk(t.required)} in bets (${t.multiplier}×${t.bonusWager ? ` plus ${tk(t.bonusWager)} owed on a bonus` : ''}). You've wagered ${tk(t.staked)} so far (${t.progress}%), and ${tk(t.remaining)} is left.`;

const withdrawStatus = (c: Ctx): Answer => {
  const me = c.me;
  if (!me) return { ...howToWithdraw(c), text: 'Sign in and I can check your withdrawal directly. Here\'s how a withdrawal works:', actions: ['login', 'withdraw'] };
  if (me.status === 'blocked') return blockedAnswer(me);

  const pending = me.withdrawals.filter((w) => w.status === 'pending');
  if (pending.length) {
    const oldest = Math.max(...pending.map((w) => minutesSince(w.createdAt)));
    return {
      text: `Your withdrawal ${pending.length > 1 ? 'requests are' : 'request is'} in the payout queue: ${pending
        .map((w) => `${tk(w.amount)} to ${w.method} ${masked(w.account)}, requested ${ago(w.createdAt)}`)
        .join('; ')}. Staff send each payout by hand, then mark it Paid with their TrxID.`,
      steps: [
        'Nothing more is needed from you, and please don\'t send duplicate requests.',
        'Check that the account number above is yours and can receive money. A wrong number gets the request rejected, and the money comes back to your wallet.',
        oldest >= ESCALATE_AFTER_MIN * 4
          ? 'It has been waiting a while, so open a ticket and staff will check it.'
          : 'If it\'s still pending after a few hours, open a ticket from here.',
      ],
      actions: oldest >= ESCALATE_AFTER_MIN * 4 ? ['ticket'] : undefined,
    };
  }
  const last = me.withdrawals[0];
  if (last?.status === 'paid' && minutesSince(last.reviewedAt ?? last.createdAt) < 3 * 24 * 60)
    return {
      text: `Your withdrawal of ${tk(last.amount)} to ${last.method} ${masked(last.account)} was paid ${ago(last.reviewedAt ?? last.createdAt)}${last.payoutTrx ? ` with TrxID ${last.payoutTrx}` : ''}.`,
      steps: [
        `Check your ${last.method} app's transaction history for that TrxID${last.method === 'USDT' ? ' (or the wallet\'s on-chain history)' : ''}.`,
        'Mobile-wallet payments can take a few minutes to show up.',
        'If you still can\'t find it, open a ticket and quote the TrxID above.',
      ],
      actions: ['ticket'],
    };
  if (last?.status === 'rejected' && minutesSince(last.reviewedAt ?? last.createdAt) < 3 * 24 * 60)
    return {
      text: `Your withdrawal of ${tk(last.amount)} was rejected${last.note ? ` ("${last.note}")` : ''}, and the full amount went back to your wallet. Your balance now is ${tk(me.balance)}.`,
      steps: ['Check the account number and method are correct and in your name.', 'Fix whatever the note mentions, then request again.'],
      actions: ['withdraw'],
    };
  if (me.turnover && !me.turnover.unlocked)
    return {
      text: `Withdrawals unlock once your turnover is complete. ${turnoverLine(me.turnover)}`,
      steps: ['Keep playing as usual; every bet counts, win or lose.', 'Your progress bar on the Withdraw screen updates as you play.', 'When it reaches 100%, the Withdraw button opens.'],
      actions: ['withdraw'],
    };
  if (me.balance < c.limits.withdrawMin)
    return { text: `The smallest withdrawal is ${tk(c.limits.withdrawMin)}, and your balance is ${tk(me.balance)}, so a withdrawal isn't possible yet.`, actions: ['withdraw'] };
  return {
    ...howToWithdraw(c),
    text: `Your account is ready to withdraw: turnover is complete and your balance is ${tk(me.balance)}.`,
  };
};

const turnoverAnswer = (c: Ctx): Answer => {
  const t = c.me?.turnover;
  const base = `Turnover is how much you need to bet before you can withdraw: ${c.referral.turnoverMultiplier}× the total you've deposited, plus any wagering an offer bonus asks for. Every bet counts, won or lost.`;
  if (!c.me) return { text: `${base} Sign in and I'll show your own progress.`, actions: ['login'] };
  if (!t || t.required === 0) return { text: `${base} You have no turnover requirement right now.` };
  return t.unlocked
    ? { text: `${base} Yours is complete (${tk(t.staked)} wagered of ${tk(t.required)}), so you can withdraw.`, actions: ['withdraw'] }
    : { text: `${base} ${turnoverLine(t)}`, actions: ['play'] };
};

const rules = (): Answer => ({
  text: 'WinGo draws one number from 0 to 9 each round, and you predict something about it before the round closes.',
  steps: [
    'Choose a table: 30 seconds, 1, 3 or 5 minutes.',
    'Pick Big (5-9) or Small (0-4), a colour, or an exact number.',
    'Colours: 1,3,7,9 green · 2,4,6,8 red · 0 red and violet · 5 green and violet.',
    'Set your amount and confirm before the last 5 seconds. Betting closes 5 seconds before the draw.',
    'Winnings go to your wallet automatically when the round settles.',
  ],
  actions: ['play'],
  quick: ['What are the payouts?', 'Why did I win less?'],
});

const payouts = (): Answer => ({
  text: 'Payouts are the total you get back, stake included.',
  steps: [
    'Big, Small, Green, Red: 1.94× (৳100 returns ৳194).',
    'Green when 5 is drawn, Red when 0 is drawn: 1.5×, because those numbers are also violet.',
    'Violet (0 or 5): 4.5×.',
    'Exact number: 9×.',
  ],
  quick: ['How do I play?', 'Why did I win less?'],
});

const timing = (): Answer => ({
  text: 'There are four tables, drawing every 30 seconds, 1 minute, 3 minutes and 5 minutes. Betting closes 5 seconds before each draw, and a bet sent in those last 5 seconds is refused and not charged.',
  steps: [
    'If you see "Betting is locked", wait for the next period to start, then bet again.',
    'Each round has a period number (date + table + sequence, Bangladesh time). Quote it if you report a problem.',
    'A slow connection can push a bet past the cut-off, so place bets with a few seconds to spare.',
  ],
  actions: ['play'],
});

const betProblem = (): Answer => ({
  text: 'A bet is refused for one of these reasons:',
  steps: [
    'It arrived in the last 5 seconds of the round (betting locked). It wasn\'t charged; bet in the next period.',
    'You already bet on 2 of the 3 bet types (size, colour, number) this round. Only 2 types are allowed per round.',
    'Your balance is lower than the stake. Lower the amount or make a deposit.',
    'The account is suspended. Ask me "is my account blocked?"',
    'If none of these fit, open a ticket and quote the period number.',
  ],
  actions: ['ticket'],
});

const resultDispute = (c: Ctx): Answer => ({
  text: 'Let\'s check that round together. Most "I won but got less" cases come from the payout rules.',
  steps: [
    'Open the game and the history tab with your bets, then find the period number.',
    'Compare your pick with the drawn number: Big is 5-9, Small is 0-4.',
    'Even-money wins return 1.94× in total: a ৳100 win shows ৳194 back (৳94 profit), not ৳200.',
    'Green on 5 and Red on 0 pay 1.5× (those numbers are also violet).',
    'Winnings are added when the round settles. Pull to refresh if your balance looks behind.',
    'Still wrong? Open a ticket with the period number, your pick and the amount.',
  ],
  actions: ['ticket'],
  quick: c.me ? ['Check my balance'] : undefined,
});

/** Careful wording: the result logic is the operator's to describe, so this states only what is true for every round and passes the rest to staff. */
const fairness = (): Answer => ({
  text: 'I understand the concern. Here\'s what I can tell you for certain: each period has one drawn number that is the same for every player, every past result is listed in the game\'s history, and the payout rates are fixed and shown above each bet. Winning isn\'t guaranteed, and no pattern in past results tells you the next one.',
  steps: [
    'If a specific round looks wrong, note the period number and your bet.',
    'Open a ticket and staff will review that round with you.',
    'Only bet what you can afford to lose, and take a break whenever it stops being fun.',
  ],
  actions: ['ticket'],
});

const predictions = (): Answer => ({
  text: 'No tool, signal or pattern can tell you the next result. Past rounds don\'t predict future ones. Anyone selling "sure win" predictions, hacks or VIP signals is running a scam, and we\'re not linked to them.',
  steps: ['Never pay for predictions or share your password with anyone offering them.', 'Set a budget before you play and stop when you reach it.'],
  quick: ['How do I play?', 'What are the payouts?'],
});

const referralAnswer = (c: Ctx): Answer => {
  const r = c.referral;
  return {
    text: r.bonusEnabled
      ? `Invite friends with your code or link. When a friend makes their first approved deposit${r.minDepositForBonus > 0 ? ` of ${tk(r.minDepositForBonus)} or more` : ''}, they get ${tk(r.refereeBonus)} and you get ${tk(r.referrerBonus)}.`
      : 'Every player has an invite code and link, but the referral deposit bonus is paused right now. Check the Invite page for updates.',
    steps: [
      'Go to Account → Invite to copy your code or share link.',
      'Your friend must enter the code when they register. It can\'t be added afterwards.',
      'The bonuses are paid automatically when their first deposit is approved.',
      `Bonus money counts toward turnover like any deposit (${r.turnoverMultiplier}× before withdrawing).`,
    ],
    actions: ['invite'],
  };
};

const offersAnswer = (c: Ctx): Answer =>
  c.offers.length
    ? {
        text: `${c.offers.length === 1 ? 'This offer is' : 'These offers are'} running now:`,
        steps: c.offers.map(OFFER_RULE),
        actions: ['offers'],
        quick: ['What is turnover?', 'Invite bonus'],
      }
    : {
        text: `There's no offer running right now. New ones appear in the Promotion tab.${c.referral.bonusEnabled ? ` You can still earn ${tk(c.referral.referrerBonus)} per friend you invite.` : ''}`,
        actions: ['offers', 'invite'],
      };

const accountStatus = (c: Ctx): Answer => {
  if (!c.me) return needLogin('your account status');
  if (c.me.status === 'blocked') return blockedAnswer(c.me);
  return { text: `Your account ${c.me.username ? `"${c.me.username}" ` : ''}is active and in good standing. Is something not working? Tell me what you see.` };
};

const balanceAnswer = (c: Ctx): Answer => {
  if (!c.me) return needLogin('your balance');
  const me = c.me;
  const parts = [`Your wallet balance is ${tk(me.balance)}.`];
  if (me.unclaimed > 0) parts.push(`Another ${tk(me.unclaimed)} from an approved deposit is on its way in. It's added when the app syncs.`);
  const waiting = me.withdrawals.filter((w) => w.status === 'pending').reduce((s, w) => s + w.amount, 0);
  if (waiting > 0) parts.push(`${tk(waiting)} is set aside for a pending withdrawal, so it isn't in this balance.`);
  return {
    text: parts.join(' '),
    steps: ['If the number in the app looks different, pull down to refresh or reopen the app.', 'If a specific bet or payment looks missing, tell me which one, or open a ticket with its period number or TrxID.'],
  };
};

const ANSWERS: Record<string, (c: Ctx) => Answer> = {
  greet: (c) => ({
    text: `Hi${c.me?.username ? ` ${c.me.username}` : ''}! I'm the Apex support assistant. Ask me anything about deposits, withdrawals, turnover, bonuses or how to play. I can also check your own requests.`,
    quick: ['My deposit is not added', 'My withdrawal is pending', 'What is turnover?', 'How do I play?'],
  }),
  thanks: () => ({ text: 'You\'re welcome! I\'m here any time you need help. Play responsibly.', quick: ['How do I play?', 'Bonuses'] }),
  human: () => ticketOffer('Of course. Open a ticket below with a short description (and any TrxID or period number). Staff answer it, and their reply shows up right here in this chat.'),
  deposit_howto: howToDeposit,
  deposit_issue: depositStatus,
  deposit_rejected: depositRejected,
  withdraw_howto: howToWithdraw,
  withdraw_issue: withdrawStatus,
  withdraw_rejected: withdrawStatus,
  turnover: turnoverAnswer,
  limits: (c) => ({
    text: `Deposit: ${tk(c.limits.min)} to ${tk(c.limits.max)} per request (up to 3 waiting at once). Withdrawal: ${tk(c.limits.withdrawMin)} to ${tk(c.limits.withdrawMax)} per request (up to 2 waiting at once). Whole Taka only.`,
    quick: ['How do I deposit?', 'How do I withdraw?'],
  }),
  methods: (c) => ({
    text: `Deposits: ${list(c.methods)}. Withdrawals: bKash, Nagad or USDT. Pay only to the numbers shown inside the Deposit screen, and copy them fresh each time.`,
    steps: [
      'bKash/Nagad: use the exact transaction type on the card. Send Money goes to personal numbers, Cash Out to agent numbers.',
      'USDT: send only on the network written on the card; other networks can\'t be recovered.',
      'Other methods such as Rocket or bank cards aren\'t supported yet.',
    ],
    actions: ['deposit'],
  }),
  trxid: () => ({
    text: 'The TrxID (transaction ID) is the code on your payment receipt, e.g. "BHG7K2LMQ1". It\'s how staff find your payment.',
    steps: [
      'In bKash/Nagad, open Transactions (statement) and tap the payment; the TrxID is shown there and in the confirmation SMS.',
      'Copy it exactly: letters and digits, no spaces.',
      'For USDT, use the transaction hash from your wallet.',
      'Each TrxID can be submitted only once.',
    ],
  }),
  rules: rules,
  odds: payouts,
  timing: timing,
  bet_issue: betProblem,
  result_dispute: resultDispute,
  fairness: fairness,
  predict: predictions,
  referral: referralAnswer,
  offers: offersAnswer,
  account_blocked: accountStatus,
  balance: balanceAnswer,
  password: () => ({
    text: 'Accounts sign in on the device they were created on, and a forgotten password can\'t be reset by email yet.',
    steps: [
      'Check you\'re on the same phone and browser you registered with.',
      'Check the username spelling and the Caps Lock setting.',
      'If you still can\'t get in, open a ticket with your username and the phone number you used. If you have a balance, staff can help.',
      'Never share your password or any OTP; staff will never ask for them.',
    ],
    actions: ['login', 'ticket'],
  }),
  register: (c) => ({
    text: 'Creating an account takes under a minute.',
    steps: [
      'Tap Register and choose a username and password.',
      c.referral.bonusEnabled ? `If a friend invited you, enter their invite code now to get ${tk(c.referral.refereeBonus)} on your first deposit. It can't be added later.` : 'If a friend invited you, enter their invite code now; it can\'t be added later.',
      'Make your first deposit and start playing. You must be 18 or older.',
    ],
    actions: ['register'],
  }),
  install: () => ({
    text: 'Apex works like an app straight from your browser.',
    steps: ['Open the browser menu (⋮ on Android, Share on iPhone).', 'Tap "Add to Home screen" or "Install app".', 'Open Apex from the new icon; it runs full screen.'],
    actions: ['install'],
  }),
  agent: () =>
    ticketOffer('Agents bring in players and earn commission on their activity. If you\'d like to become an agent, open a ticket with your name, contact number and area, and our team will get back to you.'),
  security: () => ({
    text: 'Please be careful: Apex staff will never ask for your password, PIN or OTP, never message you first on WhatsApp/Telegram asking for money, and never give a deposit number outside the app.',
    steps: [
      'Don\'t share your password or OTP with anyone.',
      'Deposit only to numbers shown inside the Deposit screen.',
      'If someone contacted you claiming to be us, open a ticket with their number so we can warn others.',
    ],
    actions: ['ticket'],
  }),
  responsible: () => ({
    text: 'Thank you for telling me. Your wellbeing matters more than any game. If playing doesn\'t feel fun or under control any more, taking a break is the right call.',
    steps: [
      'Stop for today and set a budget you won\'t go over.',
      'Never chase losses or borrow money to play.',
      'If you want your account closed or paused, open a ticket and staff will lock it for you.',
      'Talking to someone you trust helps. In Bangladesh, Kaan Pete Roi offers free, confidential emotional support.',
    ],
    actions: ['ticket'],
  }),
  about: () => ({
    text: 'Apex is a mobile gaming app built around WinGo, a fast number game with 30-second to 5-minute rounds. It\'s for players aged 18+, in Taka, with deposits and withdrawals through bKash, Nagad and USDT.',
    quick: ['How do I play?', 'How do I deposit?', 'Bonuses'],
  }),
  status: (c) => {
    if (!c.me) return needLogin('your deposits and withdrawals');
    const d = c.me.deposits[0];
    const w = c.me.withdrawals[0];
    const lines = [
      `Balance: ${tk(c.me.balance)}.`,
      d ? `Latest deposit: ${tk(d.amount)} via ${d.method}, ${d.status} (${ago(d.createdAt)}).` : 'No deposits yet.',
      w ? `Latest withdrawal: ${tk(w.amount)} to ${w.method}, ${w.status} (${ago(w.createdAt)}).` : 'No withdrawals yet.',
    ];
    if (c.me.turnover && !c.me.turnover.unlocked) lines.push(`Turnover: ${c.me.turnover.progress}% done, ${tk(c.me.turnover.remaining)} left.`);
    return { text: lines.join(' '), quick: ['My deposit is not added', 'My withdrawal is pending'] };
  },
};

/* ------------------------------------------------------------------ matching */

/** Words that turn "deposit"/"withdraw" into a problem report (English, Banglish, Bangla). */
const PROBLEM =
  /\b(not|no|never|didn'?t|did not|haven'?t|hasn'?t|isn'?t|wasn'?t|can'?t|cannot|pending|stuck|late|delay|slow|problem|issue|fail(ed)?|missing|still|where|when|status|hoy ?ni|hoi ?ni|hocche ?na|hoyna|ase ?ni|ashe ?ni|ashe ?nai|aseni|pai ?ni|paini|pacchi ?na|kokhon|keno)\b|হয়নি|হচ্ছে না|আসেনি|পাইনি|কখন|কেন/;
const DEPOSIT = /deposit|recharge|add (money|fund|balance)|top ?up|\bjoma\b|\bdipo|জমা|ডিপোজিট|রিচার্জ/;
const WITHDRAW = /withdraw|with ?draw|cash ?out|payout|uttolon|\btula\b|\btulte\b|উত্তোলন|উইথড্র|তুল/;
const REJECT = /reject|declin|cancel|refus|বাতিল/;

type Rule = [RegExp, number];
const INTENTS: { id: string; rules: Rule[]; needs?: RegExp[] }[] = [
  { id: 'responsible', rules: [[/addict|can'?t stop|cannot stop|self.?exclu|take a break|stop (me )?playing|close (my )?account|delete (my )?account|lost (all|everything)|in debt|borrow(ed)? money|suicid|depress/, 6]] },
  { id: 'security', rules: [[/\botp\b|share (my )?(password|pin)|someone (asked|called|messaged|texted)|whats ?app|telegram|fake (support|agent|number)|scammer|impersonat/, 5]] },
  { id: 'human', rules: [[/talk to (an? )?(human|person|someone|agent|staff)|real person|live (agent|person|support)|customer (care|service)|support team|manager|\bcomplain|complaint|\bticket\b|call me|অভিযোগ/, 5]] },
  { id: 'deposit_rejected', rules: [[DEPOSIT, 2], [REJECT, 3]], needs: [DEPOSIT, REJECT] },
  { id: 'withdraw_rejected', rules: [[WITHDRAW, 2], [REJECT, 3]], needs: [WITHDRAW, REJECT] },
  { id: 'turnover', rules: [[/turn ?over|wager|roll ?over|bet requirement|টার্নওভার/, 5], [/withdraw (button )?(is )?(disabled|locked|grey|gray|off)|can'?t withdraw|cannot withdraw|unable to withdraw|withdraw (hocche|hoy) ?na/, 4]] },
  { id: 'deposit_issue', rules: [[DEPOSIT, 2], [PROBLEM, 3]], needs: [DEPOSIT, PROBLEM] },
  { id: 'withdraw_issue', rules: [[WITHDRAW, 2], [PROBLEM, 3]], needs: [WITHDRAW, PROBLEM] },
  { id: 'trxid', rules: [[/\btrx|transaction (id|number|no)|txn|trans ?id|\bhash\b|ট্রানজেকশন/, 4]] },
  { id: 'limits', rules: [[/\bmin(imum)?\b|\bmax(imum)?\b|limit|lowest|highest|koto taka|কত টাকা|smallest|largest/, 3]] },
  { id: 'methods', rules: [[/bkash|b-kash|nagad|rocket|usdt|crypto|binance|trc ?20|payment method|\bbank\b|\bcard\b|upay|বিকাশ|নগদ/, 3]] },
  { id: 'deposit_howto', rules: [[DEPOSIT, 3], [/\bhow\b|kivabe|kibhabe|kemne|কিভাবে|কীভাবে|steps?\b|process|procedure|way to/, 2]], needs: [DEPOSIT] },
  { id: 'withdraw_howto', rules: [[WITHDRAW, 3], [/\bhow\b|kivabe|kibhabe|kemne|কিভাবে|কীভাবে|steps?\b|process|procedure|way to/, 2]], needs: [WITHDRAW] },
  { id: 'result_dispute', rules: [[/won but|win but|not paid|result (is )?wrong|wrong result|didn'?t get (my )?(win|winning|prize)|got less|less (money|than)|only (got|1\.9)|balance (wrong|missing|decreas|reduc|less|cut)|money (gone|missing|deducted|cut)|kete (nise|nilo|geche)|টাকা কেটে|bet (amount )?(cut|deducted)/, 5]] },
  { id: 'fairness', rules: [[/rigg?ed|\bfair\b|unfair|cheat|\bscam|fake|manipulat|fixed (game|result)|always (lose|losing)|keep losing|losing (every|all)|বাটপার|প্রতারণা|চিট/, 5]] },
  { id: 'predict', rules: [[/predict|prediction|signal|\bhack|trick|strategy|sure ?win|always win|\bpattern|formula|next (result|number|round)|guess|tips?\b|vip group/, 4]] },
  { id: 'bet_issue', rules: [[/bet (failed|not (placed|accepted|working))|can'?t (place|put) (a )?bet|cannot bet|can'?t bet|bet (is )?refused|categor|only (2|two) (types|bets)|betting is locked/, 5]] },
  { id: 'timing', rules: [[/period|round|timer|countdown|\block(ed)?\b|closes|30 ?s(ec)?|1 ?min|3 ?min|5 ?min|how often|draw time|when (is|does) (the )?(draw|result)/, 2]] },
  { id: 'odds', rules: [[/payout|odds|multiplier|1\.94|how much (will|do|can|would) (i|you) (win|get)|return|\bprofit|koto pabo|কত পাবো|x ?9|4\.5/, 4]] },
  { id: 'rules', rules: [[/how (to|do (i|you)) play|rules?|wingo|win ?go|\bbig\b|\bsmall\b|colou?r|green|\bred\b|violet|which number|how (does )?(it|the game) work|khel(bo|te)|খেলা|খেলব/, 2]] },
  { id: 'referral', rules: [[/refer|invite|friend|invitation|affiliate|share (my )?link|my code|invite code|রেফার|বন্ধু/, 4]] },
  { id: 'offers', rules: [[/bonus|offer|promo|promotion|cash ?back|free (money|bonus|taka)|reward|gift|event|বোনাস|অফার/, 3]] },
  { id: 'account_blocked', rules: [[/suspend|blocked|\bblock\b|banned|\bban\b|disabled|account (is )?(locked|closed|frozen)|ব্লক/, 5]] },
  { id: 'balance', rules: [[/balance|wallet|my money|how much (money )?(do )?i have|ব্যালেন্স/, 3]] },
  { id: 'status', rules: [[/my (request|requests|transactions?|history)|check (my )?(account|status)|account status|update on my/, 3]] },
  { id: 'password', rules: [[/password|forgot|reset|\bpin\b|log ?in|sign ?in|can'?t (log|enter|open)|cannot (log|enter)|পাসওয়ার্ড|লগইন/, 4]] },
  { id: 'register', rules: [[/register|sign ?up|create (an |new )?account|new account|open (an )?account|রেজিস্টার/, 4]] },
  { id: 'install', rules: [[/install|download|\bapk\b|home ?screen|add to home|play ?store|app store|(get|the) app\b/, 4]] },
  { id: 'agent', rules: [[/become (an? )?agent|agent (program|commission|apply|join|account|ship)|be an agent|reseller|work with you|এজেন্ট/, 5]] },
  { id: 'about', rules: [[/what is apex|who are you|about (apex|you|this)|\blegit\b|licen[cs]e|is (this|it|apex) (safe|real|trusted)|company/, 4]] },
  { id: 'greet', rules: [[/^(hi+|hello+|hey+|hlw|helo|salam|assalam\w*|as-?salam\w*|good (morning|afternoon|evening)|yo|hii+)\b|^হ্যালো|^আসসালামু|^সালাম/, 2]] },
  { id: 'thanks', rules: [[/thank|thx|tnx|\bty\b|dhonnobad|dhonnobaad|ধন্যবাদ|\bbye\b|that'?s all|solved|got it|it worked/, 3]] },
];

/** A follow-up such as "still not" or "why?" keeps the previous topic. */
const FOLLOW_UP = /^(still|yet|why|and|what about|but|same|again|not (yet|working)|nope|no\b|hmm|ok but|huh|\?+$|kono|ekhono|akhono|keno|এখনো|কেন)/;

export const classify = (raw: string, lastIntent?: string) => {
  const m = raw.toLowerCase();
  let best = { id: '', score: 0 };
  for (const intent of INTENTS) {
    if (intent.needs && !intent.needs.every((r) => r.test(m))) continue;
    const score = intent.rules.reduce((s, [re, w]) => s + (re.test(m) ? w : 0), 0);
    if (score > best.score) best = { id: intent.id, score };
  }
  // A short follow-up keeps the last topic, and a problem word moves a how-to to its status check
  if ((!best.id || best.id === 'greet') && lastIntent && ANSWERS[lastIntent] && (FOLLOW_UP.test(m.trim()) || m.length < 18)) {
    const promoted = lastIntent === 'deposit_howto' ? 'deposit_issue' : lastIntent === 'withdraw_howto' ? 'withdraw_issue' : lastIntent;
    return { id: promoted, score: 1, followUp: true };
  }
  return { ...best, followUp: false };
};

const fallback = (c: Ctx): Answer => ({
  text: 'I\'m not sure I understood that. Could you say it another way? Here are the things I can help with most. If it\'s something else, I\'ll pass it to our staff.',
  quick: ['My deposit is not added', 'My withdrawal is pending', 'What is turnover?', 'How do I play?', c.offers.length ? 'Bonuses' : 'Invite bonus', ASK_TICKET],
});

const answerFor = (c: Ctx, intent: string, followUp: boolean): Answer => {
  const a = ANSWERS[intent]?.(c) ?? fallback(c);
  if (!followUp) return a;
  // Second time on the same problem: make sure a person is one tap away
  const actions = a.actions?.includes('ticket') ? a.actions : [...(a.actions ?? []), 'ticket' as const];
  return { ...a, text: `${a.text} If this didn't solve it, I can hand it to our staff right away.`, actions };
};

/* ------------------------------------------------------------------ gemini */

const BANGLA = /[ঀ-৿]/;

const personalFacts = (me: Me | null) => {
  if (!me) return 'The player is not signed in; you cannot see their account. Ask them to sign in for account-specific checks.';
  const t = me.turnover;
  return [
    `Signed-in player: ${me.username || 'unknown'}, role ${me.role}, account ${me.status}${me.blockReason ? ` (reason: ${me.blockReason})` : ''}.`,
    `Wallet balance ${tk(me.balance)}; approved deposit waiting to be added ${tk(me.unclaimed)}.`,
    t ? `Turnover: deposited ${tk(t.deposited)}, required ${tk(t.required)}, wagered ${tk(t.staked)}, remaining ${tk(t.remaining)}, ${t.unlocked ? 'complete' : 'not complete'}.` : '',
    me.deposits.length
      ? `Recent deposits: ${me.deposits.map((d) => `${tk(d.amount)} ${d.method} TrxID ${d.trxId} ${d.status} ${ago(d.createdAt)}${d.note ? ` note "${d.note}"` : ''}`).join('; ')}.`
      : 'No deposits.',
    me.withdrawals.length
      ? `Recent withdrawals: ${me.withdrawals.map((w) => `${tk(w.amount)} to ${w.method} ${masked(w.account)} ${w.status} ${ago(w.createdAt)}${w.payoutTrx ? ` payout TrxID ${w.payoutTrx}` : ''}${w.note ? ` note "${w.note}"` : ''}`).join('; ')}.`
      : 'No withdrawals.',
  ]
    .filter(Boolean)
    .join('\n');
};

const SYSTEM = (c: Ctx) => `You are the customer support assistant inside the Apex app. Be warm, calm, professional and brief (2-4 short sentences).

Rules:
- Answer ONLY from FACTS and PLAYER below. If the answer isn't there, say you'll pass it to staff and suggest opening a ticket. Never invent numbers, times, policies, phone numbers or links.
- Reply in the player's language: Bangla script if they wrote Bangla, Banglish (Bangla in Latin letters) if they wrote that, otherwise English.
- Never claim results are random, fair, independent, audited or that any game has a particular return-to-player; never promise wins or give betting strategies or predictions. If asked whether results are fair or rigged, say only that each period has one result shown to everyone in the history, payout rates are fixed, wins aren't guaranteed, and staff will review any specific round via a ticket.
- Never ask for or repeat passwords, PINs or OTPs. Don't show full account numbers.
- Don't push the player to deposit or bet more. If they mention losing control, debt or distress, respond with care and suggest a break and a ticket to pause their account.
- A checklist (STEPS) will be shown under your message by the app. Do not repeat or renumber it; write only the short message that comes before it.
- Plain text only, no markdown.

FACTS
${facts(c)}

PLAYER
${personalFacts(c.me)}`;

const AI_TIMEOUT_MS = 7000;

const rewrite = async (c: Ctx, message: string, history: ChatLine[], draft: Answer, matched: boolean): Promise<string | null> => {
  const apiKey = process.env.GEMINI_API_KEY;
  if (!apiKey || apiKey === 'MY_GEMINI_API_KEY') return null;
  try {
    const { GoogleGenAI } = await import('@google/genai');
    const ai = new GoogleGenAI({ apiKey });
    const contents = [
      ...history.map((h) => ({ role: h.from === 'user' ? 'user' : 'model', parts: [{ text: h.text }] })),
      {
        role: 'user',
        parts: [
          {
            text: `${message}\n\n[Support draft for reference: ${matched ? draft.text : '(no matching topic)'}${draft.steps?.length ? `\nSTEPS shown under your reply:\n- ${draft.steps.join('\n- ')}` : ''}]`,
          },
        ],
      },
    ];
    const call = ai.models.generateContent({
      model: process.env.SUPPORT_AI_MODEL || 'gemini-2.5-flash',
      contents,
      config: { systemInstruction: SYSTEM(c), temperature: 0.3, maxOutputTokens: 400 },
    });
    const res = await Promise.race([call, new Promise<null>((r) => setTimeout(() => r(null), AI_TIMEOUT_MS))]);
    const out = res?.text?.trim();
    return out ? out.slice(0, 1200) : null;
  } catch (err) {
    console.error('[support] AI reply failed, using the knowledge base', err);
    return null;
  }
};

/* ------------------------------------------------------------------ chat */

const readHistory = (v: unknown): ChatLine[] =>
  (Array.isArray(v) ? v : [])
    .slice(-MAX_HISTORY)
    .map((h) => ({ from: (h as ChatLine)?.from === 'bot' ? ('bot' as const) : ('user' as const), text: text((h as ChatLine)?.text, MAX_MESSAGE) }))
    .filter((h) => h.text);

const chat = async (kv: KV, input: Record<string, unknown>, meta: ClientMeta): Promise<Result> => {
  const message = text(input.message, MAX_MESSAGE);
  if (!message) return fail(400, 'Type a message');
  if (await overLimit(kv, 'chat', meta.ip, CHAT_PER_MIN, 60)) return fail(429, 'You\'re sending messages very fast. Please wait a moment.');

  const ctx = await loadContext(kv, input);
  const { id, followUp } = classify(message, text(input.lastIntent, 32) || undefined);
  const draft = id ? answerFor(ctx, id, followUp) : fallback(ctx);

  if (!id) {
    // Keep what the assistant couldn't answer, so staff can see what to add next
    await kv.lpush(K.unknown, JSON.stringify({ at: new Date().toISOString(), text: message, username: ctx.me?.username ?? '' } satisfies Unanswered));
    await kv.ltrim(K.unknown, 0, 199);
  }

  const wantsAi = !!id || BANGLA.test(message) || message.split(' ').length > 3;
  const ai = wantsAi ? await rewrite(ctx, message, readHistory(input.history), draft, !!id) : null;
  const reply: Answer = ai ? { ...draft, text: ai, quick: id ? draft.quick : draft.quick?.slice(-2) } : draft;
  return ok({ ...reply, intent: id || 'unknown', ai: !!ai });
};

/* ------------------------------------------------------------------ tickets */

const readTickets = async (kv: KV, ids: string[]) =>
  (await kv.mget(ids.map(K.ticket))).map((raw) => parse<Ticket>(raw)).filter((x): x is Ticket => !!x);

const publicTicket = (t: Ticket) => ({
  id: t.id,
  no: t.no,
  topic: t.topic,
  message: t.message,
  status: t.status,
  reply: t.reply,
  createdAt: t.createdAt,
  updatedAt: t.updatedAt,
});

const openTicket = async (kv: KV, input: Record<string, unknown>, meta: ClientMeta): Promise<Result> => {
  const message = text(input.message, 1000);
  if (message.length < 5) return fail(400, 'Please describe the problem in a few words');
  const signedIn = !!(input.userId && input.secret && (await authUser(kv, input.userId, input.secret)));
  const userId = signedIn ? String(input.userId) : null;
  const contact = text(input.contact, 60);
  if (!signedIn && contact.replace(/\D/g, '').length < 10 && !/@/.test(contact))
    return fail(400, 'Add a phone number or email so staff can reach you, or sign in first');
  if (await overLimit(kv, 'ticket', userId ?? meta.ip, TICKETS_PER_HOUR, 3600))
    return fail(429, 'You\'ve opened several tickets already. Staff will answer them shortly.');

  const profile = userId ? await getProfile(kv, userId) : null;
  const now = new Date().toISOString();
  const seq = await kv.incrbyGet(K.seq, 1);
  const ticket: Ticket = {
    id: randomUUID(),
    no: `T-${1000 + seq}`,
    userId,
    username: profile?.username || text(input.username, 24) || 'guest',
    contact,
    topic: text(input.topic, 32) || 'general',
    message,
    transcript: readHistory(input.transcript).slice(-MAX_HISTORY),
    status: 'open',
    reply: '',
    repliedBy: '',
    createdAt: now,
    updatedAt: now,
    ip: meta.ip,
    device: meta.device,
  };
  await kv.set(K.ticket(ticket.id), JSON.stringify(ticket));
  await kv.lpush(K.tickets, ticket.id);
  await kv.ltrim(K.tickets, 0, 999);
  if (userId) await kv.lpush(K.mine(userId), ticket.id);
  return ok({ ticket: publicTicket(ticket) });
};

const myTickets = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  if (!(await authUser(kv, input.userId, input.secret))) return fail(403, 'Account mismatch');
  const ids = await kv.lrange(K.mine(String(input.userId)), 0, 19);
  return ok({ tickets: (await readTickets(kv, ids)).map(publicTicket) });
};

const adminList = async (kv: KV): Promise<Result> => {
  const ids = await kv.lrange(K.tickets, 0, 299);
  const tickets = await readTickets(kv, ids);
  const unknown = (await kv.lrange(K.unknown, 0, 99)).map((r) => parse<Unanswered>(r)).filter((x): x is Unanswered => !!x);
  return ok({
    tickets,
    unknown,
    counts: {
      open: tickets.filter((t) => t.status === 'open').length,
      answered: tickets.filter((t) => t.status === 'answered').length,
      closed: tickets.filter((t) => t.status === 'closed').length,
    },
    ai: !!process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY !== 'MY_GEMINI_API_KEY',
  });
};

const updateTicket = async (kv: KV, input: Record<string, unknown>, staff: string): Promise<Result> => {
  const t = parse<Ticket>(await kv.get(K.ticket(String(input.id ?? ''))));
  if (!t) return fail(404, 'Ticket not found');
  const reply = text(input.reply, 1500);
  const status = ['open', 'answered', 'closed'].includes(String(input.status)) ? (String(input.status) as Ticket['status']) : null;
  if (reply) {
    t.reply = reply;
    t.repliedBy = staff;
    t.status = status ?? 'answered';
  } else if (status) t.status = status;
  else return fail(400, 'Nothing to change');
  t.updatedAt = new Date().toISOString();
  await kv.set(K.ticket(t.id), JSON.stringify(t));
  return ok({ ticket: t });
};

const forgetUnknown = async (kv: KV, input: Record<string, unknown>): Promise<Result> => {
  const all = await kv.lrange(K.unknown, 0, 199);
  const keep = all.filter((r) => parse<Unanswered>(r)?.at !== input.at);
  await kv.del(K.unknown);
  for (const r of keep) await kv.rpush(K.unknown, r);
  return ok({ removed: all.length - keep.length });
};

/* ------------------------------------------------------------------ handler */

/** Shared by the Vercel Function below and server.ts. */
export async function handleSupport(
  method: string,
  action: string,
  input: Record<string, unknown>,
  adminKey?: string | null,
  meta: ClientMeta = { ip: '', country: '', device: '' }
): Promise<Result> {
  const { kv } = getStore();
  try {
    if (['admin', 'update', 'forget'].includes(action)) {
      const auth = await authorizeAdmin(kv, adminKey, ['support']);
      if (!auth.ok) return fail(auth.status, auth.error);
      if (method === 'GET' && action === 'admin') return adminList(kv);
      if (method === 'POST' && action === 'update') return updateTicket(kv, input, auth.identity?.username || 'staff');
      if (method === 'POST' && action === 'forget') return forgetUnknown(kv, input);
      return fail(400, 'Unknown action');
    }
    if (method === 'POST' && action === 'chat') return chat(kv, input, meta);
    if (method === 'POST' && action === 'ticket') return openTicket(kv, input, meta);
    if (method === 'POST' && action === 'mine') return myTickets(kv, input);
    return fail(400, 'Unknown action');
  } catch (err) {
    console.error('[support]', err);
    return fail(500, 'Support is unavailable right now. Please try again in a moment.');
  }
}

const respond = async (request: Request, input: Record<string, unknown>) => {
  const url = new URL(request.url);
  const r = await handleSupport(
    request.method,
    url.searchParams.get('action') || '',
    input,
    request.headers.get('x-admin-key'),
    metaFrom((n) => request.headers.get(n))
  );
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
};

export function GET(request: Request) {
  return respond(request, Object.fromEntries(new URL(request.url).searchParams));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return respond(request, body && typeof body === 'object' ? body : {});
}
