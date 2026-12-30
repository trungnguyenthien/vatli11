import { config } from './config.js';

export const SMTP_FLOW_CONTROL_KEY = 'gmail-smtp';
export const SMTP_FLOW_CONTROL_VALUE = 'parallelism=1,rate=2,period=1s';

const LOCAL_HOSTS = new Set(['localhost', '127.0.0.1', '::1', '0.0.0.0']);

export function isQStashPublishConfigured(
  qstashToken: string = config.QSTASH_TOKEN,
  appBaseUrl: string = config.APP_BASE_URL,
): boolean {
  if (!qstashToken || !qstashToken.trim()) return false;
  try {
    const parsed = new URL(appBaseUrl);
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return false;
    return !LOCAL_HOSTS.has(parsed.hostname.toLowerCase());
  } catch {
    return false;
  }
}

export interface QStashPublishParams {
  path: string;
  body: unknown;
  qstashUrl?: string;
  qstashToken?: string;
  appBaseUrl?: string;
  cronSecret?: string;
  flowControlKey?: string;
  flowControlValue?: string;
  delaySec?: number;
  retries?: number;
  deduplicationId?: string;
}

export function buildQStashPublishRequest(params: QStashPublishParams): {
  url: string;
  headers: Record<string, string>;
  body: string;
} {
  const qstashBaseUrl = (params.qstashUrl ?? config.QSTASH_URL ?? 'https://qstash.upstash.io').replace(/\/+$/, '');
  const appBaseUrl = (params.appBaseUrl ?? config.APP_BASE_URL).replace(/\/+$/, '');
  const normPath = params.path.startsWith('/') ? params.path : `/${params.path}`;
  const destinationUrl = `${appBaseUrl}${normPath}`;

  const qstashToken = (params.qstashToken ?? config.QSTASH_TOKEN).trim();
  const cronSecret = params.cronSecret ?? config.CRON_SECRET;
  const retries = params.retries ?? 3;

  const headers: Record<string, string> = {
    Authorization: `Bearer ${qstashToken}`,
    'Content-Type': 'application/json',
    'Upstash-Method': 'POST',
    'Upstash-Forward-Authorization': `Bearer ${cronSecret}`,
    'Upstash-Forward-Content-Type': 'application/json',
    'Upstash-Retries': String(retries),
  };

  if (params.flowControlKey && params.flowControlValue) {
    headers['Upstash-Flow-Control-Key'] = params.flowControlKey;
    headers['Upstash-Flow-Control-Value'] = params.flowControlValue;
  }

  if (params.delaySec && params.delaySec > 0) {
    headers['Upstash-Delay'] = `${Math.floor(params.delaySec)}s`;
  }

  if (params.deduplicationId) {
    headers['Upstash-Deduplication-Id'] = params.deduplicationId;
  }

  return {
    url: `${qstashBaseUrl}/v2/publish/${destinationUrl}`,
    headers,
    body: JSON.stringify(params.body),
  };
}

export async function publishToQStash(params: QStashPublishParams): Promise<{
  ok: boolean;
  messageId: string | null;
  status: number;
  error?: string;
}> {
  const req = buildQStashPublishRequest(params);
  try {
    const resp = await fetch(req.url, {
      method: 'POST',
      headers: req.headers,
      body: req.body,
      signal: AbortSignal.timeout(8000),
    });
    let messageId: string | null = null;
    if (resp.ok) {
      try {
        const data = (await resp.json()) as { messageId?: string };
        messageId = data?.messageId ?? null;
      } catch {
        messageId = null;
      }
      return { ok: true, messageId, status: resp.status };
    }
    let errorText = '';
    try {
      errorText = (await resp.text()).slice(0, 200);
    } catch {
      errorText = '';
    }
    return {
      ok: false,
      messageId: null,
      status: resp.status,
      error: errorText || `HTTP ${resp.status}`,
    };
  } catch (err) {
    return {
      ok: false,
      messageId: null,
      status: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  }
}
