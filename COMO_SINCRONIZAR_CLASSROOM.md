# Como sincronizar SÓ o Google Classroom — Estuda+

> Guia completo, em pt-BR. Siga na ordem. O login real só funciona depois
> que **você** fizer estes passos — as credenciais são suas e não podem ser
> inventadas. Sem elas, o app continua funcionando em modo demonstração.

**App em produção:** https://estuda-micaelmarques380-3161s-projects.vercel.app/
**Repositório:** https://github.com/Micael07/estuda-
**Tempo estimado:** 20–30 minutos (a maior parte é esperar as telas do Google).

---

## Antes de começar: o que você vai precisar

- Uma conta Google com acesso ao Google Cloud (pode ser a sua conta pessoal;
  a conta da **escola** só entra no passo 7, na hora de entrar no app).
- O e-mail da **conta da escola** — a mesma que você usa no Google Classroom.
- Acesso ao projeto no Vercel chamado **estuda-** (para colocar as variáveis).

## O que o app lê — e o que ele NUNCA faz

**O app lê (somente leitura):** turmas, professores, atividades, materiais,
avisos, tópicos e as suas entregas e notas.

**O app NUNCA:** publica, entrega, altera ou apaga nada no Classroom, em
nome de nenhum professor ou aluno. Não há nenhum escopo de escrita.

**Escopos pedidos no login (só leitura — 9 no total):**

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

> **Os 3 escopos de identidade são obrigatórios.** Sem `openid`, `email`
> e `profile` o Google não devolve o e-mail da conta e o login falha com
> "Não foi possível ler o e-mail da conta Google", mesmo com o consentimento
> aceito. Cadastre os 9 em **Google Auth Platform → Acesso a dados** (passo 3
> abaixo). O app tem ainda 2 reservas no callback (perfil do Classroom e
> `id_token`), mas o caminho certo é pedir os 3 escopos de identidade.

**Opcionais (não são pedidos no login padrão):**

- `drive.readonly` — só para baixar anexos (Docs, Slides, PDF, imagens).
  Ative a Drive API e inclua o escopo apenas se quiser os anexos.
- `calendar.readonly` — só para ler o calendário da turma. Totalmente
  opcional; a agenda do app funciona sem ele.

---

## Passo 1 — Criar o projeto no Google Cloud

1. Abra https://console.cloud.google.com/ e entre com a sua conta Google.
2. No topo, clique no seletor de projeto → **Novo projeto**.
3. Nome: `estuda-plus` (ou outro nome que você reconheça) → **Criar**.
4. Aguarde o projeto ser criado e confirme que ele está selecionado no topo.

## Passo 2 — Ativar APENAS a Classroom API

1. No menu lateral, vá em **APIs e serviços → Biblioteca**.
2. Pesquise **Google Classroom API** → abra → clique em **Ativar**.
3. É só ela que é obrigatória. Se quiser anexos depois, ative também a
   **Google Drive API** — mas o login e a sincronização funcionam sem ela.
4. Não ative a Calendar API, a menos que você queira o calendário da turma.

## Passo 3 — Tela de consentimento OAuth em modo de teste

1. Vá em **APIs e serviços → Tela de consentimento OAuth**.
2. Em **Tipo de usuário**, escolha **Externo** → **Criar**.
   (Para uso pessoal, "Externo" em modo de teste é o caminho certo.)
3. Preencha:
   - **Nome do app:** `Estuda+`
   - **E-mail de suporte do usuário:** o seu e-mail
   - **E-mail do desenvolvedor:** o seu e-mail
4. Clique em **Salvar e continuar** para ir à tela de escopos.
5. Na tela **Acesso a dados / Escopos**, clique em **Adicionar ou remover
   escopos** e marque os 9 escopos da tabela acima — primeiro os 3 de
   identidade (`openid`, `email`, `profile`) e depois os 6 do Classroom.
   Se algum não aparecer na busca, use **Adicionar manualmente** e cole o
   endereço dele. Clique em **Atualizar** e depois em **Salvar e continuar**.
   (Sem os 3 de identidade, o login falha no final — o Google não devolve
   o e-mail da conta.)
6. Na tela **Usuários de teste**, clique em **Adicionar usuários** e
   cadastre **o e-mail da sua conta da escola** — a mesma que você usa no
   Classroom. Depois clique em **Salvar**.

> **Por que o modo de teste dispensa a verificação do Google?**
> A verificação do Google só é exigida para apps públicos, usados por
> qualquer pessoa. Em modo de teste, só os e-mails cadastrados como
> usuários de teste conseguem entrar — e é exatamente isso que você quer
> para uso pessoal. O app vai mostrar "não verificado" na primeira tela
> do Google; é normal em modo de teste (veja "Se der errado", abaixo).

