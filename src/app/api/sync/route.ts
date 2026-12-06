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
      message: `Conectado como ${session.email}. Última sincronização: ${session.lastSync || "ainda não sincronizado"}.`,
    });
  }
  return NextResponse.json({
    mode: googleConfigured() ? "configured" : "demo",
    connected: false,
    email: null,
    lastSync: null,
    message: googleConfigured()
      ? "Credenciais do Google configuradas, mas nenhum login foi feito ainda. Entre com a conta Google (botão Entrar, na tela Início)."
      : "Modo demonstração — sincronização real não ativa. Nenhuma credencial do Google foi configurada.",
  });
}

interface SyncActivity {
  id: string;
  courseId: string;
  courseName: string;
  title: string;
  description: string;
  dueDate: { year: number; month: number; day: number } | null;
  maxPoints: number | null;
  // v1.4.0 — status real da entrega (studentSubmissions?userId=me).
  submissionState: string | null; // NEW | CREATED | TURNED_IN | RETURNED | RECLAIMED_BY_STUDENT | null
  late: boolean;
  assignedGrade: number | null;
  draftGrade: number | null;
  updateTime: string | null;
  alternateLink: string | null;
}

interface SyncItem {
  id: string;
  courseId: string;
  courseName: string;
  title: string;
  text: string;
  updateTime: string | null;
  alternateLink: string | null;
}

const PAGE_SIZE = 100;
const MAX_PAGES = 20; // teto de segurança contra loops infinitos

/** Busca todas as páginas de um endpoint do Classroom (nextPageToken).
 * Devolve os itens da chave indicada e se o teto de páginas foi atingido
 * (nesse caso o resumo avisa que pode haver mais itens). */
async function classroomGetAll(
  basePath: string,
  key: string,
  session: Parameters<typeof classroomGet>[1]
): Promise<{ items: Record<string, unknown>[]; truncated: boolean }> {
  const items: Record<string, unknown>[] = [];
  let pageToken: string | undefined;
  for (let page = 0; page < MAX_PAGES; page++) {
    const sep = basePath.includes("?") ? "&" : "?";
    const path = `${basePath}${sep}pageSize=${PAGE_SIZE}${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ""}`;
    const res = await classroomGet(path, session);
    if (!res.ok) throw new Error(`classroom_${res.status}`);
    const list = ((res.data[key] as unknown[]) || []) as Record<string, unknown>[];
    items.push(...list);
    const next = res.data.nextPageToken;
    if (typeof next === "string" && next) { pageToken = next; continue; }
    return { items, truncated: false };
  }
  return { items, truncated: true };
}

function textOf(item: Record<string, unknown>): string {
  const t = item.text ?? item.description ?? "";
  return typeof t === "string" ? t : "";
}

