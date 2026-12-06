// Estuda+ — dados de demonstração.
// IMPORTANTE: as datas são RELATIVAS à primeira carga (nunca expiram):
// hoje = Lista 4 (23:59) · amanhã = Redação · +3 dias = Prova de Biologia (7h30)
// +10 dias = Prova de História (só entra na agenda se a sugestão da IA for confirmada).
// Estes são dados de EXEMPLO — não são dados reais do Google Classroom.

export const STORAGE_KEY = "estuda-plus-v1";
export const MAX_UPLOAD_BYTES = 1_500_000; // ~1,5 MB

export type SubjectColor = string;
export interface Subject {
  id: string;
  name: string;
  color: string;
  grade: string | null;
  turma: string;
  aulas: string;
}
export interface Topic {
  id: string;
  subjectId: string;
  name: string;
  mastery: number | null; // null = sem medição
  source: string;
}
export interface AssignmentStep {
  id: string;
  text: string;
  done: boolean;
}
export interface Assignment {
  id: string;
  subjectId: string;
  title: string;
  // null = sem prazo definido (nunca inventar prazo). dueLabel explica isso.
  dueISO: string | null; // data/hora
  dueLabel: string;
  // --- v1.4.0: status real vindo do Classroom (via POST /api/sync) ---
  // Estado da entrega no Classroom: NEW | CREATED | TURNED_IN | RETURNED |
  // RECLAIMED_BY_STUDENT | null (sem submission devolvida pela API).
  syncState?: string | null;
  // Nota lançada pelo professor (assignedGrade) ou rascunho (draftGrade).
  assignedGrade?: number | null;
  draftGrade?: number | null;
  maxPoints?: number | null;
  late?: boolean; // entrega atrasada segundo o Classroom
  alternateLink?: string | null; // link da atividade no Classroom
  description?: string; // enunciado/descrição da atividade
  // --- v1.4.0: estado local (só neste aparelho, nunca vai ao Classroom) ---
  doneLocal?: boolean; // "Marcar como feita" (com desfazer)
  notes?: string; // anotação livre do aluno sobre a atividade
  steps?: AssignmentStep[]; // checklist de passos criado pelo aluno
}
export interface InboxItem {
  id: string;
  subjectId: string;
  kind: "aviso" | "material" | "atividade";
  title: string;
  text: string;
  timeISO: string;
  read: boolean;
  // Link original no Classroom (material/aviso), quando existir.
  link?: string;
  suggestion?: { title: string; dateISO: string; detail: string };
}
export interface CalEvent {
  id: string;
  title: string;
  dateISO: string; // yyyy-mm-dd
  time?: string;
  type: "entrega" | "prova" | "aula";
  origin: "classroom" | "sugestao_ia" | "manual";
}
export interface PlanItem {
  id: string;
  dateISO: string;
  title: string;
  done: boolean;
}
export interface UserFile {
  id: string;
  subjectId: string;
  name: string;
  type: string;
  size: number;
  dateISO: string;
  dataUrl: string;
}
export interface QuizQ {
  q: string;
  options: string[];
  answer: number;
  explanation: string;
  source: string;
}
export interface Flashcard {
  front: string;
  back: string;
}
export interface MindNode {
  label: string;
  detail?: string;
  children?: MindNode[];
}

export interface AppState {
  seededAt: string;
  subjects: Subject[];
  topics: Topic[];
  assignments: Assignment[];
  inbox: InboxItem[];
  events: CalEvent[];
  suggestionStatus: "pending" | "confirmed" | "ignored";
  reminders: { d3: boolean; d1: boolean; h2: boolean };
  plan: PlanItem[];
  files: UserFile[];
  dark: boolean;
  streak: string[]; // legado: dias do seed de demonstração (não usar p/ exibir)
  // Dias reais de uso (yyyy-mm-dd): plano concluído ou quiz finalizado.
  // A sequência exibida é calculada a partir daqui + plano concluído.
  activityDays: string[];
  dailySummaryTime: string;
  quizBest: Record<string, number>;
}

