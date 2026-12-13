import type { Request } from 'express';

export interface ClientInfo {
  ip: string | null;
  userAgent: string | null;
}

/**
 * The address the request really came from. `trust proxy` is on, so `req.ip`
 * already honours X-Forwarded-For; the header is read as a fallback.
 */
export function clientInfo(req: Request): ClientInfo {
  if (!req) return { ip: null, userAgent: null };

  const forwarded = req.headers?.['x-forwarded-for'];
  const forwardedIp = (
    Array.isArray(forwarded) ? forwarded[0] : forwarded
  )
    ?.split(',')[0]
    ?.trim();

  const rawAgent = req.headers?.['user-agent'];
  const userAgent =
    typeof rawAgent === 'string' ? rawAgent.slice(0, 300) : null;

  return {
    ip: forwardedIp || req.ip || req.socket?.remoteAddress || null,
    userAgent,
  };
}
