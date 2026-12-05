import { NextRequest, NextResponse } from "next/server";

// GET /api/classroom/coursework?courseId=... — atividades e materiais de uma turma.
// Em modo demonstração retorna 503 com o formato esperado documentado.
export async function GET(req: NextRequest) {
  const courseId = req.nextUrl.searchParams.get("courseId");
  const configured = Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET);
  if (!configured) {
    return NextResponse.json(
      {
        error: "classroom_demo_mode",
        message: "Modo demonstração — sincronização real não ativa. Conecte a conta do Google (ver Perfil → Conectar ao Classroom) para ler as atividades reais.",
        expectedFormat: {
          courseWork: [{ id: "string", courseId: courseId || "string", title: "Lista 4: Funções", description: "string", dueDate: { year: 2026, month: 12, day: 5 }, maxPoints: 10, state: "PUBLISHED" }],
          courseWorkMaterial: [{ id: "string", title: "Slides da aula 12", materials: [{ link: { url: "string" } }] }],
          announcements: [{ id: "string", text: "Prova remarcada para terça, 15/12." }],
        },
        scopes: [
          "https://www.googleapis.com/auth/classroom.coursework.me.readonly",
          "https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly",
          "https://www.googleapis.com/auth/classroom.announcements.readonly",
        ],
      },
      { status: 503 }
    );
  }
  return NextResponse.json({
    error: "not_implemented",
    message: "Credenciais configuradas, mas o token do aluno ainda não foi persistido. Complete o login e a sincronização (POST /api/sync).",
  }, { status: 503 });
}