export const COLOR_OPTIONS = [
  { name: "Verde", value: "#1FA36B" },
  { name: "Azul", value: "#1D6FF2" },
  { name: "Roxo", value: "#7C4DCE" },
  { name: "Laranja", value: "#E97A1E" },
  { name: "Vermelho", value: "#E5484D" },
  { name: "Rosa", value: "#D6336C" },
];

export function dayISO(d: Date): string {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, "0");
  const day = String(d.getDate()).padStart(2, "0");
  return `${y}-${m}-${day}`;
}
export function addDays(base: Date, n: number): Date {
  const d = new Date(base);
  d.setDate(d.getDate() + n);
  return d;
}
export function fmtDateBR(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("pt-BR", {
    weekday: "short",
    day: "numeric",
    month: "short",
  });
}
export function fmtDayMonth(iso: string): string {
  const [y, m, d] = iso.split("-").map(Number);
  return new Date(y, m - 1, d).toLocaleDateString("pt-BR", {
    day: "numeric",
    month: "short",
  });
}

/* ---------------- v1.4.0: status real da atividade ---------------- */
// Chave de status exibida em pt-BR. A ordem das regras importa:
// entrega/devolução do Classroom primeiro, depois atraso, depois o
// "feita" local, depois prazo, e por fim "sem entrega" (sync sem submission).
export type AssignmentStatusKey =
  | "entregue"
  | "devolvida"
  | "atrasada"
  | "feita"
  | "a-entregar"
  | "sem-prazo"
  | "sem-entrega";

export const STATUS_META: Record<
  AssignmentStatusKey,
  { label: string; bg: string; fg: string }
> = {
  entregue: { label: "Entregue", bg: "#E6F7EE", fg: "#1FA36B" },
  devolvida: { label: "Devolvida / com nota", bg: "#EAF1FE", fg: "#0F56CE" },
  atrasada: { label: "Atrasada", bg: "#FDECEC", fg: "#E5484D" },
  feita: { label: "Feita por você", bg: "#E6F7EE", fg: "#1FA36B" },
  "a-entregar": { label: "A entregar", bg: "#FFF3D6", fg: "#8A5A00" },
  "sem-prazo": { label: "Sem prazo", bg: "#F3F5FA", fg: "#6B7686" },
  "sem-entrega": { label: "Sem entrega", bg: "#F3F5FA", fg: "#6B7686" },
};

export function assignmentStatus(
  a: Assignment,
  todayISO: string
): AssignmentStatusKey {
  const st = a.syncState;
  if (st === "TURNED_IN") return "entregue";
  if (st === "RETURNED") return "devolvida";
  if (a.late) return "atrasada";
  if (a.dueISO && a.dueISO.slice(0, 10) < todayISO && st !== "TURNED_IN" && st !== "RETURNED")
    return "atrasada";
  if (a.doneLocal) return "feita";
  if (!a.dueISO) return "sem-prazo";
  // Atividade sincronizada sem submission devolvida pela API.
  if (a.id.startsWith("sync-") && (st === null || st === undefined)) return "sem-entrega";
  return "a-entregar";
}

/** Uma atividade conta como "concluída" para o progresso da matéria. */
export function assignmentIsDone(a: Assignment, todayISO: string): boolean {
  const k = assignmentStatus(a, todayISO);
  return k === "entregue" || k === "devolvida" || k === "feita";
}

/** Progresso da matéria: % de atividades concluídas (0–100, null sem atividades). */
export function subjectProgress(
  assignments: Assignment[],
  todayISO: string
): number | null {
  if (assignments.length === 0) return null;
  const done = assignments.filter((a) => assignmentIsDone(a, todayISO)).length;
  return Math.round((done / assignments.length) * 100);
}

/* ---------------- v1.4.0: estudo por atividade real ---------------- */
export interface ActivityPractice {
  q: string;
  check: string[];
  source: string;
}
export interface ActivityStudy {
  points: string[]; // pontos-chave do enunciado/materiais
  asks: string; // o que a atividade pede, em uma frase
  materials: string[]; // títulos dos materiais ligados
  practice: ActivityPractice[];
  sourceLabel: string; // "Turma X · material Y"
}

