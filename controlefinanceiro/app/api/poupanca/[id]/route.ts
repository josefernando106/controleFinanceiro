import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { getAuthUser, getFamilyId } from "@/lib/auth-server";

// Desfaz um movimento lançado por engano. Apagar uma retirada também apaga a
// receita que ela criou; apagar um depósito só é possível se o saldo não ficar negativo.
export async function DELETE(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  const familyId = getFamilyId(auth.user);
  const { id } = await params;

  const { data: mov } = await supabaseAdmin
    .from("poupanca_movimentos")
    .select("id, tipo, valor, transacao_id")
    .eq("id", id)
    .eq("user_id", familyId)
    .maybeSingle();
  if (!mov) return NextResponse.json({ error: "Movimento não encontrado" }, { status: 404 });

  if (mov.tipo === "deposito") {
    const { data: todos } = await supabaseAdmin
      .from("poupanca_movimentos")
      .select("tipo, valor")
      .eq("user_id", familyId);
    const saldo = (todos ?? []).reduce(
      (s, m) => s + (m.tipo === "deposito" ? 1 : -1) * Number(m.valor),
      0
    );
    if (saldo - Number(mov.valor) < -0.005) {
      return NextResponse.json(
        { error: "Não dá para desfazer: parte desse valor já foi retirada." },
        { status: 400 }
      );
    }
  }

  const { error } = await supabaseAdmin.from("poupanca_movimentos").delete().eq("id", id);
  if (error) return NextResponse.json({ error: error.message }, { status: 400 });
  if (mov.transacao_id) {
    await supabaseAdmin.from("transacoes").delete().eq("id", mov.transacao_id);
  }
  return new NextResponse(null, { status: 204 });
}
