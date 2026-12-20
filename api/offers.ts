/**
 * /api/offers — bonus offers the admin creates, and the players who claim them.
 *
 * Kinds of offer:
 *   first_deposit  bonus on the player's first approved deposit (once per player)
 *   nth_deposit    bonus on the player's 2nd, 3rd, … approved deposit (`depositNumber`, once per player)
 *   deposit        bonus on an approved deposit made while the offer runs (reload bonus)
 *   turnover       join, then wager `target` taka to unlock the bonus
 *   cashback       join, then get a share of the net loss since joining (at least `target`)
 *   free           a gift anyone can claim, optionally only after depositing `minDeposit` in total
 *
 * The bonus is fixed taka or a percent of the basis (deposit, wager or loss), capped at `maxBonus`.
 * Every bonus can carry a wagering requirement (`wagerMultiplier` × bonus) that is added to the
 * player's withdrawal turnover (see bonusWagerKey in _users.ts). An offer may need a promo code,
 * limit how often one player claims it, and stop when its total budget is spent. One deposit can
 * earn only one deposit bonus, across every offer.
 *
 *   GET  ?action=list                                   active offers (no player status)
 *   POST ?action=list   { userId, secret }              active offers with this player's status
 *   POST ?action=join   { userId, secret, offerId }     start tracking a turnover / cashback offer
 *   POST ?action=claim  { userId, secret, username, offerId, code? }
 *   GET  ?action=admin                  header x-admin-key   offers, their totals, recent claims
 *   GET  ?action=claims&offerId=ID      header x-admin-key   every claim and participant of one offer
 *   POST ?action=save   { offer }       header x-admin-key   create or edit
 *   POST ?action=delete { id }          header x-admin-key   remove (claims keep their history)
 *
 * Storage: see _store.ts.
 */
import { randomUUID } from "node:crypto";
import {
  adminProtected,
  getStore,
  metaFrom,
  storageProblem,
  type ClientMeta,
  type KV,
  type StorageKind,
} from "./_store.js";
import { authorizeAdmin } from "./_adminAuth.js";
import { authUser, credit as walletCredit } from "./_wallet.js";
import {
  bonusWagerKey,
  getProfile,
  getProfiles,
  statsOf,
  track,
  type UserStats,
} from "./_users.js";
import { myRequests, type DepositRequest } from "./deposit.js";

export const OFFER_KINDS = [
  "first_deposit",
  "nth_deposit",
  "deposit",
  "turnover",
  "cashback",
  "free",
] as const;
export type OfferKind = (typeof OFFER_KINDS)[number];

export interface Offer {
  id: string;
  kind: OfferKind;
  title: string;
  description: string;
  bonusType: "fixed" | "percent";
  /** Taka (fixed) or percent of the basis (percent). */
  bonusValue: number;
  /** Largest bonus for a percent offer, in taka; 0 = no cap. */
  maxBonus: number;
  /** Deposit offers: smallest qualifying deposit. Free offers: total deposited needed. */
  minDeposit: number;
  /** Turnover: taka to wager after joining. Cashback: smallest net loss that pays. */
  target: number;
  /** Deposit-ladder offers: which approved deposit pays (1 = first, 2 = second, …); 0 for other kinds. */
  depositNumber?: number;
  /** The bonus × this must be wagered before the player can withdraw; 0 = none. */
  wagerMultiplier: number;
  /** Claims one player may make; 0 = unlimited. Always 1 for first-deposit offers. */
  maxClaimsPerUser: number;
  /** Total taka this offer may pay out; 0 = unlimited. */
  totalBudget: number;
  /** Code the player must enter to claim; '' = none. */
  promoCode: string;
  startsAt: string | null;
  endsAt: string | null;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OfferClaim {
  id: string;
  offerId: string;
  /** Copied at claim time, so edits or deletion don't rewrite history. */
  offerTitle: string;
  kind: OfferKind;
  userId: string;
  username: string;
  /** Bonus credited, in taka. */
  amount: number;
  /** What the bonus was worked out from: deposit, wager or loss, in taka (0 for free offers). */
  basis: number;
  /** Deposit request the bonus was paid on, when there was one. */
  ref: string;
  /** Wagering added to the player's withdrawal turnover. */
  wager: number;
  at: string;
  ip: string;
}

/** Where a player stands with one offer. */
export type OfferState =
  | "claimable"
  | "join"
  | "progress"
  | "locked"
  | "claimed"
  | "upcoming"
  | "ended"
  | "sold_out";

interface JoinRecord {
  at: string;
  /** The player's totals when they joined (or last claimed), in taka. */
  staked: number;
  won: number;
}

const K = {
  offers: "ofr:list",
  claim: (id: string) => `ofr:c:${id}`,
  /** Every claim id, oldest first. */
  claims: "ofr:claims",
  offerClaims: (offerId: string) => `ofr:oc:${offerId}`,
  mine: (userId: string) => `ofr:u:${userId}`,
  count: (offerId: string, userId: string) => `ofr:n:${offerId}:${userId}`,
  join: (offerId: string, userId: string) => `ofr:j:${offerId}:${userId}`,
  joined: (offerId: string) => `ofr:jl:${offerId}`,
  /** One deposit earns one deposit bonus, whichever offer pays it. */
  depositUsed: (depositId: string) => `ofr:dep:${depositId}`,
  /** Taka paid by the offer, in cents. */
  spent: (offerId: string) => `ofr:spent:${offerId}`,
  lock: (offerId: string, userId: string) => `ofr:lock:${offerId}:${userId}`,
};

const parse = <T>(raw: string | null | undefined): T | null => {
  if (!raw) return null;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return null;
  }
};

