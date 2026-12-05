import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { OAUTH_SCOPES } from "@/lib/data";

// GET /api/auth/google — inicia o fluxo OAuth 2.0 do Google (somente leitura).
// Sem credenciais configuradas, redireciona para a tela de conexão com o
// passo a passo (/?auth=error&reason=not_configured) em vez de devolver
// JSON seco — o app abre Perfil → Conectar ao Classroom nesse caso.
export async function GET(req: Request) {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  if (!clientId || !redirectUri) {
    return NextResponse.redirect(new URL("/?auth=error&reason=not_configured", req.url));
  }
  // Parâmetro state anti-CSRF, guardado em cookie httpOnly por 10 minutos.
  const state = randomBytes(16).toString("hex");
  const jar = await cookies();
  jar.set("estuda_oauth_state", state, {
    httpOnly: true,
    secure: process.env.NODE_ENV === "production",
    sameSite: "lax",
    path: "/",
    maxAge: 600,
  });
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: OAUTH_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
    state,
  });
  return NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );
}
