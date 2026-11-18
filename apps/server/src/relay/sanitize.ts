/**
 * Strips credentials from entity states before they leave the server.
 * Home Assistant puts short-lived access tokens in `access_token` and in
 * image URLs; the app gets proxied URLs instead.
 */
import { domainOf, type HassEntity } from '@thuis/shared';
import { shortHash } from '../util/hash';

const TOKEN_PATTERN = /token=/i;

function containsToken(value: unknown): boolean {
  if (value === null || value === undefined) return false;
  if (typeof value === 'string') return TOKEN_PATTERN.test(value);
  if (typeof value === 'object') return TOKEN_PATTERN.test(JSON.stringify(value));
  return false;
}

/** Proxied artwork URL for an approved entity, or null when it has no picture. */
export function proxiedPicture(entity: HassEntity): string | null {
  const original = entity.attributes.entity_picture;
  if (typeof original !== 'string' || !original) return null;
  const id = encodeURIComponent(entity.entity_id);
  switch (domainOf(entity.entity_id)) {
    case 'media_player':
      return `/api/media/artwork/${id}?v=${shortHash(original)}`;
    case 'image':
      // An image entity's state is its last update time; include it so a new map busts the cache.
      return `/api/image/${id}?v=${shortHash(`${original}|${entity.state}`)}`;
    default:
      return null;
  }
}

export function sanitizeEntity(entity: HassEntity): HassEntity {
  const attributes: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(entity.attributes)) {
    if (key === 'access_token' || key === 'entity_picture') continue;
    if (containsToken(value)) continue;
    attributes[key] = value;
  }
  const picture = proxiedPicture(entity);
  if (picture) attributes.entity_picture = picture;
  return { ...entity, attributes };
}