const text = (v: unknown, max: number) =>
  String(v ?? "")
    .trim()
    .slice(0, max);
const num = (v: unknown) => {
  const n = Number(v);
  return Number.isFinite(n) ? n : 0;
};
const money = (n: number) => `৳${Math.round(n).toLocaleString("en-US")}`;
/** 1 → "1st", 2 → "2nd", 13 → "13th". */
export const ordinal = (n: number) => {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};
/** Which approved deposit a ladder offer pays on; 0 when the offer is not a ladder step. */
const depositNumberOf = (o: Pick<Offer, "kind" | "depositNumber">) =>
  o.kind === "first_deposit"
    ? 1
    : o.kind === "nth_deposit"
      ? Math.max(2, Math.floor(o.depositNumber ?? 2))
      : 0;
const isOncePerPlayer = (kind: OfferKind) =>
  kind === "first_deposit" || kind === "nth_deposit";
const normCode = (v: unknown) =>
  String(v ?? "")
    .toUpperCase()
    .replace(/[^A-Z0-9]/g, "")
    .slice(0, 20);
const isoOrNull = (v: unknown) => {
  if (!v) return null;
  const t = new Date(String(v)).getTime();
  return Number.isFinite(t) ? new Date(t).toISOString() : null;
};

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({
  status,
  body: { error },
});

/* ------------------------------------------------------------------ offers */

const readOffers = async (kv: KV): Promise<Offer[]> =>
  parse<Offer[]>(await kv.get(K.offers)) ?? [];

const KIND_LABEL: Record<OfferKind, string> = {
  first_deposit: "First deposit",
  nth_deposit: "Deposit ladder",
  deposit: "Deposit",
  turnover: "Turnover",
  cashback: "Cashback",
  free: "Free bonus",
};

