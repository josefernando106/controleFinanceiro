-- Migração 001 — recorrência de transações
-- Rodar no Supabase: Dashboard > SQL Editor > colar e executar.
-- Pode ser executada mais de uma vez sem problemas.

-- 1. A tela oferece "semanal" e "anual", mas a restrição original só aceitava
--    'mensal', 'unica' e 'sempre' — salvar com essas opções dava erro.
ALTER TABLE transacoes DROP CONSTRAINT IF EXISTS transacoes_recorrencia_check;
ALTER TABLE transacoes ADD CONSTRAINT transacoes_recorrencia_check
  CHECK (recorrencia IN ('unica', 'mensal', 'semanal', 'anual', 'sempre'));

-- 2. Ocorrências geradas apontam para a transação recorrente de origem.
--    Se a origem for excluída, as ocorrências (inclusive as já pagas) ficam.
ALTER TABLE transacoes ADD COLUMN IF NOT EXISTS origem_id UUID
  REFERENCES transacoes(id) ON DELETE SET NULL;

-- 3. Até que data as ocorrências já foram geradas (fica na transação de origem).
--    Evita recriar uma ocorrência que o usuário excluiu.
ALTER TABLE transacoes ADD COLUMN IF NOT EXISTS recorrencia_gerada_ate DATE;

-- 4. Nunca duas ocorrências da mesma origem na mesma data
--    (protege contra duas abas gerando ao mesmo tempo).
CREATE UNIQUE INDEX IF NOT EXISTS idx_transacoes_origem_vencimento
  ON transacoes(origem_id, data_vencimento);
