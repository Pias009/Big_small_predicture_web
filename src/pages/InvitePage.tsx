import React from 'react';
import { motion } from 'motion/react';
import { Copy, Gift, Link2, RefreshCw, Share2, UserPlus, Users } from 'lucide-react';
import { AppBar } from '../ui/Bars';
import { money } from '../ui/format';
import { inviteLink, type ReferralProfile } from '../referral/client';

interface InvitePageProps {
  profile: ReferralProfile | null;
  /** Message when the referral service couldn't be reached. */
  error: string | null;
  loading: boolean;
  onRefresh: () => void;
  onBack: () => void;
  onCopied: (what: string) => void;
}

const date = (iso: string) => new Date(iso).toLocaleDateString(undefined, { day: 'numeric', month: 'short', year: 'numeric' });

/** Your invite code and link, the friends who joined with it, and the bonuses it earned. */
export const InvitePage: React.FC<InvitePageProps> = ({ profile, error, loading, onRefresh, onBack, onCopied }) => {
  const link = profile ? inviteLink(profile.code) : '';

  const copy = async (value: string, what: string) => {
    try {
      await navigator.clipboard.writeText(value);
      onCopied(what);
    } catch {
      /* clipboard unavailable */
    }
  };

  const share = async () => {
    if (!profile) return;
    const minDep = profile.config?.minDepositForBonus ?? 0;
    const refBonus = profile.config?.refereeBonus ?? profile.bonuses.welcome ?? 50;
    const text = `Join me on Apex! Get ${money(refBonus, 0)} bonus on your first deposit${minDep > 0 ? ` of ${money(minDep, 0)} or more` : ''}. My invite code: ${profile.code}`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Apex invite', text, url: link });
      } catch {
        /* share sheet dismissed */
      }
    } else copy(`${text}\n${link}`, 'Invite message');
  };

  const minDep = profile?.config?.minDepositForBonus ?? 0;
  const refBonus = profile?.config?.refereeBonus ?? profile?.bonuses.welcome ?? 50;
  const invBonus = profile?.config?.referrerBonus ?? profile?.bonuses.inviter ?? 40;
  const firstDeposit = minDep > 0 ? `first deposit of ${money(minDep, 0)} or more` : 'first deposit';

  return (
    <div className="min-h-screen bg-page pb-10">
      <AppBar
        onBack={onBack}
        right={
          <button onClick={onRefresh} aria-label="Refresh" className="grid h-11 w-11 place-items-center rounded-full text-white hover:bg-white/15">
            <RefreshCw className={`h-5 w-5 ${loading ? 'animate-spin' : ''}`} />
          </button>
        }
      />

      <div className="brand-bar relative overflow-hidden px-5 pb-20 pt-3 text-white">
        <span className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/15" />
        <span className="absolute right-16 top-20 h-14 w-14 rounded-full bg-white/10" />
        <h1 className="relative font-display text-2xl font-black [text-shadow:0_2px_0_rgb(60_0_80/0.35)]">Invite friends</h1>
        <p className="relative mt-1 max-w-[340px] text-sm font-medium text-white/95">
          {profile
            ? `Friends get ${money(refBonus, 0)} on their ${firstDeposit}, and you get ${money(invBonus, 0)} for each one.`
            : 'Share your code and earn bonuses when your friends join and deposit.'}
        </p>
      </div>

      <div className="relative -mt-16 space-y-3 px-3">
        {!profile ? (
          <section className="card p-5 text-center">
            {error ? (
              <>
                <p className="font-semibold text-ink">{error}</p>
                <p className="mt-1 text-sm text-ink-mute">Your invite code appears here once the referral service is reachable.</p>
                <button onClick={onRefresh} className="mt-4 h-11 rounded-full bg-brand-500 px-6 font-bold text-white">
                  Try again
                </button>
              </>
            ) : (
              <p className="py-6 text-ink-mute">Loading your invite code…</p>
            )}
          </section>
        ) : (
          <>
            <motion.section initial={{ opacity: 0, y: 16 }} animate={{ opacity: 1, y: 0 }} className="card p-4">
              <p className="text-sm font-medium text-ink-soft">Your invite code</p>
              <div className="mt-2 flex items-center gap-2">
                <span className="text-gold flex-1 font-display text-3xl font-black tracking-[0.2em]">{profile.code}</span>
                <button
                  onClick={() => copy(profile.code, 'Invite code')}
                  className="inline-flex h-10 items-center gap-1.5 rounded-full bg-brand-100 px-4 text-sm font-bold text-brand-700"
                >
                  <Copy className="h-4 w-4" /> Copy
                </button>
              </div>

              <p className="mt-4 text-sm font-medium text-ink-soft">Invite link</p>
              <div className="mt-2 flex items-center gap-2 rounded-2xl bg-page px-3 py-2.5">
                <Link2 className="h-4 w-4 shrink-0 text-ink-mute" />
                <span className="min-w-0 flex-1 truncate text-sm text-ink">{link}</span>
                <button onClick={() => copy(link, 'Invite link')} aria-label="Copy invite link" className="shrink-0 text-brand-600">
                  <Copy className="h-4 w-4" />
                </button>
              </div>

              <button
                onClick={share}
                className="shine mt-4 flex h-12 w-full items-center justify-center gap-2 rounded-full bg-gradient-to-b from-green-400 to-green-600 text-base font-extrabold text-night shadow-[0_0_22px_-6px_rgb(77_255_166/0.9)]"
              >
                <Share2 className="h-5 w-5" /> Share invite
              </button>
            </motion.section>

            <section className="card grid grid-cols-2 divide-x divide-line py-3 text-center">
              <div>
                <p className="font-display text-xl font-black tabular text-ink">{profile.invitees.length}</p>
                <p className="text-xs text-ink-mute">Friends joined</p>
              </div>
              <div>
                <p className="font-display text-xl font-black tabular text-green-400">{money(profile.totalEarned)}</p>
                <p className="text-xs text-ink-mute">Bonus earned</p>
              </div>
            </section>

            {profile.referredBy && (
              <p className="px-1 text-sm text-ink-mute">
                You joined with <span className="font-semibold text-ink-soft">{profile.referredBy}</span>'s invite.
              </p>
            )}

            <section className="card overflow-hidden">
              <h2 className="flex items-center gap-2 px-4 pb-2 pt-4 font-display text-base font-black text-ink">
                <Users className="h-5 w-5 text-brand-600" /> Your friends
              </h2>
              {profile.invitees.length === 0 ? (
                <div className="px-4 pb-5 pt-2 text-center">
                  <UserPlus className="mx-auto h-9 w-9 text-ink-mute" />
                  <p className="mt-2 text-sm text-ink-mute">No friends have joined yet. Share your link to get started.</p>
                </div>
              ) : (
                <ul className="divide-y divide-line">
                  {profile.invitees.map((f, i) => (
                    <li key={`${f.username}-${f.joinedAt}-${i}`} className="flex items-center gap-3 px-4 py-3">
                      <span className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-gradient-to-b from-gold-300 to-gold-600 font-display font-black text-night">
                        {f.username.slice(0, 1).toUpperCase()}
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="block truncate font-semibold text-ink">{f.username}</span>
                        <span className="block text-xs text-ink-mute">Joined {date(f.joinedAt)}</span>
                      </span>
                      <span className="font-bold tabular text-green-400">+{money(f.bonus, 0)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </section>

            {profile.rewards.length > 0 && (
              <section className="card overflow-hidden">
                <h2 className="flex items-center gap-2 px-4 pb-2 pt-4 font-display text-base font-black text-ink">
                  <Gift className="h-5 w-5 text-brand-600" /> Bonus history
                </h2>
                <ul className="divide-y divide-line">
                  {profile.rewards.map((r, i) => (
                    <li key={`${r.at}-${i}`} className="flex items-center justify-between gap-3 px-4 py-3 text-sm">
                      <span className="min-w-0">
                        <span className="block truncate font-semibold text-ink">
                          {r.kind === 'invite' ? `${r.from} joined with your code` : `Sign-up bonus from ${r.from}'s invite`}
                        </span>
                        <span className="block text-xs text-ink-mute">{date(r.at)}</span>
                      </span>
                      <span className="shrink-0 font-bold tabular text-green-400">+{money(r.amount)}</span>
                    </li>
                  ))}
                </ul>
              </section>
            )}
          </>
        )}
      </div>
    </div>
  );
};
