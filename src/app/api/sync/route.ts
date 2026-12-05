import { NextResponse } from "next/server";

// GET /api/sync — status da sincronização (modo demonstração por padrão).
export async function GET() {
  const configured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  return NextResponse.json({
    mode: configured ? "configured" : "demo",
    lastSync: null,
    intervalMinutes: Number(process.env.SYNC_INTERVAL_MINUTES || 15),
    message: configured
      ? "Credenciais do Google configuradas, mas nenhum token foi salvo ainda. Complete o login em /api/auth/google e faça POST /api/sync."
      : "Modo demonstração — sincronização real não ativa. Nenhuma credencial do Google foi configurada.",
  });
}

// POST /api/sync — executa a sincronização com o Classroom.
// Só executa se houver tokens configurados; senão, 503 com instruções.
export async function POST() {
  const configured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  const hasSupabase = Boolean(process.env.SUPABASE_URL && process.env.SUPABASE_SERVICE_ROLE_KEY);
  if (!configured) {
    return NextResponse.json(
      {
        error: "sync_not_configured",
        message:
          "Sincronização indisponível em modo demonstração. Para ativar: 1) crie o projeto no Google Cloud e ative Classroom/Drive API; 2) configure a tela de consentimento em modo de teste e cadastre o e-mail do aluno; 3) preencha GOOGLE_CLIENT_ID, GOOGLE_CLIENT_SECRET, GOOGLE_REDIRECT_URI e ENCRYPTION_KEY; 4) conecte a conta em /api/auth/google.",
      },
      { status: 503 }
    );
  }
  if (!hasSupabase) {
    return NextResponse.json(
      { error: "supabase_not_configured", message: "Configure SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY para persistir a sincronização (ver supabase/schema.sql)." },
      { status: 503 }
    );
  }
  // Com credenciais + Supabase, aqui entraria o fluxo real: ler o refresh token
  // cifrado, renovar o access token e chamar a Classroom API (courses, courseWork,
  // materials, announcements, topics, submissions) com polling de SYNC_INTERVAL_MINUTES.
  return NextResponse.json({
    ok: true,
    message: "Credenciais e Supabase configurados. A sincronização real ainda precisa da persistência do token (tabela User) — ver README, seção 'O que falta para a sincronização real'.",
    lastSync: new Date().toISOString(),
  });
}
