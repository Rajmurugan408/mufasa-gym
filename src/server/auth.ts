import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { createClient } from '@supabase/supabase-js';
import type { AdminProfile } from '../types/gym.ts';
import { isSupabaseServerConfigured, loadState, withWriteLock } from './store.ts';
import { SignJWT, jwtVerify } from 'jose';

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const JWT_ISSUER = 'mufsa-gym';
const JWT_AUDIENCE = 'mufsa-gym-admin';
export const AUTH_COOKIE_NAME = 'mufsa_admin_session';

export function hashPassword(password: string, existingSalt?: string): { salt: string; hash: string } {
  const salt = existingSalt || crypto.randomBytes(16).toString('hex');
  const derived = crypto.scryptSync(password, salt, 64).toString('hex');
  return { salt, hash: derived };
}

export function verifyPassword(password: string, salt: string, expectedHash: string): boolean {
  const derived = crypto.scryptSync(password, salt, 64);
  const expected = Buffer.from(expectedHash, 'hex');
  if (derived.length !== expected.length) return false;
  return crypto.timingSafeEqual(derived, expected);
}

/**
 * Returns the HMAC secret used to sign/verify JWTs. Requires SESSION_SECRET
 * to be at least 32 bytes. Never falls back to a hardcoded value.
 */
export function getSessionSecret(): Uint8Array {
  const secret = (process.env.SESSION_SECRET || '').trim();
  if (!secret) {
    throw new Error('SESSION_SECRET is not configured. Set it to at least 32 random bytes.');
  }
  const bytes = Buffer.from(secret, 'utf8');
  if (bytes.length < 32) {
    throw new Error('SESSION_SECRET must be at least 32 bytes.');
  }
  return new Uint8Array(bytes);
}

