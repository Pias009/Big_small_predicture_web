/** Offers & bonuses: create deposit, deposit-ladder (1st, 2nd, 3rd … deposit), turnover, cashback and free offers, and see who claimed them. */
import React, { useMemo, useState } from "react";
import {
  BadgePercent,
  Coins,
  Gift,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  Trash2,
  Users,
  Wallet,
} from "lucide-react";
import {
  Badge,
  Button,
  Card,
  Drawer,
  Empty,
  ErrorNote,
  Field,
  inputCls,
  Loading,
  PageHeader,
  RefreshButton,
  Stat,
  Tabs,
  ago,
  tk,
  when,
  useAction,
  useAdmin,
  useAdminContext,
  type Tone,
} from "../ui";
import {
  OFFER_KIND_LABEL,
  bonusText,
  offerKindLabel,
  offersApi,
  ordinal,
  ruleText,
  type AdminOffer,
  type OfferClaim,
  type OfferInput,
  type OfferKind,
  type OfferParticipant,
} from "../../offers/client";

const KIND_TONE: Record<OfferKind, Tone> = {
  first_deposit: "green",
  nth_deposit: "green",
  deposit: "blue",
  turnover: "amber",
  cashback: "violet",
  free: "red",
};

const KIND_HELP: Record<OfferKind, string> = {
  first_deposit:
    "Bonus on the player's very first approved deposit. Paid automatically, once per player.",
  nth_deposit:
    "Bonus on the player's 2nd, 3rd, 4th … approved deposit. Make one offer per step (e.g. 2nd deposit 50%, 3rd deposit 30%). Paid automatically, once per player.",
  deposit:
    "Bonus on every approved deposit made while the offer runs (reload bonus). Paid automatically. One deposit earns one offer bonus: the biggest it qualifies for.",
  turnover: "Player joins, then wagers the target amount to unlock the bonus.",
  cashback: "Player joins, then gets a share of their net loss back.",
  free: "A gift any member can claim, optionally after depositing a total amount. Good with a promo code.",
};

/** Sensible starting values for each kind of offer. */
const PRESET: Record<OfferKind, Partial<OfferInput>> = {
  first_deposit: {
    title: "First deposit bonus",
    bonusType: "percent",
    bonusValue: 100,
    maxBonus: 5000,
    minDeposit: 200,
    wagerMultiplier: 3,
    maxClaimsPerUser: 1,
  },
  nth_deposit: {
    title: "2nd deposit bonus",
    bonusType: "percent",
    bonusValue: 50,
    maxBonus: 3000,
    minDeposit: 0,
    depositNumber: 2,
    wagerMultiplier: 3,
    maxClaimsPerUser: 1,
  },
  deposit: {
    title: "Deposit bonus",
    bonusType: "percent",
    bonusValue: 10,
    maxBonus: 1000,
    minDeposit: 500,
    wagerMultiplier: 1,
    maxClaimsPerUser: 0,
  },
  turnover: {
    title: "Turnover reward",
    bonusType: "fixed",
    bonusValue: 100,
    target: 10000,
    wagerMultiplier: 1,
    maxClaimsPerUser: 1,
  },
  cashback: {
    title: "Loss cashback",
    bonusType: "percent",
    bonusValue: 5,
    maxBonus: 2000,
    target: 500,
    wagerMultiplier: 1,
    maxClaimsPerUser: 0,
  },
  free: {
    title: "Free bonus",
    bonusType: "fixed",
    bonusValue: 50,
    minDeposit: 0,
    wagerMultiplier: 5,
    maxClaimsPerUser: 1,
  },
};

const blank = (kind: OfferKind): OfferInput => ({
  kind,
  title: "",
  description: "",
  bonusType: "fixed",
  bonusValue: 0,
  maxBonus: 0,
  minDeposit: 0,
  target: 0,
  depositNumber: 0,
  wagerMultiplier: 0,
  maxClaimsPerUser: 1,
  totalBudget: 0,
  promoCode: "",
  startsAt: null,
  endsAt: null,
  isActive: true,
  ...PRESET[kind],
});

