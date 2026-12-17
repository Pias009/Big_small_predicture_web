import React from 'react';
import { motion } from 'motion/react';
import { CalendarCheck, Crown, Flame, Gift, Medal, Rocket, Trophy, Users } from 'lucide-react';
import { TopBar } from '../ui/Bars';
import { OffersList, type OfferPlayer } from './OffersList';

interface PromoPageProps {
  kind: 'activity' | 'promotion';
  onPlay: () => void;
  onInvite: () => void;
  /** Bonus offers (Promotion page only); null player = signed out. */
  offers?: {
    player: OfferPlayer | null;
    onLogin: () => void;
    onDeposit: () => void;
    onClaimed: (amount: number, title: string, balance: number) => void;
    onError: (message: string) => void;
  };
}

const CONTENT = {
  activity: {
    title: 'Activity',
    sub: 'Events running at Apex this week',
    cards: [
      { title: 'Winning Streak', body: 'Win rounds back to back and climb the leaderboard.', Icon: Flame, bg: 'from-[#ff7a00] to-[#ffc21a]' },
      { title: 'Daily Check-in', body: 'Play every day to keep your streak alive.', Icon: CalendarCheck, bg: 'from-[#1f63e0] to-[#5ee0ff]' },
      { title: 'WinGo Masters', body: 'The week’s most active players top the board.', Icon: Trophy, bg: 'from-[#7a35e8] to-[#ff5fa2]' },
      { title: 'First Win Badge', body: 'Land your first winning bet to earn the badge.', Icon: Medal, bg: 'from-[#0a9a52] to-[#5ee7a8]' },
    ],
  },
  promotion: {
    title: 'Promotion',
    sub: 'Offers for Apex members',
    cards: [
      { title: 'Welcome Bonus', body: 'New here? Pick a colour and play your first round.', Icon: Gift, bg: 'from-[#0a9a52] to-[#5ee7a8]' },
      { title: 'Invite Friends', body: 'Earn a bonus for every friend who signs up with your code.', Icon: Users, bg: 'from-[#1f63e0] to-[#5ee0ff]', invite: true },
      { title: 'VIP Club', body: 'Play more to rise through the member levels.', Icon: Crown, bg: 'from-[#7a35e8] to-[#ff5fa2]' },
      { title: 'Turbo Tables', body: 'WinGo 30sec: a fresh draw twice a minute.', Icon: Rocket, bg: 'from-[#ff7a00] to-[#ffc21a]' },
    ],
  },
} as const;

/** Event / promotion banners. Invite Friends opens the invite page; the rest open WinGo. */
export const PromoPage: React.FC<PromoPageProps> = ({ kind, onPlay, onInvite, offers }) => {
  const c = CONTENT[kind];
  return (
    <div className="min-h-screen bg-page pb-28">
      <TopBar />
      <div className="brand-bar relative overflow-hidden px-5 pb-6 pt-5">
        <span className="absolute -right-10 -top-12 h-40 w-40 rounded-full bg-white/20" />
        <h1 className="relative font-display text-2xl font-black text-ink">{c.title}</h1>
        <p className="relative text-sm font-medium text-ink/80">{c.sub}</p>
      </div>
      <div className="space-y-3 px-3 pt-3">
        {kind === 'promotion' && offers && <OffersList {...offers} />}
        {c.cards.map(({ title, body, Icon, bg, ...card }, i) => {
          const invite = 'invite' in card;
          return (
            <motion.button
              key={title}
              initial={{ opacity: 0, x: -24 }}
              whileInView={{ opacity: 1, x: 0 }}
              viewport={{ once: true }}
              transition={{ duration: 0.45, delay: i * 0.07, ease: [0.22, 1, 0.36, 1] }}
              whileTap={{ scale: 0.98 }}
              onClick={invite ? onInvite : onPlay}
              className={`shine relative flex w-full items-center gap-4 overflow-hidden rounded-3xl bg-gradient-to-r p-4 text-left text-white shadow-[0_14px_30px_-14px_rgb(0_0_0/0.9)] ring-1 ring-white/15 ${bg}`}
            >
              <span className="absolute -right-8 -top-10 h-32 w-32 rounded-full bg-white/15" />
              <span className="relative grid h-16 w-16 shrink-0 animate-float place-items-center rounded-2xl bg-white/25 backdrop-blur">
                <Icon className="h-9 w-9" strokeWidth={1.8} />
              </span>
              <span className="relative min-w-0 flex-1">
                <span className="block font-display text-lg font-black leading-tight [text-shadow:0_1px_6px_rgb(0_0_0/0.15)]">{title}</span>
                <span className="mt-0.5 block text-sm text-white/95">{body}</span>
                <span className="mt-2 inline-block rounded-full bg-white px-3 py-1 text-xs font-extrabold text-night">{invite ? 'Invite now' : 'Play now'}</span>
              </span>
            </motion.button>
          );
        })}
      </div>
    </div>
  );
};
