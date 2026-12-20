/** The admin's live bonus offers on the Promotion page: join, track progress and claim. */
import React, { useCallback, useEffect, useState } from "react";
import { motion } from "motion/react";
import {
  BadgePercent,
  Coins,
  Gift,
  Loader2,
  RefreshCw,
  Sparkles,
  TrendingUp,
  Wallet,
} from "lucide-react";
import {
  offerKindLabel,
  bonusText,
  offersApi,
  ruleText,
  type OfferClaim,
  type OfferKind,
  type PlayerOffer,
} from "../offers/client";
import { money } from "../ui/format";

export interface OfferPlayer {
  userId: string;
  secret: string;
  username: string;
}

const KIND_STYLE: Record<
  OfferKind,
  { bg: string; Icon: React.FC<{ className?: string; strokeWidth?: number }> }
> = {
  first_deposit: { bg: "from-[#0a9a52] to-[#5ee7a8]", Icon: Gift },
  nth_deposit: { bg: "from-[#0a8f8a] to-[#6ee7d0]", Icon: Gift },
  deposit: { bg: "from-[#1f63e0] to-[#5ee0ff]", Icon: Wallet },
  turnover: { bg: "from-[#ff7a00] to-[#ffc21a]", Icon: TrendingUp },
  cashback: { bg: "from-[#7a35e8] to-[#ff5fa2]", Icon: Coins },
  free: { bg: "from-[#e0294a] to-[#ff9a5a]", Icon: Sparkles },
};

const endsIn = (iso: string | null) => {
  if (!iso) return null;
  const ms = new Date(iso).getTime() - Date.now();
  if (ms <= 0) return null;
  const h = Math.floor(ms / 3_600_000);
  return h >= 48
    ? `Ends in ${Math.floor(h / 24)} days`
    : h >= 1
      ? `Ends in ${h}h`
      : `Ends in ${Math.max(1, Math.floor(ms / 60_000))}m`;
};

