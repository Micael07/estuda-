import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { NextResponse } from "next/server";
import { OAUTH_SCOPES } from "@/lib/data";

// GET /api/auth/google — inicia o fluxo OAuth 2.0 do Google (somente leitura).
// Sem credenciais configuradas, retorna 503 explicativo em JSON — o botão
// "Entrar" do app consulta /api/auth/status antes e, nesse caso, abre a
// tela de conexão com o passo a passo em vez de mostrar o erro seco.
export async function GET() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  if (!clientId || !redirectUri) {
    return NextResponse.json(
      {
        error: "google_oauth_not_configured",
        message:
          "A conexão com o Google ainda não foi configurada. Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REDIRECT_URI no Vercel (projeto estuda- → Settings → Environment Variables) — passo a passo em COMO_SINCRONIZAR_CLASSROOM.md e na tela Conectar ao Classroom, em Perfil. O app continua em modo demonstração.",
        docs: "https://console.cloud.google.com/apis/credentials",
      },
      { status: 503 }
    );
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
