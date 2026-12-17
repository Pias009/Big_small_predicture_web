import React, { useState } from 'react';
import { MessageSquareText, Sparkles } from 'lucide-react';
import { supportApi, type AdminTicket, type TicketStatus } from '../../support/client';
import { Badge, Button, Card, Empty, ErrorNote, Loading, PageHeader, RefreshButton, Tabs, WarnNote, ago, inputCls, useAction, useAdmin } from '../ui';

const STATUS_TONE = { open: 'amber', answered: 'green', closed: 'slate' } as const;

/** Tickets the support assistant handed to staff, and the questions it couldn't answer. */
export const SupportPage: React.FC<{ onUser: (userId: string) => void }> = ({ onUser }) => {
  const data = useAdmin(supportApi.admin, 15_000);
  const [tab, setTab] = useState<TicketStatus | 'unknown'>('open');
  const d = data.data;
  const tickets = (d?.tickets ?? []).filter((t) => t.status === tab);

  return (
    <div>
      <PageHeader
        title="Support tickets"
        sub="The assistant answers players instantly; anything it can't solve lands here. Your reply appears in the player's chat."
        actions={<RefreshButton loading={data.loading} onClick={data.reload} />}
      />
      {data.error && <ErrorNote>{data.error}</ErrorNote>}
      {d && !d.ai && (
        <WarnNote>
          The assistant is running on its built-in knowledge base. Set <code>GEMINI_API_KEY</code> on the server to let it also reword answers in each
          player's language (Bangla, Banglish or English).
        </WarnNote>
      )}
      {!d && data.loading ? (
        <Loading />
      ) : (
        <>
          <div className="mb-4">
            <Tabs
              value={tab}
              onChange={setTab}
              items={[
                { id: 'open', label: `Open (${d?.counts.open ?? 0})` },
                { id: 'answered', label: `Answered (${d?.counts.answered ?? 0})` },
                { id: 'closed', label: `Closed (${d?.counts.closed ?? 0})` },
                { id: 'unknown', label: `Unanswered questions (${d?.unknown.length ?? 0})` },
              ]}
            />
          </div>
          {tab === 'unknown' ? (
            <Card title="Questions the assistant couldn't match" pad={false}>
              {d?.unknown.length ? (
                <ul className="divide-y divide-slate-800">
                  {d.unknown.map((u) => (
                    <UnknownRow key={u.at + u.text} at={u.at} text={u.text} username={u.username} />
                  ))}
                </ul>
              ) : (
                <Empty>No unanswered questions. The assistant matched everything recently asked.</Empty>
              )}
            </Card>
          ) : tickets.length ? (
            <div className="space-y-3">
              {tickets.map((t) => (
                <TicketCard key={t.id} t={t} onUser={onUser} />
              ))}
            </div>
          ) : (
            <Card>
              <Empty>No {tab} tickets.</Empty>
            </Card>
          )}
        </>
      )}
    </div>
  );
};

const UnknownRow: React.FC<{ at: string; text: string; username: string }> = ({ at, text, username }) => {
  const run = useAction();
  const [busy, setBusy] = useState(false);
  return (
    <li className="flex items-start justify-between gap-3 px-4 py-3">
      <div className="min-w-0">
        <p className="text-sm text-slate-200">{text}</p>
        <p className="mt-0.5 text-xs text-slate-500">
          {username || 'guest'} · {ago(at)}
        </p>
      </div>
      <Button
        size="sm"
        busy={busy}
        onClick={async () => {
          setBusy(true);
          await run((key) => supportApi.forget(at, key));
          setBusy(false);
        }}
      >
        Dismiss
      </Button>
    </li>
  );
};

const TicketCard: React.FC<{ t: AdminTicket; onUser: (userId: string) => void }> = ({ t, onUser }) => {
  const run = useAction();
  const [reply, setReply] = useState(t.reply);
  const [busy, setBusy] = useState<'' | 'reply' | 'close' | 'reopen'>('');
  const [error, setError] = useState<string | null>(null);
  const [showChat, setShowChat] = useState(false);

  const update = async (kind: typeof busy, input: { status?: TicketStatus; reply?: string }) => {
    setBusy(kind);
    setError(await run((key) => supportApi.update({ id: t.id, ...input }, key)));
    setBusy('');
  };

  return (
    <Card
      title={
        <span className="flex flex-wrap items-center gap-2">
          <span className="font-mono text-amber-300">{t.no}</span>
          <Badge tone={STATUS_TONE[t.status]}>{t.status}</Badge>
          <Badge tone="violet">{t.topic.replace(/_/g, ' ')}</Badge>
        </span>
      }
      actions={<span className="text-xs text-slate-500">{ago(t.createdAt)}</span>}
    >
      <div className="mb-3 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-400">
        {t.userId ? (
          <button className="font-semibold text-sky-300 hover:underline" onClick={() => onUser(t.userId!)}>
            {t.username}
          </button>
        ) : (
          <span className="font-semibold text-slate-300">{t.username} (guest)</span>
        )}
        {t.contact && <span>Contact: {t.contact}</span>}
        <span>{t.device}</span>
        <span>{t.ip}</span>
      </div>
      <p className="whitespace-pre-line rounded-lg bg-slate-900/70 p-3 text-sm text-slate-100">{t.message}</p>

      {!!t.transcript.length && (
        <div className="mt-2">
          <button className="inline-flex items-center gap-1 text-xs font-semibold text-slate-400 hover:text-slate-200" onClick={() => setShowChat((v) => !v)}>
            <MessageSquareText className="h-3.5 w-3.5" /> {showChat ? 'Hide' : 'Show'} chat with the assistant ({t.transcript.length})
          </button>
          {showChat && (
            <ul className="mt-2 space-y-1.5 rounded-lg border border-slate-800 p-2.5 text-xs">
              {t.transcript.map((l, i) => (
                <li key={i} className={l.from === 'user' ? 'text-slate-200' : 'text-slate-500'}>
                  {l.from === 'user' ? <b>Player: </b> : <Sparkles className="mr-1 inline h-3 w-3" />}
                  {l.text}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}

      {t.status !== 'closed' && (
        <div className="mt-3 space-y-2">
          <textarea
            value={reply}
            onChange={(e) => setReply(e.target.value)}
            rows={3}
            maxLength={1500}
            placeholder={t.userId ? 'Reply. The player sees it in their support chat.' : 'Notes. Guests are reached on the contact above.'}
            className={`${inputCls} h-auto resize-y py-2`}
          />
          {t.reply && t.repliedBy && <p className="text-xs text-slate-500">Last reply by {t.repliedBy}, {ago(t.updatedAt)}</p>}
        </div>
      )}
      {t.status === 'closed' && t.reply && <p className="mt-3 text-sm text-emerald-200/90">Reply: {t.reply}</p>}
      {error && <p className="mt-2 text-xs text-rose-300">{error}</p>}

      <div className="mt-3 flex flex-wrap justify-end gap-2">
        {t.status === 'closed' ? (
          <Button size="sm" busy={busy === 'reopen'} onClick={() => update('reopen', { status: 'open' })}>
            Reopen
          </Button>
        ) : (
          <>
            <Button size="sm" variant="ghost" busy={busy === 'close'} onClick={() => update('close', { status: 'closed' })}>
              Close
            </Button>
            <Button
              size="sm"
              variant="primary"
              busy={busy === 'reply'}
              disabled={!reply.trim() || reply.trim() === t.reply}
              onClick={() => update('reply', { reply: reply.trim() })}
            >
              Send reply
            </Button>
          </>
        )}
      </div>
    </Card>
  );
};