function splitSentences(text: string): string[] {
  return text
    .split(/(?<=[.!?\n])\s+|\n+/)
    .map((s) => s.replace(/\s+/g, " ").trim())
    .filter((s) => s.length >= 20 && s.length <= 280);
}
function keyTerms(sentence: string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  sentence
    .replace(/[^\p{L}\p{N}\s-]/gu, "")
    .split(/\s+/)
    .forEach((w) => {
      const low = w.toLowerCase();
      if (low.length >= 5 && !seen.has(low)) { seen.add(low); out.push(low); }
    });
  return out.slice(0, 4);
}

/** Gera resumo + exercícios de prática NO APARELHO, a partir do título,
 * da descrição e dos materiais da atividade real. NÃO inventa conteúdo:
 * se não houver material suficiente, devolve null e a tela mostra a
 * mensagem honesta ("ainda não há material suficiente..."). NUNCA gera a
 * resposta pronta da atividade avaliada: os exercícios são perguntas de
 * prática SOBRE O ASSUNTO, com critérios de autocorreção extraídos do
 * próprio enunciado — o aluno responde com as próprias palavras. */
export function buildActivityStudy(input: {
  title: string;
  description: string;
  materials: { title: string; text: string }[];
  subjectName: string;
}): ActivityStudy | null {
  const desc = (input.description || "").trim();
  const materialText = input.materials.map((m) => `${m.title} ${m.text || ""}`).join(" ").trim();
  const allText = `${desc} ${materialText}`.trim();
  if (allText.length < 120) return null;
  const sentences = splitSentences(desc.length >= 40 ? desc : allText);
  if (sentences.length === 0) return null;
  const points = sentences.slice(0, 5);
  const asks = sentences[0].length > 140 ? `${sentences[0].slice(0, 137)}…` : sentences[0];
  const sourceLabel = `${input.subjectName} · ${input.materials.length > 0 ? input.materials[0].title : "enunciado da atividade"}`;
  const practice: ActivityPractice[] = sentences.slice(0, 3).map((s, i) => {
    const terms = keyTerms(s);
    return {
      q: `Explique com suas palavras: ${s}`,
      check: [
        ...(terms.length > 0 ? [`Menciona: ${terms.join(", ")}`] : []),
        `Liga o ponto ao que a atividade pede (“${input.title}”)`,
        "Usa um exemplo próprio, sem copiar o enunciado",
      ],
      source: sourceLabel,
    };
  });
  // Pergunta-guia final: sempre presente, amarrada ao título.
  practice.push({
    q: `Sem olhar o enunciado, resuma em 2 frases o que a atividade “${input.title}” pede para você fazer.`,
    check: ["Cita o objetivo principal da atividade", "Cita os passos ou o formato da entrega", "Confere depois com o enunciado no Classroom"],
    source: sourceLabel,
  });
  return {
    points,
    asks,
    materials: input.materials.map((m) => m.title).slice(0, 5),
    practice,
    sourceLabel,
  };
}


