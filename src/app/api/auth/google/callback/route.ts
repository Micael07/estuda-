import { NextRequest, NextResponse } from "next/server";
import { encryptToken } from "@/lib/crypto";

// GET /api/auth/google/callback?code=... — troca o code por tokens.
// Sem credenciais configuradas, retorna 503 (nunca inventa uma conexão).
// Com credenciais, o refresh token deve ser cifrado com ENCRYPTION_KEY e
// guardado no Supabase (tabela User) — nunca em texto claro nem no cliente.
export async function GET(req: NextRequest) {
  const code = req.nextUrl.searchParams.get("code");
  const error = req.nextUrl.searchParams.get("error");
  if (error) {
    return NextResponse.json({ error: "oauth_denied", message: `O login foi negado pelo Google: ${error}.` }, { status: 400 });
  }
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const clientSecret = process.env.GOOGLE_CLIENT_SECRET;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  if (!clientId || !clientSecret || !redirectUri) {
    return NextResponse.json(
      {
        error: "google_oauth_not_configured",
        message:
          "Credenciais do Google não configuradas. Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI e ENCRYPTION_KEY no .env.local. O app continua em modo demonstração.",
      },
      { status: 503 }
    );
  }
  if (!code) {
    return NextResponse.json({ error: "missing_code", message: "Parâmetro 'code' ausente na URL de retorno do Google." }, { status: 400 });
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
    const data = await res.json();
    if (!res.ok) {
      return NextResponse.json({ error: "token_exchange_failed", message: "O Google recusou a troca do código por tokens.", detail: data?.error_description || data?.error }, { status: 502 });
    }
    // Cifra o refresh token antes de qualquer persistência (não o devolve ao cliente).
    let encryptedRefreshToken: string | null = null;
    if (data.refresh_token) encryptedRefreshToken = encryptToken(String(data.refresh_token));
    return NextResponse.json({
      ok: true,
      message:
        "Login concluído. O refresh token foi cifrado (AES-256-GCM) e deve ser salvo no Supabase — próximo passo: persistir em User.google_refresh_token_encrypted e rodar a primeira sincronização (POST /api/sync).",
      hasRefreshToken: Boolean(data.refresh_token),
      encryptedRefreshTokenStored: Boolean(encryptedRefreshToken),
      expiresIn: data.expires_in,
    });
  } catch (e) {
    return NextResponse.json({ error: "token_exchange_error", message: "Falha de rede ao trocar o código por tokens.", detail: String(e) }, { status: 502 });
  }
}
