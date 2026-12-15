import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { getAuthUser, getFamilyId } from "@/lib/auth-server";
import {
  RECORRENCIAS_VALIDAS,
  aplicarAosSeguintes,
  categoriaValida,
} from "@/lib/transacoes-server";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthUser(req);
  if (!auth) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  }

  const { id } = await params;
  const {
    descricao,
    valor,
    tipo,
    recorrencia,
    is_paid,
    data_vencimento,
    data_pagamento,
    categoria_id,
    aplicar_seguintes,
  } = await req.json();

  if (recorrencia != null && !RECORRENCIAS_VALIDAS.includes(recorrencia)) {
    return NextResponse.json({ error: "Recorrência inválida" }, { status: 400 });
  }

  const familyId = getFamilyId(auth.user);

  if (!(await categoriaValida(categoria_id, familyId))) {
    return NextResponse.json({ error: "Categoria não encontrada" }, { status: 400 });
  }

  // Campos ausentes (undefined) não são enviados e ficam como estão.
  // Antes, não mandar categoria_id apagava a categoria da transação.
  const { data, error } = await supabaseAdmin
    .from("transacoes")
    .update({
      descricao,
      valor,
      tipo,
      recorrencia,
      is_paid,
      data_vencimento,
      data_pagamento,
      categoria_id: categoria_id === undefined ? undefined : categoria_id || null,
      updated_at: new Date().toISOString(),
    })
    .eq("id", id)
    .eq("user_id", familyId)
    .select()
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (!data) {
    return NextResponse.json({ error: "Transação não encontrada" }, { status: 404 });
  }

  // "Este e os próximos": leva valor/descrição/categoria para as ocorrências seguintes
  // da mesma recorrência e passa a usar este lançamento como base das próximas.
  if (aplicar_seguintes === true) {
    try {
      await aplicarAosSeguintes(familyId, data, {
        valor,
        descricao,
        categoria_id: categoria_id === undefined ? undefined : categoria_id || null,
      });
    } catch (err) {
      console.error("[transacoes] falha ao aplicar aos seguintes:", err);
      return NextResponse.json(
        { error: "Salvei este lançamento, mas não consegui atualizar os próximos." },
        { status: 500 }
      );
    }
  }

  return NextResponse.json({ transacao: data });
}

export async function DELETE(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthUser(req);
  if (!auth) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  }

  const { id } = await params;

  const { error, count } = await supabaseAdmin
    .from("transacoes")
    .delete({ count: "exact" })
    .eq("id", id)
    .eq("user_id", getFamilyId(auth.user));

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (!count) {
    return NextResponse.json({ error: "Transação não encontrada" }, { status: 404 });
  }

  return new NextResponse(null, { status: 204 });
}