const saveOffer = async (
  kv: KV,
  input: Record<string, unknown>,
): Promise<Result> => {
  const src = (
    input.offer && typeof input.offer === "object" ? input.offer : input
  ) as Record<string, unknown>;
  const kind = OFFER_KINDS.find((k) => k === src.kind);
  if (!kind) return fail(400, "Choose what kind of offer this is");
  const title = text(src.title, 60);
  if (!title) return fail(400, "Give the offer a title");

  const bonusType =
    kind === "free"
      ? "fixed"
      : src.bonusType === "percent"
        ? "percent"
        : "fixed";
  const bonusValue = Math.round(num(src.bonusValue) * 100) / 100;
  if (!(bonusValue > 0)) return fail(400, "The bonus must be above 0");
  if (bonusType === "percent" && bonusValue > 1000)
    return fail(400, "A percent bonus can be at most 1000%");
  if (bonusType === "fixed" && bonusValue > 1_000_000)
    return fail(400, "That bonus is too large");

  const target = Math.max(0, Math.round(num(src.target)));
  if (kind === "turnover" && !(target > 0))
    return fail(400, "Set how much the player must wager");
  const depositNumber =
    kind === "first_deposit" ? 1 : kind === "nth_deposit" ? Math.floor(num(src.depositNumber)) : 0;
  if (kind === "nth_deposit" && !(depositNumber >= 2 && depositNumber <= 100))
    return fail(400, "Choose which deposit pays: the 2nd up to the 100th");

  const startsAt = isoOrNull(src.startsAt);
  const endsAt = isoOrNull(src.endsAt);
  if (startsAt && endsAt && endsAt <= startsAt)
    return fail(400, "The offer must end after it starts");

  const wagerMultiplier = Math.round(num(src.wagerMultiplier) * 100) / 100;
  if (wagerMultiplier < 0 || wagerMultiplier > 100)
    return fail(400, "Wagering must be between 0x and 100x");

  const all = await readOffers(kv);
  const id = src.id ? String(src.id) : "";
  const existing = id ? all.find((o) => o.id === id) : undefined;
  if (id && !existing) return fail(404, "Offer not found");

  const now = new Date().toISOString();
  const offer: Offer = {
    id: existing?.id ?? randomUUID(),
    kind,
    title,
    description: text(src.description, 300),
    bonusType,
    bonusValue,
    maxBonus: Math.max(0, Math.round(num(src.maxBonus))),
    minDeposit: Math.max(0, Math.round(num(src.minDeposit))),
    target,
    depositNumber,
    wagerMultiplier,
    maxClaimsPerUser: isOncePerPlayer(kind)
        ? 1
        : Math.max(0, Math.floor(num(src.maxClaimsPerUser))),
    totalBudget: Math.max(0, Math.round(num(src.totalBudget))),
    promoCode: normCode(src.promoCode),
    startsAt,
    endsAt,
    isActive:
      src.isActive === undefined
        ? (existing?.isActive ?? true)
        : !!src.isActive,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
  };
  const next = existing
    ? all.map((o) => (o.id === offer.id ? offer : o))
    : [offer, ...all];
  await kv.set(K.offers, JSON.stringify(next));
  return ok({ offer, offers: next });
};

const deleteOffer = async (
  kv: KV,
  input: Record<string, unknown>,
): Promise<Result> => {
  const all = await readOffers(kv);
  const next = all.filter((o) => o.id !== String(input.id ?? ""));
  if (next.length === all.length) return fail(404, "Offer not found");
  await kv.set(K.offers, JSON.stringify(next));
  return ok({ offers: next });
};

/* ------------------------------------------------------------------ player status */

interface PlayerCtx {
  userId: string;
  stats: UserStats;
  /** Approved deposits, oldest first. */
  approved: DepositRequest[];
  usedDeposits: Set<string>;
}

const approvedAt = (d: DepositRequest) => d.reviewedAt ?? d.createdAt;

const playerCtx = async (kv: KV, userId: string): Promise<PlayerCtx> => {
  const [[stats], requests] = await Promise.all([
    statsOf(kv, [userId]),
    myRequests(kv, userId, 500),
  ]);
  const approved = requests
    .filter((r) => r.status === "approved")
    .sort((a, b) => approvedAt(a).localeCompare(approvedAt(b)));
  const used = approved.length
    ? await kv.mget(approved.map((d) => K.depositUsed(d.id)))
    : [];
  return {
    userId,
    stats,
    approved,
    usedDeposits: new Set(
      approved.filter((_, i) => !!used[i]).map((d) => d.id),
    ),
  };
};

const bonusFor = (o: Offer, basis: number) => {
  const raw =
    o.bonusType === "fixed" ? o.bonusValue : (basis * o.bonusValue) / 100;
  const capped =
    o.bonusType === "percent" && o.maxBonus > 0
      ? Math.min(raw, o.maxBonus)
      : raw;
  return Math.floor(capped);
};

const inWindow = (o: Offer, iso: string) =>
  (!o.startsAt || iso >= o.startsAt) && (!o.endsAt || iso <= o.endsAt);

export interface OfferStatus {
  state: OfferState;
  /** Bonus the player would get now (or is working towards). */
  bonus: number;
  /** Turnover / cashback progress, in taka. */
  progress: { current: number; target: number } | null;
  reason: string;
  claims: number;
  /** Set when a (bigger) deposit would unlock the offer. */
  needsDeposit?: boolean;
  /** Internal: the deposit and basis a claim would use. */
  depositId?: string;
  basis?: number;
}

