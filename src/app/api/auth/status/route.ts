import { NextResponse } from "next/server";
import { getSession, googleConfigured } from "@/lib/session";

// GET /api/auth/status — estado da sessão: conectado/desconectado, e-mail,
// última sincronização e se as credenciais do Google já foram configuradas.
export async function GET() {
  const session = await getSession();
  return NextResponse.json({
    connected: Boolean(session),
    email: session?.email ?? null,
    lastSync: session?.lastSync ?? null,
    syncSummary: session?.syncSummary ?? null,
    mode: session ? "connected" : googleConfigured() ? "configured" : "demo",
    googleConfigured: googleConfigured(),
  });
}