/** ISO → value for <input type="datetime-local"> in the admin's own time zone. */
const toLocal = (iso: string | null) => {
  if (!iso) return "";
  const d = new Date(iso);
  return new Date(d.getTime() - d.getTimezoneOffset() * 60_000)
    .toISOString()
    .slice(0, 16);
};
const fromLocal = (v: string) => (v ? new Date(v).toISOString() : null);

const phase = (o: AdminOffer): { label: string; tone: Tone } => {
  const now = new Date().toISOString();
  if (!o.isActive) return { label: "Paused", tone: "slate" };
  if (o.endsAt && o.endsAt < now) return { label: "Ended", tone: "slate" };
  if (o.startsAt && o.startsAt > now)
    return { label: "Scheduled", tone: "blue" };
  if (o.totalBudget > 0 && o.stats.paid >= o.totalBudget)
    return { label: "Budget used", tone: "red" };
  return { label: "Live", tone: "green" };
};

/* ------------------------------------------------------------------ editor */

const OfferEditor: React.FC<{
  initial: OfferInput | null;
  onClose: () => void;
}> = ({ initial, onClose }) => {
  const act = useAction();
  const { adminKey } = useAdminContext();
  const [f, setF] = useState<OfferInput>(initial ?? blank("first_deposit"));
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const editing = !!initial?.id;

  const set = <K extends keyof OfferInput>(k: K, v: OfferInput[K]) =>
    setF((p) => ({ ...p, [k]: v }));
  const numIn =
    (k: keyof OfferInput) => (e: React.ChangeEvent<HTMLInputElement>) =>
      set(k, (e.target.value === "" ? 0 : Number(e.target.value)) as never);

  const pickKind = (kind: OfferKind) => {
    if (editing) return set("kind", kind);
    setF((p) => ({
      ...blank(kind),
      title:
        p.title && p.title !== PRESET[p.kind].title
          ? p.title
          : (PRESET[kind].title ?? ""),
      description: p.description,
    }));
  };

  const save = async () => {
    setBusy(true);
    setErr(null);
    const e = await act(() => offersApi.save(f, adminKey));
    setBusy(false);
    if (e) setErr(e);
    else onClose();
  };

  const k = f.kind;
  const percentAllowed = k !== "free";
  const example = (() => {
    const basis =
      k === "turnover"
        ? f.target
        : k === "cashback"
          ? Math.max(f.target, 1000)
          : Math.max(f.minDeposit, 1000);
    const raw =
      f.bonusType === "percent" && percentAllowed
        ? (basis * f.bonusValue) / 100
        : f.bonusValue;
    const bonus = Math.floor(
      f.bonusType === "percent" && f.maxBonus > 0
        ? Math.min(raw, f.maxBonus)
        : raw,
    );
    const what =
      k === "turnover"
        ? `wagers ${tk(basis)}`
        : k === "cashback"
          ? `loses ${tk(basis)}`
          : k === "free"
            ? "claims it"
            : k === "nth_deposit"
              ? `makes a ${ordinal(f.depositNumber || 2)} deposit of ${tk(basis)}`
              : `deposits ${tk(basis)}`;
    return `A player who ${what} gets ${tk(bonus)}${f.wagerMultiplier > 0 ? ` and must wager ${tk(bonus * f.wagerMultiplier)} more before withdrawing` : ""}.`;
  })();

  return (
    <Drawer open onClose={onClose} title={editing ? "Edit offer" : "New offer"}>
      <div className="space-y-5">
        {err && <ErrorNote>{err}</ErrorNote>}

        <div>
          <p className="mb-2 text-xs font-medium text-slate-400">
            Kind of offer
          </p>
          <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
            {(Object.keys(OFFER_KIND_LABEL) as OfferKind[]).map((kind) => (
              <button
                key={kind}
                type="button"
                onClick={() => pickKind(kind)}
                aria-pressed={k === kind}
                className={`rounded-xl border p-2.5 text-left text-sm font-semibold transition-colors ${
                  k === kind
                    ? "border-amber-500 bg-amber-500/10 text-amber-200"
                    : "border-slate-700 text-slate-300 hover:border-slate-500"
                }`}
              >
                {OFFER_KIND_LABEL[kind]}
              </button>
            ))}
          </div>
          <p className="mt-2 text-xs text-slate-500">{KIND_HELP[k]}</p>
        </div>

        <div className="grid gap-3">
          <Field label="Title (players see this)">
            <input
              className={inputCls}
              value={f.title}
              maxLength={60}
              onChange={(e) => set("title", e.target.value)}
            />
          </Field>
          <Field
            label="Description"
            hint="Optional. Terms or a short pitch shown on the offer card."
          >
            <textarea
              className={`${inputCls} h-20 py-2`}
              value={f.description}
              maxLength={300}
              onChange={(e) => set("description", e.target.value)}
            />
          </Field>
        </div>

        <Card title="Bonus">
          <div className="grid gap-3 sm:grid-cols-2">
            {percentAllowed && (
              <Field label="Bonus type">
                <select
                  className={inputCls}
                  value={f.bonusType}
                  onChange={(e) =>
                    set("bonusType", e.target.value as "fixed" | "percent")
                  }
                >
                  <option value="fixed">Fixed amount (৳)</option>
                  <option value="percent">
                    Percent of{" "}
                    {k === "turnover"
                      ? "amount wagered"
                      : k === "cashback"
                        ? "net loss"
                        : "deposit"}
                  </option>
                </select>
              </Field>
            )}
            <Field
              label={
                f.bonusType === "percent" && percentAllowed
                  ? "Bonus (%)"
                  : "Bonus (৳)"
              }
            >
              <input
                className={inputCls}
                type="number"
                min={0}
                step="any"
                value={f.bonusValue || ""}
                onChange={numIn("bonusValue")}
              />
            </Field>
            {f.bonusType === "percent" && percentAllowed && (
              <Field label="Maximum bonus (৳)" hint="0 = no cap">
                <input
                  className={inputCls}
                  type="number"
                  min={0}
                  value={f.maxBonus || ""}
                  onChange={numIn("maxBonus")}
                />
              </Field>
            )}
            <Field
              label="Wagering (× bonus)"
              hint="Turnover the bonus adds before withdrawals. 0 = none"
            >
              <input
                className={inputCls}
                type="number"
                min={0}
                max={100}
                step="any"
                value={f.wagerMultiplier || ""}
                onChange={numIn("wagerMultiplier")}
              />
            </Field>
          </div>
        </Card>

        <Card title="Who qualifies">
          <div className="grid gap-3 sm:grid-cols-2">
            {k === "nth_deposit" && (
              <Field
                label="Which deposit pays"
                hint={`The player's ${ordinal(f.depositNumber || 2)} approved deposit`}
              >
                <select
                  className={inputCls}
                  value={f.depositNumber || 2}
                  onChange={(e) => {
                    const n = Number(e.target.value);
                    setF((p) => ({
                      ...p,
                      depositNumber: n,
                      // Keep the preset title in step with the chosen deposit
                      title: /^\d+(st|nd|rd|th) deposit bonus$/.test(p.title)
                        ? `${ordinal(n)} deposit bonus`
                        : p.title,
                    }));
                  }}
                >
                  {Array.from({ length: 19 }, (_, i) => i + 2).map((n) => (
                    <option key={n} value={n}>
                      {ordinal(n)} deposit
                    </option>
                  ))}
                </select>
              </Field>
            )}
            {(k === "first_deposit" ||
              k === "nth_deposit" ||
              k === "deposit" ||
              k === "free") && (
              <Field
                label={
                  k === "free"
                    ? "Total deposited needed (৳)"
                    : "Minimum deposit (৳)"
                }
                hint={k === "free" ? "0 = anyone can claim" : "0 = any deposit"}
              >
                <input
                  className={inputCls}
                  type="number"
                  min={0}
                  value={f.minDeposit || ""}
                  onChange={numIn("minDeposit")}
                />
              </Field>
            )}
            {k === "turnover" && (
              <Field
                label="Wager target (৳)"
                hint="Amount to bet after joining"
              >
                <input
                  className={inputCls}
                  type="number"
                  min={1}
                  value={f.target || ""}
                  onChange={numIn("target")}
                />
              </Field>
            )}
            {k === "cashback" && (
              <Field
                label="Minimum net loss (৳)"
                hint="Cashback pays once the loss since joining reaches this"
              >
                <input
                  className={inputCls}
                  type="number"
                  min={0}
                  value={f.target || ""}
                  onChange={numIn("target")}
                />
              </Field>
            )}
            {k !== "first_deposit" && k !== "nth_deposit" && (
              <Field label="Claims per player" hint="0 = unlimited">
                <input
                  className={inputCls}
                  type="number"
                  min={0}
                  value={f.maxClaimsPerUser || ""}
                  onChange={numIn("maxClaimsPerUser")}
                />
              </Field>
            )}
            <Field
              label="Total budget (৳)"
              hint="Stops when this much is paid. 0 = unlimited"
            >
              <input
                className={inputCls}
                type="number"
                min={0}
                value={f.totalBudget || ""}
                onChange={numIn("totalBudget")}
              />
            </Field>
            <Field
              label="Promo code"
              hint="Optional. Players must type it to claim"
            >
              <input
                className={`${inputCls} font-mono uppercase`}
                value={f.promoCode}
                maxLength={20}
                onChange={(e) =>
                  set(
                    "promoCode",
                    e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""),
                  )
                }
              />
            </Field>
          </div>
        </Card>

        <Card title="When">
          <div className="grid gap-3 sm:grid-cols-2">
            <Field label="Starts" hint="Empty = now">
              <input
                className={inputCls}
                type="datetime-local"
                value={toLocal(f.startsAt)}
                onChange={(e) => set("startsAt", fromLocal(e.target.value))}
              />
            </Field>
            <Field label="Ends" hint="Empty = no end date">
              <input
                className={inputCls}
                type="datetime-local"
                value={toLocal(f.endsAt)}
                onChange={(e) => set("endsAt", fromLocal(e.target.value))}
              />
            </Field>
          </div>
          <label className="mt-3 flex items-center gap-2 text-sm text-slate-300">
            <input
              type="checkbox"
              className="h-4 w-4 accent-amber-500"
              checked={f.isActive}
              onChange={(e) => set("isActive", e.target.checked)}
            />
            Active (players can see and claim it)
          </label>
        </Card>

        <p className="rounded-xl border border-slate-800 bg-slate-900/70 p-3 text-xs text-slate-400">
          {example}
        </p>

        <div className="flex gap-2">
          <Button
            variant="primary"
            busy={busy}
            onClick={save}
            className="flex-1"
          >
            {editing ? "Save changes" : "Create offer"}
          </Button>
          <Button onClick={onClose}>Cancel</Button>
        </div>
      </div>
    </Drawer>
  );
};