const statusOf = async (
  kv: KV,
  o: Offer,
  ctx: PlayerCtx,
  nowIso: string,
  spentCents: number,
  claims: number,
): Promise<OfferStatus> => {
  const base = {
    bonus: o.bonusType === "fixed" ? o.bonusValue : 0,
    progress: null,
    claims,
  };
  if (o.startsAt && nowIso < o.startsAt)
    return {
      ...base,
      state: "upcoming",
      reason: `Starts ${new Date(o.startsAt).toUTCString()}`,
    };
  if (!o.isActive || (o.endsAt && nowIso > o.endsAt))
    return { ...base, state: "ended", reason: "This offer has ended" };
  if (o.maxClaimsPerUser > 0 && claims >= o.maxClaimsPerUser) {
    return {
      ...base,
      state: "claimed",
      reason:
        o.maxClaimsPerUser === 1
          ? "You have claimed this offer"
          : `You have claimed this offer ${claims} times`,
    };
  }
  if (o.totalBudget > 0 && spentCents >= o.totalBudget * 100)
    return {
      ...base,
      state: "sold_out",
      reason: "This offer has been fully claimed",
    };

  const done = (
    basis: number,
    extra: Partial<OfferStatus> = {},
  ): OfferStatus => {
    const bonus = bonusFor(o, basis);
    if (bonus < 1)
      return {
        ...base,
        state: "locked",
        bonus,
        reason: "Nothing to claim yet",
        ...extra,
      };
    return { ...base, state: "claimable", bonus, reason: "", basis, ...extra };
  };

  switch (o.kind) {
    case "first_deposit":
    case "nth_deposit": {
      const n = depositNumberOf(o);
      const nth = ordinal(n);
      const dep = ctx.approved[n - 1];
      if (!dep) {
        const more = n - ctx.approved.length;
        return {
          ...base,
          state: "locked",
          needsDeposit: true,
          reason:
            n === 1
              ? `Make your first deposit${o.minDeposit ? ` of at least ${money(o.minDeposit)}` : ""} to unlock`
              : `Make your ${nth} deposit${o.minDeposit ? ` of at least ${money(o.minDeposit)}` : ""} to unlock${more > 1 ? ` (${more} more deposits)` : ""}`,
        };
      }
      if (dep.credited < o.minDeposit)
        return {
          ...base,
          state: "locked",
          reason: `Your ${n === 1 ? "first" : nth} deposit was below ${money(o.minDeposit)}`,
        };
      if (o.startsAt && approvedAt(dep) < o.startsAt)
        return {
          ...base,
          state: "locked",
          reason: `Only for ${n === 1 ? "first" : nth} deposits made after this offer started`,
        };
      if (ctx.usedDeposits.has(dep.id))
        return {
          ...base,
          state: "locked",
          reason: `Your ${n === 1 ? "first" : nth} deposit already earned another bonus`,
        };
      return done(dep.credited, { depositId: dep.id });
    }
    case "deposit": {
      const pick = [...ctx.approved]
        .reverse()
        .find(
          (d) =>
            d.credited >= o.minDeposit &&
            inWindow(o, approvedAt(d)) &&
            !ctx.usedDeposits.has(d.id),
        );
      if (!pick)
        return {
          ...base,
          state: "locked",
          needsDeposit: true,
          reason: `Deposit${o.minDeposit ? ` at least ${money(o.minDeposit)}` : ""} to unlock`,
        };
      return done(pick.credited, { depositId: pick.id });
    }
    case "turnover":
    case "cashback": {
      const j = parse<JoinRecord>(await kv.get(K.join(o.id, ctx.userId)));
      if (!j)
        return {
          ...base,
          state: "join",
          reason:
            o.kind === "turnover"
              ? `Join, then wager ${money(o.target)}`
              : "Join to start earning cashback on losses",
        };
      if (o.kind === "turnover") {
        const current = Math.max(0, Math.floor(ctx.stats.staked - j.staked));
        const progress = { current, target: o.target };
        if (current < o.target)
          return {
            ...base,
            state: "progress",
            progress,
            reason: `Wager ${money(o.target - current)} more`,
          };
        return done(current, { progress });
      }
      const loss = Math.max(
        0,
        Math.floor(ctx.stats.staked - ctx.stats.won - (j.staked - j.won)),
      );
      const need = Math.max(1, o.target);
      const progress = { current: loss, target: need };
      if (loss < need)
        return {
          ...base,
          state: "progress",
          bonus: bonusFor(o, loss),
          progress,
          reason: loss
            ? `Net loss so far ${money(loss)}`
            : "No net loss since you joined",
        };
      return done(loss, { progress });
    }
    case "free": {
      if (ctx.stats.deposited < o.minDeposit) {
        return {
          ...base,
          state: "locked",
          needsDeposit: true,
          reason: `Deposit ${money(o.minDeposit - ctx.stats.deposited)} more in total to unlock`,
        };
      }
      return done(0);
    }
  }
};

