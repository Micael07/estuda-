"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppState, Assignment, CalEvent, COLOR_OPTIONS, DISCURSIVA_DIVISAO, EXPLIQUE_SIMPLES,
  FLASH_DIVISAO, FLASH_FUNCOES, FLASH_GENETICA, Flashcard, MINDMAP_DIVISAO,
  MindNode, QUIZ_DIVISAO, QUIZ_FUNCOES, QUIZ_GENETICA, QuizQ, SIMULADO,
  STORAGE_KEY, MAX_UPLOAD_BYTES, TUTOR_DIVISAO, buildSeed, dayISO, addDays,
  fmtDateBR, fmtDayMonth, assignmentStatus, STATUS_META, subjectProgress,
  buildActivityStudy,
} from "@/lib/data";

type Tab = "inicio" | "materias" | "agenda" | "estudar" | "perfil";

function subjectColor(s: AppState, id: string) {
  return s.subjects.find((x) => x.id === id)?.color || "#1D6FF2";
}
function subjectName(s: AppState, id: string) {
  return s.subjects.find((x) => x.id === id)?.name || id;
}
function relTime(iso: string): string {
  const diff = Date.now() - new Date(iso).getTime();
  const h = Math.floor(diff / 3600000);
  if (h < 1) return "agora mesmo";
  if (h < 24) return `há ${h}h`;
  const d = Math.floor(h / 24);
  return d === 1 ? "ontem" : `há ${d} dias`;
}
function todayGreeting(): string {
  const h = new Date().getHours();
  if (h < 12) return "Bom dia!";
  if (h < 18) return "Boa tarde!";
  return "Boa noite!";
}
function todayLong(): string {
  return new Date().toLocaleDateString("pt-BR", { weekday: "long", day: "numeric", month: "long" });
}

