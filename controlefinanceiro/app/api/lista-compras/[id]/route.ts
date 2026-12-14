import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { getAuthUser, getFamilyId } from "@/lib/auth-server";

export async function PUT(
  req: NextRequest,
  { params }: { params: Promise<{ id: string }> }
) {
  const auth = await getAuthUser(req);
  if (!auth) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  }

  const { id } = await params;
  const body = await req.json();

  // Atualização parcial: só grava os campos enviados (marcar como comprado
  // manda apenas { comprado }).
  const update: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if ("nome" in body) {
    if (typeof body.nome !== "string" || !body.nome.trim()) {
      return NextResponse.json({ error: "Nome é obrigatório" }, { status: 400 });
    }
    update.nome = body.nome.trim();
  }
  if ("quantidade" in body) update.quantidade = body.quantidade || null;
  if ("valor_estimado" in body) update.valor_estimado = body.valor_estimado ?? null;
  if ("comprado" in body) update.comprado = Boolean(body.comprado);

  const { data, error } = await supabaseAdmin
    .from("lista_compras")
    .update(update)
    .eq("id", id)
    .eq("user_id", getFamilyId(auth.user))
    .select()
    .maybeSingle();

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (!data) {
    return NextResponse.json({ error: "Item não encontrado" }, { status: 404 });
  }

  return NextResponse.json({ item: data });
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
    .from("lista_compras")
    .delete({ count: "exact" })
    .eq("id", id)
    .eq("user_id", getFamilyId(auth.user));

  if (error) {
    return NextResponse.json({ error: error.message }, { status: 400 });
  }

  if (!count) {
    return NextResponse.json({ error: "Item não encontrado" }, { status: 404 });
  }

  return new NextResponse(null, { status: 204 });
}