export const OffersList: React.FC<{
  player: OfferPlayer | null;
  onLogin: () => void;
  onDeposit: () => void;
  /** A bonus was credited: `balance` is the new server wallet balance. */
  onClaimed: (amount: number, title: string, balance: number) => void;
  onError: (message: string) => void;
}> = ({ player, onLogin, onDeposit, onClaimed, onError }) => {
  const [offers, setOffers] = useState<PlayerOffer[] | null>(null);
  const [claims, setClaims] = useState<OfferClaim[]>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [codes, setCodes] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const [failed, setFailed] = useState(false);

  const userId = player?.userId;
  const secret = player?.secret;
  const load = useCallback(async () => {
    setLoading(true);
    try {
      if (userId && secret) {
        const r = await offersApi.list({ userId, secret });
        setOffers(r.offers);
        setClaims(r.claims);
      } else {
        setOffers((await offersApi.publicList()).offers);
        setClaims([]);
      }
      setFailed(false);
    } catch {
      setFailed(true);
    } finally {
      setLoading(false);
    }
  }, [userId, secret]);

  useEffect(() => {
    load();
    const t = setInterval(
      () => document.visibilityState === "visible" && load(),
      30_000,
    );
    return () => clearInterval(t);
  }, [load]);

  const join = async (o: PlayerOffer) => {
    if (!player) return onLogin();
    setBusy(o.id);
    try {
      setOffers((await offersApi.join(player, o.id)).offers);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not join the offer");
    } finally {
      setBusy(null);
    }
  };

  const claim = async (o: PlayerOffer) => {
    if (!player) return onLogin();
    if (o.needsCode && !codes[o.id])
      return onError("Enter the promo code first");
    setBusy(o.id);
    try {
      const r = await offersApi.claim(player, o.id, codes[o.id]);
      setOffers(r.offers);
      setClaims(r.claims);
      onClaimed(r.claim.amount, o.title, r.balance);
    } catch (err) {
      onError(err instanceof Error ? err.message : "Could not claim the bonus");
      load();
    } finally {
      setBusy(null);
    }
  };

  if (offers === null) {
    return failed ? null : (
      <div className="flex items-center justify-center gap-2 py-6 text-sm text-ink-mute">
        <Loader2 className="h-4 w-4 animate-spin" /> Loading offers…
      </div>
    );
  }
  if (!offers.length) return null;

  return (
    <section className="space-y-3">
      <div className="flex items-center justify-between px-1">
        <h2 className="flex items-center gap-2 font-display text-lg font-black text-ink">
          <BadgePercent className="h-5 w-5 text-brand-500" /> Bonus offers
        </h2>
        <button
          onClick={load}
          aria-label="Refresh offers"
          className="grid h-9 w-9 place-items-center rounded-full text-ink-mute hover:bg-white/10"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? "animate-spin" : ""}`} />
        </button>
      </div>

      {offers.map((o, i) => {
        const { bg, Icon } = KIND_STYLE[o.kind];
        const s = o.status;
        const pct = s?.progress
          ? Math.min(
              100,
              Math.round(
                (s.progress.current / Math.max(1, s.progress.target)) * 100,
              ),
            )
          : null;
        const deadline = endsIn(o.endsAt);
        const isBusy = busy === o.id;

        let action: React.ReactNode;
        const btn =
          "inline-flex h-9 items-center gap-1.5 rounded-full px-4 text-xs font-extrabold disabled:opacity-70";
        if (!player) {
          action = (
            <button onClick={onLogin} className={`${btn} bg-white text-night`}>
              Log in to claim
            </button>
          );
        } else if (!s) {
          action = null;
        } else if (s.state === "claimable") {
          action = (
            <button
              onClick={() => claim(o)}
              disabled={isBusy}
              className={`${btn} bg-white text-night`}
            >
              {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Claim{" "}
              {money(s.bonus, 0)}
            </button>
          );
        } else if (s.state === "join") {
          action = (
            <button
              onClick={() => join(o)}
              disabled={isBusy}
              className={`${btn} bg-white text-night`}
            >
              {isBusy && <Loader2 className="h-3.5 w-3.5 animate-spin" />} Join
              offer
            </button>
          );
        } else if (s.state === "locked" && s.needsDeposit) {
          action = (
            <button
              onClick={onDeposit}
              className={`${btn} bg-white text-night`}
            >
              Deposit now
            </button>
          );
        } else {
          const label = {
            claimed: "Claimed",
            ended: "Ended",
            sold_out: "Fully claimed",
            upcoming: "Coming soon",
            progress: "In progress",
            locked: "Locked",
          }[s.state];
          action = (
            <span className={`${btn} bg-black/20 text-white`}>{label}</span>
          );
        }

        return (
          <motion.div
            key={o.id}
            initial={{ opacity: 0, y: 16 }}
            animate={{ opacity: 1, y: 0 }}
            transition={{
              duration: 0.4,
              delay: i * 0.05,
              ease: [0.22, 1, 0.36, 1],
            }}
            className={`relative overflow-hidden rounded-3xl bg-gradient-to-r p-4 text-white shadow-[0_14px_30px_-14px_rgb(0_0_0/0.9)] ring-1 ring-white/15 ${bg}`}
          >
            <span className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/15" />
            <div className="relative flex items-start gap-3">
              <span className="grid h-14 w-14 shrink-0 place-items-center rounded-2xl bg-white/25 backdrop-blur">
                <Icon className="h-8 w-8" strokeWidth={1.8} />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="rounded-full bg-black/20 px-2 py-0.5 text-[10px] font-bold uppercase tracking-wide">
                    {offerKindLabel(o)}
                  </span>
                  {deadline && (
                    <span className="rounded-full bg-black/20 px-2 py-0.5 text-[10px] font-bold">
                      {deadline}
                    </span>
                  )}
                </div>
                <h3 className="mt-1 font-display text-lg font-black leading-tight [text-shadow:0_1px_6px_rgb(0_0_0/0.15)]">
                  {o.title}
                </h3>
                <p className="font-display text-2xl font-black leading-tight">
                  {bonusText(o)}
                </p>
                <p className="text-sm text-white/95">{ruleText(o)}</p>
                {o.description && (
                  <p className="mt-1 text-xs text-white/85">{o.description}</p>
                )}
                {o.wagerMultiplier > 0 && (
                  <p className="mt-1 text-[11px] font-semibold text-white/80">
                    Wager the bonus {o.wagerMultiplier}× before withdrawing
                  </p>
                )}

                {pct !== null && s?.progress && (
                  <div className="mt-2">
                    <div className="h-2 overflow-hidden rounded-full bg-black/25">
                      <div
                        className="h-full rounded-full bg-white"
                        style={{ width: `${Math.max(3, pct)}%` }}
                      />
                    </div>
                    <p className="mt-1 text-[11px] font-semibold tabular-nums">
                      {money(s.progress.current, 0)} /{" "}
                      {money(s.progress.target, 0)} · {pct}%
                    </p>
                  </div>
                )}

                {s?.reason && s.state !== "claimable" && (
                  <p className="mt-1 text-xs font-semibold text-white/90">
                    {s.reason}
                  </p>
                )}

                {player && o.needsCode && s?.state === "claimable" && (
                  <input
                    value={codes[o.id] ?? ""}
                    onChange={(e) =>
                      setCodes((c) => ({
                        ...c,
                        [o.id]: e.target.value
                          .toUpperCase()
                          .replace(/[^A-Z0-9]/g, ""),
                      }))
                    }
                    placeholder="Promo code"
                    maxLength={20}
                    aria-label={`Promo code for ${o.title}`}
                    className="mt-2 h-9 w-full rounded-full bg-white/90 px-4 font-mono text-sm font-bold uppercase text-night outline-none placeholder:text-night/40"
                  />
                )}
                {action && <div className="mt-2.5">{action}</div>}
              </div>
            </div>
          </motion.div>
        );
      })}

      {claims.length > 0 && (
        <div className="card p-4">
          <p className="text-sm font-medium text-ink-soft">My bonuses</p>
          <ul className="mt-2 divide-y divide-white/5">
            {claims.slice(0, 10).map((c) => (
              <li
                key={c.id}
                className="flex items-center justify-between gap-3 py-2 text-sm"
              >
                <span className="min-w-0">
                  <span className="block truncate font-semibold text-ink">
                    {c.offerTitle}
                  </span>
                  <span className="text-xs text-ink-mute">
                    {new Date(c.at).toLocaleString(undefined, {
                      day: "numeric",
                      month: "short",
                      hour: "2-digit",
                      minute: "2-digit",
                    })}
                  </span>
                </span>
                <span className="shrink-0 font-bold tabular-nums text-emerald-500">
                  +{money(c.amount, 0)}
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </section>
  );
};
