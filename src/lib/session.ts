// Estuda+ — sessão do aluno (server-only).
// O login do Google guarda o refresh token CIFRADO (AES-256-GCM, ver
// src/lib/crypto.ts) dentro de um cookie httpOnly. Quando o Supabase
// estiver configurado, o refresh token cifrado também é salvo na tabela
// User (google_refresh_token_encrypted) — nunca em texto claro, nunca no
// cliente. Sem ENCRYPTION_KEY não há sessão persistida: o callback
// redireciona para /?auth=error&reason=encryption.
import { cookies } from "next/headers";
import { encryptToken, decryptToken } from "./crypto";

export const SESSION_COOKIE = "estuda_session";
export const OAUTH_STATE_COOKIE = "estuda_oauth_state";

export interface SessionData {
  email: string;
  refreshToken: string | null;
  accessToken: string;
  accessExpiresAt: number; // epoch ms
  lastSync: string | null;
  syncSummary: {
    courses: number;
    activities: number;
    materials: number;
    announcements: number;
  } | null;
}

export async function getSession(): Promise<SessionData | null> {
  try {
    const jar = await cookies();
    const raw = jar.get(SESSION_COOKIE)?.value;
    if (!raw) return null;
    const data = JSON.parse(decryptToken(raw)) as SessionData;
    if (!data?.email || !data?.accessToken) return null;
    return data;
  } catch {
    return null;
  }
}

export async function setSessionCookie(data: SessionData): Promise<void> {
  const jar = await cookies();
  jar.set(SESSION_COOKIE, encryptToken(JSON.stringify(data)), {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 60 * 60 * 24 * 30, // 30 dias
  });
}

export async function clearSessionCookie(): Promise<void> {
  const jar = await cookies();
  jar.delete(SESSION_COOKIE);
  jar.delete(OAUTH_STATE_COOKIE);
}

export function googleConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID &&
      process.env.GOOGLE_CLIENT_SECRET &&
      process.env.GOOGLE_REDIRECT_URI
  );
}

/** Troca o refresh token por um access token novo. */
export async function refreshAccessToken(
  refreshToken: string
): Promise<{ accessToken: string; expiresIn: number }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.GOOGLE_CLIENT_ID || "",
      client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
      refresh_token: refreshToken,
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(
      String(data?.error_description || data?.error || "refresh_failed")
    );
  }
  return {
    accessToken: String(data.access_token),
    expiresIn: Number(data.expires_in || 3600),
  };
}

/** Devolve um access token válido, renovando-o quando estiver perto de expirar. */
export async function getValidAccessToken(
  session: SessionData
): Promise<{ session: SessionData; accessToken: string }> {
  if (session.accessExpiresAt > Date.now() + 60_000) {
    return { session, accessToken: session.accessToken };
  }
  if (!session.refreshToken) throw new Error("no_refresh_token");
  const { accessToken, expiresIn } = await refreshAccessToken(
    session.refreshToken
  );
  const next: SessionData = {
    ...session,
    accessToken,
    accessExpiresAt: Date.now() + expiresIn * 1000,
  };
  await setSessionCookie(next);
  return { session: next, accessToken };
}

/** Chamada GET à Classroom API com o token da sessão (renova se preciso). */
export async function classroomGet(
  path: string,
  session: SessionData
): Promise<{ ok: boolean; status: number; data: Record<string, unknown> }> {
  const { accessToken } = await getValidAccessToken(session);
  const res = await fetch(`https://classroom.googleapis.com/v1${path}`, {
    headers: { Authorization: `Bearer ${accessToken}` },
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  return { ok: res.ok, status: res.status, data };
}

/**
 * Salva o refresh token CIFRADO no Supabase (tabela "User", por e-mail).
 * Best-effort: devolve false quando o Supabase não está configurado ou a
 * gravação falha — o login continua valendo pelo cookie httpOnly.
 */
export async function saveRefreshTokenToSupabase(
  email: string,
  encryptedRefreshToken: string
): Promise<boolean> {
  const url = process.env.SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) return false;
  try {
    const res = await fetch(
      `${url.replace(/\/$/, "")}/rest/v1/User?onConflict=email`,
      {
        method: "POST",
        headers: {
          apikey: key,
          Authorization: `Bearer ${key}`,
          "Content-Type": "application/json",
          Prefer: "resolution=merge-duplicates",
        },
        body: JSON.stringify([
          {
            email,
            google_account: email,
            google_refresh_token_encrypted: encryptedRefreshToken,
          },
        ]),
      }
    );
    return res.ok;
  } catch {
    return false;
  }
}
