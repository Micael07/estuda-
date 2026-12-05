# Estuda+ — Assistente de estudos conectado ao Google Classroom

Aluno: uso pessoal, pt-BR, mobile-first. O app só LÊ o Classroom; nunca publica, entrega ou altera nada em nome do aluno.

> REGRA INEGOCIÁVEL: nenhum repositório GitHub existente do usuário pode ser tocado, modificado ou receber push. Esta etapa trabalha SOMENTE em arquivos locais em `~/workspace/estuda-plus/` e na entrega via Space (artifact). A criação de um repositório NOVO só acontecerá depois, com aprovação explícita do usuário.

## 1. Arquitetura

```
Fontes (3)                Etapas (2)                 Saídas (4)
- Google Classroom API    1. Sincronizar / ler       - Painel por matéria
  (courses, courseWork,     (polling 15 min +          - Agenda e lembretes
   materials, announcements, Pub/Sub quando disponível) - Estúdio (resumo, quiz,
   topics, submissions)    2. Interpretar / guardar     flashcards, mapa mental)
- Google Drive API          na base de conhecimento  - Progresso e plano semanal
  (anexos: Docs/Slides/      por matéria (1x por
   PDF/imagem, OCR)          arquivo; resumos e
- Upload manual do aluno     quizzes gerados sob
  (PDF, foto do caderno)     demanda, com fonte)
```

- **Frontend (entrega imediata):** Space/web app mobile-first, pt-BR, PWA instalável, persistência local (localStorage) — progresso, lidos, eventos confirmados/ignorados, lembretes, uploads locais (FileReader → data URL local).
- **Alvo de produção (documento):** Next.js + TypeScript + Tailwind + shadcn/ui (PWA). Backend: Supabase (Postgres + pgvector + Storage) ou rotas Next.js / Edge Functions. IA: modelo de linguagem + embeddings. Jobs: cron de sincronização e processamento de arquivos.
- **Sincronização real:** código estruturado e pronto para ligar via variáveis de ambiente (ver `sync/` abaixo e a tela "Conectar ao Classroom" no app). NÃO está ativa nesta entrega: nenhuma credencial foi fornecida e nada é inventado como conectado. Modo demonstração/manual já vem carregado com os dados reais do exemplo (Biologia, Matemática, Português, História — dez/2026).

## 2. Esquema do banco (mínimo, do documento)

| Tabela | Campos principais |
|---|---|
| User | id, nome, email, conta Google, preferências |
| Subject (matéria) | id, nome, cor, ícone, turma(s) Classroom mapeadas, oculta |
| Post | id, subject_id, tipo (atividade \| material \| aviso), título, texto, autor, datas, link original, versão, removido_no_classroom |
| Attachment | id, post_id, arquivo, tipo, texto_extraído, status_processamento |
| Assignment | id, post_id, prazo, pontuação, status_entrega (pendente \| entregue \| atrasada), nota |
| Topic (assunto) | id, subject_id, nome, materiais ligados, % dominado |
| KnowledgeChunk | id, topic_id, texto, embedding (pgvector), origem (arquivo + trecho) |
| UserFile | id, subject_id, topic_id?, nome, tipo, conteúdo local |
| StudyItem | id, topic_id, tipo (resumo \| mapa mental \| flashcard \| questão \| simulado), conteúdo, fonte |
| QuizAttempt | id, study_item_id, acerto?, data |
| Reminder | id, assignment/event_id, antecedência (3d \| 1d \| 2h), ativo |
| CalendarEvent | id, título, data, tipo (entrega \| prova \| aula), origem (classroom \| sugestão_ia \| manual), confirmado? |
| Schedule | id, subject_id, dia_semana, hora (grade de aulas) |

Regras: histórico completo — nada some se o professor apagar/editar (marca-se `removido_no_classroom` e guarda-se a versão anterior).

## 3. Escopos OAuth 2.0 de leitura (somente leitura)

