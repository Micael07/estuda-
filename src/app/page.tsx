"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import {
  AppState, CalEvent, COLOR_OPTIONS, DISCURSIVA_DIVISAO, EXPLIQUE_SIMPLES,
  FLASH_DIVISAO, FLASH_FUNCOES, FLASH_GENETICA, Flashcard, MINDMAP_DIVISAO,
  MindNode, QUIZ_DIVISAO, QUIZ_FUNCOES, QUIZ_GENETICA, QuizQ, SIMULADO,
  STORAGE_KEY, MAX_UPLOAD_BYTES, TUTOR_DIVISAO, buildSeed, dayISO, addDays,
  fmtDateBR, fmtDayMonth,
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
  dueDate: { year: number; month: number; day: number } | null;
  maxPoints: number | null;
}
interface SyncResult {
  ok: boolean;
  courses: { id: string; name: string; section?: string }[];
  totalCourses: number;
  totalActivities: number;
  totalMaterials: number;
  totalAnnouncements: number;
  activities: SyncActivity[];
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

/** Remove as 4 matérias de exemplo e TODOS os itens de exemplo ligados a
 * elas (assuntos, atividades, eventos, avisos, arquivos e plano semanal).
 * Preserva tudo o que for real (cls-/sync-/ev-sync-/i-sync-) e qualquer
 * matéria/atividade criada manualmente pelo usuário. Itens sincronizados
 * que porventura ainda apontem para uma matéria de exemplo (caso de quem
 * sincronizou antes desta correção e renomeou a matéria) são transferidos
 * para a primeira matéria restante, para não ficarem órfãos. */
function removeDemoData(s: AppState): AppState {
  const demo = new Set(DEMO_SUBJECT_IDS);
  const remaining = s.subjects.filter((x) => !demo.has(x.id));
  const fallbackSubject = remaining[0]?.id;
  const reassign = (subjectId: string) =>
    demo.has(subjectId) && fallbackSubject ? fallbackSubject : subjectId;
  return {
    ...s,
    subjects: remaining,
    topics: s.topics.filter((t) => !DEMO_TOPIC_IDS.includes(t.id) && !demo.has(t.subjectId)),
    assignments: s.assignments
      .filter((a) => !DEMO_ASSIGNMENT_IDS.includes(a.id) && !(demo.has(a.subjectId) && !a.id.startsWith("sync-")))
      .map((a) => (demo.has(a.subjectId) ? { ...a, subjectId: reassign(a.subjectId) } : a)),
    events: s.events.filter((e) => !DEMO_EVENT_IDS.includes(e.id)),
    inbox: s.inbox
      .filter((i) => !DEMO_INBOX_IDS.includes(i.id) && !(demo.has(i.subjectId) && !i.id.startsWith("i-sync-")))
      .map((i) => (demo.has(i.subjectId) ? { ...i, subjectId: reassign(i.subjectId) } : i)),
    files: s.files.filter((f) => !demo.has(f.subjectId)),
    plan: s.plan.filter((p) => !DEMO_PLAN_IDS.includes(p.id)),
  };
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
    // Deduplica só contra outras atividades sincronizadas (nunca contra os
    // exemplos: uma atividade real pode ter o mesmo título de uma de exemplo).
    if (assignments.some((x) => x.id === `sync-${a.id}`)) return;
    if (assignments.some((x) => x.id.startsWith("sync-") && x.title === a.title)) return;
    const subjectId = courseToSubject.get(a.courseId) || subjects[0]?.id || "bio";
    const dueISO = a.dueDate
      ? `${a.dueDate.year}-${String(a.dueDate.month).padStart(2, "0")}-${String(a.dueDate.day).padStart(2, "0")}`
      : dayISO(addDays(new Date(), 7));
    const dueLabel = dueISO === dayISO(new Date()) ? "hoje, 23:59" : `até ${fmtDateBR(dueISO)}`;
    assignments.push({ id: `sync-${a.id}`, subjectId, title: a.title, dueISO: `${dueISO}T23:59`, dueLabel });
    if (!events.some((e) => e.id === `ev-sync-${a.id}` || (e.id.startsWith("ev-sync-") && e.title === a.title))) {
      events.push({ id: `ev-sync-${a.id}`, title: a.title, dateISO: dueISO, time: "23:59", type: "entrega", origin: "classroom" });
    }
  });
  const firstSubject = courseToSubject.values().next().value || subjects[0]?.id || "bio";
  const inbox = [
    { id: `i-sync-${r.lastSync}`, subjectId: firstSubject, kind: "aviso" as const, title: "Classroom sincronizado", text: `${r.totalCourses} turma(s), ${r.totalActivities} atividade(s), ${r.totalMaterials} material(is) e ${r.totalAnnouncements} aviso(s) importados do Google Classroom.`, timeISO: new Date().toISOString(), read: false },
    ...inboxBase,
  ];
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

  const update = (fn: (s: AppState) => AppState) => setState((prev) => fn(prev));
  const say = (msg: string) => { setToast(msg); setTimeout(() => setToast(""), 3000); };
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
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) setState(JSON.parse(raw) as AppState);
      const syncRaw = localStorage.getItem(SYNC_KEY);
      if (syncRaw) setSyncInfo(JSON.parse(syncRaw) as SyncResult);
    } catch { /* seed de demonstração permanece */ }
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
      say("Você saiu da conta Google.");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loaded) return;
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch { /* armazenamento cheio */ }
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
    update((s) => ({
      ...s,
      suggestionStatus: "confirmed",
      events: [...s.events, { id: "e-hist", title: "Prova de História", dateISO: sug.dateISO, type: "prova", origin: "sugestao_ia" }],
      inbox: s.inbox.map((i) => (i.id === suggestion.id ? { ...i, read: true } : i)),
    }));
    say("Prova de História adicionada à agenda.");
  };
  const ignoreSuggestion = () => {
    update((s) => ({ ...s, suggestionStatus: "ignored" }));
    say("Sugestão ignorada.");
  };

  const exportData = () => {
    const blob = new Blob([JSON.stringify(state, null, 2)], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url; a.download = "estuda-plus-dados.json"; a.click();
    URL.revokeObjectURL(url);
    say("Dados exportados em JSON.");
  };
  const wipeAll = () => {
    if (!window.confirm("Apagar TODOS os dados do Estuda+ neste aparelho? Isso não pode ser desfeito.")) return;
    localStorage.removeItem(STORAGE_KEY);
    setState(buildSeed(new Date()));
    setTab("inicio");
    say("Tudo apagado. Dados de demonstração recarregados.");
  };
  // Remoção manual dos exemplos (para quem sincronizou antes da v1.2.0).
  // NÃO é o "Apagar tudo": não toca nas turmas reais nem nos dados do usuário.
  const removeDemo = () => {
    if (!hasDemoData(state)) { say("Não há dados de exemplo para remover."); return; }
    if (!window.confirm("Remover os dados de exemplo (Biologia, Matemática, Português e História de demonstração, com suas atividades e avisos de exemplo)? Suas turmas reais do Classroom e seus dados não são afetados.")) return;
    update((s) => removeDemoData(s));
    say("Dados de exemplo removidos — agora só as suas turmas reais do Classroom.");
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
    const bioExam = state.events.find((e) => e.type === "prova" && e.title.includes("Biologia"));
    return `${state.assignments.length} entregas até amanhã e prova de Biologia ${bioExam ? fmtDateBR(bioExam.dateISO) : "em breve"}. Sugestão: 25 min de flashcards de divisão celular hoje.`;
  }, [state.assignments, state.events]);

  return (
    <div className="mx-auto min-h-screen w-full max-w-[480px] px-3 pb-28 pt-4" style={{ background: "var(--bg)" }}>
      <header className="mb-3 flex items-center justify-between px-1">
        <div>
          <p className="text-xs font-bold capitalize" style={{ color: "var(--muted)" }}>{todayLong()}</p>
          <h1 className="text-2xl font-black leading-tight">Estuda<span style={{ color: "#1D6FF2" }}>+</span></h1>
        </div>
        <div className="flex items-center gap-2">
          <span className="rounded-full px-2.5 py-1 text-[11px] font-bold" style={{ background: "#FFF3D6", color: "#8A5A00" }}>🔥 {state.streak.length} dias seguidos</span>
          <button onClick={() => update((s) => ({ ...s, dark: !s.dark }))} className="card px-3 py-2 text-sm font-bold" aria-label="Alternar modo escuro">{state.dark ? "☀️" : "🌙"}</button>
        </div>
      </header>

      {tab === "inicio" && (
        <HomeTab state={state} summaryText={summaryText} unread={unread} markRead={markRead} markAllRead={markAllRead}
          goAgenda={() => setTab("agenda")} goStudy={() => { setTab("estudar"); }}
          auth={auth} syncing={syncing} syncInfo={syncInfo} onLogin={doLogin} onSync={() => runSync(false)} />
      )}
      {tab === "materias" && (
        <SubjectsTab state={state} selected={selectedSubject} setSelected={setSelectedSubject} subTab={subTab} setSubTab={setSubTab}
          onUpload={onUpload} renameId={renameId} setRenameId={setRenameId} renameVal={renameVal} setRenameVal={setRenameVal}
          doRename={doRename} mergeFrom={mergeFrom} setMergeFrom={setMergeFrom} mergeTo={mergeTo} setMergeTo={setMergeTo} doMerge={doMerge}
          update={update} say={say} />
      )}
      {tab === "agenda" && (
        <AgendaTab state={state} update={update} suggestion={suggestion} confirmSuggestion={confirmSuggestion}
          ignoreSuggestion={ignoreSuggestion} calMonth={calMonth} setCalMonth={setCalMonth} say={say} />
      )}
      {tab === "estudar" && (
        <StudyTab state={state} update={update} topic={studyTopic} setTopic={setStudyTopic} mode={studyMode} setMode={setStudyMode} say={say} />
      )}
      {tab === "perfil" && (
        <ProfileTab state={state} update={update} exportData={exportData} wipeAll={wipeAll} removeDemo={removeDemo} showConnect={showConnect} setShowConnect={setShowConnect}
          auth={auth} syncing={syncing} syncInfo={syncInfo} onLogin={doLogin} onSync={() => runSync(false)} />
      )}

      {toast && (
        <div className="fixed bottom-24 left-1/2 z-50 -translate-x-1/2 whitespace-nowrap rounded-full bg-black px-4 py-2 text-sm font-bold text-white shadow-lg">{toast}</div>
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
function LoginBanner({ auth, syncing, syncInfo, onLogin, onSync }: {
  auth: AuthStatus | null; syncing: boolean; syncInfo: SyncResult | null;
  onLogin: () => void; onSync: () => void;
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
          <button onClick={onSync} disabled={syncing} className="btn-primary flex-1 rounded-full px-4 py-2 text-sm font-black text-white disabled:opacity-50">
            {syncing ? "Sincronizando turmas..." : "🔄 Sincronizar agora"}
          </button>
          <a href="/api/auth/logout" className="rounded-full border px-4 py-2 text-sm font-bold" style={{ borderColor: "var(--border)" }}>Sair</a>
        </div>
      </section>
    );
  }
  return (
    <section className="card p-4">
      <p className="text-sm font-black">🔐 Entrar com a conta Google (escola)</p>
      <p className="mt-1 text-sm leading-snug" style={{ color: "var(--muted)" }}>
        Você está no modo demonstração. Entre com a conta da escola para trazer suas turmas, atividades e avisos reais do Classroom.
      </p>
      <button onClick={onLogin} className="btn-primary mt-3 w-full rounded-full px-4 py-2.5 text-sm font-black text-white">
        Entrar com a conta Google (escola)
      </button>
      <p className="mt-2 text-[11px]" style={{ color: "var(--muted)" }}>
        Somente leitura: o app nunca publica, entrega ou altera nada no Classroom. Sem credenciais configuradas, o botão abre o passo a passo de conexão.
      </p>
    </section>
  );
}

/* ---------------- Início ---------------- */
function HomeTab({ state, summaryText, unread, markRead, markAllRead, goAgenda, goStudy, auth, syncing, syncInfo, onLogin, onSync }: {
  state: AppState; summaryText: string; unread: number;
  markRead: (id: string) => void; markAllRead: () => void;
  goAgenda: () => void; goStudy: () => void;
  auth: AuthStatus | null; syncing: boolean; syncInfo: SyncResult | null;
  onLogin: () => void; onSync: () => void;
}) {
  return (
    <div className="space-y-3">
      <LoginBanner auth={auth} syncing={syncing} syncInfo={syncInfo} onLogin={onLogin} onSync={onSync} />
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
        <h3 className="mb-2 px-1 text-base font-black">Para entregar</h3>
        <div className="space-y-2">
          {state.assignments.map((a) => (
            <div key={a.id} className="card flex items-center gap-3 p-3">
              <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: subjectColor(state, a.subjectId) }} />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-bold">{a.title}</p>
                <p className="text-xs" style={{ color: "var(--muted)" }}>{subjectName(state, a.subjectId)} · {a.dueLabel}</p>
              </div>
              <span className="shrink-0 rounded-full bg-[#FDECEC] px-2 py-1 text-[11px] font-black text-[#E5484D]">⏰ {a.dueLabel}</span>
            </div>
          ))}
        </div>
      </section>

      <section>
        <div className="mb-2 flex items-center justify-between px-1">
          <h3 className="text-base font-black">Chegou no Classroom {unread > 0 && <span className="ml-1 rounded-full bg-[#E5484D] px-2 py-0.5 text-[11px] text-white">{unread} novo(s)</span>}</h3>
          {unread > 0 && <button onClick={markAllRead} className="text-xs font-bold text-[#1D6FF2]">Marcar tudo como lido</button>}
        </div>
        <p className="mb-2 px-1 text-[11px]" style={{ color: "var(--muted)" }}>{auth?.connected ? "Turmas reais importadas do Classroom — após a sincronização, só ficam as suas turmas reais; os exemplos são removidos." : "Dados de demonstração — não são posts reais do Classroom."}</p>
        <div className="space-y-2">
          {state.inbox.map((item) => (
            <article key={item.id} className="card p-3" style={{ opacity: item.read ? 0.65 : 1 }}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-bold">{item.title}</p>
                  <p className="text-xs" style={{ color: "var(--muted)" }}>{subjectName(state, item.subjectId)} · {relTime(item.timeISO)} · {item.kind}</p>
                  <p className="mt-1 text-sm leading-snug">{item.text}</p>
                  {item.suggestion && <p className="mt-1 rounded-lg bg-[#FFF3D6] p-2 text-xs font-semibold text-[#8A5A00]">🤖 Sugestão da IA: {item.suggestion.title} em {fmtDateBR(item.suggestion.dateISO)} — {item.suggestion.detail}</p>}
                </div>
                {!item.read && <button onClick={() => markRead(item.id)} className="shrink-0 rounded-full bg-[#1D6FF2] px-3 py-1.5 text-xs font-black text-white">Marcar lido</button>}
              </div>
            </article>
          ))}
        </div>
      </section>

      <section className="card p-4">
        <h3 className="text-base font-black">Seu progresso</h3>
        <div className="mt-2 space-y-2">
          {state.topics.map((t) => (
            <div key={t.id}>
              <div className="flex justify-between text-xs font-bold"><span>{t.name}</span><span>{t.mastery === null ? "sem medição" : `${t.mastery}% dominado`}</span></div>
              <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#E4E8F0]"><div className="h-full rounded-full bg-[#1FA36B]" style={{ width: `${t.mastery ?? 0}%` }} /></div>
              <p className="mt-0.5 text-[11px]" style={{ color: "var(--muted)" }}>Fonte: {t.source}</p>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

/* ---------------- Matérias ---------------- */
function SubjectsTab({ state, selected, setSelected, subTab, setSubTab, onUpload, renameId, setRenameId, renameVal, setRenameVal, doRename, mergeFrom, setMergeFrom, mergeTo, setMergeTo, doMerge, update, say }: {
  state: AppState; selected: string | null; setSelected: (v: string | null) => void;
  subTab: "atividades" | "materiais" | "avisos" | "assuntos"; setSubTab: (v: "atividades" | "materiais" | "avisos" | "assuntos") => void;
  onUpload: (subjectId: string, f: File | undefined) => void;
  renameId: string | null; setRenameId: (v: string | null) => void; renameVal: string; setRenameVal: (v: string) => void; doRename: () => void;
  mergeFrom: string | null; setMergeFrom: (v: string | null) => void; mergeTo: string; setMergeTo: (v: string) => void; doMerge: () => void;
  update: (fn: (s: AppState) => AppState) => void; say: (m: string) => void;
}) {
  const subj = state.subjects.find((s) => s.id === selected);
  if (!subj) {
    return (
      <div className="space-y-2">
        <h2 className="px-1 text-lg font-black">Matérias</h2>
        {state.subjects.map((s) => {
          const pend = state.assignments.filter((a) => a.subjectId === s.id).length;
          return (
            <button key={s.id} onClick={() => setSelected(s.id)} className="card flex w-full items-center gap-3 p-3 text-left">
              <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-lg font-black text-white" style={{ background: s.color }}>{s.name[0]}</span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-sm font-bold">{s.name}</span>
                <span className="block text-xs" style={{ color: "var(--muted)" }}>{s.turma} · aulas {s.aulas}</span>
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
          <button onClick={() => { setMergeFrom(subj.id); setMergeTo(state.subjects.find((x) => x.id !== subj.id)?.id || ""); }} className="rounded-full border px-3 py-1.5 text-xs font-bold" style={{ borderColor: "var(--border)" }}>🔀 Unificar com outra</button>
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
          {state.assignments.filter((a) => a.subjectId === subj.id).map((a) => (
            <div key={a.id} className="card p-3"><p className="text-sm font-bold">{a.title}</p><p className="text-xs" style={{ color: "var(--muted)" }}>Entrega: {a.dueLabel}</p></div>
          ))}
          {state.assignments.filter((a) => a.subjectId === subj.id).length === 0 && <p className="card p-4 text-sm" style={{ color: "var(--muted)" }}>Nenhuma atividade pendente nesta matéria.</p>}
        </div>
      )}
      {subTab === "materiais" && (
        <div className="space-y-2">
          <label className="card flex cursor-pointer items-center justify-center gap-2 p-4 text-sm font-bold text-[#1D6FF2]">
            📎 Enviar PDF ou foto (máx. ~1,5 MB)
            <input type="file" accept="application/pdf,image/*" className="hidden" onChange={(e) => onUpload(subj.id, e.target.files?.[0])} />
          </label>
          {subj.id === "bio" && <div className="card p-3"><p className="text-sm font-bold">Slides da aula 12: Divisão celular (PDF)</p><p className="text-xs" style={{ color: "var(--muted)" }}>18 páginas · material do professor</p></div>}
          {files.map((f) => (
            <div key={f.id} className="card flex items-center gap-3 p-3">
              <span className="text-xl">📄</span>
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{f.name}</p><p className="text-xs" style={{ color: "var(--muted)" }}>{(f.size / 1024).toFixed(0)} KB · salvo localmente</p></div>
              <a href={f.dataUrl} download={f.name} className="shrink-0 text-xs font-bold text-[#1D6FF2]">Abrir</a>
            </div>
          ))}
          {files.length === 0 && subj.id !== "bio" && <p className="text-sm" style={{ color: "var(--muted)" }}>Nenhum arquivo seu nesta matéria ainda.</p>}
        </div>
      )}
      {subTab === "avisos" && (
        <div className="space-y-2">
          {state.inbox.filter((i) => i.subjectId === subj.id).map((i) => (
            <div key={i.id} className="card p-3"><p className="text-sm font-bold">{i.title}</p><p className="text-sm">{i.text}</p><p className="text-xs" style={{ color: "var(--muted)" }}>{relTime(i.timeISO)}</p></div>
          ))}
          {state.inbox.filter((i) => i.subjectId === subj.id).length === 0 && <p className="card p-4 text-sm" style={{ color: "var(--muted)" }}>Nenhum aviso nesta matéria.</p>}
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
  const upcoming = [...state.events].sort((a, b) => a.dateISO.localeCompare(b.dateISO));
  const prevMonth = () => setCalMonth(calMonth.m === 0 ? { y: calMonth.y - 1, m: 11 } : { y: calMonth.y, m: calMonth.m - 1 });
  const nextMonth = () => setCalMonth(calMonth.m === 11 ? { y: calMonth.y + 1, m: 0 } : { y: calMonth.y, m: calMonth.m + 1 });
  const todayISO = dayISO(new Date());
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
        <div className="space-y-2">
          {upcoming.map((e) => (
            <div key={e.id} className="card flex items-center gap-3 p-3">
              <span className="h-10 w-1.5 shrink-0 rounded-full" style={{ background: e.type === "prova" ? "#E5484D" : "#1D6FF2" }} />
              <div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{e.title}</p><p className="text-xs" style={{ color: "var(--muted)" }}>{fmtDateBR(e.dateISO)}{e.time ? ` · ${e.time}` : ""} · {e.type}{e.origin === "sugestao_ia" ? " · sugestão da IA" : ""}</p></div>
            </div>
          ))}
        </div>
      </section>

      <section className="card p-4">
        <h3 className="text-base font-black">Lembretes</h3>
        <p className="text-xs" style={{ color: "var(--muted)" }}>Avisar antes de cada entrega e prova:</p>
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
        <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Grade de aulas: seg a sex, a partir das 7h30.</p>
      </section>
    </div>
  );
}

/* ---------------- Estudar ---------------- */
function StudyTab({ state, update, topic, setTopic, mode, setMode, say }: {
  state: AppState; update: (fn: (s: AppState) => AppState) => void;
  topic: string; setTopic: (v: string) => void;
  mode: "quiz" | "flash" | "discursiva" | "simulado" | "mapa" | "tutor";
  setMode: (v: "quiz" | "flash" | "discursiva" | "simulado" | "mapa" | "tutor") => void;
  say: (m: string) => void;
}) {
  const topicObj = state.topics.find((t) => t.id === topic) || state.topics[0];
  const quizFor = topic === "divisao" ? QUIZ_DIVISAO : topic === "genetica" ? QUIZ_GENETICA : QUIZ_FUNCOES;
  const flashFor = topic === "divisao" ? FLASH_DIVISAO : topic === "genetica" ? FLASH_GENETICA : FLASH_FUNCOES;
  const isDivisao = topic === "divisao";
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

      {mode === "quiz" && <QuizRunner key={topic} title={`Quiz — ${topicObj.name}`} questions={quizFor} quizKey={topic} state={state} update={update} />}
      {mode === "simulado" && <QuizRunner key="simulado" title="Simulado misto — Biologia + Matemática" questions={SIMULADO} quizKey="simulado" state={state} update={update} timed seconds={20 * 60} />}
      {mode === "flash" && <FlashDeck key={topic} cards={flashFor} say={say} />}
      {mode === "discursiva" && (isDivisao ? <Discursiva /> : <p className="card p-4 text-sm">A discursiva guiada está disponível para <b>Divisão celular</b>. Escolha esse assunto acima.</p>)}
      {mode === "mapa" && (isDivisao ? <MindMap node={MINDMAP_DIVISAO} /> : <p className="card p-4 text-sm">O mapa mental está disponível para <b>Divisão celular</b>. Escolha esse assunto acima.</p>)}
      {mode === "tutor" && (isDivisao ? <Tutor /> : <p className="card p-4 text-sm">O modo Tutor guiado está disponível para <b>Divisão celular</b>. Escolha esse assunto acima.</p>)}

      <section className="card p-4">
        <h3 className="text-base font-black">Explique simples</h3>
        <p className="mt-1 text-sm leading-relaxed">{EXPLIQUE_SIMPLES[topic] || "Escolha um assunto acima."}</p>
      </section>
      <section className="card p-4">
        <h3 className="text-base font-black">Ajuda com atividade</h3>
        <p className="mt-1 text-sm leading-relaxed">Posso explicar o enunciado e orientar os passos — <b>sem dar a resposta pronta</b> de atividade avaliativa. Exemplo: na Lista 4, primeiro identifique o que a questão pede (valor de f(x)? raiz? gráfico?), depois aplique a definição de função afim e confira com um exemplo parecido do livro.</p>
      </section>
    </div>
  );
}

function QuizRunner({ title, questions, quizKey, state, update, timed, seconds }: {
  title: string; questions: QuizQ[]; quizKey: string; state: AppState;
  update: (fn: (s: AppState) => AppState) => void; timed?: boolean; seconds?: number;
}) {
  const [idx, setIdx] = useState(0);
  const [picked, setPicked] = useState<number | null>(null);
  const [score, setScore] = useState(0);
  const [done, setDone] = useState(false);
  const [left, setLeft] = useState(seconds || 0);
  const total = questions.length;
  const q = questions[idx];
  useEffect(() => {
    if (!timed || done) return;
    const t = setInterval(() => setLeft((v) => { if (v <= 1) { setDone(true); return 0; } return v - 1; }), 1000);
    return () => clearInterval(t);
  }, [timed, done]);
  const best = state.quizBest[quizKey];
  const pick = (i: number) => {
    if (picked !== null) return;
    setPicked(i);
    if (i === q.answer) setScore((s) => s + 1);
  };
  const next = () => {
    if (idx + 1 >= total) {
      const finalScore = score + (picked === q.answer ? 1 : 0);
      setDone(true);
      update((s) => ({ ...s, quizBest: { ...s.quizBest, [quizKey]: Math.max(s.quizBest[quizKey] || 0, finalScore) } }));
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
      <div className="mt-1 h-2 overflow-hidden rounded-full bg-[#E4E8F0]"><div className="h-full bg-[#1D6FF2]" style={{ width: `${(idx / total) * 100}%` }} /></div>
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
  const cur = TUTOR_DIVISAO[step];
  const send = () => {
    if (!answer.trim()) return;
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
      <button onClick={() => setShowHint(!showHint)} className="mt-2 text-xs font-bold text-[#1D6FF2]">{showHint ? "Esconder dica" : "💡 Preciso de uma dica"}</button>
      {showHint && <p className="mt-1 rounded-xl bg-[#FFF3D6] p-2 text-sm text-[#8A5A00]">Dica: {cur.hint}</p>}
      {replies.length > 0 && <p className="mt-2 text-xs" style={{ color: "var(--muted)" }}>Você já respondeu {replies.length} passo(s). {step + 1 >= TUTOR_DIVISAO.length ? "Parabéns — você percorreu todo o raciocínio! Revise com o quiz." : "Continue: o próximo passo depende do que você acabou de pensar."}</p>}
    </div>
  );
}

/* ---------------- Perfil ---------------- */
function ProfileTab({ state, update, exportData, wipeAll, removeDemo, showConnect, setShowConnect, auth, syncing, syncInfo, onLogin, onSync }: {
  state: AppState; update: (fn: (s: AppState) => AppState) => void;
  exportData: () => void; wipeAll: () => void; removeDemo: () => void; showConnect: boolean; setShowConnect: (v: boolean) => void;
  auth: AuthStatus | null; syncing: boolean; syncInfo: SyncResult | null;
  onLogin: () => void; onSync: () => void;
}) {
  const [syncStatus, setSyncStatus] = useState<string>("");
  const checkSync = async () => {
    try {
      const r = await fetch("/api/sync");
      const j = await r.json();
      setSyncStatus(`${j.mode === "demo" ? "Modo demonstração" : j.mode} — ${j.message || ""} Última sincronização: ${j.lastSync || "nunca"}.`);
    } catch { setSyncStatus("Não foi possível consultar o status de sincronização."); }
  };
  return (
    <div className="space-y-3">
      <h2 className="px-1 text-lg font-black">Perfil</h2>
      <section className="card p-4">
        <p className="text-base font-black">Aluno · 2º ano B</p>
        {auth?.connected ? (
          <>
            <p className="mt-1 inline-block rounded-full bg-[#E6F7EE] px-3 py-1 text-xs font-black text-[#1FA36B]">✅ Conectado como {auth.email}</p>
            <p className="mt-2 text-sm">Última sincronização: {auth.lastSync ? relTime(auth.lastSync) : "ainda não sincronizado"}{syncInfo ? ` · ${syncInfo.totalCourses} turma(s), ${syncInfo.totalActivities} atividade(s)` : ""}</p>
            {syncInfo && syncInfo.courses.length > 0 && (
              <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>Turmas: {syncInfo.courses.map((c) => c.name).join(", ")}</p>
            )}
            <div className="mt-3 flex gap-2">
              <button onClick={onSync} disabled={syncing} className="btn-primary flex-1 rounded-full px-4 py-2 text-sm font-black text-white disabled:opacity-50">{syncing ? "Sincronizando..." : "🔄 Sincronizar agora"}</button>
              <a href="/api/auth/logout" className="rounded-full border px-4 py-2 text-sm font-bold" style={{ borderColor: "var(--border)" }}>Sair</a>
            </div>
          </>
        ) : (
          <>
            <p className="mt-1 inline-block rounded-full bg-[#FFF3D6] px-3 py-1 text-xs font-black text-[#8A5A00]">Não conectado — modo demonstração</p>
            <p className="mt-2 text-sm" style={{ color: "var(--muted)" }}>Os dados exibidos são de exemplo, para testar o app. Nada aqui veio do seu Classroom de verdade.</p>
            <button onClick={onLogin} className="btn-primary mt-3 w-full rounded-full px-4 py-2.5 text-sm font-black text-white">Entrar com a conta Google (escola)</button>
            {auth && !auth.googleConfigured && (
              <p className="mt-2 text-xs font-bold text-[#8A5A00]">⚠️ As credenciais do Google ainda não foram configuradas. Siga o passo a passo abaixo — o login real só funciona depois disso.</p>
            )}
          </>
        )}
        <p className="mt-2 text-sm">🔥 Sequência: {state.streak.length} dias estudados ({state.streak.map((d) => fmtDayMonth(d)).join(", ")})</p>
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
              <li>Configure a <b>tela de consentimento OAuth em modo de teste</b> e cadastre o seu e-mail de aluno como <b>usuário de teste</b> — isso dispensa a verificação do Google para uso pessoal. Em <b>Google Auth Platform → Acesso a dados</b>, adicione também os escopos de identidade <code>openid</code>, <code>email</code> e <code>profile</code> — sem eles o Google não devolve o seu e-mail e o login falha.</li>
              <li>Crie credenciais <b>OAuth 2.0 — Aplicativo da Web</b>: origem autorizada <code>https://estuda-micaelmarques380-3161s-projects.vercel.app</code> e redirecionamento <code>https://estuda-micaelmarques380-3161s-projects.vercel.app/api/auth/google/callback</code>.</li>
              <li>Copie o <b>Client ID</b> e o <b>Client Secret</b> e gere a <code>ENCRYPTION_KEY</code> (32 bytes em base64).</li>
              <li>No Vercel (projeto <b>estuda-</b> → Settings → Environment Variables, Production), preencha <code>GOOGLE_CLIENT_ID</code>, <code>GOOGLE_CLIENT_SECRET</code>, <code>GOOGLE_REDIRECT_URI</code>, <code>NEXTAUTH_URL</code> e <code>ENCRYPTION_KEY</code>. Supabase (<code>SUPABASE_URL</code>, <code>SUPABASE_ANON_KEY</code>, <code>SUPABASE_SERVICE_ROLE_KEY</code>) é opcional — sem ele, a sessão fica no cookie seguro do navegador.</li>
              <li>Faça o <b>redeploy</b> no Vercel para as variáveis valerem.</li>
              <li>Volte aqui e toque em <b>Entrar com a conta Google (escola)</b>, escolha a <b>conta da escola</b> (a mesma do Classroom) e aceite os <b>9 escopos de leitura</b> (3 de identidade + 6 do Classroom).</li>
              <li>Confirme a primeira sincronização e confira se as turmas e atividades apareceram.</li>
            </ol>
            <p className="text-sm"><b>Escopos pedidos (só leitura — 9 no total):</b> identidade: <code>openid</code>, <code>email</code>, <code>profile</code> (só para saber qual conta entrou); Classroom: classroom.courses.readonly, classroom.coursework.me.readonly, classroom.courseworkmaterials.readonly, classroom.announcements.readonly, classroom.topics.readonly, classroom.student-submissions.me.readonly.</p>
            <p className="text-sm"><b>O que o app lê:</b> turmas, atividades, materiais, avisos e suas entregas/notas. <b>O que NUNCA faz:</b> publicar, entregar ou alterar nada no Classroom.</p>
            <p className="rounded-xl bg-[#FDECEC] p-3 text-sm font-semibold text-[#8A1F22]">⚠️ Se der “acesso bloqueado” ou “app não verificado”: a conta da escola pode bloquear apps externos. Peça liberação à TI da escola ou use o modo manual por upload de arquivos.</p>
            <p className="text-sm"><b>Alternativa sem conexão:</b> modo manual — envie PDFs e fotos do caderno na Biblioteca de cada matéria.</p>
            <a href="https://github.com/Micael07/estuda-/blob/main/COMO_SINCRONIZAR_CLASSROOM.md" target="_blank" rel="noreferrer" className="font-bold text-[#1D6FF2]">📄 Guia completo: COMO_SINCRONIZAR_CLASSROOM.md</a>
            <div className="flex flex-wrap gap-2 pt-1">
              <button onClick={onLogin} className="btn-primary rounded-full px-4 py-2 text-sm font-black text-white">Entrar com a conta Google</button>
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
        <p className="text-xs" style={{ color: "var(--muted)" }}>O resumo do dia é gerado a partir das suas entregas e provas — hoje, às {state.dailySummaryTime}.</p>
      </section>

      <section className="card space-y-2 p-4">
        <h3 className="text-base font-black">Seus dados</h3>
        <button onClick={exportData} className="w-full rounded-full border px-4 py-2.5 text-sm font-bold" style={{ borderColor: "var(--border)" }}>⬇️ Exportar dados (JSON)</button>
        {hasDemoData(state) && (
          <>
            <button onClick={removeDemo} className="w-full rounded-full border px-4 py-2.5 text-sm font-bold" style={{ borderColor: "var(--border)" }}>🧹 Remover dados de exemplo</button>
            <p className="text-xs" style={{ color: "var(--muted)" }}>Remove só as matérias de demonstração (Biologia, Matemática, Português e História de exemplo) e seus itens. Suas turmas reais do Classroom e seus dados não são afetados. Após a sincronização, os exemplos já saem sozinhos.</p>
          </>
        )}
        <button onClick={wipeAll} className="w-full rounded-full bg-[#FDECEC] px-4 py-2.5 text-sm font-black text-[#E5484D]">🗑️ Apagar tudo</button>
        <p className="text-xs" style={{ color: "var(--muted)" }}>Apagar tudo remove os dados deste aparelho (localStorage) e recarrega a demonstração. Nada é enviado ao Classroom.</p>
      </section>

      <section className="card p-4">
        <h3 className="text-base font-black">Sobre e privacidade</h3>
        <p className="mt-1 text-sm leading-relaxed">Estuda+ só lê o Classroom — nunca publica, entrega ou altera nada em seu nome. Escopos de leitura apenas. Em modo demonstração, nenhum dado sai do seu aparelho.</p>
        <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>Versão 1.2.0 · Produção (Next.js) · PWA instalável · Login Google (só Classroom)</p>
      </section>
    </div>
  );
}
