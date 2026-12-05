import { NextResponse } from "next/server";

// GET /api/classroom/courses — lista as turmas do Classroom (somente leitura).
// Em modo demonstração retorna 503 com o formato esperado documentado.
export async function GET() {
  const configured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  if (!configured) {
    return NextResponse.json(
      {
        error: "classroom_demo_mode",
        message: "Modo demonstração — sincronização real não ativa. Conecte a conta do Google (ver Perfil → Conectar ao Classroom) para listar as turmas reais.",
        expectedFormat: {
          courses: [{ id: "string", name: "Biologia — 2º ano B", section: "2º ano B", teacher: "string", enrollmentCode: "string" }],
        },
        scopes: ["https://www.googleapis.com/auth/classroom.courses.readonly"],
      },
      { status: 503 }
    );
  }
  return NextResponse.json({
    error: "not_implemented",
    message: "Credenciais configuradas, mas o token do aluno ainda não foi persistido. Complete o login e a sincronização (POST /api/sync).",
  }, { status: 503 });
}
