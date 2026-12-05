-- Estuda+ — esquema Supabase (Postgres + pgvector)
-- Rode no SQL Editor do Supabase. RLS habilitado em todas as tabelas:
-- cada usuário só vê as próprias linhas (políticas por auth.uid()).
-- ATENÇÃO: o RLS exige autenticação do Supabase (auth.users); sem login,
-- as políticas abaixo bloqueiam o acesso — é o comportamento esperado.

create extension if not exists vector;

-- Usuário (aluno). O refresh token do Google fica CIFRADO (AES-256-GCM).
create table if not exists public."User" (
  id uuid primary key default gen_random_uuid(),
  auth_id uuid references auth.users(id) on delete cascade,
  nome text,
  email text unique,
  google_account text,
  google_refresh_token_encrypted text,
  preferencias jsonb default '{}'::jsonb,
  created_at timestamptz default now()
);

create table if not exists public."Subject" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  nome text not null,
  cor text default '#1D6FF2',
  icone text,
  turmas_classroom jsonb default '[]'::jsonb,
  oculta boolean default false,
  created_at timestamptz default now()
);

create table if not exists public."Post" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  subject_id uuid references public."Subject"(id) on delete set null,
  classroom_id text,
  tipo text check (tipo in ('atividade','material','aviso')),
  titulo text,
  texto text,
  autor text,
  link_original text,
  versao int default 1,
  removido_no_classroom boolean default false,
  publicado_em timestamptz,
  created_at timestamptz default now()
);

create table if not exists public."Attachment" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  post_id uuid references public."Post"(id) on delete cascade,
  arquivo text,
  tipo text,
  texto_extraido text,
  status_processamento text default 'pendente',
  created_at timestamptz default now()
);

create table if not exists public."Assignment" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  post_id uuid references public."Post"(id) on delete cascade,
  subject_id uuid references public."Subject"(id) on delete set null,
  prazo timestamptz,
  pontuacao numeric,
  status_entrega text default 'pendente' check (status_entrega in ('pendente','entregue','atrasada')),
  nota numeric,
  created_at timestamptz default now()
);

create table if not exists public."Topic" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  subject_id uuid references public."Subject"(id) on delete cascade not null,
  nome text not null,
  percentual_dominado numeric,
  created_at timestamptz default now()
);

-- Base de conhecimento por assunto (embeddings pgvector, 1536 dims).
create table if not exists public."KnowledgeChunk" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  topic_id uuid references public."Topic"(id) on delete cascade,
  texto text not null,
  embedding vector(1536),
  origem text,
  created_at timestamptz default now()
);

create table if not exists public."UserFile" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  subject_id uuid references public."Subject"(id) on delete set null,
  topic_id uuid references public."Topic"(id) on delete set null,
  nome text not null,
  tipo text,
  conteudo_local text,
  storage_path text,
  created_at timestamptz default now()
);

create table if not exists public."StudyItem" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  topic_id uuid references public."Topic"(id) on delete cascade,
  tipo text check (tipo in ('resumo','mapa mental','flashcard','questão','simulado')),
  conteudo jsonb not null,
  fonte text,
  created_at timestamptz default now()
);

create table if not exists public."QuizAttempt" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  study_item_id uuid references public."StudyItem"(id) on delete set null,
  acerto boolean,
  resposta jsonb,
  created_at timestamptz default now()
);

create table if not exists public."Reminder" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  assignment_id uuid references public."Assignment"(id) on delete cascade,
  event_id uuid references public."CalendarEvent"(id) on delete cascade,
  antecedencia text check (antecedencia in ('3d','1d','2h')),
  ativo boolean default true,
  created_at timestamptz default now()
);

create table if not exists public."CalendarEvent" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  titulo text not null,
  data date not null,
  hora time,
  tipo text check (tipo in ('entrega','prova','aula')),
  origem text check (origem in ('classroom','sugestao_ia','manual')),
  confirmado boolean default false,
  created_at timestamptz default now()
);

create table if not exists public."Schedule" (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references public."User"(id) on delete cascade not null,
  subject_id uuid references public."Subject"(id) on delete cascade,
  dia_semana int check (dia_semana between 0 and 6),
  hora time not null,
  created_at timestamptz default now()
);

-- Índices
create index if not exists idx_post_user on public."Post"(user_id);
create index if not exists idx_post_subject on public."Post"(subject_id);
create index if not exists idx_assignment_user_prazo on public."Assignment"(user_id, prazo);
create index if not exists idx_event_user_data on public."CalendarEvent"(user_id, data);
create index if not exists idx_chunk_topic on public."KnowledgeChunk"(topic_id);
create index if not exists idx_chunk_embedding on public."KnowledgeChunk" using ivfflat (embedding vector_cosine_ops) with (lists = 100);

-- RLS: habilitar em todas as tabelas e criar políticas por auth.uid().
-- O dono de cada linha é identificado por user_id -> User.auth_id.
alter table public."User" enable row level security;
alter table public."Subject" enable row level security;
alter table public."Post" enable row level security;
alter table public."Attachment" enable row level security;
alter table public."Assignment" enable row level security;
alter table public."Topic" enable row level security;
alter table public."KnowledgeChunk" enable row level security;
alter table public."UserFile" enable row level security;
alter table public."StudyItem" enable row level security;
alter table public."QuizAttempt" enable row level security;
alter table public."Reminder" enable row level security;
alter table public."CalendarEvent" enable row level security;
alter table public."Schedule" enable row level security;

-- Função auxiliar: o auth_id do usuário dono da linha.
create or replace function public.is_owner(p_user_id uuid)
returns boolean language sql stable as $$
  select exists (
    select 1 from public."User" u
    where u.id = p_user_id and u.auth_id = auth.uid()
  );
$$;

-- Políticas (select/insert/update/delete) — mesmo padrão para todas as tabelas
-- com user_id; a tabela "User" usa o próprio auth_id.
do $$
declare t text;
begin
  for t in select unnest(array['Subject','Post','Attachment','Assignment','Topic','KnowledgeChunk','UserFile','StudyItem','QuizAttempt','Reminder','CalendarEvent','Schedule'])
  loop
    execute format('create policy %I_owner_all on public.%I for all using (public.is_owner(user_id)) with check (public.is_owner(user_id));', lower(t) || '_owner', t);
  end loop;
end $$;

create policy user_owner_all on public."User" for all
  using (auth_id = auth.uid()) with check (auth_id = auth.uid());