/* ---------------- Login / sessão ---------------- */
interface AuthStatus {
  connected: boolean;
  email: string | null;
  lastSync: string | null;
  googleConfigured: boolean;
  mode: string;
  syncSummary: { courses: number; activities: number; materials: number; announcements: number } | null;
}
interface SyncActivity {
  id: string;
  courseId: string;
  courseName: string;
  title: string;
  description: string;
  dueDate: { year: number; month: number; day: number } | null;
  maxPoints: number | null;
  submissionState: string | null;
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
interface SyncResult {
  ok: boolean;
  courses: { id: string; name: string; section?: string }[];
  totalCourses: number;
  totalActivities: number;
  totalMaterials: number;
  totalAnnouncements: number;
  activities: SyncActivity[];
  materials: SyncItem[];
  announcements: SyncItem[];
  truncated?: boolean;
  failedCourses?: string[];
  submissionFailures?: number;
  lastSync: string;
}
const SYNC_KEY = "estuda-sync-v1";
const AUTH_ERRORS: Record<string, string> = {
  denied: "Você negou o acesso no Google. Toque em Entrar de novo e aceite os escopos de leitura.",
  exchange: "O Google recusou a troca do código por tokens. Toque em Entrar de novo.",
  encryption: "Falta configurar a ENCRYPTION_KEY no Vercel — veja o passo a passo em Perfil → Conectar ao Classroom.",
  userinfo: "Não foi possível ler o e-mail da conta Google. Confira se os escopos openid, email e profile estão em Acesso a dados no Google Cloud e toque em Entrar de novo.",
  state: "A verificação de segurança do login falhou. Toque em Entrar de novo.",
  missing_code: "O Google não devolveu o código de login. Toque em Entrar de novo.",
  not_configured: "As credenciais do Google ainda não foram configuradas — veja o passo a passo em Perfil → Conectar ao Classroom.",
};

// IDs dos dados de demonstração (seed em src/lib/data.ts buildSeed).
// Matérias de exemplo: bio, mat, por, his. Tudo que o app cria a partir do
// Classroom usa os prefixos cls- (matérias), sync- (atividades) e ev-sync-
// (eventos); o que o usuário cria manualmente nunca usa esses ids.
const DEMO_SUBJECT_IDS = ["bio", "mat", "por", "his"];
const DEMO_TOPIC_IDS = ["divisao", "genetica", "funcoes"];
const DEMO_ASSIGNMENT_IDS = ["a1", "a2"];
const DEMO_EVENT_IDS = ["e1", "e2", "e3"];
const DEMO_INBOX_IDS = ["i1", "i2"];
const DEMO_PLAN_IDS = ["p1", "p2", "p3", "p4", "p5", "p6"];
const hasDemoData = (s: AppState) => s.subjects.some((x) => DEMO_SUBJECT_IDS.includes(x.id));

/** Remove as 4 matérias de exemplo e os itens de exemplo ligados a elas
 * (assuntos, atividades, eventos, avisos e plano semanal). Preserva tudo o
 * que for real (cls-/sync-/ev-sync-/i-sync-) e qualquer matéria/atividade
 * criada manualmente pelo usuário. ARQUIVOS DO USUÁRIO NUNCA SÃO APAGADOS:
 * os que estavam em matérias de exemplo passam para a primeira matéria
 * restante (ou para uma matéria "Meus arquivos", se não houver nenhuma).
 * O evento da sugestão de História (e-hist) sai junto e o status da
 * sugestão volta para "pending", para não ficar "confirmada" órfã. */
function removeDemoData(s: AppState): AppState {
  const demo = new Set(DEMO_SUBJECT_IDS);
  const remaining = s.subjects.filter((x) => !demo.has(x.id));
  const demoFiles = s.files.filter((f) => demo.has(f.subjectId));
  let subjects = remaining;
  let fallbackSubject = remaining[0]?.id;
  if (demoFiles.length > 0 && !fallbackSubject) {
    subjects = [
      ...remaining,
      { id: "meus-arquivos", name: "Meus arquivos", color: "#1D6FF2", grade: null, turma: "Arquivos enviados por você", aulas: "—" },
    ];
    fallbackSubject = "meus-arquivos";
  }
  const reassign = (subjectId: string) =>
    demo.has(subjectId) && fallbackSubject ? fallbackSubject : subjectId;
  return {
    ...s,
    subjects,
    suggestionStatus: "pending",
    topics: s.topics.filter((t) => !DEMO_TOPIC_IDS.includes(t.id) && !demo.has(t.subjectId)),
    assignments: s.assignments
      .filter((a) => !DEMO_ASSIGNMENT_IDS.includes(a.id) && !(demo.has(a.subjectId) && !a.id.startsWith("sync-")))
      .map((a) => (demo.has(a.subjectId) ? { ...a, subjectId: reassign(a.subjectId) } : a)),
    events: s.events.filter((e) => !DEMO_EVENT_IDS.includes(e.id) && e.id !== "e-hist"),
    inbox: s.inbox
      .filter((i) => !DEMO_INBOX_IDS.includes(i.id) && !(demo.has(i.subjectId) && !i.id.startsWith("i-sync-")))
      .map((i) => (demo.has(i.subjectId) ? { ...i, subjectId: reassign(i.subjectId) } : i)),
    files: s.files.map((f) => (demo.has(f.subjectId) ? { ...f, subjectId: reassign(f.subjectId) } : f)),
    plan: s.plan.filter((p) => !DEMO_PLAN_IDS.includes(p.id)),
  };
}

/** Sequência real de uso: dias consecutivos até hoje em que houve atividade
 * registrada (plano concluído ou quiz finalizado). Nada de contador fixo. */
function computeStreak(s: AppState): number {
  const active = new Set<string>([...(s.activityDays || [])]);
  s.plan.forEach((p) => { if (p.done) active.add(p.dateISO); });
  let n = 0;
  const d = new Date();
  // Se hoje ainda não tem atividade, a sequência conta até ontem.
  if (!active.has(dayISO(d))) d.setDate(d.getDate() - 1);
  while (active.has(dayISO(d))) { n++; d.setDate(d.getDate() - 1); }
  return n;
}

/** Remove do estado tudo que veio do Classroom (turmas cls-, atividades
 * sync-, eventos ev-sync-, avisos i-sync-). Usado no logout, para o app
 * não continuar exibindo turmas reais após sair nem fundi-las com a
 * próxima conta. */
function stripRealData(s: AppState): AppState {
  return {
    ...s,
    subjects: s.subjects.filter((x) => !x.id.startsWith("cls-")),
    assignments: s.assignments.filter((a) => !a.id.startsWith("sync-")),
    events: s.events.filter((e) => !e.id.startsWith("ev-sync-")),
    inbox: s.inbox.filter((i) => !i.id.startsWith("i-sync-")),
  };
}
const hasRealSubjects = (s: AppState) => s.subjects.some((x) => x.id.startsWith("cls-"));

/** Validação defensiva do estado carregado do localStorage: se qualquer
 * coleção não for um array (dado corrompido ou de formato antigo), volta
 * ao seed de demonstração em vez de tela branca. */
function isValidState(x: unknown): x is AppState {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return ["subjects", "topics", "assignments", "events", "inbox", "files", "plan"].every((k) => Array.isArray(o[k]))
    && Array.isArray(o.streak)
    && (!o.activityDays || Array.isArray(o.activityDays))
    && typeof o.reminders === "object" && o.reminders !== null
    && typeof o.quizBest === "object" && o.quizBest !== null
    && ["pending", "confirmed", "ignored"].includes(String(o.suggestionStatus));
}
function isValidSync(x: unknown): x is SyncResult {
  if (!x || typeof x !== "object") return false;
  const o = x as Record<string, unknown>;
  return Array.isArray(o.courses) && Array.isArray(o.activities)
    && typeof o.totalCourses === "number" && typeof o.lastSync === "string";
}

/** Funde as turmas/atividades reais do Classroom no estado local. Turmas
 * reais SEMPRE ganham uma matéria nova `cls-<courseId>` — nunca reutilizam
 * as matérias de exemplo por nome. Quem já sincronizou antes desta
 * correção (turma real "História" caída na matéria de exemplo "his", por
 * exemplo) tem os itens sincronizados migrados para a matéria `cls-`
 * correspondente. Após uma sincronização com pelo menos 1 turma real, os
 * dados de exemplo são removidos automaticamente; com 0 turmas, os
 * exemplos ficam, para o app não ficar vazio. */
function mergeSync(s: AppState, r: SyncResult): AppState {
  const colors = ["#1FA36B", "#1D6FF2", "#7C4DCE", "#E97A1E", "#D6336C", "#E5484D"];
  const subjects = [...s.subjects];
  const courseToSubject = new Map<string, string>();
  // Migração (demoId -> clsId): turma real que antes caía numa matéria de
  // exemplo de mesmo nome — os itens sync-/i-sync- dela passam para a cls-.
  const migratedFrom = new Map<string, string>();
  r.courses.forEach((c) => {
    const clsId = `cls-${c.id}`;
    const existingCls = subjects.find((x) => x.id === clsId);
    if (existingCls) { courseToSubject.set(c.id, existingCls.id); return; }
    const demoSameName = subjects.find(
      (x) => DEMO_SUBJECT_IDS.includes(x.id) && x.name.toLowerCase() === c.name.toLowerCase()
    );
    subjects.push({ id: clsId, name: c.name, color: colors[subjects.length % colors.length], grade: null, turma: c.section || "Google Classroom", aulas: "a definir" });
    courseToSubject.set(c.id, clsId);
    if (demoSameName) migratedFrom.set(demoSameName.id, clsId);
  });
  const assignments = s.assignments.map((a) =>
    a.id.startsWith("sync-") && migratedFrom.has(a.subjectId) ? { ...a, subjectId: migratedFrom.get(a.subjectId)! } : a
  );
  const events = [...s.events];
  const inboxBase = s.inbox.map((i) =>
    i.id.startsWith("i-sync-") && migratedFrom.has(i.subjectId) ? { ...i, subjectId: migratedFrom.get(i.subjectId)! } : i
  );
  r.activities.forEach((a) => {
    // Dedup por (courseId + id da atividade) — duas turmas podem ter o
    // mesmo título. O id legado `sync-<id>` também conta, para não duplicar
    // o que já foi sincronizado antes desta correção.
    const newId = `sync-${a.courseId}-${a.id}`;
    const subjectId = courseToSubject.get(a.courseId) || subjects[0]?.id || "bio";
    // Sem prazo no Classroom = sem prazo no app (nunca inventar +7 dias).
    const dueISO = a.dueDate
      ? `${a.dueDate.year}-${String(a.dueDate.month).padStart(2, "0")}-${String(a.dueDate.day).padStart(2, "0")}`
      : null;
    const dueLabel = !dueISO
      ? "sem prazo definido"
      : dueISO === dayISO(new Date()) ? "hoje, 23:59" : `até ${fmtDateBR(dueISO)}`;
    // v1.4.0 — campos de status real vindos do sync. No re-sync, a
    // atividade JÁ EXISTENTE é ATUALIZADA (status, nota, atraso, link,
    // descrição, prazo) em vez de duplicada; o estado local do aluno
    // (feita, anotação, checklist) é preservado.
    const syncedFields = {
      subjectId,
      title: a.title,
      dueISO: dueISO ? `${dueISO}T23:59` : null,
      dueLabel,
      syncState: a.submissionState ?? null,
      assignedGrade: a.assignedGrade ?? null,
      draftGrade: a.draftGrade ?? null,
      maxPoints: a.maxPoints ?? null,
      late: !!a.late,
      alternateLink: a.alternateLink ?? null,
      description: a.description || "",
    };
    const existingIdx = assignments.findIndex((x) => x.id === newId || x.id === `sync-${a.id}`);
    if (existingIdx >= 0) {
      const ex = assignments[existingIdx];
      assignments[existingIdx] = {
        ...ex,
        ...syncedFields,
        // Se o Classroom diz que foi entregue, o "feita" local deixa de
        // ser necessário — o status real passa a valer.
        doneLocal: a.submissionState === "TURNED_IN" || a.submissionState === "RETURNED" ? false : ex.doneLocal,
      };
      // Evento na agenda só quando há prazo real.
      if (dueISO && !events.some((e) => e.id === `ev-sync-${a.courseId}-${a.id}` || e.id === `ev-sync-${a.id}`)) {
        events.push({ id: `ev-sync-${a.courseId}-${a.id}`, title: a.title, dateISO: dueISO, time: "23:59", type: "entrega", origin: "classroom" });
      }
      return;
    }
    assignments.push({ id: newId, ...syncedFields });
    // Evento na agenda só quando há prazo real.
    if (dueISO && !events.some((e) => e.id === `ev-sync-${a.courseId}-${a.id}` || e.id === `ev-sync-${a.id}`)) {
      events.push({ id: `ev-sync-${a.courseId}-${a.id}`, title: a.title, dateISO: dueISO, time: "23:59", type: "entrega", origin: "classroom" });
    }
  });
  // Materiais e avisos reais entram como itens de inbox da turma
  // (com título, turma e link quando houver), com dedup por id.
  const inbox = [...inboxBase];
  const pushInbox = (id: string, subjectId: string, kind: "material" | "aviso", title: string, text: string, timeISO: string, link?: string | null) => {
    if (inbox.some((i) => i.id === id)) return;
    inbox.push({ id, subjectId, kind, title, text: text || title, timeISO, read: false, ...(link ? { link } : {}) });
  };
  (r.materials || []).forEach((m) => {
    const subjectId = courseToSubject.get(m.courseId) || subjects[0]?.id || "bio";
    pushInbox(`i-sync-mat-${m.courseId}-${m.id}`, subjectId, "material", m.title, m.text || `Material de ${m.courseName}.`, m.updateTime || new Date().toISOString(), m.alternateLink);
  });
  (r.announcements || []).forEach((a) => {
    const subjectId = courseToSubject.get(a.courseId) || subjects[0]?.id || "bio";
    pushInbox(`i-sync-ann-${a.courseId}-${a.id}`, subjectId, "aviso", a.title, a.text || `Aviso de ${a.courseName}.`, a.updateTime || new Date().toISOString(), a.alternateLink);
  });
  // UM único item de status de sync, atualizado a cada sincronização
  // (antes cada sync empilhava um item novo sem limite).
  const firstSubject = courseToSubject.values().next().value || subjects[0]?.id || "bio";
  const statusText = `${r.totalCourses} turma(s), ${r.totalActivities} atividade(s), ${(r.materials || []).length} material(is) e ${(r.announcements || []).length} aviso(s) importados do Google Classroom.${r.truncated ? " Atenção: o limite de páginas foi atingido — pode haver mais itens no Classroom." : ""}${(r.failedCourses || []).length > 0 ? ` Não foi possível ler: ${(r.failedCourses || []).join(", ")}.` : ""}${(r.submissionFailures || 0) > 0 ? ` ${r.submissionFailures} entrega(s) ficaram sem status.` : ""}`;
  const statusIdx = inbox.findIndex((i) => i.id === "i-sync-status");
  const statusItem = { id: "i-sync-status", subjectId: firstSubject, kind: "aviso" as const, title: "Classroom sincronizado", text: statusText, timeISO: new Date().toISOString(), read: false };
  if (statusIdx >= 0) inbox[statusIdx] = statusItem; else inbox.unshift(statusItem);
  const merged: AppState = { ...s, subjects, assignments, events, inbox };
  // Só remove os exemplos quando há turmas reais — com 0 turmas o app
  // ficaria vazio e a demonstração continua sendo útil.
  return r.totalCourses > 0 ? removeDemoData(merged) : merged;
}

export default function Home() {
  const [state, setState] = useState<AppState>(() => buildSeed(new Date()));
  const [loaded, setLoaded] = useState(false);
  const [tab, setTab] = useState<Tab>("inicio");
  const [selectedSubject, setSelectedSubject] = useState<string | null>(null);
  const [subTab, setSubTab] = useState<"atividades" | "materiais" | "avisos" | "assuntos">("atividades");
  const [studyTopic, setStudyTopic] = useState("divisao");
  const [studyMode, setStudyMode] = useState<"quiz" | "flash" | "discursiva" | "simulado" | "mapa" | "tutor">("quiz");
  const [showConnect, setShowConnect] = useState(false);
  const [renameId, setRenameId] = useState<string | null>(null);
  const [renameVal, setRenameVal] = useState("");
  const [mergeFrom, setMergeFrom] = useState<string | null>(null);
  const [mergeTo, setMergeTo] = useState("");
  const [toast, setToast] = useState("");
  const [calMonth, setCalMonth] = useState(() => { const n = new Date(); return { y: n.getFullYear(), m: n.getMonth() }; });
  const [auth, setAuth] = useState<AuthStatus | null>(null);
  const [syncing, setSyncing] = useState(false);
  const [syncInfo, setSyncInfo] = useState<SyncResult | null>(null);

  const toastTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const update = (fn: (s: AppState) => AppState) => setState((prev) => fn(prev));
  // Toast novo não pode ser apagado pelo timer do anterior.
  const say = (msg: string) => {
    setToast(msg);
    if (toastTimer.current) clearTimeout(toastTimer.current);
    toastTimer.current = setTimeout(() => setToast(""), 4000);
  };
  useEffect(() => () => { if (toastTimer.current) clearTimeout(toastTimer.current); }, []);
  // Registra hoje como dia de uso real (alimenta a sequência).
  const recordActivity = () => {
    const today = dayISO(new Date());
    update((st) => (st.activityDays || []).includes(today) ? st : { ...st, activityDays: [...(st.activityDays || []), today] });
  };
  const refreshAuth = async () => {
    try {
      const r = await fetch("/api/auth/status");
      setAuth(await r.json());
    } catch { /* segue em modo demonstração */ }
  };
  const runSync = async (afterLogin = false) => {
    setSyncing(true);
    try {
      const r = await fetch("/api/sync", { method: "POST" });
      const j = await r.json();
      if (!r.ok) {
        say(j.message || "Não foi possível sincronizar agora.");
        if (afterLogin) { setTab("perfil"); setShowConnect(true); }
        return;
      }
      const result = j as SyncResult;
      setSyncInfo(result);
      try { localStorage.setItem(SYNC_KEY, JSON.stringify(result)); } catch { /* sem armazenamento */ }
      const hadDemo = hasDemoData(state);
      update((s) => mergeSync(s, result));
      await refreshAuth();
      if (result.totalCourses > 0 && hadDemo) {
        say("Dados de exemplo removidos — agora só as suas turmas reais do Classroom.");
      } else {
        say(`Sincronizado: ${result.totalCourses} turma(s), ${result.totalActivities} atividade(s) importada(s).`);
      }
    } catch {
      say("Falha de rede ao sincronizar. Tente de novo.");
    } finally {
      setSyncing(false);
    }
  };
  const doLogin = () => {
    if (auth && !auth.googleConfigured) {
      setTab("perfil"); setShowConnect(true);
      say("Falta configurar as credenciais do Google — veja o passo a passo.");
      return;
    }
    window.location.href = "/api/auth/google";
  };

  useEffect(() => {
    let restored = false;
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed: unknown = JSON.parse(raw);
        if (isValidState(parsed)) {
          // Plano semanal vencido (todas as datas no passado) é regenerado
          // a partir de hoje, em vez de apodrecer para sempre.
          const today = dayISO(new Date());
          const plan = parsed.plan.length > 0 && parsed.plan.every((x) => x.dateISO < today)
            ? buildSeed(new Date()).plan
            : parsed.plan;
          setState({ ...parsed, plan, activityDays: parsed.activityDays || [] });
        } else { restored = true; }
      }
      const syncRaw = localStorage.getItem(SYNC_KEY);
      if (syncRaw) {
        const parsedSync: unknown = JSON.parse(syncRaw);
        if (isValidSync(parsedSync)) setSyncInfo(parsedSync);
        else localStorage.removeItem(SYNC_KEY);
      }
    } catch { restored = true; /* seed de demonstração permanece */ }
    if (restored) setToast("Os dados salvos estavam corrompidos e foram restaurados para a demonstração.");
    setLoaded(true);
    if (process.env.NODE_ENV === "production" && "serviceWorker" in navigator) {
      navigator.serviceWorker.register("/sw.js").catch(() => {});
    }
    refreshAuth();
    const params = new URLSearchParams(window.location.search);
    if (params.get("login") === "ok") {
      window.history.replaceState({}, "", "/");
      say("Login feito! Sincronizando turmas...");
      runSync(true);
    } else if (params.get("auth") === "error") {
      const reason = params.get("reason") || "";
      window.history.replaceState({}, "", "/");
      setTab("perfil"); setShowConnect(true);
      say(AUTH_ERRORS[reason] || "O login não foi concluído. Toque em Entrar de novo.");
    } else if (params.get("logout") === "1") {
      window.history.replaceState({}, "", "/");
      setAuth((a) => (a ? { ...a, connected: false, email: null, lastSync: null, syncSummary: null } : a));
      setSyncInfo(null);
      try { localStorage.removeItem(SYNC_KEY); } catch { /* sem armazenamento */ }
      // Sair também tira as turmas reais da tela (e não as funde com a próxima conta).
      setState((prev) => {
        const stripped = stripRealData(prev);
        return stripped.subjects.length === 0 ? buildSeed(new Date()) : stripped;
      });
      say("Você saiu da conta Google.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const quotaWarned = useRef(false);
  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {
      // Quota estourada: avisar em vez de falhar em silêncio.
      if (!quotaWarned.current) {
        quotaWarned.current = true;
        say("Armazenamento local cheio — apague arquivos enviados ou dados antigos para continuar salvando.");
      }
    }
    document.documentElement.classList.toggle("dark", state.dark);
  }, [state, loaded]);

  const unread = state.inbox.filter((i) => !i.read).length;
  const suggestion = state.inbox.find((i) => i.suggestion);

  const markRead = (id: string) =>
    update((s) => ({ ...s, inbox: s.inbox.map((i) => (i.id === id ? { ...i, read: true } : i)) }));
  const markAllRead = () => update((s) => ({ ...s, inbox: s.inbox.map((i) => ({ ...i, read: true })) }));

  const confirmSuggestion = () => {
    if (!suggestion?.suggestion) return;
    const sug = suggestion.suggestion;
    // Duplo clique não duplica o evento: verificar antes de criar.
    if (state.events.some((e) => e.id === "e-hist")) { say("A prova de História já está na agenda."); return; }
    update((s) => ({
      ...s,
      suggestionStatus: "confirmed",
      events: [...s.events, { id: "e-hist", title: "Prova de História", dateISO: sug.dateISO, type: "prova", origin: "sugestao_ia" }],
      inbox: s.inbox.map((i) => (i.id === suggestion.id ? { ...i, read: true } : i)),
    }));
    say("Prova de História adicionada à agenda.");
  };
  const ignoreSuggestion = () => {
    if (!suggestion) return;
    update((s) => ({
      ...s,
      suggestionStatus: "ignored",
      inbox: s.inbox.map((i) => (i.id === suggestion.id ? { ...i, read: true } : i)),
    }));
    say("Sugestão ignorada.");
  };

  const exportData = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "estuda-plus-dados.json"; a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    say("Dados exportados em JSON.");
  };
  const wipeAll = async () => {
    if (!window.confirm("Apagar TODOS os dados do Estuda+ neste aparelho, incluindo turmas sincronizadas e arquivos enviados? Isso encerra a sessão do Google e não pode ser desfeito.")) return;
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch { /* sessão local já vai embora */ }
    try { localStorage.removeItem(STORAGE_KEY); localStorage.removeItem(SYNC_KEY); } catch { /* sem armazenamento */ }
    setSyncInfo(null);
    setAuth(null);
    setState(buildSeed(new Date()));
    setTab("inicio");
    say("Tudo apagado e sessão encerrada. Dados de demonstração recarregados.");
  };
  // Sair: encerra a sessão no servidor e tira os dados reais da tela.
  const doLogout = async () => {
    try { await fetch("/api/auth/logout", { method: "POST" }); } catch { /* segue limpando local */ }
    try { localStorage.removeItem(SYNC_KEY); } catch { /* sem armazenamento */ }
    setSyncInfo(null);
    setAuth(null);
    setState((prev) => {
      const stripped = stripRealData(prev);
      return stripped.subjects.length === 0 ? buildSeed(new Date()) : stripped;
    });
    setTab("inicio");
    say("Você saiu da conta Google.");
  };
  // Remoção manual dos exemplos (para quem sincronizou antes da v1.2.0).
  // NÃO é o "Apagar tudo": não toca nas turmas reais nem nos dados do usuário.
  const removeDemo = () => {
    if (!hasDemoData(state)) { say("Não há dados de exemplo para remover."); return; }
    if (!window.confirm("Remover os dados de exemplo (Biologia, Matemática, Português e História de demonstração, com suas atividades e avisos de exemplo)? Seus arquivos enviados NÃO são apagados: eles passam para a primeira turma real. Suas turmas reais do Classroom não são afetadas.")) return;
    update((s) => removeDemoData(s));
    say("Dados de exemplo removidos — agora só as suas turmas reais do Classroom.");
  };

  const deleteFile = (fileId: string) => {
    update((s) => ({ ...s, files: s.files.filter((f) => f.id !== fileId) }));
    say("Arquivo excluído.");
  };
  const onUpload = (subjectId: string, file: File | undefined) => {
    if (!file) return;
    if (file.size > MAX_UPLOAD_BYTES) { say("Arquivo muito grande — limite de ~1,5 MB."); return; }
    const reader = new FileReader();
    reader.onload = () => {
      update((s) => ({
        ...s,
        files: [...s.files, { id: `f${Date.now()}`, subjectId, name: file.name, type: file.type || "arquivo", size: file.size, dateISO: new Date().toISOString(), dataUrl: String(reader.result) }],
      }));
      say(`"${file.name}" salvo na Biblioteca.`);
    };
    reader.readAsDataURL(file);
  };

