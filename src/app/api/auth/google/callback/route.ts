import { cookies } from "next/headers";
import { NextRequest, NextResponse } from "next/server";
import { encryptToken } from "@/lib/crypto";
import {
  setSessionCookie,
  saveRefreshTokenToSupabase,
  type SessionData,
} from "@/lib/session";

// GET /api/auth/google/callback?code=...&state=... — troca o code por tokens,
// cifra o refresh token (AES-256-GCM), persiste a sessão e redireciona para
// o app já logado (/?login=ok), onde a primeira sincronização é disparada.
// Erros viram redirecionamento para /?auth=error&reason=... — nunca JSON
// seco na tela do aluno.
function redirectTo(req: NextRequest, path: string) {
  return NextResponse.redirect(new URL(path, req.url));
}

export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const error = req.nextUrl.searchParams.get("error");
  const state = req.nextUrl.searchParams.get("state");
  const jar = await cookies();
  const expectedState = jar.get("estuda_oauth_state")?.value;
  jar.delete("estuda_oauth_state");

  if (error) {
    return redirectTo(req, `/?auth=error&reason=denied&detail=${encodeURIComponent(error)}`);
  }
  if (!state || !expectedState || state !== expectedState) {
    return redirectTo(req, "/?auth=error&reason=state");
  }
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    return redirectTo(req, "/?auth=error&reason=not_configured");
  }
  if (!code) {
    return redirectTo(req, "/?auth=error&reason=missing_code");
  }

  try {
    const res = await fetch("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        code,
        client_id: clientId,
        client_secret: clientSecret,
        redirect_uri: redirectUri,
        grant_type: "authorization_code",
      }),
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) {
      return redirectTo(req, "/?auth=error&reason=exchange");
    }
    const accessToken = String(data.access_token || "");
    if (!accessToken) {
      return redirectTo(req, "/?auth=error&reason=exchange");
    }

    // E-mail da conta que acabou de entrar (deve ser a conta do Classroom).
    // Três tentativas, nesta ordem — só falha se as três falharem:
    // (a) userinfo do Google (precisa dos escopos openid/email/profile);
    // (b) perfil do Classroom (GET userProfiles/me — funciona com os
    // escopos do Classroom e devolve e-mail/nome mesmo sem os de
    // identidade); (c) payload do id_token JWT devolvido na troca do code.
    let email = "";
    try {
      const meRes = await fetch(
        "https://www.googleapis.com/oauth2/v2/userinfo",
        { headers: { Authorization: `Bearer ${accessToken}` } }
      );
      if (meRes.ok) {
        const me = await meRes.json().catch(() => ({}));
        email = String(me?.email || "");
      }
    } catch { /* tenta a próxima fonte */ }
    if (!email) {
      try {
        const profRes = await fetch(
          "https://classroom.googleapis.com/v1/userProfiles/me",
          { headers: { Authorization: `Bearer ${accessToken}` } }
        );
        if (profRes.ok) {
          const prof = await profRes.json().catch(() => ({}));
          email = String(prof?.emailAddress || "");
        }
      } catch { /* tenta a próxima fonte */ }
    }
    if (!email && typeof data.id_token === "string") {
      try {
        const payloadB64 = data.id_token.split(".")[1] || "";
        const payloadJson = Buffer.from(
          payloadB64.replace(/-/g, "+").replace(/_/g, "/"),
          "base64"
        ).toString("utf8");
        const payload = JSON.parse(payloadJson) as { email?: unknown };
        email = String(payload?.email || "");
      } catch { /* sem e-mail no id_token */ }
    }
    if (!email) {
      return redirectTo(req, "/?auth=error&reason=userinfo");
    }

    // Cifra o refresh token ANTES de qualquer persistência.
    let encryptedRefreshToken: string | null = null;
    if (data.refresh_token) {
      try {
        encryptedRefreshToken = encryptToken(String(data.refresh_token));
      } catch {
        return redirectTo(req, "/?auth=error&reason=encryption");
      }
      // Supabase, quando configurado (best-effort: o login não depende dele).
      await saveRefreshTokenToSupabase(email, encryptedRefreshToken);
    }

    const session: SessionData = {
      email,
      refreshToken: data.refresh_token ? String(data.refresh_token) : null,
      accessToken,
      accessExpiresAt: Date.now() + Number(data.expires_in || 3600) * 1000,
      lastSync: null,
      syncSummary: null,
    };
    try {
      await setSessionCookie(session);
    } catch {
      return redirectTo(req, "/?auth=error&reason=encryption");
    }
    return redirectTo(req, "/?login=ok");
  } catch {
    return redirectTo(req, "/?auth=error&reason=exchange");
  }
}
