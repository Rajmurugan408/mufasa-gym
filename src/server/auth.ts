import crypto from 'node:crypto';
import type { Request, Response, NextFunction } from 'express';
import { createClient } from '@supabase/supabase-js';
import type { AdminProfile } from '../types/gym.ts';
import { isSupabaseServerConfigured, loadState, withWriteLock } from './store.ts';

interface SessionEntry {
  token: string;
  admin: AdminProfile;
  expiresAt: number;
}

const SESSION_TTL_MS = 12 * 60 * 60 * 1000;
const sessions = new Map<string, SessionEntry>();

// Ephemeral cleanup of expired sessions
setInterval(() => {
  const now = Date.now();
  for (const [token, entry] of sessions.entries()) {
    if (now > entry.expiresAt) {
      sessions.delete(token);
    }
  }
}, 10 * 60 * 1000).unref();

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

export function createSession(admin: AdminProfile): string {
  const token = crypto.randomBytes(32).toString('base64url');
  sessions.set(token, {
    token,
    admin,
    expiresAt: Date.now() + SESSION_TTL_MS,
  });
  return token;
}

export function destroySession(token: string) {
  sessions.delete(token);
}

export function getEnvAdminConfig(): { email: string; password: string } | null {
  const password = (process.env.ADMIN_PASSWORD || '').trim();
  const email = (process.env.ADMIN_EMAIL || 'owner@mufsagym.com').trim().toLowerCase();
  if (!password) return null;
  return { email, password };
}

export function needsInitialAdminSetup(): boolean {
  if (isSupabaseServerConfigured()) return false;
  if (getEnvAdminConfig()) return false;
  const state = loadState();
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
  return withWriteLock((state) => {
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
    const token = createSession(admin);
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
    );
    const { data, error } = await supabase.auth.signInWithPassword({
      email: normalizedEmail,
      password,
    });
    if (error || !data.user || !data.session) return null;

    const { data: profile } = await supabase
      .from('admin_profiles')
      .select('id, email, full_name, role, created_at, updated_at')
      .eq('id', data.user.id)
      .maybeSingle();

    if (!profile) return null;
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
      return { admin, token: createSession(admin) };
    }
    return null;
  }

  const state = loadState();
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
  return { admin, token: createSession(admin) };
}

export async function verifyBearerToken(token: string): Promise<AdminProfile | null> {
  if (!token) return null;

  if (isSupabaseServerConfigured()) {
    try {
      const supabase = createClient(
        process.env.SUPABASE_URL!,
        process.env.SUPABASE_SERVICE_ROLE_KEY!,
      );
      const { data, error } = await supabase.auth.getUser(token);
      if (error || !data.user) return null;
      const { data: profile } = await supabase
        .from('admin_profiles')
        .select('id, email, full_name, role, created_at, updated_at')
        .eq('id', data.user.id)
        .maybeSingle();
      if (!profile) return null;
      return {
        id: profile.id,
        email: profile.email,
        fullName: profile.full_name,
        role: profile.role === 'owner' ? 'owner' : 'admin',
        createdAt: profile.created_at,
        updatedAt: profile.updated_at,
      };
    } catch {
      return null;
    }
  }

  const entry = sessions.get(token);
  if (!entry) return null;
  if (Date.now() > entry.expiresAt) {
    sessions.delete(token);
    return null;
  }
  return entry.admin;
}

export interface AuthedRequest extends Request {
  admin?: AdminProfile;
  authToken?: string;
}

export async function requireAdmin(req: AuthedRequest, res: Response, next: NextFunction) {
  const header = req.headers.authorization || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  const admin = await verifyBearerToken(token);
  if (!admin) {
    res.status(401).json({ error: 'Unauthorized. Please sign in as an administrator.' });
    return;
  }
  req.admin = admin;
  req.authToken = token;
  next();
}
