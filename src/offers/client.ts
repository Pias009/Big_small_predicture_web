/** Client for /api/offers (see api/offers.ts): bonus offers for players, and the admin's offer manager. */

export type OfferKind =
  | "first_deposit"
  | "nth_deposit"
  | "deposit"
  | "turnover"
  | "cashback"
  | "free";
export type OfferState =
  | "claimable"
  | "join"
  | "progress"
  | "locked"
  | "claimed"
  | "upcoming"
  | "ended"
  | "sold_out";

export interface OfferFields {
  kind: OfferKind;
  title: string;
  description: string;
  bonusType: "fixed" | "percent";
  bonusValue: number;
  maxBonus: number;
  minDeposit: number;
  target: number;
  /** Deposit ladder: which approved deposit pays (1 = first, 2 = second, …). */
  depositNumber?: number;
  wagerMultiplier: number;
  maxClaimsPerUser: number;
  startsAt: string | null;
  endsAt: string | null;
}

export interface Offer extends OfferFields {
  id: string;
  totalBudget: number;
  promoCode: string;
  isActive: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface OfferInput extends OfferFields {
  id?: string;
  totalBudget: number;
  promoCode: string;
  isActive: boolean;
}

export interface OfferStatus {
  state: OfferState;
  bonus: number;
  progress: { current: number; target: number } | null;
  reason: string;
  claims: number;
  /** A (bigger) deposit would unlock the offer. */
  needsDeposit?: boolean;
}

export interface PlayerOffer extends OfferFields {
  id: string;
  needsCode: boolean;
  status?: OfferStatus;
}

export interface OfferClaim {
  id: string;
  offerId: string;
  offerTitle: string;
  kind: OfferKind;
  userId: string;
  username: string;
  amount: number;
  basis: number;
  ref: string;
  wager: number;
  at: string;
  ip: string;
}

export interface AdminOffer extends Offer {
  live: boolean;
  stats: {
    claims: number;
    paid: number;
    players: number;
    joined: number;
    lastClaimAt: string | null;
  };
}

export interface OffersAdminData {
  offers: AdminOffer[];
  claims: OfferClaim[];
  totals: {
    offers: number;
    live: number;
    claims: number;
    paid: number;
    players: number;
    wager: number;
  };
}

export interface OfferParticipant {
  userId: string;
  username: string;
  joinedAt: string;
  current: number;
  target: number;
  claims: number;
}

export class OfferError extends Error {
  constructor(
    message: string,
    readonly status: number,
  ) {
    super(message);
  }
}

const call = async <T>(
  action: string,
  init: {
    query?: Record<string, string>;
    body?: unknown;
    adminKey?: string;
  } = {},
): Promise<T> => {
  let res: Response;
  try {
    res = await fetch(
      `/api/offers?${new URLSearchParams({ action, ...init.query })}`,
      {
        method: init.body ? "POST" : "GET",
        headers: {
          ...(init.body ? { "Content-Type": "application/json" } : {}),
          ...(init.adminKey ? { "x-admin-key": init.adminKey } : {}),
        },
        body: init.body ? JSON.stringify(init.body) : undefined,
        cache: "no-store",
      },
    );
  } catch {
    throw new OfferError("Can't reach the offers service", 0);
  }
  if (!(res.headers.get("content-type") || "").includes("application/json"))
    throw new OfferError("Offers service unavailable", 0);
  const data = await res.json();
  if (!res.ok)
    throw new OfferError(data?.error || "Offer request failed", res.status);
  return data as T;
};

export interface OfferCredentials {
  userId: string;
  secret: string;
}

export const offersApi = {
  /** Active offers without player status (signed-out visitors). */
  publicList: () => call<{ offers: PlayerOffer[] }>("list"),
  list: (c: OfferCredentials) =>
    call<{ offers: PlayerOffer[]; claims: OfferClaim[] }>("list", { body: c }),
  join: (c: OfferCredentials, offerId: string) =>
    call<{ offers: PlayerOffer[] }>("join", { body: { ...c, offerId } }),
  claim: (
    c: OfferCredentials & { username: string },
    offerId: string,
    code?: string,
  ) =>
    call<{
      claim: OfferClaim;
      balance: number;
      offers: PlayerOffer[];
      claims: OfferClaim[];
    }>("claim", { body: { ...c, offerId, code } }),

  admin: (adminKey: string) => call<OffersAdminData>("admin", { adminKey }),
  detail: (offerId: string, adminKey: string) =>
    call<{
      offer: Offer | null;
      claims: OfferClaim[];
      participants: OfferParticipant[];
    }>("claims", { query: { offerId }, adminKey }),
  save: (offer: OfferInput, adminKey: string) =>
    call<{ offer: Offer }>("save", { body: { offer }, adminKey }),
  remove: (id: string, adminKey: string) =>
    call<{ offers: Offer[] }>("delete", { body: { id }, adminKey }),
};

export const OFFER_KIND_LABEL: Record<OfferKind, string> = {
  first_deposit: "1st deposit",
  nth_deposit: "2nd / 3rd+ deposit",
  deposit: "Deposit bonus",
  turnover: "Turnover",
  cashback: "Cashback",
  free: "Free bonus",
};

const tk = (n: number) => `৳${Math.round(n).toLocaleString()}`;

/** 1 → "1st", 2 → "2nd", 13 → "13th". */
export const ordinal = (n: number) => {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
};

/** The kind's label, naming the step for a deposit-ladder offer ("3rd deposit"). */
export const offerKindLabel = (o: Pick<OfferFields, "kind" | "depositNumber">) =>
  o.kind === "nth_deposit"
    ? `${ordinal(o.depositNumber || 2)} deposit`
    : OFFER_KIND_LABEL[o.kind];

/** One line saying what the offer pays, e.g. "100% up to ৳5,000" or "৳200". */
export const bonusText = (
  o: Pick<OfferFields, "bonusType" | "bonusValue" | "maxBonus">,
) =>
  o.bonusType === "percent"
    ? `${o.bonusValue}%${o.maxBonus > 0 ? ` up to ${tk(o.maxBonus)}` : ""}`
    : tk(o.bonusValue);

/** One line saying what the player must do. */
export const ruleText = (o: OfferFields) => {
  switch (o.kind) {
    case "first_deposit":
      return `On your first deposit${o.minDeposit ? ` of ${tk(o.minDeposit)} or more` : ""}`;
    case "nth_deposit":
      return `On your ${ordinal(o.depositNumber || 2)} deposit${o.minDeposit ? ` of ${tk(o.minDeposit)} or more` : ""}`;
    case "deposit":
      return `On a deposit${o.minDeposit ? ` of ${tk(o.minDeposit)} or more` : ""}`;
    case "turnover":
      return `Wager ${tk(o.target)} after joining`;
    case "cashback":
      return `Of your net loss after joining${o.target > 1 ? ` (from ${tk(o.target)})` : ""}`;
    case "free":
      return o.minDeposit
        ? `After depositing ${tk(o.minDeposit)} in total`
        : "For every member";
  }
};
