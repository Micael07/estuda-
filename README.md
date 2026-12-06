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
- **Sincronização real (v1.1.0):** login visível, sessão cifrada e `POST /api/sync` real implementados (ver seção 6b e `COMO_SINCRONIZAR_CLASSROOM.md`). NÃO está ativa em produção porque nenhuma credencial do Google foi fornecida — nada é inventado como conectado. Modo demonstração/manual já vem carregado com os dados reais do exemplo (Biologia, Matemática, Português, História).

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

**9 escopos no total:** 3 de identidade + 6 do Classroom. Os 3 de identidade
(`openid`, `email`, `profile`) são obrigatórios — sem eles o Google não
devolve o e-mail da conta e o callback não consegue identificar quem entrou
(o login falhava com erro "userinfo" mesmo com o consentimento aceito).
Cadastre os 9 em Google Cloud Console > Google Auth Platform > Acesso a dados.

| Escopo | Para quê |
|---|---|
| `openid` | Identidade — saber qual conta entrou |
| `email` | Ler o e-mail da conta (sem ele, o login não conclui) |
| `profile` | Nome da conta |
| `classroom.courses.readonly` | Listar turmas e professores |
| `classroom.coursework.me.readonly` | Atividades e minhas entregas |
| `classroom.courseworkmaterials.readonly` | Materiais publicados |
| `classroom.announcements.readonly` | Avisos dos professores |
| `classroom.topics.readonly` | Tópicos/assuntos das turmas |
| `classroom.student-submissions.me.readonly` | Status e notas das minhas entregas |
| `drive.readonly` (opcional) | Baixar/exportar anexos (Docs, Slides, PDF, imagens) — só para anexos |
| `calendar.readonly` (opcional) | Ler o calendário da turma |

O login pede **os 9 escopos (3 de identidade + 6 do Classroom)**; Drive e Calendar são opcionais e não entram no fluxo padrão. Nenhum escopo de escrita no Classroom. Tokens com refresh token guardado criptografado no servidor; RLS no banco; botão "apagar tudo".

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

## 6. Configuração do Google Cloud (para a sincronização real)

**Guia completo, só Classroom:** [`COMO_SINCRONIZAR_CLASSROOM.md`](COMO_SINCRONIZAR_CLASSROOM.md) — com URLs, cliques, variáveis do Vercel, checklist e erros comuns. Resumo:

1. Criar projeto no Google Cloud Console; ativar **apenas a Classroom API** (Drive API opcional, só para anexos).
2. Tela de consentimento OAuth: app em **modo de teste**, cadastrar o e-mail do aluno como usuário de teste (dispensa a verificação do Google para uso pessoal) e, em **Google Auth Platform → Acesso a dados**, adicionar os escopos de identidade `openid`, `email` e `profile` junto com os 6 do Classroom (9 no total — sem os 3 de identidade o login falha, pois o Google não devolve o e-mail).
3. Criar credenciais OAuth 2.0 (Aplicativo da Web) com origem autorizada `https://estuda-micaelmarques380-3161s-projects.vercel.app` e redirecionamento `https://estuda-micaelmarques380-3161s-projects.vercel.app/api/auth/google/callback`.
4. (Opcional) Pub/Sub: criar tópico e registrar push notifications do Classroom; manter o polling de 15 min como garantia.
5. Variáveis de ambiente no Vercel (projeto `estuda-`, Production): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `ENCRYPTION_KEY`. Não configure `NEXTAUTH_URL`, `AI_PROVIDER` nem `AI_API_KEY` — não há NextAuth nem provedor de IA neste app. O Supabase é opcional e fica pendente de propósito (ver seção 8). Depois, redeploy.

## 6b. Login — como funciona (v1.1.0)