## Passo 4 — Criar as credenciais OAuth 2.0

1. Vá em **APIs e serviços → Credenciais**.
2. Clique em **+ Criar credenciais → ID do cliente OAuth**.
3. **Tipo de aplicativo:** **Aplicativo da Web**.
4. **Nome:** `Estuda+ Web`.
5. Em **Origens JavaScript autorizadas**, clique em **Adicionar URI** e
   coloque exatamente:
   - `https://estuda-micaelmarques380-3161s-projects.vercel.app`
6. Em **URIs de redirecionamento autorizados**, clique em **Adicionar URI**
   e coloque exatamente:
   - `https://estuda-micaelmarques380-3161s-projects.vercel.app/api/auth/google/callback`
   - Se for testar no computador, adicione também:
     `http://localhost:3000/api/auth/google/callback`
7. Clique em **Criar**. Vai aparecer uma janela com o **ID do cliente** e
   a **Chave secreta do cliente** — copie os dois para um lugar seguro.
   A chave secreta só aparece por completo nesta hora.
8. Gere a chave de criptografia do app (no seu computador, no terminal):
   `node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"`
   Copie o resultado — é o valor da `ENCRYPTION_KEY`.

## Passo 5 — Colocar as variáveis no Vercel

1. Abra https://vercel.com/ e entre no projeto **estuda-**.
2. Vá em **Settings → Environment Variables**.
3. Adicione **uma por uma**, marcando o ambiente **Production**:

| Variável | Valor |
|---|---|
| `GOOGLE_CLIENT_ID` | o ID do cliente do passo 4 |
| `GOOGLE_CLIENT_SECRET` | a chave secreta do passo 4 |
| `GOOGLE_REDIRECT_URI` | `https://estuda-micaelmarques380-3161s-projects.vercel.app/api/auth/google/callback` |
| `NEXTAUTH_URL` | `https://estuda-micaelmarques380-3161s-projects.vercel.app` |
| `ENCRYPTION_KEY` | o valor gerado no passo 4, item 8 |
| `SYNC_INTERVAL_MINUTES` | `15` |

4. **Supabase (opcional):** sem ele, a sua sessão fica guardada com
   segurança no cookie do navegador e tudo funciona. Com ele, o refresh
   token cifrado também fica salvo na nuvem e a sessão sobrevive à troca
   de aparelho. Se quiser, crie o projeto no Supabase, rode o arquivo
   `supabase/schema.sql` no SQL Editor e preencha também:
   `SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`.

> Nunca coloque valores reais de segredos dentro do repositório ou no
> `.env.example` — só no Vercel (e, para testar no computador, no
> `.env.local`, que nunca é enviado ao GitHub).

## Passo 6 — Redeploy no Vercel

Variáveis novas só valem depois de um novo deploy:

1. No Vercel, vá em **Deployments**.
2. Abra o deploy mais recente (production) → menu **⋯** → **Redeploy**.
3. Aguarde ficar **Ready**. Se preferir, qualquer push novo na branch
   `main` do repositório também gera um deploy automático.

## Passo 7 — Entrar com a conta da escola no app

1. Abra https://estuda-micaelmarques380-3161s-projects.vercel.app/
2. Na tela **Início**, no topo, toque em **Entrar com a conta Google (escola)**.
3. Escolha a **conta da escola** — a mesma do Classroom. Se aparecer outra
   conta, toque em "Usar outra conta" e digite o e-mail da escola.
4. O Google vai mostrar a tela de permissão. Confira que os escopos são
   **os 9 de leitura (3 de identidade + 6 do Classroom)** listados acima e toque em
   **Permitir**. (Se aparecer "O Google não verificou este app", toque em
   **Continuar** — é o aviso normal do modo de teste; o app é seu, em modo de teste, com a sua conta.)
5. O app volta já logado e começa a sincronizar sozinho: você vai ver
   **"Sincronizando turmas..."** e depois
   **"Sincronizado: X turma(s), Y atividade(s) importada(s)."**
6. Confira em **Matérias** se as suas turmas apareceram e, em **Agenda**,
   se os prazos entraram. O selo no topo passa a mostrar
   **"Conectado como seu@email.da.escola"**.

## Passo 8 — Confirmar a primeira sincronização

- **Início:** o selo verde "Conectado como ..." aparece no topo.
- **Matérias:** suas turmas do Classroom aparecem na lista (as matérias de
  demonstração continuam lá para estudo).