export function buildSeed(now = new Date()): AppState {
  const today = dayISO(now);
  const tomorrow = dayISO(addDays(now, 1));
  const bioExam = dayISO(addDays(now, 3));
  const histExam = dayISO(addDays(now, 10));
  const inboxHist = new Date(now.getTime() - 2 * 60 * 60 * 1000).toISOString();
  const inboxBio = new Date(now.getTime() - 24 * 60 * 60 * 1000).toISOString();
  const streak = [3, 2, 1, 0].map((n) => dayISO(addDays(now, -n)));
  const planTitles = [
    "Revisar Divisão celular — flashcards (25 min)",
    "Lista 4: Funções — resolver e revisar",
    "Redação: carta argumentativa — rascunho",
    "Genética mendeliana — resumo + quiz",
    "Revisão geral de Biologia para a prova",
    "Simulado misto (Biologia + Matemática)",
  ];
  return {
    seededAt: now.toISOString(),
    subjects: [
      { id: "bio", name: "Biologia", color: "#1FA36B", grade: "8,4", turma: "2º ano B", aulas: "seg e qui" },
      { id: "mat", name: "Matemática", color: "#1D6FF2", grade: null, turma: "2º ano B", aulas: "ter e sex" },
      { id: "por", name: "Português", color: "#7C4DCE", grade: null, turma: "2º ano B", aulas: "seg e qua" },
      { id: "his", name: "História", color: "#E97A1E", grade: null, turma: "2º ano B", aulas: "qui e sex" },
    ],
    topics: [
      { id: "divisao", subjectId: "bio", name: "Divisão celular", mastery: 62, source: "Slides aula 12, p. 3–8 · Livro cap. 5" },
      { id: "genetica", subjectId: "bio", name: "Genética mendeliana", mastery: 40, source: "Livro cap. 6 · Slides aula 14" },
      { id: "funcoes", subjectId: "mat", name: "Funções", mastery: null, source: "Lista 4 · Livro cap. 3" },
    ],
    assignments: [
      { id: "a1", subjectId: "mat", title: "Lista 4: Funções", dueISO: `${today}T23:59`, dueLabel: "hoje, 23:59" },
      { id: "a2", subjectId: "por", title: "Redação: carta argumentativa", dueISO: `${tomorrow}T23:59`, dueLabel: "amanhã, 23:59" },
    ],
    inbox: [
      {
        id: "i1", subjectId: "his", kind: "aviso",
        title: "Prova remarcada",
        text: "Prova remarcada para o dia da sugestão abaixo. Conteúdo: capítulos 7 e 8.",
        timeISO: inboxHist, read: false,
        suggestion: { title: "Prova de História", dateISO: histExam, detail: "Conteúdo: capítulos 7 e 8." },
      },
      {
        id: "i2", subjectId: "bio", kind: "material",
        title: "Slides da aula 12: Divisão celular (PDF)",
        text: "Material publicado pelo professor — 18 páginas.",
        timeISO: inboxBio, read: false,
      },
    ],
    events: [
      { id: "e1", title: "Redação: carta argumentativa", dateISO: tomorrow, time: "23:59", type: "entrega", origin: "classroom" },
      { id: "e2", title: "Lista 4: Funções", dateISO: today, time: "23:59", type: "entrega", origin: "classroom" },
      { id: "e3", title: "Prova de Biologia — Divisão celular", dateISO: bioExam, time: "7h30", type: "prova", origin: "classroom" },
    ],
    suggestionStatus: "pending",
    reminders: { d3: true, d1: true, h2: true },
    plan: planTitles.map((title, i) => ({
      id: `p${i + 1}`,
      dateISO: dayISO(addDays(now, i)),
      title,
      done: false,
    })),
    files: [],
    dark: false,
    streak,
    activityDays: [],
    dailySummaryTime: "07:00",
    quizBest: {},
  };
}