/** What a player may see of an offer: no promo code, no budget bookkeeping. */
const publicOffer = (o: Offer) => ({
  id: o.id,
  kind: o.kind,
  title: o.title,
  description: o.description,
  bonusType: o.bonusType,
  bonusValue: o.bonusValue,
  maxBonus: o.maxBonus,
  minDeposit: o.minDeposit,
  target: o.target,
  depositNumber: depositNumberOf(o),
  wagerMultiplier: o.wagerMultiplier,
  maxClaimsPerUser: o.maxClaimsPerUser,
  startsAt: o.startsAt,
  endsAt: o.endsAt,
  needsCode: !!o.promoCode,
});

const visible = (o: Offer, nowIso: string) =>
  o.isActive && (!o.endsAt || o.endsAt >= nowIso);

const playerOffers = async (kv: KV, userId: string) => {
  const nowIso = new Date().toISOString();
  const offers = (await readOffers(kv)).filter((o) => visible(o, nowIso));
  if (!offers.length) return [];
  const [ctx, counts, spent] = await Promise.all([
    playerCtx(kv, userId),
    kv.mget(offers.map((o) => K.count(o.id, userId))),
    kv.mget(offers.map((o) => K.spent(o.id))),
  ]);
  return Promise.all(
    offers.map(async (o, i) => {
      const {
        depositId: _d,
        basis: _b,
        ...status
      } = await statusOf(
        kv,
        o,
        ctx,
        nowIso,
        Number(spent[i]) || 0,
        Number(counts[i]) || 0,
      );
      return { ...publicOffer(o), status };
    }),
  );
};

const myClaims = async (kv: KV, userId: string, limit = 30) => {
  const ids = await kv.lrange(K.mine(userId), -limit);
  return (await kv.mget(ids.map(K.claim)))
    .map((r) => parse<OfferClaim>(r))
    .filter((x): x is OfferClaim => !!x)
    .reverse();
};

/* ------------------------------------------------------------------ player actions */

const join = async (
  kv: KV,
  userId: string,
  input: Record<string, unknown>,
): Promise<Result> => {
  const o = (await readOffers(kv)).find((x) => x.id === input.offerId);
  if (!o || !visible(o, new Date().toISOString()))
    return fail(404, "This offer is no longer available");
  if (o.kind !== "turnover" && o.kind !== "cashback")
    return fail(400, "This offer needs no joining: claim it when it unlocks");
  if (o.startsAt && new Date().toISOString() < o.startsAt)
    return fail(409, "This offer has not started yet");
  const [stats] = await statsOf(kv, [userId]);
  const rec: JoinRecord = {
    at: new Date().toISOString(),
    staked: stats.staked,
    won: stats.won,
  };
  if (await kv.setnx(K.join(o.id, userId), JSON.stringify(rec)))
    await kv.rpush(K.joined(o.id), userId);
  return ok({ offers: await playerOffers(kv, userId) });
};