- **Botão visível:** "Entrar com a conta Google" no topo da tela **Início** e em **Perfil**, com o selo de status sempre visível: "Não conectado — modo demonstração" ou "Conectado como \<email\> — sincronizado há X".
- **Sessão:** após o callback do Google, o code é trocado por tokens; o e-mail da conta é obtido em 3 tentativas (userinfo → perfil do Classroom `userProfiles/me` → e-mail do `id_token`); o refresh token é cifrado (AES-256-GCM, `ENCRYPTION_KEY`) e guardado num cookie httpOnly seguro. Quando o Supabase está configurado, o refresh token cifrado também é salvo em `User.google_refresh_token_encrypted`. Rotas: `/api/auth/google` (início, com `state` anti-CSRF), `/api/auth/google/callback`, `/api/auth/status` (conectado/e-mail/última sync) e `/api/auth/logout` (apaga a sessão).
- **Sem credenciais:** o botão Entrar não mostra erro seco — abre a tela de conexão com o passo a passo. `/api/auth/google` sem credenciais responde 503 explicativo.
- **Primeira sincronização:** após o login, o app dispara `POST /api/sync` e mostra "Sincronizando turmas..." e depois "X turmas, Y atividades importadas". As turmas reais sempre ganham matérias novas `cls-<courseId>` (nunca reutilizam as de exemplo por nome).
- **Modo demonstração:** o app nunca trava sem credenciais nem sem login.

- O Google pode recusar o acesso (403) se a conta não for a mesma do Classroom — testar o login no primeiro dia; se bloquear, pedir liberação à TI ou usar o modo manual por upload.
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
- Testar se o acesso for recusado pelo Google (403).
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
- Rotas de API reais (`/api/auth/google`, `/api/auth/google/callback`, `/api/auth/status`, `/api/auth/logout`, `/api/sync`, `/api/classroom/courses`, `/api/classroom/coursework`): login com sessão cifrada em cookie httpOnly (+ Supabase quando configurado), sincronização real do Classroom com contagens e fusão das turmas/atividades no app, e 503 explicativo em modo demonstração. Esquema Supabase em `supabase/schema.sql`.

## 12. Como configurar Google Cloud / Supabase (para a sincronização real)

**Siga o guia completo, só Classroom:** [`COMO_SINCRONIZAR_CLASSROOM.md`](COMO_SINCRONIZAR_CLASSROOM.md) — ele é a referência (URLs, cliques, variáveis do Vercel, checklist e erros comuns). Resumo:

1. **Google Cloud:** crie um projeto; ative **apenas a Classroom API** (Drive API opcional, só para anexos).
2. **Tela de consentimento OAuth:** app em **modo de teste**; cadastre o e-mail do aluno como **usuário de teste** (dispensa a verificação do Google para uso pessoal) e, em **Google Auth Platform → Acesso a dados**, adicione os escopos de identidade `openid`, `email` e `profile` junto com os 6 do Classroom.
3. **Credenciais:** OAuth 2.0 (Aplicativo da Web) com origem `https://estuda-micaelmarques380-3161s-projects.vercel.app` e redirecionamento `https://estuda-micaelmarques380-3161s-projects.vercel.app/api/auth/google/callback`.
4. **Variáveis no Vercel** (projeto `estuda-`, Production): `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET`, `GOOGLE_REDIRECT_URI`, `ENCRYPTION_KEY` (32 bytes em base64: `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`). Depois, **redeploy**.
5. **Supabase (opcional, pendente de propósito):** não configurado — a sessão fica no cookie seguro e a sincronização funciona do mesmo jeito. Se um dia for ativado, crie um projeto, rode `supabase/schema.sql` no SQL Editor e preencha `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY`.
6. **Conectar:** no app, toque em **Entrar com a conta Google** na tela Início, escolha a conta do Classroom e aceite somente os escopos de leitura. A primeira sincronização roda sozinha e mostra quantas turmas e atividades foram importadas.
7. **Risco conhecido:** o Google pode recusar o acesso (403) — teste o login no primeiro dia; se bloquear, confira se a conta é a mesma do Classroom ou use o modo manual por upload.

Escopos pedidos no login (somente leitura — 9 no total: 3 de identidade + 6 do Classroom): `openid`, `email`, `profile`, `classroom.courses.readonly`, `classroom.coursework.me.readonly`, `classroom.courseworkmaterials.readonly`, `classroom.announcements.readonly`, `classroom.topics.readonly`, `classroom.student-submissions.me.readonly`. Opcionais, fora do fluxo padrão: `drive.readonly` (anexos) e `calendar.readonly` (calendário da turma).