/* ------------------------------------------------------------------ claims table */

const ClaimsTable: React.FC<{
  claims: OfferClaim[];
  onUser: (id: string) => void;
  showOffer?: boolean;
}> = ({ claims, onUser, showOffer = true }) => {
  if (!claims.length) return <Empty>No one has claimed yet.</Empty>;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[640px] text-left text-sm">
        <thead className="text-xs text-slate-500">
          <tr className="border-b border-slate-800">
            <th className="px-4 py-2 font-medium">When</th>
            <th className="px-4 py-2 font-medium">Player</th>
            {showOffer && <th className="px-4 py-2 font-medium">Offer</th>}
            <th className="px-4 py-2 text-right font-medium">Based on</th>
            <th className="px-4 py-2 text-right font-medium">Bonus</th>
            <th className="px-4 py-2 text-right font-medium">Wagering</th>
            <th className="px-4 py-2 font-medium">IP</th>
          </tr>
        </thead>
        <tbody>
          {claims.map((c) => (
            <tr
              key={c.id}
              className="border-b border-slate-800/60 last:border-0"
            >
              <td
                className="whitespace-nowrap px-4 py-2.5 text-slate-400"
                title={new Date(c.at).toLocaleString()}
              >
                {when(c.at)}
              </td>
              <td className="px-4 py-2.5">
                <button
                  onClick={() => onUser(c.userId)}
                  className="font-semibold text-amber-300 hover:underline"
                >
                  {c.username}
                </button>
                <span className="block font-mono text-[11px] text-slate-500">
                  {c.userId}
                </span>
              </td>
              {showOffer && (
                <td className="px-4 py-2.5">
                  <span className="block text-slate-200">{c.offerTitle}</span>
                  <Badge tone={KIND_TONE[c.kind]}>
                    {OFFER_KIND_LABEL[c.kind]}
                  </Badge>
                </td>
              )}
              <td className="px-4 py-2.5 text-right tabular-nums text-slate-400">
                {c.basis ? tk(c.basis) : "—"}
              </td>
              <td className="px-4 py-2.5 text-right font-semibold tabular-nums text-emerald-300">
                {tk(c.amount)}
              </td>
              <td className="px-4 py-2.5 text-right tabular-nums text-slate-400">
                {c.wager ? tk(c.wager) : "—"}
              </td>
              <td className="px-4 py-2.5 font-mono text-xs text-slate-500">
                {c.ip || "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
};

/* ------------------------------------------------------------------ one offer in full */

const OfferDetail: React.FC<{
  offer: AdminOffer;
  onClose: () => void;
  onUser: (id: string) => void;
}> = ({ offer, onClose, onUser }) => {
  const detail = useAdmin((key) => offersApi.detail(offer.id, key), 15_000);
  const [tab, setTab] = useState<"claims" | "joined">("claims");
  const joins = offer.kind === "turnover" || offer.kind === "cashback";
  const data: {
    claims: OfferClaim[];
    participants: OfferParticipant[];
  } | null = detail.data;

  return (
    <Drawer open onClose={onClose} title={offer.title}>
      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          <Stat label="Claims" value={offer.stats.claims} />
          <Stat label="Players" value={offer.stats.players} />
          <Stat label="Bonus paid" value={tk(offer.stats.paid)} />
          <Stat
            label={joins ? "Joined" : "Budget left"}
            value={
              joins
                ? offer.stats.joined
                : offer.totalBudget
                  ? tk(Math.max(0, offer.totalBudget - offer.stats.paid))
                  : "∞"
            }
          />
        </div>
        {joins && (
          <Tabs
            value={tab}
            onChange={setTab}
            items={[
              {
                id: "claims",
                label: `Claimed (${data?.claims.length ?? "…"})`,
              },
              {
                id: "joined",
                label: `Joined (${data?.participants.length ?? "…"})`,
              },
            ]}
          />
        )}
        {detail.error && <ErrorNote>{detail.error}</ErrorNote>}
        {!data ? (
          <Loading />
        ) : tab === "joined" && joins ? (
          <Card pad={false}>
            {data.participants.length === 0 ? (
              <Empty>No one has joined yet.</Empty>
            ) : (
              <ul className="divide-y divide-slate-800">
                {data.participants.map((p) => {
                  const pct = Math.min(
                    100,
                    Math.round((p.current / p.target) * 100),
                  );
                  return (
                    <li key={p.userId} className="px-4 py-3">
                      <div className="flex items-center justify-between gap-2 text-sm">
                        <button
                          onClick={() => onUser(p.userId)}
                          className="font-semibold text-amber-300 hover:underline"
                        >
                          {p.username}
                        </button>
                        <span className="text-xs text-slate-500">
                          joined {ago(p.joinedAt)}
                          {p.claims ? ` · claimed ${p.claims}×` : ""}
                        </span>
                      </div>
                      <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full rounded-full ${pct >= 100 ? "bg-emerald-500" : "bg-amber-500"}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                      <p className="mt-1 text-xs tabular-nums text-slate-400">
                        {offer.kind === "turnover" ? "Wagered" : "Net loss"}{" "}
                        {tk(p.current)} of {tk(p.target)} ({pct}%)
                      </p>
                    </li>
                  );
                })}
              </ul>
            )}
          </Card>
        ) : (
          <Card pad={false}>
            <ClaimsTable
              claims={data.claims}
              onUser={onUser}
              showOffer={false}
            />
          </Card>
        )}
      </div>
    </Drawer>
  );
};

/* ------------------------------------------------------------------ page */

export const OffersPage: React.FC<{ onUser: (id: string) => void }> = ({
  onUser,
}) => {
  const { data, error, loading, reload } = useAdmin(offersApi.admin, 20_000);
  const act = useAction();
  const { adminKey } = useAdminContext();
  const [tab, setTab] = useState<"offers" | "claims">("offers");
  const [editing, setEditing] = useState<OfferInput | null | undefined>(
    undefined,
  );
  const [viewing, setViewing] = useState<AdminOffer | null>(null);
  const [offerFilter, setOfferFilter] = useState("");
  const [q, setQ] = useState("");
  const [rowErr, setRowErr] = useState<string | null>(null);

  const claims = useMemo(() => {
    const needle = q.trim().toLowerCase();
    return (data?.claims ?? []).filter(
      (c) =>
        (!offerFilter || c.offerId === offerFilter) &&
        (!needle ||
          c.username.toLowerCase().includes(needle) ||
          c.userId.toLowerCase().includes(needle)),
    );
  }, [data, offerFilter, q]);

  const toggle = async (o: AdminOffer) => {
    const { live: _l, stats: _s, createdAt: _c, updatedAt: _u, ...rest } = o;
    setRowErr(
      await act(() =>
        offersApi.save({ ...rest, isActive: !o.isActive }, adminKey),
      ),
    );
  };
  const remove = async (o: AdminOffer) => {
    if (
      !window.confirm(
        `Delete "${o.title}"? Players can no longer claim it. Past claims stay in the log.`,
      )
    )
      return;
    setRowErr(await act(() => offersApi.remove(o.id, adminKey)));
  };
  const edit = (o: AdminOffer) => {
    const { live: _l, stats: _s, createdAt: _c, updatedAt: _u, ...rest } = o;
    setEditing(rest);
  };

  const t = data?.totals;
  return (
    <>
      <PageHeader
        title="Offers & bonuses"
        sub="Deposit, first-deposit, turnover, cashback and free offers, and who claimed them"
        actions={
          <>
            <RefreshButton loading={loading} onClick={reload} />
            <Button variant="primary" onClick={() => setEditing(null)}>
              <Plus className="h-4 w-4" /> New offer
            </Button>
          </>
        }
      />
      {error && <ErrorNote>{error}</ErrorNote>}
      {rowErr && <ErrorNote>{rowErr}</ErrorNote>}

      <div className="mb-4 grid grid-cols-2 gap-2 sm:gap-3 lg:grid-cols-5">
        <Stat
          label="Live offers"
          value={t ? `${t.live} / ${t.offers}` : "—"}
          icon={<Gift className="h-4 w-4" />}
          tone="amber"
        />
        <Stat
          label="Claims"
          value={t?.claims ?? "—"}
          icon={<BadgePercent className="h-4 w-4" />}
          tone="blue"
        />
        <Stat
          label="Bonus paid"
          value={t ? tk(t.paid) : "—"}
          icon={<Coins className="h-4 w-4" />}
          tone="green"
        />
        <Stat
          label="Players rewarded"
          value={t?.players ?? "—"}
          icon={<Users className="h-4 w-4" />}
          tone="violet"
        />
        <Stat
          label="Wagering added"
          value={t ? tk(t.wager) : "—"}
          icon={<Wallet className="h-4 w-4" />}
          tone="slate"
        />
      </div>

      <div className="mb-4">
        <Tabs
          value={tab}
          onChange={setTab}
          items={[
            { id: "offers", label: `Offers (${data?.offers.length ?? 0})` },
            { id: "claims", label: `Claims log (${data?.claims.length ?? 0})` },
          ]}
        />
      </div>

      {!data ? (
        <Loading />
      ) : tab === "offers" ? (
        data.offers.length === 0 ? (
          <Card>
            <Empty>
              No offers yet.
              <Button
                variant="primary"
                size="sm"
                onClick={() => setEditing(null)}
              >
                <Plus className="h-4 w-4" /> Create the first offer
              </Button>
            </Empty>
          </Card>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {data.offers.map((o) => {
              const p = phase(o);
              const budgetPct = o.totalBudget
                ? Math.min(
                    100,
                    Math.round((o.stats.paid / o.totalBudget) * 100),
                  )
                : null;
              return (
                <Card key={o.id}>
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <div className="mb-1 flex flex-wrap items-center gap-1.5">
                        <Badge tone={KIND_TONE[o.kind]}>
                          {offerKindLabel(o)}
                        </Badge>
                        <Badge tone={p.tone}>{p.label}</Badge>
                        {o.promoCode && (
                          <Badge tone="slate">Code {o.promoCode}</Badge>
                        )}
                      </div>
                      <h3 className="truncate text-base font-bold text-white">
                        {o.title}
                      </h3>
                      <p className="text-sm text-slate-400">{ruleText(o)}</p>
                    </div>
                    <p className="shrink-0 text-right text-lg font-black text-amber-300">
                      {bonusText(o)}
                    </p>
                  </div>
                  {o.description && (
                    <p className="mt-2 line-clamp-2 text-xs text-slate-500">
                      {o.description}
                    </p>
                  )}

                  <div className="mt-3 flex flex-wrap gap-x-4 gap-y-1 text-xs text-slate-400">
                    <span>
                      Wagering{" "}
                      {o.wagerMultiplier ? `${o.wagerMultiplier}×` : "none"}
                    </span>
                    <span>
                      {o.maxClaimsPerUser
                        ? `${o.maxClaimsPerUser}× per player`
                        : "Unlimited per player"}
                    </span>
                    <span>
                      {o.startsAt ? when(o.startsAt) : "Now"} →{" "}
                      {o.endsAt ? when(o.endsAt) : "no end"}
                    </span>
                  </div>

                  {budgetPct !== null && (
                    <div className="mt-3">
                      <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                        <div
                          className={`h-full rounded-full ${budgetPct >= 100 ? "bg-rose-500" : "bg-amber-500"}`}
                          style={{ width: `${budgetPct}%` }}
                        />
                      </div>
                      <p className="mt-1 text-[11px] tabular-nums text-slate-500">
                        Budget {tk(o.stats.paid)} of {tk(o.totalBudget)} used
                      </p>
                    </div>
                  )}

                  <div className="mt-3 grid grid-cols-4 gap-2 rounded-xl bg-slate-950/60 p-2 text-center">
                    {[
                      ["Claims", o.stats.claims],
                      ["Players", o.stats.players],
                      ["Paid", tk(o.stats.paid)],
                      o.kind === "turnover" || o.kind === "cashback"
                        ? ["Joined", o.stats.joined]
                        : [
                            "Last",
                            o.stats.lastClaimAt
                              ? ago(o.stats.lastClaimAt)
                              : "—",
                          ],
                    ].map(([label, value]) => (
                      <div key={label as string} className="min-w-0">
                        <p className="text-[10px] text-slate-500">{label}</p>
                        <p className="truncate text-sm font-semibold tabular-nums text-slate-100">
                          {value}
                        </p>
                      </div>
                    ))}
                  </div>

                  <div className="mt-3 flex flex-wrap gap-2">
                    <Button
                      size="sm"
                      variant="primary"
                      onClick={() => setViewing(o)}
                    >
                      <Users className="h-3.5 w-3.5" /> Who claimed
                    </Button>
                    <Button size="sm" onClick={() => edit(o)}>
                      <Pencil className="h-3.5 w-3.5" /> Edit
                    </Button>
                    <Button size="sm" onClick={() => toggle(o)}>
                      {o.isActive ? (
                        <Pause className="h-3.5 w-3.5" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      {o.isActive ? "Pause" : "Activate"}
                    </Button>
                    <Button
                      size="sm"
                      variant="dangerGhost"
                      onClick={() => remove(o)}
                      aria-label={`Delete ${o.title}`}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </Button>
                  </div>
                </Card>
              );
            })}
          </div>
        )
      ) : (
        <Card
          pad={false}
          title="Recent claims"
          actions={
            <div className="flex flex-wrap gap-2">
              <select
                className={`${inputCls} h-8 w-auto text-xs`}
                value={offerFilter}
                onChange={(e) => setOfferFilter(e.target.value)}
                aria-label="Filter by offer"
              >
                <option value="">All offers</option>
                {data.offers.map((o) => (
                  <option key={o.id} value={o.id}>
                    {o.title}
                  </option>
                ))}
              </select>
              <div className="relative">
                <Search className="pointer-events-none absolute left-2.5 top-2 h-4 w-4 text-slate-500" />
                <input
                  className={`${inputCls} h-8 w-44 pl-8 text-xs`}
                  placeholder="Player name or UID"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                />
              </div>
            </div>
          }
        >
          <ClaimsTable claims={claims} onUser={onUser} />
        </Card>
      )}

      {editing !== undefined && (
        <OfferEditor
          key={editing?.id ?? "new"}
          initial={editing}
          onClose={() => setEditing(undefined)}
        />
      )}
      {viewing && (
        <OfferDetail
          key={viewing.id}
          offer={viewing}
          onClose={() => setViewing(null)}
          onUser={onUser}
        />
      )}
    </>
  );
};
