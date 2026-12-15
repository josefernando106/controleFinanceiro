-- Migração 005 — poupança
-- Rodar no Supabase: Dashboard > SQL Editor > colar e executar
-- (ou: node scripts/migrate.mjs). Pode ser executada mais de uma vez.
--
-- Valor guardado fica à parte das receitas e despesas. Cada movimento é um
-- depósito (guardar) ou uma retirada (volta para as receitas do mês, e por
-- isso aponta para a transação de receita criada). O saldo é a soma dos
-- depósitos menos a soma das retiradas. A lista é da família (user_id = admin).

CREATE TABLE IF NOT EXISTS poupanca_movimentos (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id UUID NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  tipo TEXT NOT NULL CHECK (tipo IN ('deposito', 'retirada')),
  valor NUMERIC(12, 2) NOT NULL CHECK (valor > 0),
  data DATE NOT NULL,
  descricao TEXT,
  transacao_id UUID REFERENCES transacoes(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_poupanca_user_data ON poupanca_movimentos(user_id, data);

ALTER TABLE poupanca_movimentos ENABLE ROW LEVEL SECURITY;