const claim = async (
  kv: KV,
  userId: string,
  input: Record<string, unknown>,
  meta: ClientMeta,
  /** Automatic claims: pay only if the bonus is for this deposit, never an older one. */
  onlyDepositId?: string,
): Promise<Result> => {
  const o = (await readOffers(kv)).find((x) => x.id === input.offerId);
  if (!o) return fail(404, "This offer is no longer available");

  // One claim at a time per player and offer, so a double tap can't pay twice
  if (!(await kv.setnx(K.lock(o.id, userId), "1", 15)))
    return fail(429, "Your claim is already being processed");
  const undo: (() => Promise<unknown>)[] = [];
  try {
    const nowIso = new Date().toISOString();
    const [ctx, count, spent] = await Promise.all([
      playerCtx(kv, userId),
      kv.get(K.count(o.id, userId)),
      kv.get(K.spent(o.id)),
    ]);
    const status = await statusOf(
      kv,
      o,
      ctx,
      nowIso,
      Number(spent) || 0,
      Number(count) || 0,
    );
    if (status.state !== "claimable")
      return fail(409, status.reason || "This offer is not ready to claim");
    if (onlyDepositId && status.depositId !== onlyDepositId)
      return fail(409, "This offer is not for that deposit");
    if (o.promoCode && normCode(input.code) !== o.promoCode)
      return fail(400, "That promo code is not right");

    const bonus = status.bonus;
    const n = await kv.incrbyGet(K.count(o.id, userId), 1);
    undo.push(() => kv.incrby(K.count(o.id, userId), -1));
    if (o.maxClaimsPerUser > 0 && n > o.maxClaimsPerUser)
      throw fail(409, "You have already claimed this offer");

    if (status.depositId) {
      if (!(await kv.setnx(K.depositUsed(status.depositId), o.id)))
        throw fail(409, "That deposit already earned a bonus");
      undo.push(() => kv.del(K.depositUsed(status.depositId!)));
    }

    const paid = await kv.incrbyGet(K.spent(o.id), bonus * 100);
    undo.push(() => kv.incrby(K.spent(o.id), -bonus * 100));
    if (o.totalBudget > 0 && paid > o.totalBudget * 100)
      throw fail(409, "This offer has just been fully claimed");

    // Past every check: pay
    undo.length = 0;
    const profile = await getProfile(kv, userId);
    const username = profile?.username || text(input.username, 24) || "Player";
    const wager = Math.round(bonus * o.wagerMultiplier);
    const c: OfferClaim = {
      id: randomUUID(),
      offerId: o.id,
      offerTitle: o.title,
      kind: o.kind,
      userId,
      username,
      amount: bonus,
      basis: Math.round(status.basis ?? 0),
      ref: status.depositId ?? "",
      wager,
      at: nowIso,
      ip: meta.ip,
    };
    const balance = await walletCredit(
      kv,
      userId,
      bonus,
      "offer_bonus",
      c.id,
      `${o.title} (${KIND_LABEL[o.kind]})`,
    );
    if (wager > 0) await kv.incrby(bonusWagerKey(userId), wager * 100);
    // Turnover and cashback start counting again from here for the next claim
    if (o.kind === "turnover" || o.kind === "cashback") {
      await kv.set(
        K.join(o.id, userId),
        JSON.stringify({
          at: nowIso,
          staked: ctx.stats.staked,
          won: ctx.stats.won,
        } satisfies JoinRecord),
      );
    }
    await kv.set(K.claim(c.id), JSON.stringify(c));
    await kv.rpush(K.claims, c.id);
    await kv.rpush(K.offerClaims(o.id), c.id);
    await kv.rpush(K.mine(userId), c.id);
    await track(
      kv,
      userId,
      username,
      "offer",
      `${o.title}: bonus ${money(bonus)}${wager ? ` · wager ${money(wager)}` : ""}`,
      meta,
    );
    return ok({
      claim: c,
      balance,
      offers: await playerOffers(kv, userId),
      claims: await myClaims(kv, userId),
    });
  } catch (err) {
    for (const u of undo.reverse()) await u();
    if (err && typeof err === "object" && "status" in err && "body" in err)
      return err as Result;
    throw err;
  } finally {
    await kv.del(K.lock(o.id, userId));
  }
};

/**
 * Pay the deposit bonus straight into the wallet when a deposit is approved, so nobody misses one
 * by not opening the Offers page. Covers every deposit offer: the ladder step for this deposit's
 * number (first, 2nd, 3rd, …) and the reload "deposit" offers, which pay on every deposit. One
 * deposit earns one offer bonus, so the biggest bonus this deposit qualifies for is paid. It stacks
 * with the referral bonus (api/referral.ts). Offers that need a promo code are left for the player
 * to claim. Runs the normal claim, so every rule (minimum deposit, window, budget, claim limits)
 * still holds. Returns the taka paid.
 */