function firstLink(item: Record<string, unknown>): string | null {
  const mats = item.materials;
  if (Array.isArray(mats)) {
    for (const m of mats) {
      const mat = m as Record<string, unknown>;
      const link = mat.link as Record<string, unknown> | undefined;
      if (link && typeof link.url === "string") return link.url;
      const drive = mat.driveFile as Record<string, unknown> | undefined;
      const alt = drive?.driveFile as Record<string, unknown> | undefined;
      if (alt && typeof alt.alternateLink === "string") return alt.alternateLink;
    }
  }
  return null;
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
          "Faça login primeiro: toque em “Entrar com a conta Google” na tela Início e escolha a conta do Classroom.",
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
            "A sessão expirou e não há refresh token salvo. Entre de novo com a conta Google.",
        },
        { status: 401 }
      );
    }
    return NextResponse.json(
      {
        error: "token_refresh_failed",
        message:
          "Não foi possível renovar o acesso ao Google (o token pode ter sido revogado). Entre de novo com a conta Google.",
      },
      { status: 401 }
    );
  }

  let coursesPage: { items: Record<string, unknown>[]; truncated: boolean };
  try {
    coursesPage = await classroomGetAll("/courses?courseStates=ACTIVE", "courses", working);
  } catch (e) {
    const status = Number(String(e).match(/classroom_(\d+)/)?.[1] || 502);
    if (status === 403) {
      return NextResponse.json(
        {
          error: "school_blocked",
          message:
            "O Google recusou o acesso (403) — confira se a conta é a mesma do Classroom. Se o acesso continuar bloqueado, peça liberação para apps externos ou continue no modo manual por upload de arquivos.",
        },
        { status: 403 }
      );
    }
    if (status === 401) {
      return NextResponse.json(
        {
          error: "unauthorized",
          message: "O Google recusou o token. Entre de novo com a conta Google.",
        },
        { status: 401 }
      );
    }
    return NextResponse.json(
      {
        error: "classroom_fetch_failed",
        message: `O Google Classroom devolveu erro ${status}. Tente sincronizar de novo em alguns minutos.`,
      },
      { status: 502 }
    );
  }

  const courses = coursesPage.items as unknown as Array<{
    id: string;
    name: string;
    section?: string;
  }>;
  const activities: SyncActivity[] = [];
  const materials: SyncItem[] = [];
  const announcements: SyncItem[] = [];
  let truncated = coursesPage.truncated;
  const failedCourses: string[] = [];
  let submissionFailures = 0;

  await Promise.all(
    courses.map(async (course) => {
      try {
        const [cw, mat, ann] = await Promise.all([
          classroomGetAll(`/courses/${encodeURIComponent(course.id)}/courseWork`, "courseWork", working),
          classroomGetAll(`/courses/${encodeURIComponent(course.id)}/courseWorkMaterial`, "courseWorkMaterial", working),
          classroomGetAll(`/courses/${encodeURIComponent(course.id)}/announcements`, "announcements", working),
        ]);
        if (cw.truncated || mat.truncated || ann.truncated) truncated = true;
        // v1.4.0 — para cada atividade, buscar a entrega do aluno
        // (studentSubmissions?userId=me, escopo só-leitura
        // classroom.student-submissions.me.readonly, já pedido no login).
        // Falha aqui NÃO cancela a atividade nem a turma: a atividade
        // entra sem status de entrega e o resumo avisa quantas falharam.
        const submissions = await Promise.all(
          cw.items.map(async (w) => {
            const work = w as unknown as { id: string };
            try {
              const page = await classroomGetAll(
                `/courses/${encodeURIComponent(course.id)}/courseWork/${encodeURIComponent(String(work.id))}/studentSubmissions?userId=me`,
                "studentSubmissions",
                working
              );
              return page.items[0] as Record<string, unknown> | undefined;
            } catch {
              submissionFailures++;
              return undefined;
            }
          })
        );
        cw.items.forEach((w, idx) => {
          const work = w as unknown as {
            id: string;
            title: string;
            description?: string;
            dueDate?: { year: number; month: number; day: number };
            dueTime?: { hours?: number; minutes?: number };
            maxPoints?: number;
            updateTime?: string;
            alternateLink?: string;
          };
          const sub = submissions[idx];
          const num = (v: unknown): number | null =>
            typeof v === "number" ? v : null;
          activities.push({
            id: String(work.id),
            courseId: String(course.id),
            courseName: String(course.name),
            title: String(work.title || "Atividade sem título"),
            description: typeof work.description === "string" ? work.description : "",
            dueDate: work.dueDate
              ? {
                  year: Number(work.dueDate.year),
                  month: Number(work.dueDate.month),
                  day: Number(work.dueDate.day),
                }
              : null,
            maxPoints:
              work.maxPoints === undefined ? null : Number(work.maxPoints),
            submissionState:
              sub && typeof sub.state === "string" ? String(sub.state) : null,
            late: sub ? sub.late === true : false,
            assignedGrade: sub ? num(sub.assignedGrade) : null,
            draftGrade: sub ? num(sub.draftGrade) : null,
            updateTime:
              typeof work.updateTime === "string" ? work.updateTime : null,
            alternateLink:
              typeof work.alternateLink === "string" ? work.alternateLink : null,
          });
        });
        mat.items.forEach((m) => {
          const item = m as Record<string, unknown>;
          materials.push({
            id: String(item.id),
            courseId: String(course.id),
            courseName: String(course.name),
            title: String(item.title || "Material sem título"),
            text: textOf(item),
            updateTime: typeof item.updateTime === "string" ? item.updateTime : null,
            alternateLink:
              typeof item.alternateLink === "string" ? item.alternateLink : firstLink(item),
          });
        });
        ann.items.forEach((a) => {
          const item = a as Record<string, unknown>;
          announcements.push({
            id: String(item.id),
            courseId: String(course.id),
            courseName: String(course.name),
            title: String(item.text ? String(item.text).split("\n")[0].slice(0, 80) : "Aviso sem título"),
            text: textOf(item),
            updateTime: typeof item.updateTime === "string" ? item.updateTime : null,
            alternateLink:
              typeof item.alternateLink === "string" ? item.alternateLink : null,
          });
        });
      } catch {
        // Uma turma com erro não cancela a sincronização das outras,
        // mas o resumo sinaliza quais turmas falharam.
        failedCourses.push(String(course.name));
      }
    })
  );

  const lastSync = new Date().toISOString();
  const syncSummary = {
    courses: courses.length,
    activities: activities.length,
    materials: materials.length,
    announcements: announcements.length,
  };
  await setSessionCookie({ ...working, lastSync, syncSummary });

  const parts = [
    `${courses.length} turma(s)`,
    `${activities.length} atividade(s)`,
    `${materials.length} material(is)`,
    `${announcements.length} aviso(s)`,
  ];
  let message = `Sincronizado: ${parts.join(", ")} importados do Google Classroom.`;
  if (truncated) {
    message += " Atenção: o limite de páginas foi atingido — pode haver mais itens no Classroom que não foram importados.";
  }
  if (failedCourses.length > 0) {
    message += ` Não foi possível ler: ${failedCourses.join(", ")}.`;
  }
  if (submissionFailures > 0) {
    message += ` ${submissionFailures} entrega(s) ficaram sem status (não foi possível ler o status de entrega) — a atividade continua na lista como "Sem entrega".`;
  }

  return NextResponse.json({
    ok: true,
    message,
    courses: courses.map((c) => ({
      id: String(c.id),
      name: String(c.name),
      section: c.section ? String(c.section) : undefined,
    })),
    totalCourses: courses.length,
    totalActivities: activities.length,
    totalMaterials: materials.length,
    totalAnnouncements: announcements.length,
    activities,
    materials,
    announcements,
    truncated,
    failedCourses,
    submissionFailures,
    lastSync,
  });
}
