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
    const id = encodeURIComponent(courseId);
    // Paginação com nextPageToken em cada lista (sem truncar em silêncio).
    const fetchAll = async (path: string, key: string) => {
      const items: unknown[] = [];
      let pageToken: string | undefined;
      for (let page = 0; page < 20; page++) {
        const res = await classroomGet(
          `${path}?pageSize=100${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`,
          session
        );
        if (!res.ok) return { ok: false, status: res.status, items };
        items.push(...(((res.data[key] as unknown[]) || []) as unknown[]));
        const next = res.data.nextPageToken;
        if (typeof next === "string" && next) { pageToken = next; continue; }
        return { ok: true, status: 200, items, truncated: page === 19 };
      }
      return { ok: true, status: 200, items, truncated: true };
    };
    const [cw, mat, ann] = await Promise.all([
      fetchAll(`/courses/${id}/courseWork`, "courseWork"),
      fetchAll(`/courses/${id}/courseWorkMaterial`, "courseWorkMaterial"),
      fetchAll(`/courses/${id}/announcements`, "announcements"),
    ]);
    if (!cw.ok && cw.status === 403) {
      return NextResponse.json(
        {
          error: "school_blocked",
          message:
            "O Google recusou o acesso (403) — confira se a conta é a mesma do Classroom. Se continuar bloqueado, peça liberação para apps externos ou use o modo manual por upload.",
        },
        { status: 403 }
      );
    }
    // Se materiais ou avisos falharem, NÃO devolver 200 com arrays vazios:
    // sinalizar o erro para o app não fingir que a turma não tem nada.
    if (!cw.ok || !mat.ok || !ann.ok) {
      return NextResponse.json(
        {
          error: "partial_fetch_failed",
          message: "Não foi possível ler todas as listas desta turma no Classroom. Tente de novo.",
          details: {
            courseWork: cw.ok ? "ok" : `erro ${cw.status}`,
            courseWorkMaterial: mat.ok ? "ok" : `erro ${mat.status}`,
            announcements: ann.ok ? "ok" : `erro ${ann.status}`,
          },
          courseWork: cw.items,
          courseWorkMaterial: mat.items,
          announcements: ann.items,
        },
        { status: 502 }
      );
    }
    return NextResponse.json({
      courseWork: cw.items,
      courseWorkMaterial: mat.items,
      announcements: ann.items,
      truncated: Boolean(cw.truncated || mat.truncated || ann.truncated),
    });
  }
  return NextResponse.json(
    {
      error: "classroom_demo_mode",
      message:
        "Modo demonstração — sincronização real não ativa. Entre com a conta Google (botão Entrar, na tela Início) para ler as atividades reais.",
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