export async function createSession(admin: AdminProfile): Promise<string> {
  // Supabase mode uses Supabase's own access token; only server mode issues JWTs.
  if (isSupabaseServerConfigured()) {
    // Caller should use Supabase token; this path is not used in Supabase mode.
    return crypto.randomBytes(32).toString('base64url');
  }
  const secret = getSessionSecret();
  const now = Math.floor(Date.now() / 1000);
  const token = await new SignJWT({
    email: admin.email,
    name: admin.fullName,
    role: admin.role,
    createdAt: admin.createdAt,
    updatedAt: admin.updatedAt,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(admin.id)
    .setIssuer(JWT_ISSUER)
    .setAudience(JWT_AUDIENCE)
    .setIssuedAt(now)
    .setExpirationTime(now + Math.floor(SESSION_TTL_MS / 1000))
    .sign(secret);
  return token;
}

export function destroySession(_token: string) {
  // Stateless JWT: nothing to delete server-side. Cookie is cleared by the caller.
}

export function getEnvAdminConfig(): { email: string; password: string } | null {
  const password = (process.env.ADMIN_PASSWORD || '').trim();
  const email = (process.env.ADMIN_EMAIL || 'owner@mufsagym.com').trim().toLowerCase();
  if (!password) return null;
  return { email, password };
}

export async function needsInitialAdminSetup(): Promise<boolean> {
  if (isSupabaseServerConfigured()) return false;
  if (getEnvAdminConfig()) return false;
  const state = await loadState();
  return state.adminCredentials.length === 0;
}

export async function claimInitialAdmin(
  email: string,
  fullName: string,
  password: string,
): Promise<{ admin: AdminProfile; token: string }> {
  if (isSupabaseServerConfigured()) {
    throw new Error('Admin accounts are managed via Supabase Authentication.');
  }
  if (getEnvAdminConfig()) {
    throw new Error('Admin password is already configured via environment variables.');
  }
  return withWriteLock(async (state) => {
    if (state.adminCredentials.length > 0) {
      throw new Error('An administrator account has already been created.');
    }
    const now = new Date().toISOString();
    const { salt, hash } = hashPassword(password);
    const cred = {
      id: crypto.randomUUID(),
      email: email.trim().toLowerCase(),
      fullName: fullName.trim() || 'Gym Owner',
      role: 'owner' as const,
      createdAt: now,
      updatedAt: now,
      passwordSalt: salt,
      passwordHash: hash,
    };
    state.adminCredentials.push(cred);
    const admin: AdminProfile = {
      id: cred.id,
      email: cred.email,
      fullName: cred.fullName,
      role: cred.role,
      createdAt: cred.createdAt,
      updatedAt: cred.updatedAt,
    };
    const token = await createSession(admin);
    return { admin, token };
  });
}

export async function authenticateAdminCredentials(
  email: string,
  password: string,
): Promise<{ admin: AdminProfile; token: string } | null> {
  const normalizedEmail = email.trim().toLowerCase();

  if (isSupabaseServerConfigured()) {
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });
    if (error) {
      console.error(`[auth] AUTH_TOKEN_INVALID: signInWithPassword failed: ${error.message}`);
      return null;
    }
    if (!data.user || !data.session) {
      console.error('[auth] AUTH_TOKEN_INVALID: signInWithPassword returned no user or session');
      return null;
    }

    const { data: profile, error: profileError } = await supabase
      .from('admin_profiles')
      .select('id, email, full_name, role, created_at, updated_at')
      .eq('id', data.user.id)
      .maybeSingle();

    if (profileError) {
      console.error(`[auth] ADMIN_PROFILE_QUERY_FAILED: ${profileError.message}`);
      return null;
    }
    if (!profile) {
      console.error(`[auth] ADMIN_PROFILE_MISSING: no admin_profiles row for user_id=${data.user.id}`);
      return null;
    }
    const admin: AdminProfile = {
      id: profile.id,
      email: profile.email,
      fullName: profile.full_name,
      role: profile.role === 'owner' ? 'owner' : 'admin',
      createdAt: profile.created_at,
      updatedAt: profile.updated_at,
    };
    return { admin, token: data.session.access_token };
  }

  // Env admin override always takes precedence when configured
  const envAdmin = getEnvAdminConfig();
  if (envAdmin) {
    const emailMatches = normalizedEmail === envAdmin.email;
    const pwdMatches =
      password.length === envAdmin.password.length &&
      crypto.timingSafeEqual(Buffer.from(password), Buffer.from(envAdmin.password));
    if (emailMatches && pwdMatches) {
      const now = new Date().toISOString();
      const admin: AdminProfile = {
        id: 'env-owner',
        email: envAdmin.email,
        fullName: 'Gym Owner',
        role: 'owner',
        createdAt: now,
        updatedAt: now,
      };
      const token = await createSession(admin);
      return { admin, token };
    }
    return null;
  }

  const state = await loadState();
  const match = state.adminCredentials.find((a) => a.email === normalizedEmail);
  if (!match) return null;
  if (!verifyPassword(password, match.passwordSalt, match.passwordHash)) return null;

  const admin: AdminProfile = {
    id: match.id,
    email: match.email,
    fullName: match.fullName,
    role: match.role,
    createdAt: match.createdAt,
    updatedAt: match.updatedAt,
  };
  const token = await createSession(admin);
  return { admin, token };
}