  const doRename = () => {
    if (!renameId || !renameVal.trim()) return;
    update((s) => ({ ...s, subjects: s.subjects.map((x) => (x.id === renameId ? { ...x, name: renameVal.trim() } : x)) }));
    setRenameId(null); say("Matéria renomeada.");
  };
  const doMerge = () => {
    if (!mergeFrom || !mergeTo || mergeFrom === mergeTo) return;
    update((s) => ({
      ...s,
      subjects: s.subjects.filter((x) => x.id !== mergeFrom),
      topics: s.topics.map((t) => (t.subjectId === mergeFrom ? { ...t, subjectId: mergeTo } : t)),
      assignments: s.assignments.map((a) => (a.subjectId === mergeFrom ? { ...a, subjectId: mergeTo } : a)),
      inbox: s.inbox.map((i) => (i.subjectId === mergeFrom ? { ...i, subjectId: mergeTo } : i)),
      files: s.files.map((f) => (f.subjectId === mergeFrom ? { ...f, subjectId: mergeTo } : f)),
    }));
    setMergeFrom(null); setSelectedSubject(mergeTo); say("Matérias unificadas.");
  };

  const summaryText = useMemo(() => {
    const today = dayISO(new Date());
    const tomorrow = dayISO(addDays(new Date(), 1));
    const dueSoon = state.assignments.filter((a) => a.dueISO && (a.dueISO.slice(0, 10) === today || a.dueISO.slice(0, 10) === tomorrow));
    const nextExam = [...state.events].filter((e) => e.type === "prova" && e.dateISO >= today).sort((a, b) => a.dateISO.localeCompare(b.dateISO))[0];
    const firstTopic = state.topics[0];
    const firstAssignment = [...state.assignments].filter((a) => a.dueISO).sort((a, b) => (a.dueISO || "").localeCompare(b.dueISO || ""))[0];
    const suggestionPart = firstTopic
      ? `Sugestão: revise ${firstTopic.name} hoje.`
      : firstAssignment
        ? `Sugestão: comece por “${firstAssignment.title}”.`
        : "Sem assuntos mapeados ainda — sincronize o Classroom ou explore as matérias.";
    if (dueSoon.length === 0 && !nextExam) return `Nenhuma entrega para hoje ou amanhã. ${suggestionPart}`;
    return `${dueSoon.length} entrega(s) para hoje ou amanhã${nextExam ? ` e prova ${fmtDateBR(nextExam.dateISO)}` : ""}. ${suggestionPart}`;
  }, [state.assignments, state.events, state.topics]);

  return (
    <div className="mx-auto min-h-screen w-full max-w-[480px] px-3 pb-28 pt-4" style={{ background: "var(--bg)" }}>
      <header className="mb-3 flex items-center justify-between px-1">
        <div>
          <p className="text-xs font-bold capitalize" style={{ color: "var(--muted)" }}>{todayLong()}</p>
          <h1 className="text-2xl font-black leading-tight">Estuda<span style={{ color: "#1D6FF2" }}>+</span></h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: "#FFF3D6", color: "#8A5A00" }}>🔥 {computeStreak(state)} dia(s) seguidos</span>
          <button onClick={() => update((s) => ({ ...s, dark: !s.dark }))} className="card px-3 py-2 text-sm font-bold" aria-label="Alternar modo escuro">{state.dark ? "☀️" : "🌙"}</button>
        </div>
      </header>

      {tab === "inicio" && (
        <HomeTab state={state} update={update} say={say} summaryText={summaryText} unread={unread} markRead={markRead} markAllRead={markAllRead}
          goAgenda={() => setTab("agenda")} goStudy={() => { setTab("estudar"); }}
          auth={auth} syncing={syncing} syncInfo={syncInfo} onLogin={doLogin} onSync={() => runSync(false)} onLogout={doLogout} />
      )}
      {tab === "materias" && (
        <SubjectsTab state={state} selected={selectedSubject} setSelected={setSelectedSubject} subTab={subTab} setSubTab={setSubTab}
          onUpload={onUpload} onDeleteFile={deleteFile} renameId={renameId} setRenameId={setRenameId} renameVal={renameVal} setRenameVal={setRenameVal}
          doRename={doRename} mergeFrom={mergeFrom} setMergeFrom={setMergeFrom} mergeTo={mergeTo} setMergeTo={setMergeTo} doMerge={doMerge}
          update={update} say={say} />
      )}
      {tab === "agenda" && (
        <AgendaTab state={state} update={update} suggestion={suggestion} confirmSuggestion={confirmSuggestion}
          ignoreSuggestion={ignoreSuggestion} calMonth={calMonth} setCalMonth={setCalMonth} say={say} />
      )}
      {tab === "estudar" && (
        <StudyTab state={state} update={update} topic={studyTopic} setTopic={setStudyTopic} mode={studyMode} setMode={setStudyMode} say={say} onActivity={recordActivity} />
      )}
      {tab === "perfil" && (
        <ProfileTab state={state} update={update} exportData={exportData} wipeAll={wipeAll} removeDemo={removeDemo} showConnect={showConnect} setShowConnect={setShowConnect}
          auth={auth} syncing={syncing} syncInfo={syncInfo} onLogin={doLogin} onSync={() => runSync(false)} onLogout={doLogout} />
      )}

      {toast && (
        <div className="fixed bottom-24 left-1/2 z-50 w-[calc(100vw-2rem)] max-w-[440px] -translate-x-1/2 break-words rounded-2xl bg-black px-4 py-2.5 text-center text-sm font-bold text-white shadow-lg">{toast}</div>
      )}

      <nav className="fixed bottom-0 left-1/2 z-40 w-full max-w-[480px] -translate-x-1/2 border-t px-2 pb-[env(safe-area-inset-bottom)] pt-2"
        style={{ background: "var(--card)", borderColor: "var(--border)" }}>
        <div className="grid grid-cols-5">
          {([["inicio", "🏠", "Início"], ["materias", "📚", "Matérias"], ["agenda", "📅", "Agenda"], ["estudar", "🧠", "Estudar"], ["perfil", "👤", "Perfil"]] as [Tab, string, string][]).map(([id, icon, label]) => (
            <button key={id} onClick={() => setTab(id)} className="relative flex flex-col items-center gap-0.5 py-1 text-[11px] font-bold"
              style={{ color: tab === id ? "#1D6FF2" : "var(--muted)" }}>
              <span className="text-xl leading-none">{icon}</span>{label}
              {id === "inicio" && unread > 0 && (
                <span className="absolute right-3 top-0 flex h-4 min-w-4 items-center justify-center rounded-full bg-[#E5484D] px-1 text-[10px] font-black text-white">{unread}</span>
              )}
            </button>
          ))}
        </div>
      </nav>
    </div>
  );
}

/* ---------------- Login ---------------- */
function LoginBanner({ auth, syncing, syncInfo, onLogin, onSync, onLogout }: {
  auth: AuthStatus | null; syncing: boolean; syncInfo: SyncResult | null;
  onLogin: () => void; onSync: () => void; onLogout: () => void;
}) {
  if (auth?.connected) {
    return (
      <section className="card border-2 p-4" style={{ borderColor: "#1FA36B" }}>
        <p className="text-sm font-black text-[#1FA36B]">✅ Conectado como {auth.email}</p>
        <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
          Sincronizado {auth.lastSync ? relTime(auth.lastSync) : "agora"}
          {syncInfo ? ` · ${syncInfo.totalCourses} turma(s), ${syncInfo.totalActivities} atividade(s)` : ""}
        </p>
        <div className="mt-3 flex gap-2">
          <button onClick={onSync} disabled={syncing} className="btn-primary min-h-11 flex-1 rounded-full px-4 py-2 text-sm font-black text-white disabled:opacity-50">
            {syncing ? "Sincronizando turmas..." : "🔄 Sincronizar agora"}
          </button>
          <button onClick={onLogout} className="min-h-11 rounded-full border px-4 py-2 text-sm font-bold" style={{ borderColor: "var(--border)" }}>Sair</button>
        </div>
      </section>
    );
  }
  const loading = auth === null;
  return (
    <section className="card p-4">
      <p className="text-sm font-black">🔐 Entrar com a conta Google</p>
      <p className="mt-1 text-sm leading-snug" style={{ color: "var(--muted)" }}>
        Você está no modo demonstração. Entre com a conta do Classroom para trazer suas turmas, atividades e avisos reais do Classroom.
      </p>
      <button onClick={onLogin} disabled={loading} className="btn-primary mt-3 min-h-11 w-full rounded-full px-4 py-2.5 text-sm font-black text-white disabled:opacity-50">
        {loading ? "Carregando…" : "Entrar com a conta Google"}
      </button>
      <p className="mt-2 text-[11px]" style={{ color: "var(--muted)" }}>
        Somente leitura: o app nunca publica, entrega ou altera nada no Classroom. Sem credenciais configuradas, o botão abre o passo a passo de conexão.
      </p>
    </section>
  );
}

/* ---------------- v1.4.0: Tarefas ---------------- */
type TaskFilter = "todas" | "a-entregar" | "entregues" | "atrasadas" | "sem-prazo";
const TASK_FILTERS: { key: TaskFilter; label: string }[] = [
  { key: "todas", label: "Todas" },
  { key: "a-entregar", label: "A entregar" },
  { key: "entregues", label: "Entregues" },
  { key: "atrasadas", label: "Atrasadas" },
  { key: "sem-prazo", label: "Sem prazo" },
];
function filterAssignments(list: Assignment[], filter: TaskFilter, subjectId: string | null, today: string): Assignment[] {
  const bySubject = subjectId ? list.filter((a) => a.subjectId === subjectId) : list;
  if (filter === "todas") return bySubject;
  return bySubject.filter((a) => {
    const k = assignmentStatus(a, today);
    if (filter === "a-entregar") return k === "a-entregar" || k === "sem-entrega";
    if (filter === "entregues") return k === "entregue" || k === "devolvida" || k === "feita";
    if (filter === "atrasadas") return k === "atrasada";
    if (filter === "sem-prazo") return k === "sem-prazo";
    return true;
  });
}
function statusBadge(a: Assignment, today: string) {
  const meta = STATUS_META[assignmentStatus(a, today)];
  return <span className="shrink-0 rounded-full px-2 py-1 text-[11px] font-black" style={{ background: meta.bg, color: meta.fg }}>{meta.label}</span>;
}

/** Resumo + exercícios de prática de UMA atividade real (gerados no
 * aparelho a partir do enunciado e dos materiais). Nunca inventa: sem
 * material suficiente, mostra a mensagem honesta. Nunca dá a resposta
 * pronta da atividade avaliada. */