| Escopo | Para quê |
|---|---|
| `classroom.courses.readonly` | Listar turmas e professores |
| `classroom.coursework.me.readonly` | Atividades e minhas entregas |
| `classroom.courseworkmaterials.readonly` | Materiais publicados |
| `classroom.announcements.readonly` | Avisos dos professores |
| `classroom.topics.readonly` | Tópicos/assuntos das turmas |
| `classroom.student-submissions.me.readonly` | Status e notas das minhas entregas |
| `drive.readonly` | Baixar/exportar anexos (Docs, Slides, PDF, imagens) |
| `calendar.readonly` (opcional) | Ler o calendário da turma |
| `calendar.events` (opcional, só com aprovação) | Criar eventos no calendário pessoal |

Nenhum escopo de escrita no Classroom. Tokens com refresh token guardado criptografado no servidor; RLS no banco; botão "apagar tudo".

## 4. Plano de telas (navegação inferior: Início, Matérias, Agenda, Estudar, Perfil)

1. **Início** — "Sábado, 5 de dezembro / Bom dia!", card azul RESUMO DO DIA (2 entregas até amanhã, prova de Biologia na terça; sugestão de 25 min de flashcards de divisão celular), botões "Começar a estudar" e "Ver agenda", "Para entregar" (Lista 4: Funções — Matemática, hoje 23:59; Redação: carta argumentativa — Português, amanhã), "Chegou no Classroom" (caixa de entrada, marcar como lido).
2. **Matérias** — lista por matéria (cor/ícone, pendentes, média); detalhe por matéria com abas Atividades / Materiais / Avisos / Assuntos; renomear, unificar e trocar cor; upload de arquivo próprio (PDF/foto) vinculado à matéria.
3. **Agenda** — calendário mensal dez/2026 (ponto azul = entrega, vermelho = prova), "Próximos dias", sugestão de data detectada pela IA (Prova de História, ter 15/12) com Confirmar / Ignorar, lembretes configuráveis (3 dias, 1 dia, 2 h antes), grade "seg a sex, 7h30".
4. **Estudar** — por assunto: abas Quiz / Flashcards / Discursiva / Simulado; quiz com correção comentada e fonte; flashcards com virar e marcar acerto/erro; mapa mental; modo Tutor (perguntas em vez de resposta pronta); "Explique simples"; ajuda com atividade: explica o enunciado e orienta, SEM dar a resposta pronta.
5. **Perfil / Configurações** — conexão com o Google Classroom (passos, riscos, modo manual), notificações e resumo diário, exportar dados (JSON), apagar tudo, sobre/privacidade.

## 5. Regras de IA (do documento)

- Sempre pt-BR, no nível do aluno. Nunca inventar conteúdo fora do material; conhecimento geral explícito.
- Citar a fonte (arquivo + trecho) em resumos e respostas.
- Datas detectadas são sugestões, nunca eventos automáticos.
- Nunca gerar resposta pronta para atividade avaliativa.

## 6. Configuração do Google Cloud (para a sincronização real — pendente)

1. Criar projeto no Google Cloud Console; ativar Classroom API, Drive API e (opcional) Calendar API.
2. Tela de consentimento OAuth: app em **modo de teste**, cadastrar o e-mail do aluno como usuário de teste (dispensa a verificação do Google para uso pessoal).
3. Criar credenciais OAuth 2.0 (ID do cliente web) e configurar URIs de redirecionamento do app.
4. (Opcional) Pub/Sub: criar tópico e registrar push notifications do Classroom; manter o polling de 15 min como garantia.
5. Variáveis de ambiente: `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`, `OPENAI_API_KEY` (ou outro provedor de IA), `SYNC_INTERVAL_MINUTES=15`, `ENCRYPTION_KEY` (tokens).

## 7. Riscos e limites (do documento)

