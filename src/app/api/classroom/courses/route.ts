import { NextResponse } from "next/server";
import { getSession, classroomGet } from "@/lib/session";

// GET /api/classroom/courses — lista as turmas do Classroom (somente leitura).
// Com login, devolve as turmas reais. Sem login, 503 com o formato esperado.
export async function GET() {
  const session = await getSession();
  if (session) {
    // Paginação com nextPageToken (sem truncar em 100 turmas em silêncio).
    const all: unknown[] = [];
    let pageToken: string | undefined;
    let truncated = false;
    let res = await classroomGet("/courses?pageSize=100&courseStates=ACTIVE", session);
    for (let page = 0; page < 20 && res.ok; page++) {
      all.push(...(((res.data.courses as unknown[]) || []) as unknown[]));
      const next = res.data.nextPageToken;
      if (typeof next !== "string" || !next) break;
      if (page === 19) { truncated = true; break; }
      pageToken = next;
      res = await classroomGet(
        `/courses?pageSize=100&courseStates=ACTIVE&pageToken=${encodeURIComponent(pageToken)}`,
        session
      );
    }
    if (res.ok) {
      return NextResponse.json({
        truncated,
        courses: (all as unknown[]).map((c) => {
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
            "O Google recusou o acesso (403) — confira se a conta é a mesma do Classroom. Se continuar bloqueado, peça liberação para apps externos ou use o modo manual por upload.",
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
        "Modo demonstração — sincronização real não ativa. Entre com a conta Google (botão Entrar, na tela Início) para listar as turmas reais.",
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