function ActivityStudyView({ a, state }: { a: Assignment; state: AppState }) {
  const materials = state.inbox
    .filter((i) => i.subjectId === a.subjectId && i.kind === "material")
    .map((i) => ({ title: i.title, text: i.text }));
  const study = buildActivityStudy({
    title: a.title,
    description: a.description || "",
    materials,
    subjectName: subjectName(state, a.subjectId),
  });
  if (!study) {
    if (!a.id.startsWith("sync-")) {
      return <p className="text-sm" style={{ color: "var(--muted)" }}>Para esta atividade de exemplo, use a aba <b>Estudar</b> (quiz e flashcards prontos do assunto).</p>;
    }
    return (
      <div className="rounded-xl bg-[#FFF3D6] p-3">
        <p className="text-sm font-bold text-[#8A5A00]">Ainda não há material suficiente para gerar resumo/exercícios</p>
        <p className="mt-1 text-sm text-[#8A5A00]">O enunciado desta atividade está curto ou sem materiais ligados. Abra o material no Classroom para estudar — depois da próxima sincronização, se o professor publicar mais material, o resumo aparece aqui.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <div>
        <p className="text-sm font-black">Resumo — o que a atividade pede</p>
        <p className="mt-1 text-sm font-semibold">{study.asks}</p>
        <ul className="mt-2 list-disc space-y-1 pl-5 text-sm">
          {study.points.map((p, i) => <li key={i}>{p}</li>)}
        </ul>
        {study.materials.length > 0 && <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Materiais ligados: {study.materials.join(" · ")}</p>}
        <p className="mt-1 text-xs font-bold" style={{ color: "var(--muted)" }}>Fonte: {study.sourceLabel}</p>
      </div>
      <div>
        <p className="text-sm font-black">Exercitar — pratique o assunto (não é a resposta da atividade)</p>
        <p className="text-xs" style={{ color: "var(--muted)" }}>Responda com suas palavras e confira com os critérios abaixo. O Tutor explica o enunciado e orienta os passos — sem dar a resposta pronta.</p>
        <div className="mt-2 space-y-2">
          {study.practice.map((pr, i) => (
            <details key={i} className="rounded-xl border p-3" style={{ borderColor: "var(--border)" }}>
              <summary className="cursor-pointer text-sm font-bold">{i + 1}. {pr.q}</summary>
              <p className="mt-2 text-xs font-black" style={{ color: "var(--muted)" }}>CORREÇÃO — uma boa resposta:</p>
              <ul className="mt-1 list-disc space-y-0.5 pl-5 text-sm">
                {pr.check.map((c, j) => <li key={j}>{c}</li>)}
              </ul>
              <p className="mt-1 text-xs font-bold" style={{ color: "var(--muted)" }}>Fonte: {pr.source}</p>
            </details>
          ))}
        </div>
      </div>
    </div>
  );
}

/** Cartão de atividade (v1.4.0): matéria, título, prazo, pontos, nota,
 * selo de status e ações — detalhes, abrir no Classroom, entregar no
 * Classroom (abre o link; a entrega acontece lá), marcar como feita
 * (local, com desfazer), anotação e checklist de passos (locais). */
function AssignmentCard({ a, state, update, say }: {
  a: Assignment; state: AppState;
  update: (fn: (s: AppState) => AppState) => void; say: (m: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const [stepText, setStepText] = useState("");
  const today = dayISO(new Date());
  const grade = a.assignedGrade ?? a.draftGrade ?? null;
  const delivered = a.syncState === "TURNED_IN" || a.syncState === "RETURNED";
  const patch = (fn: (x: Assignment) => Assignment) =>
    update((s) => ({ ...s, assignments: s.assignments.map((x) => (x.id === a.id ? fn(x) : x)) }));
  return (
    <article className="card p-3">
      <div className="flex items-center gap-3">
        <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: subjectColor(state, a.subjectId) }} />
        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-bold">{a.title}</p>
          <p className="text-xs" style={{ color: "var(--muted)" }}>
            {subjectName(state, a.subjectId)} · {a.dueLabel}
            {a.maxPoints !== null && a.maxPoints !== undefined ? ` · ${a.maxPoints} ponto(s)` : ""}
            {grade !== null ? ` · Nota: ${grade}${a.maxPoints ? `/${a.maxPoints}` : ""}` : ""}
            {a.draftGrade !== null && a.draftGrade !== undefined && a.assignedGrade === null ? " (rascunho)" : ""}
          </p>
        </div>
        {statusBadge(a, today)}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        <button onClick={() => setOpen(!open)} className="min-h-11 rounded-full border px-3 py-1.5 text-xs font-bold" style={{ borderColor: "var(--border)" }}>{open ? "Fechar detalhes" : "Ver detalhes"}</button>
        {a.alternateLink && <a href={a.alternateLink} target="_blank" rel="noreferrer" className="flex min-h-11 items-center rounded-full border px-3 py-1.5 text-xs font-bold text-[#1D6FF2]" style={{ borderColor: "var(--border)" }}>Abrir no Classroom ↗</a>}
        {!delivered && (
          <button
            onClick={() => { patch((x) => ({ ...x, doneLocal: !x.doneLocal })); say(a.doneLocal ? "Marcada como a entregar de novo." : "Marcada como feita (só neste aparelho)."); }}
            className="min-h-11 rounded-full px-3 py-1.5 text-xs font-black text-white"
            style={{ background: a.doneLocal ? "#6B7686" : "#1FA36B" }}
          >
            {a.doneLocal ? "↩ Desfazer (não feita)" : "✓ Marcar como feita"}
          </button>
        )}
      </div>
      {open && (
        <div className="mt-3 space-y-3 border-t pt-3" style={{ borderColor: "var(--border)" }}>
          {a.description && <p className="text-sm leading-snug"><b>Enunciado:</b> {a.description}</p>}
          <div className="rounded-xl bg-[#EAF1FE] p-3">
            <p className="text-sm font-black">Entregar no Classroom</p>
            <p className="mt-1 text-sm leading-snug">O Estuda+ só lê o Classroom — a entrega é feita lá dentro. Toque no botão abaixo, entregue no navegador e, ao voltar, toque em <b>Sincronizar agora</b>: o status atualiza para “Entregue”.</p>
            {a.alternateLink ? (
              <a href={a.alternateLink} target="_blank" rel="noreferrer" className="btn-primary mt-2 inline-block min-h-11 rounded-full px-4 py-2 text-sm font-black text-white">Entregar no Classroom ↗</a>
            ) : (
              <p className="mt-2 text-sm font-bold">Sem link direto desta atividade — abra a turma no Classroom para entregar.</p>
            )}
          </div>
          <div>
            <p className="text-sm font-black">Minha anotação</p>
            <textarea value={a.notes || ""} onChange={(e) => patch((x) => ({ ...x, notes: e.target.value }))} rows={2}
              placeholder="Ex.: fazer primeiro a questão 2; revisar o capítulo 3 antes… (só neste aparelho)"
              className="mt-1 w-full rounded-xl border p-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }} />
          </div>
          <div>
            <p className="text-sm font-black">Meus passos</p>
            {(a.steps || []).length === 0 && <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>Nenhum passo ainda — quebre a atividade em passos e marque cada um.</p>}
            <div className="mt-1 space-y-1.5">
              {(a.steps || []).map((st) => (
                <label key={st.id} className="flex items-center gap-2 text-sm">
                  <input type="checkbox" checked={st.done} onChange={(e) => patch((x) => ({ ...x, steps: (x.steps || []).map((s2) => (s2.id === st.id ? { ...s2, done: e.target.checked } : s2)) }))} className="h-5 w-5 shrink-0 accent-[#1FA36B]" />
                  <span className="flex-1" style={{ textDecoration: st.done ? "line-through" : "none", opacity: st.done ? 0.6 : 1 }}>{st.text}</span>
                  <button onClick={() => patch((x) => ({ ...x, steps: (x.steps || []).filter((s2) => s2.id !== st.id) }))} aria-label="Excluir passo" className="rounded-full bg-[#FDECEC] px-2 py-1 text-xs font-black text-[#E5484D]">✕</button>
                </label>
              ))}
            </div>
            <div className="mt-2 flex gap-2">
              <input value={stepText} onChange={(e) => setStepText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && stepText.trim()) { patch((x) => ({ ...x, steps: [...(x.steps || []), { id: `st${Date.now()}`, text: stepText.trim(), done: false }] })); setStepText(""); } }}
                placeholder="Novo passo… (Enter para adicionar)" className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }} />
              <button onClick={() => { if (!stepText.trim()) return; patch((x) => ({ ...x, steps: [...(x.steps || []), { id: `st${Date.now()}`, text: stepText.trim(), done: false }] })); setStepText(""); }} className="btn-primary min-h-11 shrink-0 rounded-xl px-3 py-2 text-sm font-black text-white">Adicionar</button>
            </div>
            {(a.steps || []).length > 0 && <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>{(a.steps || []).filter((s2) => s2.done).length}/{(a.steps || []).length} passo(s) concluído(s).</p>}
          </div>
          <ActivityStudyView a={a} state={state} />
        </div>
      )}
    </article>
  );
}

function TaskCounters({ state }: { state: AppState }) {
  const today = dayISO(new Date());
  const tomorrow = dayISO(addDays(new Date(), 1));
  const notDone = (a: Assignment) => !assignmentStatus(a, today).match(/^(entregue|devolvida|feita)$/);
  const counts = {
    hoje: state.assignments.filter((a) => a.dueISO?.slice(0, 10) === today && notDone(a)).length,
    amanha: state.assignments.filter((a) => a.dueISO?.slice(0, 10) === tomorrow && notDone(a)).length,
    atrasadas: state.assignments.filter((a) => assignmentStatus(a, today) === "atrasada").length,
    entregues: state.assignments.filter((a) => ["entregue", "devolvida", "feita"].includes(assignmentStatus(a, today))).length,
    comNota: state.assignments.filter((a) => a.assignedGrade !== null && a.assignedGrade !== undefined).length,
  };
  const items: [string, number, string][] = [
    ["A entregar hoje", counts.hoje, "#FFF3D6"],
    ["Amanhã", counts.amanha, "#EAF1FE"],
    ["Atrasadas", counts.atrasadas, "#FDECEC"],
    ["Entregues", counts.entregues, "#E6F7EE"],
    ["Com nota", counts.comNota, "#F3EAFB"],
  ];
  return (
    <div className="grid grid-cols-5 gap-1.5">
      {items.map(([label, n, bg]) => (
        <div key={label} className="rounded-2xl px-1 py-2 text-center" style={{ background: bg }}>
          <p className="text-lg font-black leading-none">{n}</p>
          <p className="mt-1 text-[9px] font-bold leading-tight" style={{ color: "var(--muted)" }}>{label}</p>
        </div>
      ))}
    </div>
  );
}