export const QUIZ_DIVISAO: QuizQ[] = [
  { q: "Em qual fase da mitose os cromossomos se alinham no centro da célula?", options: ["Prófase", "Metáfase", "Anáfase", "Telófase"], answer: 1, explanation: "Isso! Resposta certa. Na metáfase, os cromossomos condensados se alinham na placa equatorial, presos às fibras do fuso.", source: "Slides aula 12, p. 5" },
  { q: "O que acontece na anáfase da mitose?", options: ["Os cromossomos se condensam", "As cromátides-irmãs se separam para polos opostos", "O núcleo se reorganiza", "O DNA é duplicado"], answer: 1, explanation: "Na anáfase, as cromátides-irmãs se separam e são puxadas para polos opostos da célula.", source: "Slides aula 12, p. 6" },
  { q: "Qual é o resultado da mitose?", options: ["4 células haploides", "2 células geneticamente idênticas à célula-mãe", "2 células com metade dos cromossomos", "1 célula com o dobro de cromossomos"], answer: 1, explanation: "A mitose produz duas células-filhas diploides, geneticamente idênticas à célula-mãe.", source: "Livro cap. 5, p. 112" },
  { q: "Em qual fase ocorre a duplicação do DNA?", options: ["Fase G1", "Fase S da interfase", "Prófase", "Citocinese"], answer: 1, explanation: "O DNA é duplicado na fase S da interfase, antes da divisão começar.", source: "Slides aula 12, p. 3" },
  { q: "O que é a citocinese?", options: ["A divisão do núcleo", "A duplicação dos centríolos", "A divisão do citoplasma, formando duas células", "O alinhamento dos cromossomos"], answer: 2, explanation: "A citocinese é a divisão do citoplasma ao final da mitose, separando as duas células-filhas.", source: "Slides aula 12, p. 7" },
  { q: "Na meiose, quantas divisões celulares ocorrem?", options: ["Uma", "Duas", "Três", "Quatro"], answer: 1, explanation: "A meiose tem duas divisões sucessivas (meiose I e II), gerando 4 células haploides.", source: "Livro cap. 5, p. 120" },
  { q: "O crossing-over acontece em qual fase?", options: ["Prófase I da meiose", "Metáfase II", "Anáfase da mitose", "Telófase I"], answer: 0, explanation: "Na prófase I, cromossomos homólogos trocam trechos (crossing-over), gerando variabilidade genética.", source: "Slides aula 12, p. 8" },
  { q: "Qual estrutura puxa os cromossomos durante a divisão?", options: ["O nucléolo", "As fibras do fuso mitótico", "A membrana plasmática", "O complexo de Golgi"], answer: 1, explanation: "As fibras do fuso, ligadas aos centrômeros, puxam os cromossomos para os polos.", source: "Slides aula 12, p. 5" },
  { q: "Na telófase, o que acontece com o núcleo?", options: ["Ele desaparece para sempre", "O envelope nuclear se reorganiza ao redor de cada conjunto de cromossomos", "Ele se divide em quatro", "Os cromossomos se duplicam"], answer: 1, explanation: "Na telófase, o envelope nuclear se forma novamente em volta de cada conjunto de cromossomos.", source: "Slides aula 12, p. 6" },
  { q: "Qual é a principal diferença entre mitose e meiose?", options: ["A mitose ocorre só em plantas", "A meiose gera células geneticamente diferentes, com metade dos cromossomos", "A mitose gera 4 células", "A meiose não tem interfase"], answer: 1, explanation: "A meiose reduz o número de cromossomos à metade e gera variabilidade; a mitose mantém o número e produz clones.", source: "Livro cap. 5, p. 121" },
];

export const QUIZ_GENETICA: QuizQ[] = [
  { q: "Na 1ª lei de Mendel, o cruzamento Aa × Aa gera qual proporção fenotípica?", options: ["1:1", "3:1", "9:3:3:1", "1:2:1"], answer: 1, explanation: "3 dominantes para 1 recessivo — a proporção clássica da 1ª lei.", source: "Livro cap. 6, p. 134" },
  { q: "O que é um alelo recessivo?", options: ["Só se manifesta em homozigose", "Sempre domina o outro", "Só existe em plantas", "Nunca é transmitido"], answer: 0, explanation: "O alelo recessivo só aparece no fenótipo quando está em dose dupla (aa).", source: "Livro cap. 6, p. 130" },
  { q: "Um indivíduo heterozigoto para um gene tem genótipo:", options: ["AA", "aa", "Aa", "A"], answer: 2, explanation: "Heterozigoto = dois alelos diferentes (Aa).", source: "Slides aula 14, p. 2" },
  { q: "No cruzamento-teste, o indivíduo de fenótipo dominante é cruzado com:", options: ["Um homozigoto dominante", "Um homozigoto recessivo", "Um heterozigoto", "Um clone"], answer: 1, explanation: "O cruzamento-teste usa um homozigoto recessivo para revelar o genótipo desconhecido.", source: "Livro cap. 6, p. 138" },
  { q: "A 2ª lei de Mendel trata de:", options: ["Segregação de um par de alelos", "Segregação independente de dois ou mais pares de genes", "Mutação", "Ligação gênica"], answer: 1, explanation: "A 2ª lei (di-hibridismo) é a segregação independente — proporção 9:3:3:1.", source: "Slides aula 14, p. 5" },
];

