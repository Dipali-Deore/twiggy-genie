import crypto from 'crypto';
import type { Request, Response, NextFunction } from 'express';
import { db } from './db.ts';
import type { PublicUser, User, UserProfile } from './types.ts';

const JWT_EXPIRY_SECONDS = 60 * 60 * 24 * 7; // 7 days
const runtimeFallbackSecret = crypto.randomBytes(32).toString('hex');

function getJwtSecret(): string {
  return process.env.JWT_SECRET?.trim() || runtimeFallbackSecret;
}

export function hashPassword(password: string): string {
  const salt = crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return `${salt}:${derived}`;
}

export function verifyPassword(password: string, storedHash: string): boolean {
  const parts = storedHash.split(':');
  if (parts.length !== 2) return false;
  const [salt, keyHex] = parts;
  const derived = crypto.scryptSync(password, salt, 64);
  const keyBuf = Buffer.from(keyHex, 'hex');
  if (derived.length !== keyBuf.length) return false;
  return crypto.timingSafeEqual(derived, keyBuf);
}

interface JwtPayload {
  sub: string;
  email: string;
  jti: string;
  iat: number;
  exp: number;
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString('base64')
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/g, '');
}

function base64UrlDecode(input: string): string {
  const padded = input + '='.repeat((4 - (input.length % 4)) % 4);
  return Buffer.from(padded.replace(/-/g, '+').replace(/_/g, '/'), 'base64').toString('utf-8');
}

export function signToken(user: User): { token: string; jti: string; expiresAt: string } {
  const now = Math.floor(Date.now() / 1000);
  const jti = crypto.randomUUID();
  const header = { alg: 'HS256', typ: 'JWT' };
  const payload: JwtPayload = {
    sub: user.id,
    email: user.email,
    jti,
    iat: now,
    exp: now + JWT_EXPIRY_SECONDS,
  };

  const encodedHeader = base64UrlEncode(JSON.stringify(header));
  const encodedPayload = base64UrlEncode(JSON.stringify(payload));
  const signingInput = `${encodedHeader}.${encodedPayload}`;
  const signature = crypto
    .createHmac('sha256', getJwtSecret())
    .update(signingInput)
    .digest();

  return {
    token: `${signingInput}.${base64UrlEncode(signature)}`,
    jti,
    expiresAt: new Date(payload.exp * 1000).toISOString(),
  };
}

export function verifyToken(token: string): JwtPayload | null {
  try {
    const parts = token.split('.');
    if (parts.length !== 3) return null;
    const [encodedHeader, encodedPayload, encodedSig] = parts;
    const signingInput = `${encodedHeader}.${encodedPayload}`;
    const expectedSig = base64UrlEncode(
      crypto.createHmac('sha256', getJwtSecret()).update(signingInput).digest()
    );
    const sigBuf = Buffer.from(encodedSig);
    const expectedBuf = Buffer.from(expectedSig);
    if (sigBuf.length !== expectedBuf.length) return null;
    if (!crypto.timingSafeEqual(sigBuf, expectedBuf)) return null;

    const payload = JSON.parse(base64UrlDecode(encodedPayload)) as JwtPayload;
    const now = Math.floor(Date.now() / 1000);
    if (!payload.sub || !payload.jti || typeof payload.exp !== 'number') return null;
    if (payload.exp <= now) return null;
    if (db.state.revoked_tokens.includes(payload.jti)) return null;

    return payload;
  } catch {
    return null;
  }
}

export interface AuthedRequest extends Request {
  authUser?: User;
  authProfile?: UserProfile;
  authJti?: string;
}

export function extractBearerToken(req: Request): string | null {
  const header = req.headers.authorization;
  if (!header || !header.startsWith('Bearer ')) return null;
  const token = header.slice('Bearer '.length).trim();
  return token || null;
}

export function getConfiguredAdminEmails(): Set<string> {
  const raw = process.env.ADMIN_EMAILS ?? '';
  return new Set(
    raw
      .split(',')
      .map((s) => s.trim().toLowerCase())
      .filter(Boolean)
  );
}

/**
 * Admin privileges are resolved strictly on the server from the ADMIN_EMAILS
 * environment allowlist. Evaluation tokens can never hold admin access.
 */
export function isAdminUser(user: Pick<User, 'email' | 'is_eval_user'>): boolean {
  if (user.is_eval_user) return false;
  const allowlist = getConfiguredAdminEmails();
  if (allowlist.size === 0) return false;
  return allowlist.has(user.email.trim().toLowerCase());
}

export function toPublicUser(user: User, profile: UserProfile): PublicUser {
  return {
    id: user.id,
    email: user.email,
    name: user.name,
    is_eval_user: user.is_eval_user,
    is_admin: isAdminUser(user),
    created_at: user.created_at,
    profile,
  };
}

export function resolveAuthContext(token: string): {
  user: User;
  profile: UserProfile;
  jti: string;
} | null {
  const payload = verifyToken(token);
  if (!payload) return null;
  const user = db.state.users.find((u) => u.id === payload.sub);
  if (!user) return null;
  const profile = db.state.user_profiles.find((p) => p.user_id === user.id);
  if (!profile) return null;
  return { user, profile, jti: payload.jti };
}

export function requireAuth(req: AuthedRequest, res: Response, next: NextFunction): void {
  const token = extractBearerToken(req);
  if (!token) {
    res.status(401).json({
      error: 'Authentication required. Provide a valid Bearer token in the Authorization header.',
    });
    return;
  }
  const ctx = resolveAuthContext(token);
  if (!ctx) {
    res.status(401).json({ error: 'Invalid, expired, or revoked Bearer token.' });
    return;
  }
  req.authUser = ctx.user;
  req.authProfile = ctx.profile;
  req.authJti = ctx.jti;
  next();
}

export function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction): void {
  if (!req.authUser) {
    res.status(401).json({
      error: 'Authentication required. Provide a valid Bearer token in the Authorization header.',
    });
    return;
  }
  if (!isAdminUser(req.authUser)) {
    res.status(403).json({
      error: 'Administrator access required. This endpoint is restricted to authorized admins.',
    });
    return;
  }
  next();
}