- A conta da escola pode bloquear apps externos — testar o login no primeiro dia; se bloquear, pedir liberação à TI ou usar o modo manual por upload.
- Escopos do Classroom/Drive exigem verificação do Google para uso público; uso pessoal fica em modo de teste.
- Pub/Sub não cobre todo tipo de publicação — polling obrigatório.
- OCR erra em PDFs escaneados/fotos — mostrar o trecho de origem para conferir.
- IA pode errar — citar fonte; datas são sugestões.

## 8. Roadmap em 4 fases

1. **Fase 1 — Conectar e organizar** (esta entrega cobre a versão funcional em modo demonstração/manual): login, turmas, painel por matéria, caixa de entrada, calendário. Critério: tudo do Classroom aparece certo no app.
2. **Fase 2 — Lembrar:** notificações, resumo diário, alertas, Google Agenda. Critério: nenhum prazo perdido em 2 semanas.
3. **Fase 3 — Entender:** leitura de arquivos, OCR, base de conhecimento, chat com o material, biblioteca pessoal. Critério: perguntas voltam com a fonte certa.
4. **Fase 4 — Ensinar:** resumos, mapas mentais, flashcards, quizzes, simulados, modo tutor, progresso e plano semanal.

## 9. O que testar (por fase)

- **Fase 1:** login em modo de teste; turmas e posts aparecem; renomear/unificar matéria; marcar inbox como lido; confirmar/ignorar sugestão de data; calendário mostra entregas e provas.
- **Fase 2:** lembretes 3d/1d/2h disparam; resumo diário às 7h; alerta de prazo alterado e de nota lançada.
- **Fase 3:** upload de PDF/foto entra na base; pergunta "o que caiu sobre função afim?" responde com fonte.
- **Fase 4:** quiz corrige com fonte; flashcards com repetição espaçada; simulado mistura matérias; progresso por assunto atualiza; plano semanal respeita prazos e pontos fracos.

## 10. Pendente para a publicação real

- Credenciais Google Cloud + tela de consentimento em modo de teste (usuário de teste cadastrado).
- Projeto Supabase (Postgres + pgvector + Storage) e deploy Next.js.
- Verificação do Google (só se for uso público).
- Testar se a conta da escola bloqueia apps externos.
- Nada disso bloqueia o uso imediato do app em modo demonstração/manual.

---

## 11. Versão de produção (Next.js) — como rodar

Pré-requisitos: Node.js 18+ e npm.

```bash
cd ~/workspace/estuda-plus
npm install
npm run dev      # http://localhost:3000
npm run build    # build de produção
npm start        # serve o build
```

O app é mobile-first (coluna máxima de 480px), pt-BR, com 5 abas (Início, Matérias, Agenda, Estudar, Perfil) e persistência local em `localStorage` (chave `estuda-plus-v1`). **As datas do seed são relativas à primeira carga** (hoje = Lista 4, amanhã = Redação, +3 dias = Prova de Biologia, +10 dias = Prova de História sugerida) — o seed não expira. Os dados exibidos são de demonstração, não dados reais do Classroom.

Visual: fonte Nunito auto-hospedada via `next/font` (nenhuma fonte externa), fundo `#F3F5FA`, cartões brancos de raio 18px, primário `#1D6FF2`/`#0F56CE`, verde `#1FA36B`, vermelho `#E5484D`, laranja `#E97A1E`, roxo `#7C4DCE`, modo escuro persistido.

### O que mudou em relação à versão Space
- Datas relativas/dinâmicas no seed (nada de dezembro/2026 fixo).
- Simulado de 6 questões mistas com cronômetro de 20 min; quiz de Divisão celular (10), Genética (5) e Funções (5), todos com correção comentada e fonte.
- Flashcards 6 + 4 + 3, discursiva com 5 pontos de verificação, mapa mental só de Divisão celular, Tutor guiado em 5 passos só de Divisão celular.
- Upload local de PDF/imagem (máx. ~1,5 MB, guardado como dataURL), renomear/trocar cor/unificar matérias, calendário navegável, lembretes 3d/1d/2h, plano semanal marcável, sequência de dias estudados, exportar JSON e apagar tudo.
- Rotas de API reais (`/api/auth/google`, `/api/auth/google/callback`, `/api/sync`, `/api/classroom/courses`, `/api/classroom/coursework`) que retornam 503 explicativo em modo demonstração, e esquema Supabase em `supabase/schema.sql`.