- **Agenda:** as entregas e provas reais entram no calendário.
- **Chegou no Classroom:** aparece um aviso "Classroom sincronizado" com
  os números importados.
- Para sincronizar de novo a qualquer momento, toque em
  **"Sincronizar agora"** no selo verde ou em **Perfil**.
- O app verifica novidades a cada 15 minutos quando você abre ele
  (o polling de 15 min é a garantia — nem toda publicação do Classroom
  gera notificação automática).

---

## Checklist — está pronto quando...

- [ ] Projeto criado no Google Cloud e só a Classroom API ativada.
- [ ] Tela de consentimento em modo de teste, com o e-mail da escola como usuário de teste.
- [ ] Os 9 escopos (3 de identidade + 6 do Classroom) adicionados em Google Auth Platform → Acesso a dados.
- [ ] Credenciais de Aplicativo da Web criadas, com a origem e o redirect exatos.
- [ ] Variáveis no Vercel (Production) preenchidas e redeploy feito (Ready).
- [ ] Login feito no app com a conta da escola, escopos de leitura aceitos.
- [ ] Selo "Conectado como ..." visível e turmas/atividades conferidas.

## Se der errado

| Erro / sintoma | O que significa e o que fazer |
|---|---|
| **"Não foi possível ler o e-mail da conta Google"** | Os escopos de identidade (`openid`, `email`, `profile`) não estão em **Acesso a dados** no Google Cloud, e as 2 reservas do app (perfil do Classroom e `id_token`) também não devolveram o e-mail. Adicione os 3 escopos em Google Auth Platform → Acesso a dados, salve e entre de novo. |
| **"Acesso bloqueado" / erro 403 ao sincronizar** | A conta da escola bloqueou apps externos. Peça à TI da escola para liberar o acesso à Classroom API / apps de terceiros para a sua conta. Enquanto isso, continue no modo manual por upload de arquivos. |
| **"O Google não verificou este app"** | Normal em modo de teste. Toque em **Avançado → Acessar** (o app é seu, com a sua conta). Só continue se for o seu projeto `estuda-plus`. |
| **"redirect_uri_mismatch" (erro 400)** | A URI de redirecionamento no Google Cloud não é idêntica à do app. Confira o passo 4, item 6, caractere por caractere, e confira a variável `GOOGLE_REDIRECT_URI` no Vercel. |
| **"invalid_grant" ao entrar de novo** | O token antigo foi revogado. Toque em **Sair** no app e entre de novo. |
| **O botão Entrar abre o passo a passo, não o Google** | As credenciais ainda não estão no Vercel ou o redeploy não foi feito. Revise o passo 5 e faça o passo 6. |
| **"Sincronizado: 0 turmas"** | A conta que entrou não tem turmas ativas no Classroom, ou entrou com a conta errada. Saia e entre com a conta da escola. |
| **Login feito, mas depois de 1 hora pede login de novo** | O refresh token não foi salvo (o Google só o devolve no primeiro consentimento). Toque em **Sair**, entre de novo e aceite as permissões. |
| **"ENCRYPTION_KEY inválida"** | A chave no Vercel não é base64 de 32 bytes. Gere outra com o comando do passo 4, item 8, e faça redeploy. |

## Sair / desconectar

- Toque em **Sair** no selo verde (Início) ou em **Perfil**. Isso apaga o
  cookie da sessão neste aparelho — o refresh token cifrado é descartado.
- Para revogar de vez o acesso no Google, vá em
  https://myaccount.google.com/permissions, ache o **Estuda+** e toque em
  **Remover acesso**.
- O botão **Apagar tudo** (Perfil → Seus dados) apaga os dados locais do
  aparelho; nada é enviado ao Classroom.

## Perguntas frequentes

**Preciso do Supabase para sincronizar?**
Não. Sem Supabase, a sessão vive no cookie seguro do navegador e a
sincronização funciona. O Supabase só é necessário para guardar o token
na nuvem e para a base de conhecimento com busca semântica (fases 3 e 4).

**O app vai entregar atividades por mim?**
Não. Ele só lê. Nada é publicado, entregue ou alterado no Classroom.

**E se a escola bloquear?**
O app continua funcionando em modo manual: você envia PDFs e fotos do
caderno na Biblioteca de cada matéria e usa quiz, flashcards e simulado
normalmente. Peça a liberação à TI quando puder.

**Posso usar outra conta Google que não a da escola?**
Só a conta da escola vê as turmas do Classroom. Com outra conta, a
sincronização volta com 0 turmas.
