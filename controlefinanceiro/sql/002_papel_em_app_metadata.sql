-- @manual — NÃO roda automático: confira a lista do passo 1 antes de migrar.
-- Migração 002 — mover papel/família de user_metadata para app_metadata
-- Rodar no Supabase: Dashboard > SQL Editor.
--
-- Por quê: user_metadata pode ser alterado pelo próprio usuário com a chave
-- pública. Qualquer pessoa cadastrada conseguia gravar
-- {"role": "membro", "owner_id": "<id de outra pessoa>"} e passar a ver e
-- apagar os dados da família dessa pessoa. O código agora só confia em
-- app_metadata, que apenas a service role altera.
--
-- Sem esta migração, os membros já cadastrados passam a ser tratados como
-- "admin" de uma família vazia (não veem mais os dados da família).

-- PASSO 1 — CONFIRA a lista antes de migrar.
-- Cada linha deve ser um membro que o admin (owner_email) realmente criou.
-- Se aparecer alguém que você não reconhece, NÃO migre essa pessoa: pode ser
-- alguém que explorou a falha.
SELECT u.id,
       u.email,
       u.raw_user_meta_data->>'owner_id' AS owner_id,
       o.email AS owner_email,
       u.created_at
FROM auth.users u
LEFT JOIN auth.users o ON o.id::text = u.raw_user_meta_data->>'owner_id'
WHERE u.raw_user_meta_data->>'role' = 'membro';

-- PASSO 2 — Migrar (rode depois de conferir o passo 1).
-- Para excluir alguém, acrescente: AND u.email <> 'email@suspeito.com'
UPDATE auth.users u
SET raw_app_meta_data = COALESCE(u.raw_app_meta_data, '{}'::jsonb)
  || jsonb_build_object('role', 'membro', 'owner_id', u.raw_user_meta_data->>'owner_id')
WHERE u.raw_user_meta_data->>'role' = 'membro'
  AND u.raw_user_meta_data ? 'owner_id';

-- Não é preciso relogar: a API consulta o usuário no Supabase a cada
-- requisição e já enxerga o app_metadata novo.