/* ---------------- Início ---------------- */
function HomeTab({ state, update, say, summaryText, unread, markRead, markAllRead, goAgenda, goStudy, auth, syncing, syncInfo, onLogin, onSync, onLogout }: {
  state: AppState; update: (fn: (s: AppState) => AppState) => void; say: (m: string) => void;
  summaryText: string; unread: number;
  markRead: (id: string) => void; markAllRead: () => void;
  goAgenda: () => void; goStudy: () => void;
  auth: AuthStatus | null; syncing: boolean; syncInfo: SyncResult | null;
  onLogin: () => void; onSync: () => void; onLogout: () => void;
}) {
  const today = dayISO(new Date());
  const [taskFilter, setTaskFilter] = useState<TaskFilter>("todas");
  const [taskSubject, setTaskSubject] = useState<string | null>(null);
  const [inboxTab, setInboxTab] = useState<"avisos" | "materiais">("avisos");
  const [inboxSubject, setInboxSubject] = useState<string | null>(null);
  const sortedAssignments = [...state.assignments].sort((a, b) => {
    if (!a.dueISO && !b.dueISO) return a.title.localeCompare(b.title);
    if (!a.dueISO) return 1;
    if (!b.dueISO) return -1;
    return a.dueISO.localeCompare(b.dueISO);
  });
  const filteredAssignments = filterAssignments(sortedAssignments, taskFilter, taskSubject, today);
  const noDue = sortedAssignments.filter((a) => !a.dueISO);
  const inboxList = state.inbox.filter((i) => (inboxTab === "avisos" ? i.kind === "aviso" : i.kind === "material") && (!inboxSubject || i.subjectId === inboxSubject));
  const inboxUnread = inboxList.filter((i) => !i.read).length;
  return (
    <div className="space-y-3">
      <LoginBanner auth={auth} syncing={syncing} syncInfo={syncInfo} onLogin={onLogin} onSync={onSync} onLogout={onLogout} />
      <h2 className="px-1 text-lg font-black">{todayGreeting()}</h2>
      <section className="btn-primary rounded-[18px] p-4 text-white shadow-md">
        <p className="text-[11px] font-black tracking-widest opacity-80">RESUMO DO DIA</p>
        <p className="mt-1 text-[15px] font-semibold leading-snug">{summaryText}</p>
        <div className="mt-3 flex gap-2">
          <button onClick={goStudy} className="rounded-full bg-white px-4 py-2 text-sm font-black text-[#0F56CE]">Começar a estudar</button>
          <button onClick={goAgenda} className="rounded-full border border-white/60 px-4 py-2 text-sm font-bold text-white">Ver agenda</button>
        </div>
      </section>

      <section>
        <h3 className="mb-2 px-1 text-base font-black">Tarefas</h3>
        <TaskCounters state={state} />
        <div className="no-scrollbar mt-2 flex gap-2 overflow-x-auto">
          {TASK_FILTERS.map((f) => (
            <button key={f.key} onClick={() => setTaskFilter(f.key)} className="min-h-11 shrink-0 rounded-full px-4 py-2 text-sm font-bold"
              style={taskFilter === f.key ? { background: "#1D6FF2", color: "#fff" } : { background: "var(--card)", color: "var(--muted)" }}>{f.label}</button>
          ))}
          <select value={taskSubject || ""} onChange={(e) => setTaskSubject(e.target.value || null)} aria-label="Filtrar por matéria"
            className="min-h-11 shrink-0 rounded-full px-3 py-2 text-sm font-bold" style={{ background: "var(--card)", color: "var(--muted)", border: "1px solid var(--border)" }}>
            <option value="">Todas as matérias</option>
            {state.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        {sortedAssignments.length === 0 ? (
          <div className="card mt-2 p-4 text-center">
            <p className="text-2xl">📭</p>
            <p className="mt-1 text-sm font-bold">Nenhuma atividade por aqui</p>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>{auth?.connected ? "Sincronize de novo para buscar atividades novas do Classroom." : "Entre com a conta do Classroom para trazer suas atividades reais, ou explore os exemplos em Matérias."}</p>
          </div>
        ) : filteredAssignments.length === 0 ? (
          <div className="card mt-2 p-4 text-center">
            <p className="text-sm font-bold">Nada neste filtro</p>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Nenhuma atividade {taskFilter === "todas" ? "" : `“${TASK_FILTERS.find((f) => f.key === taskFilter)?.label}” `}{taskSubject ? `em ${subjectName(state, taskSubject)} ` : ""}no momento. Toque em “Todas” para ver tudo.</p>
          </div>
        ) : (
          <div className="mt-2 space-y-2">
            {filteredAssignments.map((a) => <AssignmentCard key={a.id} a={a} state={state} update={update} say={say} />)}
          </div>
        )}
        {noDue.length > 0 && (
          <p className="mt-2 px-1 text-xs" style={{ color: "var(--muted)" }}>{noDue.length} atividade(s) sem prazo definido — aparecem no fim da lista, sem evento na agenda.</p>
        )}
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between px-1">
          <h3 className="text-base font-black">Chegou no Classroom {unread > 0 && <span className="ml-1 rounded-full bg-[#E5484D] px-2 py-0.5 text-[11px] text-white">{unread} novo(s)</span>}</h3>
          {unread > 0 && <button onClick={markAllRead} className="min-h-11 text-xs font-bold text-[#1D6FF2]">Marcar tudo como lido</button>}
        </div>
        <p className="mb-2 px-1 text-[11px]" style={{ color: "var(--muted)" }}>{auth?.connected ? "Turmas reais importadas do Classroom — após a sincronização, só ficam as suas turmas reais; os exemplos são removidos." : "Dados de demonstração — não são posts reais do Classroom."}</p>
        <div className="mb-2 flex gap-2">
          {(["avisos", "materiais"] as const).map((t) => (
            <button key={t} onClick={() => setInboxTab(t)} className="min-h-11 flex-1 rounded-full px-4 py-2 text-sm font-bold capitalize"
              style={inboxTab === t ? { background: "#1D6FF2", color: "#fff" } : { background: "var(--card)", color: "var(--muted)" }}>
              {t === "avisos" ? "📢 Avisos" : "📎 Materiais"}{inboxTab === t && inboxUnread > 0 ? ` (${inboxUnread})` : ""}
            </button>
          ))}
          <select value={inboxSubject || ""} onChange={(e) => setInboxSubject(e.target.value || null)} aria-label="Filtrar por matéria"
            className="min-h-11 rounded-full px-2 py-2 text-sm font-bold" style={{ background: "var(--card)", color: "var(--muted)", border: "1px solid var(--border)" }}>
            <option value="">Matéria</option>
            {state.subjects.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
          </select>
        </div>
        {inboxList.length === 0 ? (
          <div className="card p-4 text-center">
            <p className="text-sm font-bold">Nenhum {inboxTab === "avisos" ? "aviso" : "material"} {inboxSubject ? `em ${subjectName(state, inboxSubject)} ` : ""}ainda</p>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>{inboxTab === "avisos" ? "Os avisos dos professores aparecem aqui depois da sincronização." : "Os materiais publicados pelos professores aparecem aqui depois da sincronização."}</p>
          </div>
        ) : (
          <div className="space-y-2">
            {inboxList.map((item) => (
              <article key={item.id} className="card p-3" style={{ opacity: item.read ? 0.65 : 1 }}>
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-sm font-bold">{item.title}</p>
                    <p className="text-xs" style={{ color: "var(--muted)" }}>{subjectName(state, item.subjectId)} · {relTime(item.timeISO)} · {item.kind}</p>
                    <p className="mt-1 text-sm leading-snug">{item.text}</p>
                    {item.link && <a href={item.link} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs font-bold text-[#1D6FF2]">Abrir no Classroom ↗</a>}
                    {item.suggestion && <p className="mt-1 rounded-lg bg-[#FFF3D6] p-2 text-xs font-semibold text-[#8A5A00]">🤖 Sugestão da IA: {item.suggestion.title} em {fmtDateBR(item.suggestion.dateISO)} — {item.suggestion.detail}</p>}
                  </div>
                  {!item.read && <button onClick={() => markRead(item.id)} className="min-h-11 shrink-0 rounded-full bg-[#1D6FF2] px-3 py-1.5 text-xs font-black text-white">Marcar lido</button>}
                </div>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="card p-4">
        <h3 className="text-base font-black">Seu progresso</h3>
        {state.topics.length === 0 ? (
          <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>Nenhum assunto mapeado ainda. Depois de sincronizar, os assuntos das suas turmas aparecem aqui com o progresso.</p>
        ) : (
          <div className="mt-2 space-y-2">
            {state.topics.map((t) => (
            <div key={t.id}>
              <div className="flex justify-between text-xs font-bold"><span>{t.name}</span><span>{t.mastery === null ? "sem medição" : `${t.mastery}% dominado`}</span></div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#E4E8F0]"><div className="h-full rounded-full bg-[#1FA36B]" style={{ width: `${t.mastery ?? 0}%` }} /></div>
              <p className="mt-0.5 text-[11px]" style={{ color: "var(--muted)" }}>Fonte: {t.source}</p>
            </div>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

/* ---------------- Matérias ---------------- */
function SubjectsTab({ state, selected, setSelected, subTab, setSubTab, onUpload, onDeleteFile, renameId, setRenameId, renameVal, setRenameVal, doRename, mergeFrom, setMergeFrom, mergeTo, setMergeTo, doMerge, update, say }: {
  state: AppState; selected: string | null; setSelected: (v: string | null) => void;
  subTab: "atividades" | "materiais" | "avisos" | "assuntos"; setSubTab: (v: "atividades" | "materiais" | "avisos" | "assuntos") => void;
  onUpload: (subjectId: string, f: File | undefined) => void; onDeleteFile: (id: string) => void;
  renameId: string | null; setRenameId: (v: string | null) => void; renameVal: string; setRenameVal: (v: string) => void; doRename: () => void;
  mergeFrom: string | null; setMergeFrom: (v: string | null) => void; mergeTo: string; setMergeTo: (v: string) => void; doMerge: () => void;
  update: (fn: (s: AppState) => AppState) => void; say: (m: string) => void;
}) {
  const [subjectTaskFilter, setSubjectTaskFilter] = useState<TaskFilter>("todas");
  const subj = state.subjects.find((s) => s.id === selected);
  if (!subj) {
    if (state.subjects.length === 0) {
      return (
        <div className="space-y-3">
          <h2 className="px-1 text-lg font-black">Matérias</h2>
          <div className="card p-4 text-center">
            <p className="text-2xl">📚</p>
            <p className="mt-1 text-sm font-bold">Nenhuma matéria ainda</p>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Entre com a conta do Classroom na aba Início e toque em “Sincronizar agora” — suas turmas reais aparecem aqui como matérias.</p>
          </div>
        </div>
      );
    }
    return (
      <div className="space-y-2">
        <h2 className="px-1 text-lg font-black">Matérias</h2>
        {state.subjects.map((s) => {
          const pend = state.assignments.filter((a) => a.subjectId === s.id).length;
          const prog = subjectProgress(state.assignments.filter((a) => a.subjectId === s.id), dayISO(new Date()));
          return (
            <button key={s.id} onClick={() => setSelected(s.id)} className="card flex w-full items-center gap-3 p-3 text-left">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg font-black text-white" style={{ background: s.color }}>{s.name[0]}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{s.name}</span>
                <span className="block text-xs" style={{ color: "var(--muted)" }}>{s.turma} · aulas {s.aulas}</span>
                {prog !== null && (
                  <span className="mt-1 block">
                    <span className="block h-1.5 overflow-hidden rounded-full bg-[#E4E8F0]"><span className="block h-full rounded-full bg-[#1FA36B]" style={{ width: `${prog}%` }} /></span>
                    <span className="text-[11px] font-bold text-[#1FA36B]">{prog}% das atividades entregues/no prazo</span>
                  </span>
                )}
              </span>
              {s.grade && <span className="rounded-full bg-[#E6F7EE] px-2 py-1 text-xs font-black text-[#1FA36B]">Média {s.grade}</span>}
              {pend > 0 && <span className="rounded-full bg-[#FDECEC] px-2 py-1 text-xs font-black text-[#E5484D]">{pend} pendente(s)</span>}
              <span style={{ color: "var(--muted)" }}>›</span>
            </button>
          );
        })}
      </div>
    );
  }
  const files = state.files.filter((f) => f.subjectId === subj.id);
  const topics = state.topics.filter((t) => t.subjectId === subj.id);
  return (
    <div className="space-y-3">
      <button onClick={() => setSelected(null)} className="px-1 text-sm font-bold text-[#1D6FF2]">‹ Todas as matérias</button>
      <div className="card p-4">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-full text-xl font-black text-white" style={{ background: subj.color }}>{subj.name[0]}</span>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-lg font-black">{subj.name}</h2>
            <p className="text-xs" style={{ color: "var(--muted)" }}>{subj.turma} · aulas {subj.aulas}{subj.grade ? ` · média ${subj.grade}` : ""}</p>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap gap-2">
          <button onClick={() => { setRenameId(subj.id); setRenameVal(subj.name); }} className="rounded-full border px-3 py-1.5 text-xs font-bold" style={{ borderColor: "var(--border)" }}>✏️ Renomear</button>
          <button disabled={state.subjects.length < 2} title={state.subjects.length < 2 ? "É preciso ter pelo menos 2 matérias para unificar" : undefined} onClick={() => { setMergeFrom(subj.id); setMergeTo(state.subjects.find((x) => x.id !== subj.id)?.id || ""); }} className="rounded-full border px-3 py-1.5 text-xs font-bold disabled:opacity-50" style={{ borderColor: "var(--border)" }}>🔀 Unificar com outra</button>
          {state.subjects.length < 2 && <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>Para unificar é preciso ter pelo menos 2 matérias.</p>}
        </div>
        {renameId === subj.id && (
          <div className="mt-3 flex gap-2">
            <input value={renameVal} onChange={(e) => setRenameVal(e.target.value)} className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }} />
            <button onClick={doRename} className="btn-primary rounded-xl px-3 py-2 text-sm font-black text-white">Salvar</button>
          </div>
        )}
        <div className="mt-3">
          <p className="mb-1 text-xs font-bold">Cor da matéria</p>
          <div className="flex gap-2">
            {COLOR_OPTIONS.map((c) => (
              <button key={c.value} title={c.name} aria-label={c.name} onClick={() => update((s) => ({ ...s, subjects: s.subjects.map((x) => (x.id === subj.id ? { ...x, color: c.value } : x)) }))}
                className="h-8 w-8 rounded-full border-2" style={{ background: c.value, borderColor: subj.color === c.value ? "#17233B" : "transparent" }} />
            ))}
          </div>
        </div>
        {mergeFrom === subj.id && (
          <div className="mt-3 rounded-xl bg-[#FFF3D6] p-3">
            <p className="text-xs font-bold text-[#8A5A00]">Unificar “{subj.name}” com:</p>
            <div className="mt-2 flex gap-2">
              <select value={mergeTo} onChange={(e) => setMergeTo(e.target.value)} className="min-w-0 flex-1 rounded-xl border px-2 py-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
                {state.subjects.filter((x) => x.id !== subj.id).map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}
              </select>
              <button onClick={doMerge} className="rounded-xl bg-[#E97A1E] px-3 py-2 text-sm font-black text-white">Unificar</button>
            </div>
            <p className="mt-1 text-[11px] text-[#8A5A00]">Atividades, assuntos e arquivos de “{subj.name}” passam para a matéria escolhida.</p>
          </div>
        )}
      </div>

      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        {(["atividades", "materiais", "avisos", "assuntos"] as const).map((t) => (
          <button key={t} onClick={() => setSubTab(t)} className="shrink-0 rounded-full px-4 py-2 text-sm font-bold capitalize"
            style={subTab === t ? { background: "#1D6FF2", color: "#fff" } : { background: "var(--card)", color: "var(--muted)" }}>{t}</button>
        ))}
      </div>

      {subTab === "atividades" && (
        <div className="space-y-2">
          {(() => {
            const prog = subjectProgress(state.assignments.filter((a) => a.subjectId === subj.id), dayISO(new Date()));
            const list = filterAssignments(state.assignments.filter((a) => a.subjectId === subj.id), subjectTaskFilter, null, dayISO(new Date()));
            return (
              <>
                {prog !== null && (
                  <div className="card p-3">
                    <div className="flex justify-between text-xs font-bold"><span>Progresso da matéria</span><span>{prog}% entregue/no prazo</span></div>
                    <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#E4E8F0]"><div className="h-full rounded-full bg-[#1FA36B]" style={{ width: `${prog}%` }} /></div>
                    <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>Entregues, devolvidas ou marcadas como feitas, sobre o total de atividades da matéria.</p>
                  </div>
                )}
                <div className="no-scrollbar flex gap-2 overflow-x-auto">
                  {TASK_FILTERS.map((f) => (
                    <button key={f.key} onClick={() => setSubjectTaskFilter(f.key)} className="min-h-11 shrink-0 rounded-full px-4 py-2 text-sm font-bold"
                      style={subjectTaskFilter === f.key ? { background: "#1D6FF2", color: "#fff" } : { background: "var(--card)", color: "var(--muted)" }}>{f.label}</button>
                  ))}
                </div>
                {list.map((a) => <AssignmentCard key={a.id} a={a} state={state} update={update} say={say} />)}
                {state.assignments.filter((a) => a.subjectId === subj.id).length === 0 && <p className="card p-4 text-sm" style={{ color: "var(--muted)" }}>Nenhuma atividade pendente nesta matéria.</p>}
                {state.assignments.filter((a) => a.subjectId === subj.id).length > 0 && list.length === 0 && <p className="card p-4 text-sm" style={{ color: "var(--muted)" }}>Nenhuma atividade neste filtro — toque em “Todas” para ver tudo.</p>}
              </>
            );
          })()}
        </div>
      )}
      {subTab === "materiais" && (
        <div className="space-y-2">
          <label className="card flex min-h-12 cursor-pointer items-center justify-center gap-2 p-4 text-sm font-bold text-[#1D6FF2]">
            📎 Enviar PDF ou foto (máx. ~1,5 MB)
            <input type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => { onUpload(subj.id, e.target.files?.[0]); e.target.value = ""; }} />
          </label>
          {state.inbox.filter((i) => i.subjectId === subj.id && i.kind === "material").map((i) => (
            <div key={i.id} className="card p-3">
              <p className="text-sm font-bold">{i.title}</p>
              <p className="text-sm">{i.text}</p>
              <p className="text-xs" style={{ color: "var(--muted)" }}>Material do Classroom · {relTime(i.timeISO)}</p>
              {i.link && <a href={i.link} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs font-bold text-[#1D6FF2]">Abrir no Classroom ↗</a>}
            </div>
          ))}
          {files.map((f) => (
            <div key={f.id} className="card flex items-center gap-3 p-3">
              <span className="text-xl">📄</span>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{f.name}</p><p className="text-xs" style={{ color: "var(--muted)" }}>{(f.size / 1024).toFixed(0)} KB · salvo localmente</p></div>
              <a href={f.dataUrl} download={f.name} className="shrink-0 text-xs font-bold text-[#1D6FF2]">Abrir</a>
              <button onClick={() => onDeleteFile(f.id)} aria-label={`Excluir ${f.name}`} className="shrink-0 rounded-full bg-[#FDECEC] px-2.5 py-1.5 text-xs font-black text-[#E5484D]">Excluir</button>
            </div>
          ))}
          {files.length === 0 && state.inbox.filter((i) => i.subjectId === subj.id && i.kind === "material").length === 0 && <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum material nesta matéria ainda. Envie um PDF ou foto acima, ou sincronize o Classroom.</p>}
        </div>
      )}
      {subTab === "avisos" && (
        <div className="space-y-2">
          {state.inbox.filter((i) => i.subjectId === subj.id && i.kind === "aviso").map((i) => (
            <div key={i.id} className="card p-3" style={{ opacity: i.read ? 0.65 : 1 }}>
              <p className="text-sm font-bold">{i.title}</p><p className="text-sm">{i.text}</p>
              <p className="text-xs" style={{ color: "var(--muted)" }}>{relTime(i.timeISO)}</p>
              {i.link && <a href={i.link} target="_blank" rel="noreferrer" className="mt-1 inline-block text-xs font-bold text-[#1D6FF2]">Abrir no Classroom ↗</a>}
              {!i.read && <button onClick={() => update((s) => ({ ...s, inbox: s.inbox.map((x) => (x.id === i.id ? { ...x, read: true } : x)) }))} className="mt-2 min-h-11 rounded-full bg-[#1D6FF2] px-3 py-1.5 text-xs font-black text-white">Marcar lido</button>}
            </div>
          ))}
          {state.inbox.filter((i) => i.subjectId === subj.id && i.kind === "aviso").length === 0 && <p className="card p-4 text-sm" style={{ color: "var(--muted)" }}>Nenhum aviso nesta matéria. Os materiais ficam na aba Materiais.</p>}
        </div>
      )}
      {subTab === "assuntos" && (
        <div className="space-y-2">
          {topics.map((t) => (
            <div key={t.id} className="card p-3">
              <div className="flex justify-between text-sm font-bold"><span>{t.name}</span><span>{t.mastery === null ? "sem medição" : `${t.mastery}%`}</span></div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#E4E8F0]"><div className="h-full rounded-full bg-[#1FA36B]" style={{ width: `${t.mastery ?? 0}%` }} /></div>
              <p className="mt-1 text-[11px]" style={{ color: "var(--muted)" }}>Fonte: {t.source}</p>
            </div>
          ))}
          {topics.length === 0 && <p className="card p-4 text-sm" style={{ color: "var(--muted)" }}>Nenhum assunto mapeado nesta matéria ainda.</p>}
        </div>
      )}
    </div>
  );
}

/* ---------------- Agenda ---------------- */
function AgendaTab({ state, update, suggestion, confirmSuggestion, ignoreSuggestion, calMonth, setCalMonth, say }: {
  state: AppState; update: (fn: (s: AppState) => AppState) => void;
  suggestion: AppState["inbox"][number] | undefined;
  confirmSuggestion: () => void; ignoreSuggestion: () => void;
  calMonth: { y: number; m: number }; setCalMonth: (v: { y: number; m: number }) => void;
  say: (m: string) => void;
}) {
  const first = new Date(calMonth.y, calMonth.m, 1);
  const startDow = first.getDay();
  const daysInMonth = new Date(calMonth.y, calMonth.m + 1, 0).getDate();
  const cells: (number | null)[] = [...Array(startDow).fill(null), ...Array.from({ length: daysInMonth }, (_, i) => i + 1)];
  const monthName = first.toLocaleDateString("pt-BR", { month: "long", year: "numeric" });
  const eventsFor = (day: number) => state.events.filter((e) => e.dateISO === dayISO(new Date(calMonth.y, calMonth.m, day)));
  const todayISO = dayISO(new Date());
  const upcoming = [...state.events].filter((e) => e.dateISO >= todayISO).sort((a, b) => a.dateISO.localeCompare(b.dateISO));
  const past = [...state.events].filter((e) => e.dateISO < todayISO).sort((a, b) => b.dateISO.localeCompare(a.dateISO));
  const [showPast, setShowPast] = useState(false);
  const deleteEvent = (id: string) => {
    update((st) => ({ ...st, events: st.events.filter((e) => e.id !== id) }));
    say("Evento excluído da agenda.");
  };
  const prevMonth = () => setCalMonth(calMonth.m === 0 ? { y: calMonth.y - 1, m: 11 } : { y: calMonth.y, m: calMonth.m - 1 });
  const nextMonth = () => setCalMonth(calMonth.m === 11 ? { y: calMonth.y + 1, m: 0 } : { y: calMonth.y, m: calMonth.m + 1 });
  return (
    <div className="space-y-3">
      <h2 className="px-1 text-lg font-black">Agenda</h2>

      {suggestion?.suggestion && state.suggestionStatus === "pending" && (
        <section className="rounded-[18px] border border-[#F0C36D] bg-[#FFF8E6] p-4 dark:bg-[#2a2410]">
          <p className="text-xs font-black tracking-wide text-[#8A5A00]">🤖 SUGESTÃO DETECTADA PELA IA</p>
          <p className="mt-1 text-sm font-bold">{suggestion.suggestion.title} — {fmtDateBR(suggestion.suggestion.dateISO)}</p>
          <p className="text-sm">{suggestion.suggestion.detail} Detectada no aviso de História.</p>
          <p className="mt-1 text-[11px] text-[#8A5A00]">Datas detectadas são sugestões — nunca viram evento sozinhas.</p>
          <div className="mt-3 flex gap-2">
            <button onClick={confirmSuggestion} className="rounded-full bg-[#1FA36B] px-4 py-2 text-sm font-black text-white">Confirmar</button>
            <button onClick={ignoreSuggestion} className="rounded-full border border-[#E4A93C] px-4 py-2 text-sm font-bold text-[#8A5A00]">Ignorar</button>
          </div>
        </section>
      )}
      {state.suggestionStatus === "confirmed" && <p className="card p-3 text-sm font-bold text-[#1FA36B]">✓ Prova de História confirmada na agenda.</p>}
      {state.suggestionStatus === "ignored" && <p className="card p-3 text-sm" style={{ color: "var(--muted)" }}>Sugestão de História ignorada.</p>}

      <section className="card p-4">
        <div className="mb-2 flex items-center justify-between">
          <button onClick={prevMonth} className="rounded-full px-3 py-1 text-lg font-black" aria-label="Mês anterior">‹</button>
          <p className="text-sm font-black capitalize">{monthName}</p>
          <button onClick={nextMonth} className="rounded-full px-3 py-1 text-lg font-black" aria-label="Próximo mês">›</button>
        </div>
        <div className="grid grid-cols-7 gap-1 text-center text-[11px] font-bold" style={{ color: "var(--muted)" }}>
          {["D", "S", "T", "Q", "Q", "S", "S"].map((d, i) => <span key={i}>{d}</span>)}
        </div>
        <div className="mt-1 grid grid-cols-7 gap-1">
          {cells.map((day, i) => {
            if (day === null) return <span key={i} />;
            const evs = eventsFor(day);
            const isToday = dayISO(new Date(calMonth.y, calMonth.m, day)) === todayISO;
            return (
              <div key={i} className="flex min-h-10 flex-col items-center justify-center rounded-lg py-1 text-sm font-bold"
                style={{ background: isToday ? "#1D6FF2" : "transparent", color: isToday ? "#fff" : "inherit" }}>
                {day}
                <span className="flex gap-0.5">{evs.map((e) => <span key={e.id} className="h-1.5 w-1.5 rounded-full" style={{ background: e.type === "prova" ? "#E5484D" : "#1D6FF2" }} />)}</span>
              </div>
            );
          })}
        </div>
        <p className="mt-2 text-[11px]" style={{ color: "var(--muted)" }}>● azul = entrega &nbsp; ● vermelho = prova</p>
      </section>

      <section>
        <h3 className="mb-2 px-1 text-base font-black">Próximos dias</h3>
        {upcoming.length === 0 ? (
          <p className="card p-4 text-sm" style={{ color: "var(--muted)" }}>Nada agendado a partir de hoje. Atividades com prazo do Classroom aparecem aqui após a sincronização.</p>
        ) : (
          <div className="space-y-2">
            {upcoming.map((e) => (
              <div key={e.id} className="card flex items-center gap-3 p-3">
                <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: e.type === "prova" ? "#E5484D" : "#1D6FF2" }} />
                <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{e.title}</p><p className="text-xs" style={{ color: "var(--muted)" }}>{fmtDateBR(e.dateISO)}{e.time ? ` · ${e.time}` : ""} · {e.type}{e.origin === "sugestao_ia" ? " · sugestão da IA" : ""}</p></div>
                <button onClick={() => deleteEvent(e.id)} aria-label={`Excluir ${e.title}`} className="shrink-0 rounded-full bg-[#FDECEC] px-2.5 py-1.5 text-xs font-black text-[#E5484D]">Excluir</button>
              </div>
            ))}
          </div>
        )}
        {past.length > 0 && (
          <div className="mt-2">
            <button onClick={() => setShowPast(!showPast)} className="text-xs font-bold text-[#1D6FF2]">{showPast ? "Esconder eventos passados" : `Ver eventos passados (${past.length})`}</button>
            {showPast && (
              <div className="mt-2 space-y-2" style={{ opacity: 0.65 }}>
                {past.map((e) => (
                  <div key={e.id} className="card flex items-center gap-3 p-3">
                    <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: "#9AA7BD" }} />
                    <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{e.title}</p><p className="text-xs" style={{ color: "var(--muted)" }}>{fmtDateBR(e.dateISO)} · {e.type}</p></div>
                    <button onClick={() => deleteEvent(e.id)} aria-label={`Excluir ${e.title}`} className="shrink-0 rounded-full bg-[#FDECEC] px-2.5 py-1.5 text-xs font-black text-[#E5484D]">Excluir</button>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      <section className="card p-4">
        <h3 className="text-base font-black">Lembretes</h3>
        <p className="text-xs" style={{ color: "var(--muted)" }}>Os lembretes ainda não enviam notificações — estas opções só guardam sua preferência. Por enquanto, confira a agenda acima antes de cada entrega e prova. Avisar antes de:</p>
        {([["d3", "3 dias antes"], ["d1", "1 dia antes"], ["h2", "2 horas antes"]] as const).map(([key, label]) => (
          <label key={key} className="mt-2 flex items-center justify-between text-sm font-bold">
            {label}
            <input type="checkbox" checked={state.reminders[key]} onChange={(e) => update((s) => ({ ...s, reminders: { ...s.reminders, [key]: e.target.checked } }))} className="h-5 w-5 accent-[#1D6FF2]" />
          </label>
        ))}
      </section>

      <section className="card p-4">
        <h3 className="text-base font-black">Plano semanal</h3>
        <div className="mt-2 space-y-2">
          {state.plan.map((p) => (
            <label key={p.id} className="flex items-start gap-2 text-sm">
              <input type="checkbox" checked={p.done} onChange={(e) => update((s) => ({ ...s, plan: s.plan.map((x) => (x.id === p.id ? { ...x, done: e.target.checked } : x)) }))} className="mt-0.5 h-5 w-5 shrink-0 accent-[#1FA36B]" />
              <span style={{ textDecoration: p.done ? "line-through" : "none", opacity: p.done ? 0.6 : 1 }}>
                <span className="block font-bold">{p.title}</span>
                <span className="text-xs" style={{ color: "var(--muted)" }}>{fmtDayMonth(p.dateISO)}</span>
              </span>
            </label>
          ))}
        </div>
        {state.plan.length === 0 && <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum item no plano desta semana.</p>}
        <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Grade de aulas: seg a sex, a partir das 7h30. Quando a semana vencer, o plano é gerado de novo a partir de hoje.</p>
      </section>
    </div>
  );
}

/* ---------------- Estudar ---------------- */
function StudyTab({ state, update, topic, setTopic, mode, setMode, say, onActivity }: {
  state: AppState; update: (fn: (s: AppState) => AppState) => void;
  topic: string; setTopic: (v: string) => void;
  mode: "quiz" | "flash" | "discursiva" | "simulado" | "mapa" | "tutor";
  setMode: (v: "quiz" | "flash" | "discursiva" | "simulado" | "mapa" | "tutor") => void;
  say: (m: string) => void; onActivity: () => void;
}) {
  const topicObj = state.topics.find((t) => t.id === topic) || state.topics[0];
  // Conteúdo pronto só existe para os 3 assuntos de exemplo. Para qualquer
  // outro assunto (ex.: turma real sincronizada), NÃO cair no quiz de outro
  // assunto — mostrar que ainda não há conteúdo pronto.
  const quizFor = topic === "divisao" ? QUIZ_DIVISAO : topic === "genetica" ? QUIZ_GENETICA : topic === "funcoes" ? QUIZ_FUNCOES : null;
  const flashFor = topic === "divisao" ? FLASH_DIVISAO : topic === "genetica" ? FLASH_GENETICA : topic === "funcoes" ? FLASH_FUNCOES : null;
  const hasOwnContent = quizFor !== null;
  const isDivisao = topic === "divisao";
  const [activityId, setActivityId] = useState("");
  const realAssignments = state.assignments.filter((a) => a.id.startsWith("sync-"));
  const chosenActivity = realAssignments.find((a) => a.id === activityId) || null;
  // Sem assuntos (ex.: dados de exemplo removidos após a sincronização e
  // nenhuma matéria real mapeada ainda) — não quebrar a aba.
  if (!topicObj) {
    return (
      <div className="space-y-3">
        <h2 className="px-1 text-lg font-black">Estudar</h2>
        <p className="card p-4 text-sm leading-relaxed">Nenhum assunto mapeado ainda. Suas turmas reais já estão em <b>Matérias</b> — os quizzes e flashcards de exemplo saíram junto com os dados de demonstração.</p>
      </div>
    );
  }
  return (
    <div className="space-y-3">
      <h2 className="px-1 text-lg font-black">Estudar</h2>
      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        {state.topics.map((t) => (
          <button key={t.id} onClick={() => setTopic(t.id)} className="shrink-0 rounded-full px-4 py-2 text-sm font-bold"
            style={topic === t.id ? { background: "#1D6FF2", color: "#fff" } : { background: "var(--card)", color: "var(--muted)" }}>{t.name}</button>
        ))}
      </div>
      <p className="px-1 text-xs" style={{ color: "var(--muted)" }}>Assunto: <b>{topicObj.name}</b> · {topicObj.mastery === null ? "sem medição" : `${topicObj.mastery}% dominado`} · Fonte: {topicObj.source}</p>

      <div className="no-scrollbar flex gap-2 overflow-x-auto">
        {(["quiz", "flash", "discursiva", "simulado", "mapa", "tutor"] as const).map((m) => (
          <button key={m} onClick={() => setMode(m)} className="shrink-0 rounded-full px-3 py-2 text-xs font-bold capitalize"
            style={mode === m ? { background: "#0F56CE", color: "#fff" } : { background: "var(--card)", color: "var(--muted)" }}>
            {m === "flash" ? "Flashcards" : m === "mapa" ? "Mapa mental" : m === "tutor" ? "Modo Tutor" : m}
          </button>
        ))}
      </div>

      {mode === "quiz" && (hasOwnContent ? <QuizRunner key={topic} title={`Quiz — ${topicObj.name}`} questions={quizFor!} quizKey={topic} state={state} update={update} onFinish={onActivity} /> : <p className="card p-4 text-sm leading-relaxed">Ainda não há quiz pronto para <b>{topicObj.name}</b> — use o resumo/Explique simples abaixo e revise o material da matéria. Os quizzes prontos hoje são os dos assuntos de exemplo (Divisão celular, Genética mendeliana e Funções).</p>)}

      <section className="card p-4">
        <h3 className="text-base font-black">Estudar por atividade real</h3>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>Escolha uma atividade do Classroom: o app gera resumo e exercícios de prática a partir do enunciado e dos materiais — sem dar a resposta pronta da atividade avaliada.</p>
        {realAssignments.length === 0 ? (
          <p className="mt-2 text-sm">Nenhuma atividade real sincronizada ainda. Entre com a conta do Classroom e toque em “Sincronizar agora” na aba Início.</p>
        ) : (
          <>
            <select value={activityId} onChange={(e) => setActivityId(e.target.value)} aria-label="Escolher atividade"
              className="mt-2 min-h-11 w-full rounded-xl border px-3 py-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }}>
              <option value="">Escolha uma atividade…</option>
              {realAssignments.map((a) => <option key={a.id} value={a.id}>{subjectName(state, a.subjectId)} — {a.title}</option>)}
            </select>
            {chosenActivity && (
              <div className="mt-3">
                <div className="mb-2 flex items-center gap-2">{statusBadge(chosenActivity, dayISO(new Date()))}<span className="text-xs" style={{ color: "var(--muted)" }}>{chosenActivity.dueLabel}{chosenActivity.assignedGrade !== null && chosenActivity.assignedGrade !== undefined ? ` · Nota: ${chosenActivity.assignedGrade}` : ""}</span></div>
                <ActivityStudyView a={chosenActivity} state={state} />
              </div>
            )}
          </>
        )}
      </section>
      {mode === "simulado" && <QuizRunner key="simulado" title="Simulado misto — Biologia + Matemática" questions={SIMULADO} quizKey="simulado" state={state} update={update} onFinish={onActivity} timed seconds={20 * 60} />}
      {mode === "flash" && (hasOwnContent ? <FlashDeck key={topic} cards={flashFor!} say={say} /> : <p className="card p-4 text-sm leading-relaxed">Ainda não há flashcards prontos para <b>{topicObj.name}</b> — use o resumo/Explique simples abaixo e revise o material da matéria.</p>)}
      {mode === "discursiva" && (isDivisao ? <Discursiva /> : <p className="card p-4 text-sm">A discursiva guiada está disponível para <b>Divisão celular</b>. Escolha esse assunto acima.</p>)}
      {mode === "mapa" && (isDivisao ? <MindMap node={MINDMAP_DIVISAO} /> : <p className="card p-4 text-sm">O mapa mental está disponível para <b>Divisão celular</b>. Escolha esse assunto acima.</p>)}
      {mode === "tutor" && (isDivisao ? <Tutor /> : <p className="card p-4 text-sm">O modo Tutor guiado está disponível para <b>Divisão celular</b>. Escolha esse assunto acima.</p>)}

      <section className="card p-4">
        <h3 className="text-base font-black">Explique simples</h3>
        <p className="mt-1 text-sm leading-relaxed">{EXPLIQUE_SIMPLES[topic] || `Ainda não há um resumo simples pronto para ${topicObj.name}. Revise o material da matéria em Matérias → Materiais e volte aqui depois da próxima sincronização.`}</p>
      </section>
      <section className="card p-4">
        <h3 className="text-base font-black">Ajuda com atividade</h3>
        <p className="mt-1 text-sm leading-relaxed">Posso explicar o enunciado e orientar os passos — <b>sem dar a resposta pronta</b> de atividade avaliativa. Exemplo: na Lista 4, primeiro identifique o que a questão pede (valor de f(x)? raiz? gráfico?), depois aplique a definição de função afim e confira com um exemplo parecido do livro.</p>
      </section>
    </div>
  );
}

function QuizRunner({ title, questions, quizKey, state, update, timed, seconds, onFinish }: {
  title: string; questions: QuizQ[]; quizKey: string; state: AppState;
  update: (fn: (s: AppState) => AppState) => void; timed?: boolean; seconds?: number;
  onFinish?: () => void;
}) {
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);
  const [left, setLeft] = useState(seconds || 0);
  const total = questions.length;
  const q = questions[idx];
  const bestRecorded = useRef(false);
  const recordBest = (finalScore: number) => {
    if (bestRecorded.current) return;
    bestRecorded.current = true;
    update((s) => ({ ...s, quizBest: { ...s.quizBest, [quizKey]: Math.max(s.quizBest[quizKey] || 0, finalScore) } }));
    onFinish?.();
  };
  useEffect(() => {
    if (!timed || done) return;
    const t = setInterval(() => setLeft((v) => Math.max(0, v - 1)), 1000);
    return () => clearInterval(t);
  }, [timed, done]);
  // Tempo esgotado: encerrar e gravar o melhor resultado com o placar atual
  // (fora do updater de setLeft — nunca chamar setDone dentro dele).
  useEffect(() => {
    if (timed && left === 0 && !done) {
      recordBest(score);
      setDone(true);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [timed, left, done]);
  const best = state.quizBest[quizKey];
  const pick = (i: number) => {
    if (picked !== null) return;
    setPicked(i);
    if (i === q.answer) setScore((s) => s + 1);
  };
  const next = () => {
    if (idx + 1 >= total) {
      // pick() já somou o acerto da questão atual ao score — usar o score
      // como está (somar de novo aqui inflava 10/10 para 11/10).
      recordBest(score);
      setDone(true);
    } else { setIdx(idx + 1); setPicked(null); }
  };
  const restart = () => { setIdx(0); setPicked(null); setScore(0); setDone(false); setLeft(seconds || 0); };
  if (done) {
    const finalScore = score;
    return (
      <div className="card p-4 text-center">
        <p className="text-4xl font-black">{finalScore}/{total}</p>
        <p className="mt-1 text-sm font-bold">{finalScore === total ? "Perfeito! 🎉" : finalScore >= total * 0.7 ? "Muito bem! Continue revisando os pontos fracos." : "Vale revisar o material e tentar de novo."}</p>
        {best !== undefined && <p className="text-xs" style={{ color: "var(--muted)" }}>Melhor resultado neste quiz: {best}/{total}</p>}
        <button onClick={restart} className="btn-primary mt-3 rounded-full px-5 py-2 text-sm font-black text-white">Refazer</button>
      </div>
    );
  }
  return (
    <div className="card p-4">
      <div className="flex items-center justify-between">
        <p className="text-xs font-black" style={{ color: "var(--muted)" }}>{title}</p>
        {timed && <span className="rounded-full bg-[#FDECEC] px-2 py-1 text-xs font-black text-[#E5484D]">⏱ {Math.floor(left / 60)}:{String(left % 60).padStart(2, "0")}</span>}
      </div>
      <p className="mt-1 text-xs font-bold">Questão {idx + 1} de {total} · Acertos: {score}</p>
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#E4E8F0]"><div className="h-full bg-[#1D6FF2]" style={{ width: `${((idx + 1) / total) * 100}%` }} /></div>
      <p className="mt-3 text-[15px] font-bold leading-snug">{q.q}</p>
      <div className="mt-3 space-y-2">
        {q.options.map((opt, i) => {
          const isRight = picked !== null && i === q.answer;
          const isWrongPick = picked === i && i !== q.answer;
          return (
            <button key={i} onClick={() => pick(i)} disabled={picked !== null}
              className="w-full rounded-xl border p-3 text-left text-sm font-semibold"
              style={{ borderColor: isRight ? "#1FA36B" : isWrongPick ? "#E5484D" : "var(--border)", background: isRight ? "#E6F7EE" : isWrongPick ? "#FDECEC" : "transparent" }}>
              <b>{String.fromCharCode(65 + i)}.</b> {opt} {isRight ? " ✓" : isWrongPick ? " ✗" : ""}
            </button>
          );
        })}
      </div>
      {picked !== null && (
        <div className="mt-3 rounded-xl bg-[#F3F5FA] p-3 dark:bg-[#0f1420]">
          <p className="text-sm font-bold">{picked === q.answer ? "Isso! Resposta certa." : "Ainda não — veja a explicação:"}</p>
          <p className="mt-1 text-sm">{q.explanation}</p>
          <p className="mt-1 text-xs font-bold" style={{ color: "var(--muted)" }}>Fonte: {q.source}</p>
          <button onClick={next} className="btn-primary mt-3 rounded-full px-5 py-2 text-sm font-black text-white">{idx + 1 >= total ? "Ver resultado" : "Próxima questão"}</button>
        </div>
      )}
    </div>
  );
}

function FlashDeck({ cards, say }: { cards: Flashcard[]; say: (m: string) => void }) {
  const [idx, setIdx] = useState(0);
  const [flipped, setFlipped] = useState(false);
  const [right, setRight] = useState(0);
  const [wrong, setWrong] = useState(0);
  const [done, setDone] = useState(false);
  const card = cards[idx];
  const mark = (ok: boolean) => {
    if (ok) setRight((v) => v + 1); else setWrong((v) => v + 1);
    if (idx + 1 >= cards.length) setDone(true);
    else { setIdx(idx + 1); setFlipped(false); }
  };
  if (done) return (
    <div className="card p-4 text-center">
      <p className="text-2xl font-black">Fim do baralho!</p>
      <p className="mt-1 text-sm font-bold">✅ Acertei: {right} · ❌ Errei: {wrong}</p>
      <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>Dica: refaça amanhã os cartões que você errou — repetição espaçada simples.</p>
      <button onClick={() => { setIdx(0); setFlipped(false); setRight(0); setWrong(0); setDone(false); }} className="btn-primary mt-3 rounded-full px-5 py-2 text-sm font-black text-white">Recomeçar</button>
    </div>
  );
  return (
    <div className="card p-4">
      <p className="text-xs font-bold" style={{ color: "var(--muted)" }}>Flashcard {idx + 1} de {cards.length} · ✅ {right} · ❌ {wrong}</p>
      <button onClick={() => setFlipped(!flipped)} className="mt-3 flex min-h-40 w-full flex-col items-center justify-center rounded-[18px] border p-4 text-center"
        style={{ borderColor: "var(--border)", background: flipped ? "#EAF1FE" : "transparent" }}>
        <span className="text-[11px] font-black tracking-widest" style={{ color: "var(--muted)" }}>{flipped ? "VERSO — toque para ver a frente" : "FRENTE — toque para virar"}</span>
        <span className="mt-2 text-base font-bold leading-snug">{flipped ? card.back : card.front}</span>
      </button>
      {flipped && (
        <div className="mt-3 flex gap-2">
          <button onClick={() => mark(false)} className="flex-1 rounded-full bg-[#FDECEC] py-2.5 text-sm font-black text-[#E5484D]">❌ Errei</button>
          <button onClick={() => mark(true)} className="flex-1 rounded-full bg-[#E6F7EE] py-2.5 text-sm font-black text-[#1FA36B]">✅ Acertei</button>
        </div>
      )}
      {!flipped && <p className="mt-2 text-center text-xs" style={{ color: "var(--muted)" }}>Vire o cartão e só então marque Acertei ou Errei.</p>}
    </div>
  );
}

function Discursiva() {
  const [text, setText] = useState("");
  const [checked, setChecked] = useState<boolean[] | null>(null);
  const keywords: string[][] = [
    ["duplic", "fase s", "copia"],
    ["condens", "prófase", "profase"],
    ["alinh", "metáfase", "metafase", "equatorial"],
    ["separ", "anáfase", "anafase", "cromátide", "cromatide"],
    ["telófase", "telofase", "citocinese", "idêntic", "identic"],
  ];
  const check = () => {
    const low = text.toLowerCase();
    setChecked(keywords.map((ks) => ks.some((k) => low.includes(k))));
  };
  return (
    <div className="card p-4">
      <p className="text-sm font-bold leading-snug">{DISCURSIVA_DIVISAO.question}</p>
      <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>{DISCURSIVA_DIVISAO.note}</p>
      <textarea value={text} onChange={(e) => setText(e.target.value)} rows={5} placeholder="Escreva sua resposta aqui..."
        className="mt-3 w-full rounded-xl border p-3 text-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }} />
      <button onClick={check} disabled={text.trim().length < 10} className="btn-primary mt-2 rounded-full px-5 py-2 text-sm font-black text-white disabled:opacity-50">Corrigir por pontos</button>
      {checked && (
        <div className="mt-3 space-y-1.5">
          <p className="text-sm font-black">Pontos esperados ({checked.filter(Boolean).length}/5):</p>
          {DISCURSIVA_DIVISAO.checkpoints.map((c, i) => (
            <p key={i} className="text-sm">{checked[i] ? "✅" : "⬜"} {c}</p>
          ))}
          <p className="text-xs" style={{ color: "var(--muted)" }}>Os pontos sem marca são o que falta incluir — reescreva sua resposta com eles, sem copiar uma resposta pronta.</p>
        </div>
      )}
    </div>
  );
}

function MindMap({ node }: { node: MindNode }) {
  const [open, setOpen] = useState(true);
  return (
    <div className="rounded-xl border p-3" style={{ borderColor: "var(--border)" }}>
      <button onClick={() => setOpen(!open)} className="flex w-full items-center justify-between text-left">
        <span className="text-sm font-black">{node.label}</span>
        <span className="text-xs font-bold" style={{ color: "var(--muted)" }}>{node.children ? (open ? "− recolher" : "+ expandir") : ""}</span>
      </button>
      {node.detail && <p className="mt-0.5 text-xs" style={{ color: "var(--muted)" }}>{node.detail}</p>}
      {open && node.children && <div className="ml-3 mt-2 space-y-2 border-l-2 pl-3" style={{ borderColor: "#1D6FF2" }}>{node.children.map((c, i) => <MindMap key={i} node={c} />)}</div>}
    </div>
  );
}

function Tutor() {
  const [step, setStep] = useState(0);
  const [answer, setAnswer] = useState("");
  const [showHint, setShowHint] = useState(false);
  const [replies, setReplies] = useState<string[]>([]);
  const [warn, setWarn] = useState("");
  const cur = TUTOR_DIVISAO[step];
  const finished = replies.length >= TUTOR_DIVISAO.length;
  const send = () => {
    if (answer.trim().length < 2) { setWarn("Escreva ao menos uma tentativa — mesmo curta — antes de avançar."); return; }
    setWarn("");
    setReplies([...replies, answer.trim()]);
    setAnswer(""); setShowHint(false);
    if (step + 1 < TUTOR_DIVISAO.length) setStep(step + 1);
  };
  return (
    <div className="card p-4">
      <p className="text-xs font-black" style={{ color: "var(--muted)" }}>MODO TUTOR — perguntas guiadas · o tutor nunca dá a resposta pronta</p>
      <p className="mt-2 text-sm font-black">{cur.step}</p>
      <p className="mt-1 text-[15px] font-bold leading-snug">{cur.prompt}</p>
      <div className="mt-3 flex gap-2">
        <input value={answer} onChange={(e) => setAnswer(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} placeholder="Sua resposta..."
          className="min-w-0 flex-1 rounded-xl border px-3 py-2 text-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }} />
        <button onClick={send} className="btn-primary shrink-0 rounded-xl px-4 py-2 text-sm font-black text-white">Responder</button>
      </div>
      {warn && <p className="mt-2 text-xs font-bold text-[#E5484D]">{warn}</p>}
      <button onClick={() => setShowHint(!showHint)} className="mt-2 text-xs font-bold text-[#1D6FF2]">{showHint ? "Esconder dica" : "💡 Preciso de uma dica"}</button>
      {showHint && <p className="mt-1 rounded-xl bg-[#FFF3D6] p-2 text-sm text-[#8A5A00]">Dica: {cur.hint}</p>}
      {replies.length > 0 && (
        <div className="mt-3 space-y-1.5">
          <p className="text-xs font-black" style={{ color: "var(--muted)" }}>Suas respostas ({replies.length}/{TUTOR_DIVISAO.length}):</p>
          {replies.map((r, i) => <p key={i} className="text-sm"><b>Passo {i + 1}:</b> {r}</p>)}
          <p className="text-xs" style={{ color: "var(--muted)" }}>{finished ? "Parabéns — você percorreu todo o raciocínio com respostas em todos os passos! Revise com o quiz." : "Continue: o próximo passo depende do que você acabou de pensar."}</p>
        </div>
      )}
    </div>
  );
}

/* ---------------- Perfil ---------------- */
function ProfileTab({ state, update, exportData, wipeAll, removeDemo, showConnect, setShowConnect, auth, syncing, syncInfo, onLogin, onSync, onLogout }: {
  state: AppState; update: (fn: (s: AppState) => AppState) => void;
  exportData: () => void; wipeAll: () => void; removeDemo: () => void; showConnect: boolean; setShowConnect: (v: boolean) => void;
  auth: AuthStatus | null; syncing: boolean; syncInfo: SyncResult | null;
  onLogin: () => void; onSync: () => void; onLogout: () => void;
}) {
  const [syncStatus, setSyncStatus] = useState<string>("");
  const checkSync = async () => {
    try {
      const r = await fetch("/api/sync");
      const j = await r.json();
      const modeLabel = j.mode === "demo" ? "Modo demonstração" : j.mode === "connected" ? "Conectado" : j.mode === "configured" ? "Configurado — login pendente" : String(j.mode || "");
      const last = j.lastSync ? relTime(j.lastSync) : "nunca";
      setSyncStatus(`${modeLabel} — ${j.message || ""} Última sincronização: ${last}.`);
    } catch { setSyncStatus("Não foi possível consultar o status de sincronização."); }
  };
  return (
    <div className="space-y-3">
      <h2 className="px-1 text-lg font-black">Perfil</h2>
      <section className="card p-4">
        <p className="text-base font-black">{auth?.connected && auth.email ? auth.email : "Conta do Classroom"}</p>
        {auth?.connected ? (
          <>
            <p className="mt-1 inline-block rounded-full bg-[#E6F7EE] px-3 py-1 text-xs font-black text-[#1FA36B]">✅ Conectado como {auth.email}</p>
            <p className="mt-2 text-sm">Última sincronização: {auth.lastSync ? relTime(auth.lastSync) : "ainda não sincronizado"}{syncInfo ? ` · ${syncInfo.totalCourses} turma(s), ${syncInfo.totalActivities} atividade(s)` : ""}</p>
            {syncInfo && syncInfo.courses.length > 0 && (
              <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>Turmas: {syncInfo.courses.map((c) => c.name).join(", ")}</p>
            )}
            <div className="mt-3 flex gap-2">
              <button onClick={onSync} disabled={syncing} className="btn-primary min-h-11 flex-1 rounded-full px-4 py-2 text-sm font-black text-white disabled:opacity-50">{syncing ? "Sincronizando..." : "🔄 Sincronizar agora"}</button>
              <button onClick={onLogout} className="min-h-11 rounded-full border px-4 py-2 text-sm font-bold" style={{ borderColor: "var(--border)" }}>Sair</button>
            </div>
          </>
        ) : (
          <>
            <p className="mt-1 inline-block rounded-full bg-[#FFF3D6] px-3 py-1 text-xs font-black text-[#8A5A00]">Não conectado — modo demonstração</p>
            <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>Os dados exibidos são de exemplo, para testar o app. Nada aqui veio do seu Classroom de verdade.</p>
            <button onClick={onLogin} disabled={auth === null} className="btn-primary mt-3 min-h-11 w-full rounded-full px-4 py-2.5 text-sm font-black text-white disabled:opacity-50">{auth === null ? "Carregando…" : "Entrar com a conta Google"}</button>
            {auth && !auth.googleConfigured && (
              <p className="mt-2 text-xs font-bold text-[#8A5A00]">⚠️ As credenciais do Google ainda não foram configuradas. Siga o passo a passo abaixo — o login real só funciona depois disso.</p>
            )}
          </>
        )}
        <p className="mt-2 text-sm">🔥 Sequência: {computeStreak(state)} dia(s) seguidos de uso real (plano concluído ou quiz finalizado).</p>
        <button onClick={checkSync} className="mt-2 rounded-full border px-3 py-1.5 text-xs font-bold" style={{ borderColor: "var(--border)" }}>Verificar status da sincronização</button>
        {syncStatus && <p className="mt-2 text-xs">{syncStatus}</p>}
      </section>

      <section className="card p-4">
        <h3 className="text-base font-black">Conectar ao Classroom</h3>
        {!showConnect ? (
          <>
            <p className="mt-1 text-sm">Sincronização real: <b>{auth?.connected ? "ATIVA — você está conectado" : "ainda NÃO ativa"}</b>. {auth?.connected ? "Suas turmas e atividades reais já estão sendo importadas." : "Siga o passo a passo para ligar a sincronização só do Classroom."}</p>
            <button onClick={() => setShowConnect(true)} className="btn-primary mt-3 rounded-full px-4 py-2 text-sm font-black text-white">Ver passos para conectar</button>
          </>
        ) : (
          <div className="mt-2 space-y-2 text-sm leading-relaxed">
            <p className="font-bold">Passo a passo resumido — só Google Classroom:</p>
            <ol className="list-decimal space-y-1 pl-5">
              <li>No <b>Google Cloud Console</b> (console.cloud.google.com), crie um projeto e ative <b>apenas a Classroom API</b> (Drive API é opcional, só para baixar anexos).</li>
              <li>Configure a <b>tela de consentimento OAuth em modo de teste</b> e cadastre o seu e-mail da conta Google como <b>usuário de teste</b> — isso dispensa a verificação do Google para uso pessoal. Em <b>Google Auth Platform → Acesso a dados</b>, adicione também os escopos de identidade <code>openid</code>, <code>email</code> e <code>profile</code> — sem eles o Google não devolve o seu e-mail e o login falha.</li>
              <li>Crie credenciais <b>OAuth 2.0 — Aplicativo da Web</b>: origem autorizada <code>https://estuda-micaelmarques380-3161s-projects.vercel.app</code> e redirecionamento <code>https://estuda-micaelmarques380-3161s-projects.vercel.app/api/auth/google/callback</code>.</li>
              <li>Copie o <b>Client ID</b> e o <b>Client Secret</b> e gere a <code>ENCRYPTION_KEY</code> (32 bytes em base64).</li>
              <li>No Vercel (projeto <b>estuda-</b> → Settings → Environment Variables, Production), preencha <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code>, <code>GOOGLE_REDIRECT_URI</code> e <code>ENCRYPTION_KEY</code>. Não há NextAuth nem provedor de IA neste app — não configure <code>NEXTAUTH_URL</code>, <code>AI_PROVIDER</code> nem <code>AI_API_KEY</code>. O Supabase é opcional e fica pendente de propósito (ver README) — sem ele, a sessão fica no cookie seguro do navegador.</li>
              <li>Faça o <b>redeploy</b> no Vercel para as variáveis valerem.</li>
              <li>Volte aqui e toque em <b>Entrar com a conta Google</b>, escolha a <b>conta do Classroom</b> (a mesma que abre suas turmas em classroom.google.com) e aceite os <b>9 escopos de leitura</b> (3 de identidade + 6 do Classroom).</li>
              <li>Confirme a primeira sincronização e confira se as turmas e atividades apareceram.</li>
            </ol>
            <p className="text-sm"><b>Escopos pedidos (só leitura — 9 no total):</b> identidade: <code>openid</code>, <code>email</code>, <code>profile</code> (só para saber qual conta entrou); Classroom: classroom.courses.readonly, classroom.coursework.me.readonly, classroom.courseworkmaterials.readonly, classroom.announcements.readonly, classroom.topics.readonly, classroom.student-submissions.me.readonly.</p>
            <p className="text-sm"><b>O que o app lê:</b> turmas, atividades, materiais, avisos e suas entregas/notas. <b>O que NUNCA faz:</b> publicar, entregar ou alterar nada no Classroom.</p>
            <p className="rounded-xl bg-[#FDECEC] p-3 text-sm font-semibold text-[#8A1F22]">⚠️ Se der “acesso bloqueado” ou “app não verificado” (erro 403): o Google recusou o acesso — confira se a conta é a mesma do Classroom. Se continuar bloqueado, peça liberação para apps externos ou use o modo manual por upload de arquivos.</p>
            <p className="text-sm"><b>Alternativa sem conexão:</b> modo manual — envie PDFs e fotos do caderno na Biblioteca de cada matéria.</p>
            <a href="https://github.com/Micael07/estuda-/blob/main/COMO_SINCRONIZAR_CLASSROOM.md" target="_blank" rel="noreferrer" className="font-bold text-[#1D6FF2]">📄 Guia completo: COMO_SINCRONIZAR_CLASSROOM.md</a>
            <div className="flex flex-wrap gap-2 pt-1">
              <button onClick={onLogin} disabled={auth === null} className="btn-primary min-h-11 rounded-full px-4 py-2 text-sm font-black text-white disabled:opacity-50">{auth === null ? "Carregando…" : "Entrar com a conta Google"}</button>
              <button onClick={() => setShowConnect(false)} className="rounded-full border px-4 py-2 text-xs font-bold" style={{ borderColor: "var(--border)" }}>Esconder passos</button>
            </div>
            <p className="text-xs" style={{ color: "var(--muted)" }}>Sem credenciais configuradas, o login abre este passo a passo em vez de um erro seco — a conexão nunca é inventada.</p>
          </div>
        )}
      </section>

      <section className="card space-y-3 p-4">
        <h3 className="text-base font-black">Configurações</h3>
        <label className="flex items-center justify-between text-sm font-bold">Modo escuro
          <input type="checkbox" checked={state.dark} onChange={(e) => update((s) => ({ ...s, dark: e.target.checked }))} className="h-5 w-5 accent-[#1D6FF2]" />
        </label>
        <label className="flex items-center justify-between gap-2 text-sm font-bold">Resumo diário
          <input type="time" value={state.dailySummaryTime} onChange={(e) => update((s) => ({ ...s, dailySummaryTime: e.target.value }))} className="rounded-lg border px-2 py-1 text-sm" style={{ borderColor: "var(--border)", background: "var(--card)" }} />
        </label>
        <p className="text-xs" style={{ color: "var(--muted)" }}>O resumo do dia é mostrado ao abrir o app, a partir das suas entregas e provas. Não há envio automático às {state.dailySummaryTime} — esse horário é só uma preferência guardada, pois o app ainda não envia notificações.</p>
      </section>

      <section className="card space-y-2 p-4">
        <h3 className="text-base font-black">Seus dados</h3>
        <button onClick={exportData} className="w-full rounded-full border px-4 py-2.5 text-sm font-bold" style={{ borderColor: "var(--border)" }}>⬇️ Exportar dados (JSON)</button>
        {hasDemoData(state) && (
          <>
            <button onClick={removeDemo} disabled={!hasRealSubjects(state)} className="w-full rounded-full border px-4 py-2.5 text-sm font-bold disabled:opacity-50" style={{ borderColor: "var(--border)" }}>🧹 Remover dados de exemplo</button>
            {hasRealSubjects(state) ? (
              <p className="text-xs" style={{ color: "var(--muted)" }}>Remove só as matérias de demonstração (Biologia, Matemática, Português e História de exemplo) e seus itens. Seus arquivos enviados NÃO são apagados — passam para a primeira turma real. Suas turmas reais do Classroom não são afetadas. Após a sincronização, os exemplos já saem sozinhos.</p>
            ) : (
              <p className="text-xs font-bold text-[#8A5A00]">Para remover os exemplos, sincronize primeiro: sem nenhuma turma real, o app ficaria vazio. Entre com a conta do Classroom e toque em “Sincronizar agora”.</p>
            )}
          </>
        )}
        <button onClick={wipeAll} className="w-full rounded-full bg-[#FDECEC] px-4 py-2.5 text-sm font-black text-[#E5484D]">🗑️ Apagar tudo</button>
        <p className="text-xs" style={{ color: "var(--muted)" }}>Apagar tudo remove os dados deste aparelho (localStorage), encerra a sessão do Google e recarrega a demonstração. Nada é enviado ao Classroom.</p>
      </section>

      <section className="card p-4">
        <h3 className="text-base font-black">Sobre e privacidade</h3>
        <p className="mt-1 text-sm leading-relaxed">Estuda+ só lê o Classroom — nunca publica, entrega ou altera nada em seu nome. Escopos de leitura apenas. Em modo demonstração, nenhum dado sai do seu aparelho.</p>
        <p className="mt-2 text-sm leading-relaxed"><b>Entrega de atividades:</b> o app não envia a entrega pela API — isso exigiria um escopo de escrita e novo consentimento. Para entregar, use o botão “Entregar no Classroom” no cartão da atividade e entregue no navegador; depois toque em “Sincronizar agora” e o status vira “Entregue”.</p>
        <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>Versão 1.4.0 · Produção (Next.js) · PWA instalável · Login Google (só Classroom)</p>
      </section>
    </div>
  );
}