export const autoClaimDepositLadderOffers = async (
  kv: KV,
  userId: string,
  username: string,
  /** The deposit request just approved: only a bonus for this deposit is paid. */
  depositId: string,
): Promise<number> => {
  const nowIso = new Date().toISOString();
  const ctx = await playerCtx(kv, userId);
  const index = ctx.approved.findIndex((d) => d.id === depositId);
  if (index < 0 || ctx.usedDeposits.has(depositId)) return 0;
  const candidates = (await readOffers(kv)).filter(
    (o) =>
      !o.promoCode &&
      visible(o, nowIso) &&
      (o.kind === "deposit" || depositNumberOf(o) === index + 1),
  );
  if (!candidates.length) return 0;

  // Rank by the bonus each offer would pay on this deposit, biggest first
  const [spent, counts] = await Promise.all([
    kv.mget(candidates.map((o) => K.spent(o.id))),
    kv.mget(candidates.map((o) => K.count(o.id, userId))),
  ]);
  const ranked = (
    await Promise.all(
      candidates.map(async (o, i) => ({
        o,
        s: await statusOf(kv, o, ctx, nowIso, Number(spent[i]) || 0, Number(counts[i]) || 0),
      })),
    )
  )
    .filter(({ s }) => s.state === "claimable" && s.depositId === depositId)
    .sort((a, b) => b.s.bonus - a.s.bonus);

  for (const { o } of ranked) {
    const r = await claim(
      kv,
      userId,
      { offerId: o.id, username },
      { ip: "", country: "", device: "auto" },
      depositId,
    );
    if (r.status !== 200) continue; // e.g. budget just ran out: try the next best
    const amount = (r.body as { claim: OfferClaim }).claim.amount;
    // Tells the app to announce it, like the referral bonus; the money is already in the wallet
    if (amount > 0) await kv.incrby(`dep:p:${userId}`, amount);
    return amount;
  }
  return 0;
};

/* ------------------------------------------------------------------ admin */

const readClaims = async (kv: KV, ids: string[]) =>
  ids.length
    ? (await kv.mget(ids.map(K.claim)))
        .map((r) => parse<OfferClaim>(r))
        .filter((x): x is OfferClaim => !!x)
    : [];

const admin = async (kv: KV, kind: StorageKind): Promise<Result> => {
  const offers = await readOffers(kv);
  const [spent, claimIds, joinedIds, recentIds] = await Promise.all([
    kv.mget(offers.map((o) => K.spent(o.id))),
    Promise.all(offers.map((o) => kv.lrange(K.offerClaims(o.id), -2000))),
    Promise.all(offers.map((o) => kv.lrange(K.joined(o.id)))),
    kv.lrange(K.claims, -300),
  ]);
  const allClaims = await readClaims(kv, [...new Set(claimIds.flat())]);
  const byOffer = new Map<string, OfferClaim[]>();
  allClaims.forEach((c) =>
    byOffer.set(c.offerId, [...(byOffer.get(c.offerId) ?? []), c]),
  );
  const nowIso = new Date().toISOString();

  const rows = offers.map((o, i) => {
    const cs = byOffer.get(o.id) ?? [];
    return {
      ...o,
      live:
        o.isActive &&
        (!o.startsAt || o.startsAt <= nowIso) &&
        (!o.endsAt || o.endsAt >= nowIso),
      stats: {
        claims: claimIds[i].length,
        paid: (Number(spent[i]) || 0) / 100,
        players: new Set(cs.map((c) => c.userId)).size,
        joined: joinedIds[i].length,
        lastClaimAt: cs.length ? cs[cs.length - 1].at : null,
      },
    };
  });
  const recent = (await readClaims(kv, recentIds)).reverse();
  const everyClaim = await readClaims(kv, await kv.lrange(K.claims, -5000));
  return ok({
    storage: kind,
    storageProblem: storageProblem(),
    protected: adminProtected(),
    offers: rows,
    claims: recent,
    totals: {
      offers: offers.length,
      live: rows.filter((r) => r.live).length,
      claims: everyClaim.length,
      paid: everyClaim.reduce((s, c) => s + c.amount, 0),
      players: new Set(everyClaim.map((c) => c.userId)).size,
      wager: everyClaim.reduce((s, c) => s + c.wager, 0),
    },
  });
};