## 12. Como configurar Google Cloud / Supabase (para a sincronização real)

1. **Google Cloud:** crie um projeto no Google Cloud Console; ative as APIs **Classroom** e **Drive** (e **Calendar**, opcional).
2. **Tela de consentimento OAuth:** app em **modo de teste**; cadastre o e-mail do aluno como **usuário de teste** (dispensa a verificação do Google para uso pessoal).
3. **Credenciais:** crie credenciais OAuth 2.0 (ID do cliente web) e anote o ID e o segredo.
4. **Variáveis:** copie `.env.example` para `.env.local` e preencha `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI` (ex.: `http://localhost:3000/api/auth/google/callback`), `NEXTAUTH_URL` e `ENCRYPTION_KEY` (32 bytes em base64: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`).
5. **Supabase:** crie um projeto, rode `supabase/schema.sql` no SQL Editor (Postgres + pgvector, RLS por `auth.uid()`), e preencha `SUPABASE_URL`, `SUPABASE_ANON_KEY` e `SUPABASE_SERVICE_ROLE_KEY`.
6. **Conectar:** no app, Perfil → Conectar ao Classroom → "Conectar conta Google". Depois, `POST /api/sync` executa a primeira sincronização.
7. **Risco conhecido:** a conta da escola pode bloquear apps externos — teste o login no primeiro dia; se bloquear, peça liberação à TI ou use o modo manual por upload.

Escopos usados (somente leitura): `classroom.courses.readonly`, `classroom.coursework.me.readonly`, `classroom.courseworkmaterials.readonly`, `classroom.announcements.readonly`, `classroom.topics.readonly`, `classroom.student-submissions.me.readonly`, `drive.readonly`, `calendar.readonly` (opcional).

## 13. Como publicar no Vercel

**Publicado em 2026-12-05:** https://estuda-micaelmarques380-3161s-projects.vercel.app/ (projeto Vercel `estuda-`, deploy automático a cada push na branch `main` do repositório `Micael07/estuda-`; framework Next.js, Node 22.x, sem proteção SSO — a URL abre direto). Para republicar, basta dar push na `main`.

1. Suba o conteúdo de `~/workspace/estuda-plus/` para o repositório **novo** `Micael07/estuda-` (não toque em nenhum outro repositório).
2. No Vercel: **Add New → Project → Import** o repositório `Micael07/estuda-` (framework Next.js, detectado automaticamente).
3. **Sem variáveis de ambiente obrigatórias** para o modo demonstração — o app funciona sem nenhuma variável. Adicione as do `.env.example` só quando for ativar a sincronização real.
4. Deploy. O PWA (`manifest.webmanifest` + `sw.js`, registrado só em produção) fica instalável.

## 14. O que falta para a sincronização real

- Credenciais Google Cloud + tela de consentimento em modo de teste com o e-mail do aluno cadastrado.
- Projeto Supabase criado com o `schema.sql` aplicado.
- Persistir o refresh token cifrado (AES-256-GCM, `ENCRYPTION_KEY`) na tabela `User` após o callback OAuth — hoje o callback cifra o token e informa o próximo passo, sem salvar.
- Implementar o job de sincronização em `POST /api/sync` (ler token cifrado → renovar access token → Classroom API → gravar Post/Assignment/CalendarEvent) e o polling de 15 min (`SYNC_INTERVAL_MINUTES`).
- Testar se a conta da escola bloqueia apps externos.
- Verificação do Google (só se o uso deixar de ser pessoal).
- Nada disso bloqueia o uso imediato em modo demonstração/manual.
