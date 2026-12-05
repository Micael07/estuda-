import { NextRequest, NextResponse } from "next/server";
import { clearSessionCookie } from "@/lib/session";

// Sair / desconectar: apaga o cookie da sessão (que guarda o refresh token
// cifrado) e volta para a tela inicial em modo demonstração.
// GET redireciona; POST devolve JSON (para uso via fetch).
export async function GET(req: NextRequest) {
  await clearSessionCookie();
  return NextResponse.redirect(new URL("/?logout=1", req.url));
}

export async function POST() {
  await clearSessionCookie();
  return NextResponse.json({
    ok: true,
    message: "Você saiu da conta Google. O app voltou ao modo demonstração.",
  });
}
