/**
 * /api/alerts — the admin notification feed and its settings. All calls need the `alerts`
 * section; each staff member only sees the alert categories their other sections cover.
 *
 *   GET  ?action=feed[&limit=100]   alerts (newest first), unread count, settings, push channels
 *   POST ?action=seen   { at }       mark everything up to `at` as read for this admin
 *   POST ?action=ack    { id, note? } mark one alert as handled
 *   GET  ?action=models              what the risk models have learned so far
 *   POST ?action=settings { ... }    thresholds (super admin)
 *   POST ?action=test                send a test alert through every channel (super admin)
 *   POST ?action=reset-model { model }  forget what a model learned (super admin)
 */
import { getStore, metaFrom, type ClientMeta } from './_store.js';
import { authorizeAdmin } from './_adminAuth.js';
import { ackAlert, channels, getAlertSettings, isSuperAdmin, markSeen, raiseAlert, readAlerts, saveAlertSettings, seenAt } from './_alerts.js';
import { FEATURES, getDist, getModel, resetModel, type ModelName } from './_ml.js';

type Result = { status: number; body: unknown };
const ok = (body: unknown): Result => ({ status: 200, body });
const fail = (status: number, error: string): Result => ({ status, body: { error } });

export async function handleAlerts(
  method: string,
  action: string,
  input: Record<string, unknown>,
  adminKey?: string | null,
  _meta?: ClientMeta
): Promise<Result> {
  const { kv } = getStore();
  try {
    const auth = await authorizeAdmin(kv, adminKey, ['alerts']);
    if (!auth.ok) return fail(auth.status, auth.error);
    const who = auth.identity;
    const superAdmin = isSuperAdmin(who);

    if (method === 'GET' && action === 'feed') {
      const limit = Math.min(200, Math.max(1, Number(input.limit) || 100));
      const [alerts, seen, settings] = await Promise.all([readAlerts(kv, who, limit), seenAt(kv, who.id), getAlertSettings(kv)]);
      return ok({
        alerts,
        seenAt: seen,
        unread: alerts.filter((a) => a.at > seen).length,
        settings,
        canEdit: superAdmin,
        channels: channels(),
      });
    }
    if (method === 'POST' && action === 'seen') {
      await markSeen(kv, who.id, Number(input.at) || Date.now());
      return ok({ ok: true });
    }
    if (method === 'POST' && action === 'ack') {
      const id = String(input.id ?? '');
      if (!/^[\w-]{8,64}$/.test(id)) return fail(400, 'Missing alert id');
      return ok({ ack: await ackAlert(kv, id, who.username, String(input.note ?? '')) });
    }
    if (method === 'GET' && action === 'models') {
      const names: ModelName[] = ['withdraw', 'deposit'];
      const models = await Promise.all(names.map((n) => getModel(kv, n)));
      const dists = await Promise.all(['deposit', 'withdraw', 'pool:30', 'pool:60', 'pool:180', 'pool:300'].map((d) => getDist(kv, d)));
      return ok({
        models: names.map((name, i) => ({
          name,
          bias: models[i].bias,
          samples: models[i].samples,
          positives: models[i].positives,
          updatedAt: models[i].updatedAt,
          features: FEATURES[name].map((ft) => ({ id: ft.id, label: ft.label, prior: ft.prior, weight: models[i].weights[ft.id] ?? 0 })),
        })),
        // Learned "normal" sizes, back in taka
        normals: ['deposit', 'withdraw', 'pool:30', 'pool:60', 'pool:180', 'pool:300'].map((name, i) => ({
          name,
          samples: dists[i].n,
          typical: Math.round(Math.expm1(dists[i].mean)),
          high: Math.round(Math.expm1(dists[i].mean + 3 * Math.sqrt(dists[i].variance))),
        })),
      });
    }

    if (method === 'POST' && ['settings', 'test', 'reset-model'].includes(action)) {
      if (!superAdmin) return fail(403, 'Only a super admin can change alert settings');
      if (action === 'settings') {
        const r = await saveAlertSettings(kv, input);
        return typeof r === 'string' ? fail(400, r) : ok({ settings: r });
      }
      if (action === 'reset-model') {
        const model = input.model === 'deposit' || input.model === 'withdraw' ? input.model : null;
        if (!model) return fail(400, 'model must be deposit or withdraw');
        await resetModel(kv, model);
        return ok({ reset: model });
      }
      const alert = await raiseAlert(kv, {
        kind: 'system',
        severity: 'critical',
        title: 'Test alert',
        detail: `Sent by ${who.username}. If you can read this on Telegram or your webhook, push alerts work.`,
      });
      return ok({ alert, channels: channels() });
    }
    return fail(400, 'Unknown action');
  } catch (err) {
    console.error('[alerts]', err);
    return fail(500, 'Alert service unavailable');
  }
}

const respond = async (request: Request, input: Record<string, unknown>) => {
  const url = new URL(request.url);
  const r = await handleAlerts(request.method, url.searchParams.get('action') || '', input, request.headers.get('x-admin-key'), metaFrom((n) => request.headers.get(n)));
  return Response.json(r.body, { status: r.status, headers: { 'Cache-Control': 'no-store' } });
};

export function GET(request: Request) {
  return respond(request, Object.fromEntries(new URL(request.url).searchParams));
}

export async function POST(request: Request) {
  const body = await request.json().catch(() => ({}));
  return respond(request, body && typeof body === 'object' ? body : {});
}