## 13. Como publicar no Vercel

**Publicado em 2026-12-05:** https://estuda-micaelmarques380-3161s-projects.vercel.app/ (projeto Vercel `estuda-`, deploy automático a cada push na branch `main` do repositório `Micael07/estuda-`; framework Next.js, Node 22.x, sem proteção SSO — a URL abre direto). Para republicar, basta dar push na `main`.

1. Suba o conteúdo de `~/workspace/estuda-plus/` para o repositório **novo** `Micael07/estuda-` (não toque em nenhum outro repositório).
2. No Vercel: **Add New → Project → Import** o repositório `Micael07/estuda-` (framework Next.js, detectado automaticamente).
3. **Sem variáveis de ambiente obrigatórias** para o modo demonstração — o app funciona sem nenhuma variável. Adicione as do `.env.example` só quando for ativar a sincronização real.
4. Deploy. O PWA (`manifest.webmanifest` + `sw.js`, registrado só em produção) fica instalável.

## 14. O que falta para a sincronização real

- Credenciais Google Cloud + tela de consentimento em modo de teste com o e-mail do aluno cadastrado (ver `COMO_SINCRONIZAR_CLASSROOM.md`).
- Projeto Supabase criado com o `schema.sql` aplicado (opcional — sem ele a sessão fica no cookie e a sincronização funciona).
- Testar se o acesso for recusado pelo Google (403).
- Verificação do Google (só se o uso deixar de ser pessoal).
- **Já implementado (v1.1.0):** login visível com sessão cifrada, persistência do refresh token cifrado (cookie httpOnly + Supabase quando configurado) e `POST /api/sync` real (turmas, atividades, materiais e avisos, com fusão no app). Falta apenas o polling automático de 15 min em segundo plano e a gravação das turmas importadas nas tabelas do Supabase (hoje a fusão é no aparelho do aluno).
- **Remoção dos exemplos (v1.2.0): após uma sincronização com pelo menos 1 turma real, os dados de demonstração (Biologia, Matemática, Português e História de exemplo e seus itens) são removidos automaticamente — com 0 turmas, os exemplos ficam para o app não ficar vazio. Quem sincronizou antes da v1.2.0 tem os itens sincronizados migrados das matérias de exemplo para as matérias `cls-` na próxima sincronização, e pode remover os exemplos manualmente em Perfil → Seus dados → "Remover dados de exemplo". "Apagar tudo" continua sendo o reset que recarrega a demonstração.
- **Auditoria v1.3.0 (2026-12-05):** quiz sem dupla soma de acertos; materiais e avisos reais do Classroom importados de verdade (inbox + Matérias, com link, dedup por id); paginação com `nextPageToken` em turmas, atividades, materiais e avisos; atividade sem prazo fica "sem prazo definido" (sem prazo inventado); dedup por (turma + id); logout e "Apagar tudo" limpam os dados reais e encerram a sessão; arquivos enviados nunca são apagados na remoção dos exemplos (passam para a primeira turma real); lembretes/resumo/sequência honestos (sem notificação inventada; sequência = dias reais de uso); botão "Entrar" desabilitado enquanto o status carrega; PWA com ícones PNG 192/512 e `/api/*` fora do cache do service worker; fonte Nunito aplicada; textos "conta da escola" trocados por "conta Google"/"conta do Classroom"; versões alinhadas em 1.3.0.
- **Gerenciador + estudo v1.4.0 (2026-12-05):** o app deixa de ser só visualização e vira gerenciador. (1) **Status real de cada atividade:** `POST /api/sync` agora busca, para cada atividade, `studentSubmissions?userId=me` (escopo só-leitura `classroom.student-submissions.me.readonly`, já pedido no login — nenhum escopo novo) e devolve estado da entrega, atraso, nota (atribuída/rascunho), pontos máximos, data de atualização e link; o app mostra os selos “A entregar”, “Entregue”, “Devolvida / com nota”, “Atrasada”, “Sem prazo” e “Sem entrega”. Falha numa entrega não quebra o sync (contada em `submissionFailures` e avisada no resumo). O re-sync **atualiza** a atividade existente (status, nota, prazo, link, descrição) sem duplicar, preservando anotação/checklist locais. (2) **Tarefas:** contadores no topo da Início (hoje, amanhã, atrasadas, entregues, com nota) e filtros Todas / A entregar / Entregues / Atrasadas / Sem prazo / Por matéria — os mesmos filtros na aba Atividades de cada matéria, sem criar 6ª aba. Cada cartão mostra matéria, título, prazo, pontos, nota e selo, com “Ver detalhes”, “Abrir no Classroom ↗”, “Marcar como feita” (local, com desfazer), anotação livre e checklist de passos (tudo local, no aparelho). Progresso por matéria (% entregues/no prazo) na lista de Matérias e no detalhe. (3) **Avisos separados:** o inbox da Início agora tem duas listas — “Avisos” e “Materiais” — com filtro por matéria; aviso não se mistura mais com atividade; “Marcar como lido” persiste no aparelho (também na aba Avisos de cada matéria). (4) **Entrega:** o botão “Entregar no Classroom” abre o link da atividade no navegador, onde a entrega acontece; ao voltar e tocar “Sincronizar agora”, o status vira “Entregue”. Isso está explícito no cartão da atividade e em Perfil → Sobre. (5) **Estudar por atividade real:** resumo (pontos-chave + o que a atividade pede, com fonte) e exercícios de prática sobre o assunto, gerados no aparelho a partir do título/descrição/materiais — na aba Estudar e no detalhe da atividade. Sem material suficiente, o app diz isso em vez de inventar. Nunca gera resposta pronta de atividade avaliada: o Tutor explica o enunciado e orienta os passos. Os 3 assuntos de exemplo mantêm quiz/flashcards/simulado existentes. (6) **Interface:** selos legíveis, botões com altura mínima de toque (min-h-11), estados vazios com orientação em cada lista/filtro, mesma identidade (azul, Nunito, mobile-first, pt-BR).

