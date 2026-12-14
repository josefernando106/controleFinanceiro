-- Migração 003 — lista de compras
-- Rodar no Supabase: Dashboard > SQL Editor > colar e executar.
-- Pode ser executada mais de uma vez sem problemas.
--
-- A lista é compartilhada pela família: user_id guarda o id da família
-- (o admin), igual a contas/transacoes/categorias.

CREATE TABLE IF NOT EXISTS lista_compras (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  nome TEXT NOT NULL,
  quantidade TEXT,
  valor_estimado NUMERIC(12, 2),
  comprado BOOLEAN NOT NULL DEFAULT FALSE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_lista_compras_user_id ON lista_compras(user_id);

-- A API usa a service role (ignora RLS). Ligar RLS sem políticas bloqueia
-- o acesso direto com a chave pública.
ALTER TABLE lista_compras ENABLE ROW LEVEL SECURITY;
