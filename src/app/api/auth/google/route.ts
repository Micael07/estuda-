import { NextResponse } from "next/server";
import { OAUTH_SCOPES } from "@/lib/data";

// GET /api/auth/google — inicia o fluxo OAuth 2.0 do Google (somente leitura).
export async function GET() {
  const clientId = process.env.GOOGLE_CLIENT_ID;
  const redirectUri = process.env.GOOGLE_REDIRECT_URI;
  if (!clientId || !redirectUri) {
    return NextResponse.json(
      {
        error: "google_oauth_not_configured",
        message:
          "A conexão com o Google ainda não foi configurada. Configure GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET e GOOGLE_REDIRECT_URI no .env.local (passo a passo no README e na tela Conectar ao Classroom, em Perfil). O app continua em modo demonstração.",
        docs: "https://console.cloud.google.com/apis/credentials",
      },
      { status: 503 }
    );
  }
  const params = new URLSearchParams({
    client_id: clientId,
    redirect_uri: redirectUri,
    response_type: "code",
    scope: OAUTH_SCOPES.join(" "),
    access_type: "offline",
    prompt: "consent",
    include_granted_scopes: "true",
  });
  return NextResponse.redirect(
    `https://accounts.google.com/o/oauth2/v2/auth?${params.toString()}`
  );
}
