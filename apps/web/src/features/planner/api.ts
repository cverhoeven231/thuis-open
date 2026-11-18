/**
 * The editor's calls to the server. Saving sends the whole plan; the server
 * validates it (parsePlan), stores it and broadcasts it to every device.
 */
import type { HomePlan } from '@thuis/shared';

export class PlanSaveError extends Error {
  constructor(
    readonly status: number,
    message: string,
    /** Validation details from the server (400). */
    readonly details: string[] = [],
  ) {
    super(message);
  }
}

async function readBody(res: Response): Promise<Record<string, unknown> | undefined> {
  const text = await res.text();
  if (!text) return undefined;
  try {
    return JSON.parse(text) as Record<string, unknown>;
  } catch {
    return undefined;
  }
}

/** PUT api/plan; resolves with the plan as the server stored it (rounded to millimetres). */
export async function savePlan(plan: HomePlan): Promise<HomePlan> {
  let res: Response;
  try {
    res = await fetch('api/plan', {
      method: 'PUT',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(plan),
    });
  } catch {
    throw new PlanSaveError(0, 'network');
  }
  const body = await readBody(res);
  if (!res.ok) {
    const details = Array.isArray(body?.details) ? body.details.filter((d): d is string => typeof d === 'string') : [];
    throw new PlanSaveError(res.status, typeof body?.error === 'string' ? body.error : `HTTP ${res.status}`, details);
  }
  return body as unknown as HomePlan;
}

/** POST api/plan/images with the file itself as the body; resolves with its id. */
export async function uploadPlanImage(file: Blob): Promise<string> {
  const res = await fetch('api/plan/images', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': file.type },
    body: file,
  });
  const body = await readBody(res);
  if (!res.ok || typeof body?.imageId !== 'string') throw new PlanSaveError(res.status, typeof body?.error === 'string' ? body.error : `HTTP ${res.status}`);
  return body.imageId;
}

let imageUrl = (id: string) => `api/plan/images/${encodeURIComponent(id)}`;

/** Where a tracing image is served. */
export function planImageUrl(id: string): string {
  return imageUrl(id);
}

/** For the dev harness, which keeps uploaded images in the browser. */
export function setPlanImageUrl(resolve: (id: string) => string): void {
  imageUrl = resolve;
}

/** The natural size of an image file, measured in the browser. */
export function measureImage(file: Blob): Promise<{ width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve({ width: img.naturalWidth, height: img.naturalHeight });
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('image'));
    };
    img.src = url;
  });
}