## 15. Pendente de propósito (não é bug)
- **Supabase como persistência:** não configurado de propósito. A sessão vive no cookie httpOnly e os dados no aparelho (localStorage). O `supabase/schema.sql` e o `saveRefreshTokenToSupabase` continuam no código para uso futuro, mas nada depende deles hoje.
- **Polling automático de 15 min:** não existe de propósito — a sincronização é manual ("Sincronizar agora") e precisa da sessão/cookie do navegador. Não há cron nem job em segundo plano.
- **Ícones PWA PNG 192/512:** os arquivos existem em `public/` (`icon-192.png`, `icon-512.png`), mas nunca foram enviados ao GitHub (o conector GitHub rejeita binários e não há credencial git neste ambiente) — em produção, `/icon-192.png` e `/icon-512.png` ainda retornam 404. Correção: upload manual via GitHub web em `Micael07/estuda-` → `public/`; o push dispara redeploy automático no Vercel.
- **Entrega dentro do app (decisão v1.4.0, não implementada de propósito):** enviar a entrega pela API exigiria o escopo de escrita `classroom.coursework.me` (não-readonly), novo consentimento do aluno, risco de verificação do Google e quebraria a garantia de só-leitura do app. Por isso a entrega continua sendo feita no Classroom pelo navegador (botão “Entregar no Classroom” no cartão da atividade) e o status é atualizado na sincronização seguinte. Para entrega dentro do app um dia, falta: (1) adicionar o escopo de escrita em `OAUTH_SCOPES` e no Google Cloud (Acesso a dados); (2) o aluno aceitar o novo consentimento (e, possivelmente, a verificação do Google para o app); (3) implementar `POST /api/classroom/submit` com `turnIn`/`reclaim` da Classroom API e o botão “Entregar” chamando essa rota; (4) tratar anexos (upload para o Drive) e o caso de atividade já entregue/devolvida.

- Nada disso bloqueia o uso imediato em modo demonstração/manual.