/** One offer in full: every claim, and for turnover / cashback, everyone who joined and how far they are. */
const offerDetail = async (kv: KV, offerId: string): Promise<Result> => {
  const offer = (await readOffers(kv)).find((o) => o.id === offerId);
  const claims = (
    await readClaims(kv, await kv.lrange(K.offerClaims(offerId), -2000))
  ).reverse();
  if (!offer && !claims.length) return fail(404, "Offer not found");

  let participants: {
    userId: string;
    username: string;
    joinedAt: string;
    current: number;
    target: number;
    claims: number;
  }[] = [];
  if (offer && (offer.kind === "turnover" || offer.kind === "cashback")) {
    const ids = [...new Set(await kv.lrange(K.joined(offerId)))].slice(-500);
    const [joins, stats, profiles, counts] = await Promise.all([
      kv.mget(ids.map((id) => K.join(offerId, id))),
      statsOf(kv, ids),
      getProfiles(kv, ids),
      kv.mget(ids.map((id) => K.count(offerId, id))),
    ]);
    const nameOf = new Map([
      ...claims.map((c) => [c.userId, c.username] as const),
      ...profiles.map((p) => [p.userId, p.username] as const),
    ]);
    participants = ids
      .map((id, i) => {
        const j = parse<JoinRecord>(joins[i]);
        if (!j) return null;
        const s = stats[i];
        const current =
          offer.kind === "turnover"
            ? Math.max(0, Math.floor(s.staked - j.staked))
            : Math.max(0, Math.floor(s.staked - s.won - (j.staked - j.won)));
        return {
          userId: id,
          username: nameOf.get(id) ?? id,
          joinedAt: j.at,
          current,
          target: Math.max(1, offer.target),
          claims: Number(counts[i]) || 0,
        };
      })
      .filter((x): x is NonNullable<typeof x> => !!x)
      .reverse();
  }
  return ok({ offer: offer ?? null, claims, participants });
};

/* ------------------------------------------------------------------ handler */

/** Shared by the Vercel Function below and server.ts. */
export async function handleOffers(
  method: string,
  action: string,
  input: Record<string, unknown>,
  adminKey?: string | null,
  meta: ClientMeta = { ip: "", country: "", device: "" },
): Promise<Result> {
  const { kv, kind } = getStore();
  try {
    if (["admin", "claims", "save", "delete"].includes(action)) {
      const auth = await authorizeAdmin(kv, adminKey, ["offers"]);
      if (!auth.ok) return fail(auth.status, auth.error);
      if (method === "GET" && action === "admin") return admin(kv, kind);
      if (method === "GET" && action === "claims")
        return offerDetail(kv, String(input.offerId ?? ""));
      if (method === "POST" && action === "save") return saveOffer(kv, input);
      if (method === "POST" && action === "delete")
        return deleteOffer(kv, input);
      return fail(400, "Unknown action");
    }

    if (method === "GET" && action === "list") {
      const nowIso = new Date().toISOString();
      return ok({
        offers: (await readOffers(kv))
          .filter((o) => visible(o, nowIso))
          .map(publicOffer),
      });
    }

    if (method === "POST" && ["list", "join", "claim"].includes(action)) {
      if (!(await authUser(kv, input.userId, input.secret)))
        return fail(403, "Account mismatch");
      const userId = input.userId as string;
      if (action === "list")
        return ok({
          offers: await playerOffers(kv, userId),
          claims: await myClaims(kv, userId),
        });
      if ((await getProfile(kv, userId))?.status === "blocked")
        return fail(
          403,
          "Your account is suspended. Please contact customer service.",
        );
      return action === "join"
        ? join(kv, userId, input)
        : claim(kv, userId, input, meta);
    }
    return fail(400, "Unknown action");
  } catch (err) {
    console.error("[offers]", err);
    return fail(500, "Offers service unavailable");
  }
}

const respond = async (request: Request, input: Record<string, unknown>) => {
  const url = new URL(request.url);
  const r = await handleOffers(
    request.method,
    url.searchParams.get("action") || "",
    input,
    request.headers.get("x-admin-key"),
    metaFrom((n) => request.headers.get(n)),
  );
  return Response.json(r.body, {
    status: r.status,
    headers: { "Cache-Control": "no-store" },
  });
};

export function GET(request: Request) {
  return respond(
    request,
    Object.fromEntries(new URL(request.url).searchParams),
  );
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return respond(request, body && typeof body === "object" ? body : {});
}
