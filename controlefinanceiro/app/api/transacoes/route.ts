import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { getAuthUser, getFamilyId } from "@/lib/auth-server";
import {
  RECORRENCIAS_VALIDAS,
  categoriaValida,
  gerarOcorrencias,
  limiteDeGeracao,
} from "@/lib/transacoes-server";

// GET /api/transacoes?ate=AAAA-MM
// Antes de listar, cria as ocorrências das transações recorrentes até o mês
// `ate` (padrão: mês atual), para que apareçam nos meses seguintes.
export async function GET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  }

  const familyId = getFamilyId(auth.user);

  try {
    await gerarOcorrencias(familyId, limiteDeGeracao(req.nextUrl.searchParams.get("ate")));
  } catch (err) {
    // Não impede a listagem (ex: migração do banco ainda não aplicada).
    console.error("Falha ao gerar ocorrências recorrentes:", err);
  }

  const { data, error } = await supabaseAdmin
    .from("transacoes")
    .select("*")
    .eq("user_id", familyId)
    .order("data_vencimento", { ascending: false });

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ transacoes: data });
}

export async function POST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  }

  const {
    descricao,
    valor,
    tipo,
    recorrencia,
    is_paid,
    data_vencimento,
    data_pagamento,
    categoria_id,
  } = await req.json();

  if (!descricao || valor == null || !tipo || !data_vencimento) {
    return NextResponse.json(
      { error: "Descrição, valor, tipo e data de vencimento são obrigatórios" },
      { status: 400 }
    );
  }

  if (recorrencia != null && !RECORRENCIAS_VALIDAS.includes(recorrencia)) {
    return NextResponse.json({ error: "Recorrência inválida" }, { status: 400 });
  }

  const familyId = getFamilyId(auth.user);

  if (!(await categoriaValida(categoria_id, familyId))) {
    return NextResponse.json({ error: "Categoria não encontrada" }, { status: 400 });
  }

  const { data, error } = await supabaseAdmin
    .from("transacoes")
    .insert({
      user_id: familyId,
      descricao,
      valor,
      tipo,
      recorrencia: recorrencia ?? "unica",
      is_paid: is_paid ?? false,
      data_vencimento,
      data_pagamento,
      categoria_id: categoria_id || null,
    })
    .select()
    .single();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  return NextResponse.json({ transacao: data }, { status: 201 });
}
