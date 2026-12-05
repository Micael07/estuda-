import { NextResponse } from "next/server";
import {
  getSession,
  getValidAccessToken,
  setSessionCookie,
  classroomGet,
  googleConfigured,
} from "@/lib/session";

// GET /api/sync — status da sincronização.
export async function GET() {
  const session = await getSession();
  if (session) {
    return NextResponse.json({
      mode: "connected",
      connected: true,
      email: session.email,
      lastSync: session.lastSync,
      syncSummary: session.syncSummary,
      intervalMinutes: Number(process.env.SYNC_INTERVAL_MINUTES || 15),
      message: `Conectado como ${session.email}. Última sincronização: ${session.lastSync || "ainda não sincronizado"}.`,
    });
  }
  return NextResponse.json({
    mode: googleConfigured() ? "configured" : "demo",
    connected: false,
    email: null,
    lastSync: null,
    intervalMinutes: Number(process.env.SYNC_INTERVAL_MINUTES || 15),
    message: googleConfigured()
      ? "Credenciais do Google configuradas, mas nenhum login foi feito ainda. Entre com a conta da escola (botão Entrar, na tela Início)."
      : "Modo demonstração — sincronização real não ativa. Nenhuma credencial do Google foi configurada.",
  });
}

interface SyncActivity {
  id: string;
  courseId: string;
  courseName: string;
  title: string;
  dueDate: { year: number; month: number; day: number } | null;
  maxPoints: number | null;
}

// POST /api/sync — executa a sincronização REAL com o Classroom.
// Exige login (sessão com tokens). Lê turmas ativas e, em cada uma,
// atividades, materiais e avisos — somente leitura. Sem sessão ou sem
// credenciais, responde 503/401 com a instrução em pt-BR.
export async function POST() {
  const session = await getSession();
  if (!session) {
    return NextResponse.json(
      {
        error: "not_logged_in",
        message:
          "Faça login primeiro: toque em “Entrar com a conta Google (escola)” na tela Início e escolha a conta da escola.",
      },
      { status: 401 }
    );
  }

  let working = session;
  try {
    const refreshed = await getValidAccessToken(session);
    working = refreshed.session;
  } catch (e) {
    const msg = String(e);
    if (msg.includes("no_refresh_token")) {
      return NextResponse.json(
        {
          error: "no_refresh_token",
          message:
            "A sessão expirou e não há refresh token salvo. Entre de novo com a conta Google da escola.",
        },
        { status: 401 }
      );
    }
    return NextResponse.json(
      {
        error: "token_refresh_failed",
        message:
          "Não foi possível renovar o acesso ao Google (o token pode ter sido revogado). Entre de novo com a conta Google da escola.",
      },
      { status: 401 }
    );
  }

  const coursesRes = await classroomGet(
    "/courses?pageSize=100&courseStates=ACTIVE",
    working
  );
  if (!coursesRes.ok) {
    if (coursesRes.status === 403) {
      return NextResponse.json(
        {
          error: "school_blocked",
          message:
            "A conta da escola bloqueou o acesso do Estuda+ ao Classroom (erro 403 do Google). Peça à TI da escola para liberar apps externos / o acesso à Classroom API para a sua conta, ou continue no modo manual por upload de arquivos.",
        },
        { status: 403 }
      );
    }
    if (coursesRes.status === 401) {
      return NextResponse.json(
        {
          error: "unauthorized",
          message: "O Google recusou o token. Entre de novo com a conta Google da escola.",
        },
        { status: 401 }
      );
    }
    return NextResponse.json(
      {
        error: "classroom_fetch_failed",
        message: `O Google Classroom devolveu erro ${coursesRes.status}. Tente sincronizar de novo em alguns minutos.`,
      },
      { status: 502 }
    );
  }

  const courses = ((coursesRes.data.courses as unknown[]) || []) as Array<{
    id: string;
    name: string;
    section?: string;
  }>;
  const activities: SyncActivity[] = [];
  let totalMaterials = 0;
  let totalAnnouncements = 0;

  await Promise.all(
    courses.map(async (course) => {
      try {
        const [cw, mat, ann] = await Promise.all([
          classroomGet(
            `/courses/${course.id}/courseWork?pageSize=50`,
            working
          ),
          classroomGet(
            `/courses/${course.id}/courseWorkMaterial?pageSize=50`,
            working
          ),
          classroomGet(
            `/courses/${course.id}/announcements?pageSize=50`,
            working
          ),
        ]);
        const work = ((cw.data.courseWork as unknown[]) || []) as Array<{
          id: string;
          title: string;
          dueDate?: { year: number; month: number; day: number };
          maxPoints?: number;
        }>;
        work.forEach((w) =>
          activities.push({
            id: String(w.id),
            courseId: String(course.id),
            courseName: String(course.name),
            title: String(w.title || "Atividade sem título"),
            dueDate: w.dueDate
              ? {
                  year: Number(w.dueDate.year),
                  month: Number(w.dueDate.month),
                  day: Number(w.dueDate.day),
                }
              : null,
            maxPoints:
              w.maxPoints === undefined ? null : Number(w.maxPoints),
          })
        );
        totalMaterials += (
          (mat.data.courseWorkMaterial as unknown[]) || []
        ).length;
        totalAnnouncements += (
          (ann.data.announcements as unknown[]) || []
        ).length;
      } catch {
        // Uma turma com erro não cancela a sincronização das outras.
      }
    })
  );

  const lastSync = new Date().toISOString();
  const syncSummary = {
    courses: courses.length,
    activities: activities.length,
    materials: totalMaterials,
    announcements: totalAnnouncements,
  };
  await setSessionCookie({ ...working, lastSync, syncSummary });

  return NextResponse.json({
    ok: true,
    message: `Sincronizado: ${courses.length} turma(s), ${activities.length} atividade(s), ${totalMaterials} material(is) e ${totalAnnouncements} aviso(s).`,
    courses: courses.map((c) => ({
      id: String(c.id),
      name: String(c.name),
      section: c.section ? String(c.section) : undefined,
    })),
    totalCourses: courses.length,
    totalActivities: activities.length,
    totalMaterials,
    totalAnnouncements,
    activities,
    lastSync,
  });
}
