<div align="center">
  <h1>💸 Controle Financeiro</h1>
  <p>Aplicativo de finanças pessoais para a família</p>
</div>

---

## 🚀 Tecnologias

| Camada                 | Ferramenta                                        |
| ---------------------- | ------------------------------------------------- |
| Front-end e API        | Next.js 16 (App Router), React 19, Tailwind CSS 4 |
| Autenticação e banco   | Supabase (Auth + PostgreSQL)                      |
| Hospedagem             | Vercel                                            |

Tudo fica em `controlefinanceiro/`: as telas em `app/` e a API em `app/api/`.

---

## 🔄 Como funciona

- Quem se cadastra vira **admin** da própria família. O admin cria os demais
  membros em **Usuários**. Todos da família veem e lançam os mesmos dados.
- **Contas**: contas a pagar (despesas), com vencimento, categoria, status
  pago/em aberto, recorrência e compra parcelada.
- **Receitas**: entradas de dinheiro.
- **Categorias**: nome + cor, para classificar os lançamentos.
- **Dashboard**: receitas, despesas e saldo do mês/ano escolhido.

### Recorrência

Um lançamento **mensal**, **semanal** ou **anual** gera sozinho as ocorrências
seguintes, cada uma como lançamento próprio (pode ser paga ou editada em
separado). Elas são criadas quando o mês é aberto em qualquer tela, até no
máximo 24 meses à frente. Excluir uma ocorrência não a recria.

### Segurança

- A API valida o token do Supabase em toda requisição e filtra pela família.
- Papel (admin/membro) e família ficam em `app_metadata`, que só o servidor
  altera. **Nunca** use `user_metadata` para permissões: o usuário pode editá-lo.

---

## ⚙️ Como rodar

1. Crie `controlefinanceiro/.env.local` a partir de `.env.example`
   (`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY`).
2. Migrações: rodam sozinhas no GitHub Actions a cada push em `master`/`homologacao`
   que mexa em `controlefinanceiro/sql/` (veja `.github/workflows/migrate.yml`).
   Localmente: `DATABASE_URL=... npm run migrate`. A `002` é manual (`-- @manual`):
   leia os comentários e rode no SQL Editor. Para mudar o banco, crie um arquivo
   novo (`004_...sql`); nunca edite um já aplicado.
3. Rode:

```bash
cd controlefinanceiro
npm install
npm run dev   # http://localhost:3000
```

Na Vercel, configure as mesmas três variáveis de ambiente.

---

## 📋 Como Contribuir

1. Crie uma branch: `git checkout -b minha-feature`
2. Commit: `git commit -m 'feat: minha nova feature'`
3. Push: `git push origin minha-feature`
4. Abra um Pull Request

---

## 📄 Licença

Este projeto está sob a licença MIT.
