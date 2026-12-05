import { NextResponse } from "next/server";
import { getSession, classroomGet } from "@/lib/session";

// GET /api/classroom/courses — lista as turmas do Classroom (somente leitura).
// Com login, devolve as turmas reais. Sem login, 503 com o formato esperado.
export async function GET() {
  const session = await getSession();
  if (session) {
    const res = await classroomGet(
      "/courses?pageSize=100&courseStates=ACTIVE",
      session
    );
    if (res.ok) {
      return NextResponse.json({
        courses: ((res.data.courses as unknown[]) || []).map((c) => {
          const course = c as Record<string, unknown>;
          return {
            id: String(course.id),
            name: String(course.name),
            section: course.section ? String(course.section) : undefined,
            teacher: undefined,
            enrollmentCode: course.enrollmentCode
              ? String(course.enrollmentCode)
              : undefined,
          };
        }),
      });
    }
    if (res.status === 403) {
      return NextResponse.json(
        {
          error: "school_blocked",
          message:
            "A conta da escola bloqueou o acesso do Estuda+ ao Classroom (erro 403). Peça liberação à TI da escola ou use o modo manual por upload.",
        },
        { status: 403 }
      );
    }
    return NextResponse.json(
      {
        error: "classroom_fetch_failed",
        message: `O Classroom devolveu erro ${res.status}. Entre de novo ou tente mais tarde.`,
      },
      { status: 502 }
    );
  }
  return NextResponse.json(
    {
      error: "classroom_demo_mode",
      message:
        "Modo demonstração — sincronização real não ativa. Entre com a conta Google da escola (botão Entrar, na tela Início) para listar as turmas reais.",
      expectedFormat: {
        courses: [
          {
            id: "string",
            name: "Biologia — 2º ano B",
            section: "2º ano B",
            teacher: "string",
            enrollmentCode: "string",
          },
        ],
      },
      scopes: ["https://www.googleapis.com/auth/classroom.courses.readonly"],
    },
    { status: 503 }
  );
}
