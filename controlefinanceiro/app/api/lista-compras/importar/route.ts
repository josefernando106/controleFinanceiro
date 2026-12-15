import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { getAuthUser, getFamilyId } from "@/lib/auth-server";

const MAX_ITENS = 300;
const CATEGORIA_MERCADO = "Mercado";

// Acha a categoria "Mercado" da família (sem diferenciar maiúsculas) ou cria.
async function categoriaMercado(familyId: string): Promise<string> {
  const { data: existente } = await supabaseAdmin
    .from("categorias")
    .select("id")
    .eq("user_id", familyId)
    .ilike("nome", CATEGORIA_MERCADO)
    .limit(1)
    .maybeSingle();
  if (existente) return existente.id;

  const { data, error } = await supabaseAdmin
    .from("categorias")
    .insert({ user_id: familyId, nome: CATEGORIA_MERCADO, cor: "#f59e0b" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Não consegui criar a categoria Mercado");
  return data.id;
}

// Grava na lista, já como "comprado", os itens confirmados na revisão da NFC-e.
export async function POST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  }

  const { itens, data_compra, loja, lancar_despesa } = await req
    .json()
    .catch(() => ({ itens: null, data_compra: null, loja: null, lancar_despesa: false }));
  let dataCompra: string | null = null;
  if (data_compra != null && data_compra !== "") {
    const ok =
      typeof data_compra === "string" &&
      /^\d{4}-\d{2}-\d{2}$/.test(data_compra) &&
      !Number.isNaN(Date.parse(data_compra));
    if (!ok) {
      return NextResponse.json({ error: "Data da compra inválida" }, { status: 400 });
    }
    dataCompra = data_compra;
  }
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
      data_compra: dataCompra,
    });
  }

  // Despesa única, já paga, com o total dos itens importados e a categoria Mercado.
  // É gravada antes dos itens: se os itens falharem, ela é desfeita.
  let despesaId: string | null = null;
  const total = Math.round(rows.reduce((t, r) => t + (r.valor_estimado ?? 0), 0) * 100) / 100;
  if (lancar_despesa === true && total > 0) {
    try {
      const data = dataCompra ?? new Date().toISOString().slice(0, 10);
      const nomeLoja = typeof loja === "string" && loja.trim() ? loja.trim().slice(0, 120) : null;
      const { data: tr, error: trErr } = await supabaseAdmin
        .from("transacoes")
        .insert({
          user_id: userId,
          descricao: nomeLoja ? `Mercado - ${nomeLoja}` : "Compras de mercado",
          valor: total,
          tipo: "despesa",
          recorrencia: "unica",
          is_paid: true,
          data_vencimento: data,
          data_pagamento: data,
          categoria_id: await categoriaMercado(userId),
        })
        .select("id")
        .single();
      if (trErr || !tr) throw new Error(trErr?.message ?? "erro ao gravar a despesa");
      despesaId = tr.id;
    } catch (err) {
      console.error("[importar] falha ao lançar a despesa:", err);
      return NextResponse.json(
        { error: "Não consegui lançar a despesa. Nada foi importado." },
        { status: 400 }
      );
    }
  }

  const { error } = await supabaseAdmin.from("lista_compras").insert(rows);
  if (error) {
    if (despesaId) await supabaseAdmin.from("transacoes").delete().eq("id", despesaId);
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ importados: rows.length, despesa: total > 0 && despesaId ? total : null }, { status: 201 });
}