export async function verifyBearerToken(token: string): Promise<AdminProfile | null> {
  if (!token) {
    console.error('[auth] AUTH_TOKEN_MISSING: no token provided');
    return null;
  }

  if (isSupabaseServerConfigured()) {
    const supabase = createClient(
      process.env.SUPABASE_URL!,
      process.env.SUPABASE_SERVICE_ROLE_KEY!,
      {
        auth: { persistSession: false, autoRefreshToken: false },
      },
    );
    try {
      const { data, error } = await supabase.auth.getUser(token);
      if (error) {
        console.error(`[auth] AUTH_TOKEN_INVALID: getUser failed: ${error.message}`);
        return null;
      }
      if (!data.user) {
        console.error('[auth] AUTH_TOKEN_INVALID: getUser returned no user');
        return null;
      }
      const { data: profile, error: profileError } = await supabase
        .from('admin_profiles')
        .select('id, email, full_name, role, created_at, updated_at')
        .eq('id', data.user.id)
        .maybeSingle();
      if (profileError) {
        console.error(`[auth] ADMIN_PROFILE_QUERY_FAILED: ${profileError.message}`);
        return null;
      }
      if (!profile) {
        console.error(`[auth] ADMIN_PROFILE_MISSING: no admin_profiles row for user_id=${data.user.id}`);
        return null;
      }
      return {
        id: profile.id,
        email: profile.email,
        fullName: profile.full_name,
        role: profile.role === 'owner' ? 'owner' : 'admin',
        createdAt: profile.created_at,
        updatedAt: profile.updated_at,
      };
    } catch (err) {
      console.error(`[auth] AUTH_TOKEN_INVALID: getUser threw: ${err instanceof Error ? err.message : String(err)}`);
      return null;
    }
  }

  // Server mode: verify JWT signature, issuer, audience, expiry
  try {
    const secret = getSessionSecret();
    const { payload } = await jwtVerify(token, secret, {
      issuer: JWT_ISSUER,
      audience: JWT_AUDIENCE,
    });
    const admin: AdminProfile = {
      id: String(payload.sub || ''),
      email: String(payload.email || ''),
      fullName: String(payload.name || ''),
      role: payload.role === 'owner' ? 'owner' : 'admin',
      createdAt: String(payload.createdAt || new Date().toISOString()),
      updatedAt: String(payload.updatedAt || new Date().toISOString()),
    };
    if (!admin.id || !admin.email) return null;
    return admin;
  } catch {
    return null;
  }
}

export interface AuthedRequest extends Request {
  admin?: AdminProfile;
  authToken?: string;
}

/**
 * Extracts the auth token from cookie or Authorization header.
 */
export function extractToken(req: Request): string {
  // Authorization header first — this is the canonical Bearer token path.
  // It's more reliable than cookies in serverless environments where cookies
  // may not persist between invocations.
  const header = req.headers.authorization || '';
  if (header.startsWith('Bearer ')) {
    const token = header.slice(7).trim();
    if (token) return token;
  }

  // Cookie fallback — for browsers that send the HttpOnly session cookie.
  const cookies = (req as Request & { cookies?: Record<string, string> }).cookies;
  if (cookies && cookies[AUTH_COOKIE_NAME]) {
    const cookieToken = String(cookies[AUTH_COOKIE_NAME]).trim();
    if (cookieToken) return cookieToken;
  }

  return '';
}

export async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const token = extractToken(req);
  if (!token) {
    console.error('[auth] AUTH_TOKEN_MISSING in requireAdmin: no token in header or cookie');
    res.status(401).json({ error: 'Unauthorized. Please sign in as an administrator.' });
    return;
  }
  const admin = await verifyBearerToken(token);
  if (!admin) {
    console.error(`[auth] AUTH_FAILURE in requireAdmin: token=${token.substring(0, 20)}..., admin=${admin}`);
    res.status(401).json({ error: 'Unauthorized. Please sign in as an administrator.' });
    return;
  }
  req.admin = admin;
  req.authToken = token;
  next();
}

/**
 * Sets the auth cookie on a response.
 */
export function setAuthCookie(res: Response, token: string) {
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  res.cookie(AUTH_COOKIE_NAME, token, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_TTL_MS,
  });
}

export function clearAuthCookie(res: Response) {
  const isProd = process.env.NODE_ENV === 'production' || process.env.VERCEL === '1';
  res.clearCookie(AUTH_COOKIE_NAME, {
    httpOnly: true,
    secure: isProd,
    sameSite: 'lax',
    path: '/',
  });
}
