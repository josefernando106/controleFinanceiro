import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { getAuthUser, getFamilyId } from "@/lib/auth-server";

const MAX_ITENS = 300;

// Grava na lista, já como "comprado", os itens confirmados na revisão da NFC-e.
export async function POST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  }

  const { itens } = await req.json().catch(() => ({ itens: null }));
  if (!Array.isArray(itens) || itens.length === 0 || itens.length > MAX_ITENS) {
    return NextResponse.json({ error: "Nenhum item para importar" }, { status: 400 });
  }

  const userId = getFamilyId(auth.user);
  const rows = [];
  for (const i of itens) {
    const nome = typeof i?.nome === "string" ? i.nome.trim().slice(0, 200) : "";
    if (!nome) {
      return NextResponse.json({ error: "Item sem nome" }, { status: 400 });
    }
    const valor = i.valor_estimado == null ? null : Number(i.valor_estimado);
    if (valor != null && !Number.isFinite(valor)) {
      return NextResponse.json({ error: `Valor inválido em "${nome}"` }, { status: 400 });
    }
    rows.push({
      user_id: userId,
      nome,
      quantidade: typeof i.quantidade === "string" && i.quantidade.trim() ? i.quantidade.trim().slice(0, 50) : null,
      valor_estimado: valor,
      comprado: true,
    });
  }

  const { error } = await supabaseAdmin.from("lista_compras").insert(rows);
  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ importados: rows.length }, { status: 201 });
}
