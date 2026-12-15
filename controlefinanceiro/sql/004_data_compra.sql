-- Migração 004 — data da compra na lista de compras
-- Rodar no Supabase: Dashboard > SQL Editor > colar e executar
-- (ou: node scripts/migrate.mjs). Pode ser executada mais de uma vez.
--
-- Guarda o dia da compra (vindo da NFC-e) para agrupar o histórico por data
-- e calcular há quanto tempo cada produto foi comprado.

ALTER TABLE lista_compras ADD COLUMN IF NOT EXISTS data_compra DATE;

CREATE INDEX IF NOT EXISTS idx_lista_compras_data_compra ON lista_compras(user_id, data_compra);