export const QUIZ_FUNCOES: QuizQ[] = [
  { q: "Na função f(x) = 2x + 3, qual é f(4)?", options: ["9", "10", "11", "12"], answer: 2, explanation: "f(4) = 2·4 + 3 = 11.", source: "Lista 4, questão 1" },
  { q: "O gráfico de uma função afim é sempre:", options: ["Uma parábola", "Uma reta", "Uma hipérbole", "Um círculo"], answer: 1, explanation: "A função afim f(x) = ax + b tem gráfico em linha reta.", source: "Livro cap. 3, p. 58" },
  { q: "Na função f(x) = -3x + 6, o coeficiente angular é:", options: ["6", "-3", "3", "0"], answer: 1, explanation: "O coeficiente angular é o valor que multiplica x: -3 (função decrescente).", source: "Livro cap. 3, p. 60" },
  { q: "Qual é o zero (raiz) de f(x) = 2x - 8?", options: ["2", "4", "-4", "8"], answer: 1, explanation: "2x - 8 = 0 → x = 4.", source: "Lista 4, questão 3" },
  { q: "Uma função é crescente quando:", options: ["a < 0", "a = 0", "a > 0", "b > 0"], answer: 2, explanation: "Em f(x) = ax + b, a função cresce quando o coeficiente angular a é positivo.", source: "Livro cap. 3, p. 61" },
];

export const SIMULADO: QuizQ[] = [
  QUIZ_DIVISAO[0], QUIZ_DIVISAO[5], QUIZ_DIVISAO[6],
  QUIZ_FUNCOES[0], QUIZ_FUNCOES[2], QUIZ_FUNCOES[3],
];

export const FLASH_DIVISAO: Flashcard[] = [
  { front: "O que é a mitose?", back: "Divisão celular que produz 2 células-filhas idênticas à célula-mãe (diploides)." },
  { front: "Em que fase os cromossomos se alinham no centro?", back: "Metáfase — na placa equatorial, presos às fibras do fuso." },
  { front: "O que acontece na anáfase?", back: "As cromátides-irmãs se separam para polos opostos." },
  { front: "O que é crossing-over?", back: "Troca de trechos entre cromossomos homólogos na prófase I da meiose; gera variabilidade." },
  { front: "Quantas células a meiose produz?", back: "4 células haploides, geneticamente diferentes." },
  { front: "O que é a citocinese?", back: "A divisão do citoplasma, que separa as duas células-filhas ao final da mitose." },
];
export const FLASH_GENETICA: Flashcard[] = [
  { front: "1ª lei de Mendel", back: "Segregação dos alelos: cada gameta leva só um alelo de cada par. Proporção 3:1." },
  { front: "Genótipo heterozigoto", back: "Aa — dois alelos diferentes para o mesmo gene." },
  { front: "O que é cruzamento-teste?", back: "Cruzar o indivíduo de fenótipo dominante com um homozigoto recessivo (aa)." },
  { front: "2ª lei de Mendel", back: "Segregação independente de dois ou mais pares de genes. Proporção 9:3:3:1." },
];
export const FLASH_FUNCOES: Flashcard[] = [
  { front: "f(x) = ax + b — o que é 'a'?", back: "Coeficiente angular: define se a função cresce (a>0) ou decresce (a<0)." },
  { front: "Como achar o zero de f(x) = 2x - 8?", back: "Igualar a zero: 2x - 8 = 0 → x = 4." },
  { front: "Gráfico da função afim", back: "Uma reta. O 'b' é onde ela cruza o eixo y." },
];

export const DISCURSIVA_DIVISAO = {
  question:
    "Explique, com suas palavras, como a mitose garante que as duas células-filhas recebam o mesmo material genético. Cite as fases principais.",
  checkpoints: [
    "Menciona a duplicação do DNA na fase S da interfase",
    "Cita a condensação dos cromossomos na prófase",
    "Explica o alinhamento na metáfase (placa equatorial)",
    "Descreve a separação das cromátides-irmãs na anáfase",
    "Menciona telófase e citocinese formando duas células idênticas",
  ],
  note: "Esta é uma atividade de estudo. A correção abaixo aponta o que incluir — ela não escreve a resposta por você.",
};

