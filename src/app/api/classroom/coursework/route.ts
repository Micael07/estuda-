import { NextRequest, NextResponse } from "next/server";
import { getSession, classroomGet } from "@/lib/session";

// GET /api/classroom/coursework?courseId=... — atividades e materiais de uma turma.
// Com login, devolve os dados reais do Classroom. Sem login, 503 com o
// formato esperado documentado.
export async function GET(req: NextRequest) {
  const courseId = req.nextUrl.searchParams.get("courseId");
  const session = await getSession();
  if (session) {
    if (!courseId) {
      return NextResponse.json(
        { error: "missing_courseId", message: "Informe courseId na URL." },
        { status: 400 }
      );
    }
    const [cw, mat, ann] = await Promise.all([
      classroomGet(`/courses/${courseId}/courseWork?pageSize=50`, session),
      classroomGet(
        `/courses/${courseId}/courseWorkMaterial?pageSize=50`,
        session
      ),
      classroomGet(`/courses/${courseId}/announcements?pageSize=50`, session),
    ]);
    if (!cw.ok && cw.status === 403) {
      return NextResponse.json(
        {
          error: "school_blocked",
          message:
            "A conta da escola bloqueou o acesso do Estuda+ ao Classroom (erro 403). Peça liberação à TI da escola ou use o modo manual por upload.",
        },
        { status: 403 }
      );
    }
    return NextResponse.json({
      courseWork: cw.data.courseWork || [],
      courseWorkMaterial: mat.data.courseWorkMaterial || [],
      announcements: ann.data.announcements || [],
    });
  }
  return NextResponse.json(
    {
      error: "classroom_demo_mode",
      message:
        "Modo demonstração — sincronização real não ativa. Entre com a conta Google da escola (botão Entrar, na tela Início) para ler as atividades reais.",
      expectedFormat: {
        courseWork: [
          {
            id: "string",
            courseId: courseId || "string",
            title: "Lista 4: Funções",
            description: "string",
            dueDate: { year: 2026, month: 12, day: 5 },
            maxPoints: 10,
            state: "PUBLISHED",
          },
        ],
        courseWorkMaterial: [
          {
            id: "string",
            title: "Slides da aula 12",
            materials: [{ link: { url: "string" } }],
          },
        ],
        announcements: [
          { id: "string", text: "Prova remarcada para terça, 15/12." },
        ],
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
