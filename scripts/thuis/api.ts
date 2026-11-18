/**
 * The online half of the `thuis` command line tool: a small client for the
 * Thuis Open server's API, as a paired device. Every command signs in with the
 * passcode, does its work and signs out again, so no session is left behind
 * (Settings → Access shows none) and no cookie is stored on disk.
 */

export interface Connection {
  /** e.g. http://homeassistant.local:8099 (the app's own port, not Home Assistant's). */
  url: string;
  /** Needed when the server asks for one (live mode); from THUIS_PASSCODE. */
  passcode?: string;
}

export class ApiError extends Error {
  constructor(
    readonly status: number,
    message: string,
    readonly body?: unknown,
  ) {
    super(message);
  }
}

export type Call = <T = unknown>(method: 'GET' | 'PUT' | 'POST' | 'DELETE', path: string, body?: unknown) => Promise<T>;

function explain(status: number, body: unknown, url: string): string {
  const b = body as { error?: string; details?: string[]; unknown?: string[] } | undefined;
  const detail = [b?.error, ...(b?.details ?? []), ...(b?.unknown ? [`unknown entities: ${b.unknown.join(', ')}`] : [])].filter(Boolean).join('\n  ');
  switch (status) {
    case 401:
      return `Not signed in: the passcode is wrong or missing (set THUIS_PASSCODE). ${detail}`.trim();
    case 403:
      return `Refused: ${detail || 'not allowed'}. Setting up only works from the home network, not remotely.`;
    case 429:
      return `Too many wrong passcodes; the server waits before accepting more. Stop and check the passcode instead of retrying. ${detail}`.trim();
    case 503:
      return `Home Assistant isn't connected (${url}): ${detail || 'try again once it is'}`;
    default:
      return `HTTP ${status}${detail ? `:\n  ${detail}` : ''}`;
  }
}

async function request(base: string, method: string, path: string, cookie: string | null, body?: unknown): Promise<{ res: Response; json: unknown }> {
  let res: Response;
  try {
    res = await fetch(new URL(path, base), {
      method,
      // No Origin header: the server's same-origin check lets requests without one through.
      headers: { ...(body !== undefined ? { 'content-type': 'application/json' } : {}), ...(cookie ? { cookie } : {}) },
      ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
      redirect: 'manual',
    });
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause?.code;
    throw new ApiError(0, `Can't reach ${base} (${cause ?? (error as Error).message}). Is Thuis Open running, and is this the app's port (8099), with http:// or https:// as configured?`);
  }
  const text = await res.text();
  let json: unknown = undefined;
  try {
    json = text ? JSON.parse(text) : undefined;
  } catch {
    json = text;
  }
  return { res, json };
}

/** Runs `work` with a signed-in session and always signs out afterwards. */
export async function withSession<T>(conn: Connection, work: (call: Call) => Promise<T>): Promise<T> {
  const base = conn.url.endsWith('/') ? conn.url : `${conn.url}/`;
  let cookie: string | null = null;
  const session = await request(base, 'GET', 'api/session', null);
  if (!session.res.ok) throw new ApiError(session.res.status, explain(session.res.status, session.json, base), session.json);
  const info = session.json as { authRequired?: boolean; authenticated?: boolean };
  if (info.authRequired && !info.authenticated) {
    if (!conn.passcode) throw new ApiError(401, 'This server needs the passcode: set THUIS_PASSCODE (the passcode from the app\'s configuration).');
    const login = await request(base, 'POST', 'api/login', null, { passcode: conn.passcode, deviceName: 'Thuis CLI' });
    if (!login.res.ok) throw new ApiError(login.res.status, explain(login.res.status, login.json, base), login.json);
    const set = login.res.headers.getSetCookie().find((c) => c.startsWith('thuis_session='));
    if (!set) throw new ApiError(500, 'Signed in, but the server sent no session cookie');
    cookie = set.split(';')[0]!;
  }
  const call: Call = async <R>(method: string, path: string, body?: unknown) => {
    const { res, json } = await request(base, method, path.replace(/^\//, ''), cookie, body);
    if (!res.ok) throw new ApiError(res.status, explain(res.status, json, base), json);
    return json as R;
  };
  try {
    return await work(call);
  } finally {
    if (cookie) await request(base, 'POST', 'api/logout', cookie, {}).catch(() => undefined);
  }
}