export const MINDMAP_DIVISAO: MindNode = {
  label: "Divisão celular",
  children: [
    {
      label: "Mitose", detail: "2 células idênticas (diploides)",
      children: [
        { label: "Prófase", detail: "Cromossomos se condensam; envelope nuclear some" },
        { label: "Metáfase", detail: "Cromossomos alinhados na placa equatorial" },
        { label: "Anáfase", detail: "Cromátides-irmãs se separam" },
        { label: "Telófase", detail: "Núcleo se reorganiza; citocinese divide o citoplasma" },
      ],
    },
    {
      label: "Meiose", detail: "4 células haploides, diferentes",
      children: [
        { label: "Meiose I", detail: "Separa homólogos; crossing-over na prófase I" },
        { label: "Meiose II", detail: "Separa cromátides-irmãs, como a mitose" },
      ],
    },
    {
      label: "Interfase", detail: "G1, S (duplica o DNA) e G2 — prepara a divisão",
      children: [{ label: "Fase S", detail: "Duplicação do DNA" }],
    },
  ],
};

export const TUTOR_DIVISAO: { step: string; prompt: string; hint: string }[] = [
  { step: "Passo 1 de 5", prompt: "Antes de qualquer divisão, o que a célula precisa fazer com o DNA?", hint: "Pense no que acontece na fase S da interfase." },
  { step: "Passo 2 de 5", prompt: "Os cromossomos se condensam e ficam visíveis. Em qual fase isso acontece?", hint: "É a primeira fase da mitose." },
  { step: "Passo 3 de 5", prompt: "Os cromossomos se alinham no centro da célula. Qual fase é essa e como se chama essa linha central?", hint: "Placa equatorial." },
  { step: "Passo 4 de 5", prompt: "O que é puxado para cada polo na anáfase?", hint: "São as cópias idênticas de cada cromossomo." },
  { step: "Passo 5 de 5", prompt: "No fim, o que a citocinese faz — e quantas células surgem da mitose?", hint: "Divide o citoplasma; o número final é 2." },
];

export const EXPLIQUE_SIMPLES: Record<string, string> = {
  divisao:
    "Pense na célula como uma receita que precisa ser copiada antes de dividir o bolo em dois. Primeiro ela copia todo o DNA (fase S). Depois organiza as cópias, alinha no meio, separa uma cópia para cada lado e divide tudo em duas células iguais. É assim que seu corpo cresce e se cura.",
  genetica:
    "Você herda uma cópia de cada gene do pai e outra da mãe. Algumas versões (dominantes) aparecem mesmo sozinhas; outras (recessivas) só aparecem em dose dupla. Mendel descobriu isso cruzando ervilhas e contando as proporções — 3 para 1.",
  funcoes:
    "Uma função é uma máquina: entra um número x, sai um número f(x). Na função afim, f(x) = ax + b, o 'a' diz se a reta sobe ou desce e o 'b' diz onde ela cruza o eixo vertical.",
};

// Escopos de identidade — OBRIGATÓRIOS no login, mesmo o app sendo "só
// Classroom". Sem `openid`, `email` e `profile` o Google não devolve o
// e-mail da conta no userinfo (nem no id_token), e o callback não consegue
// identificar quem entrou — o login falha com erro "userinfo" mesmo com o
// consentimento aceito. São só identidade (quem é a conta); não dão acesso
// a nenhum dado além do e-mail/nome. Cadastre os 3 em Google Cloud Console
// > Google Auth Platform > Acesso a dados, junto com os 6 do Classroom.
export const OAUTH_SCOPES = [
  "openid",
  "email",
  "profile",
  "https://www.googleapis.com/auth/classroom.courses.readonly",
  "https://www.googleapis.com/auth/classroom.coursework.me.readonly",
  "https://www.googleapis.com/auth/classroom.courseworkmaterials.readonly",
  "https://www.googleapis.com/auth/classroom.announcements.readonly",
  "https://www.googleapis.com/auth/classroom.topics.readonly",
  "https://www.googleapis.com/auth/classroom.student-submissions.me.readonly",
];

// Escopos OPCIONAIS — não são pedidos no login padrão (só Classroom).
// Drive.readonly só serve para baixar anexos (Docs/Slides/PDF/imagens);
// calendar.readonly só para ler o calendário da turma. Ative-os no
// Google Cloud apenas se quiser esses recursos — ver COMO_SINCRONIZAR_CLASSROOM.md.
export const OAUTH_SCOPES_DRIVE_OPTIONAL = [
  "https://www.googleapis.com/auth/drive.readonly",
];
export const OAUTH_SCOPES_CALENDAR_OPTIONAL = [
  "https://www.googleapis.com/auth/calendar.readonly",
];
