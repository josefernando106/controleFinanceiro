import { NextRequest, NextResponse } from "next/server";
import { supabaseAdmin } from "@/lib/supabase-server";
import { getAuthUser, getFamilyId } from "@/lib/auth-server";

const CATEGORIA_POUPANCA = "Poupança";

type Movimento = {
  id: string;
  tipo: "deposito" | "retirada";
  valor: number | string;
  data: string;
  descricao: string | null;
};

const arredonda = (n: number) => Math.round(n * 100) / 100;

function hojeLocal() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

/** Primeiro dia do mês e primeiro dia do mês seguinte de uma data AAAA-MM-DD. */
function limitesDoMes(dataIso: string): { inicio: string; fim: string } {
  const [a, m] = dataIso.split("-").map(Number);
  const prox = m === 12 ? { a: a + 1, m: 1 } : { a, m: m + 1 };
  const p = (n: number) => String(n).padStart(2, "0");
  return { inicio: `${a}-${p(m)}-01`, fim: `${prox.a}-${p(prox.m)}-01` };
}

async function movimentos(familyId: string): Promise<Movimento[]> {
  const { data, error } = await supabaseAdmin
    .from("poupanca_movimentos")
    .select("id, tipo, valor, data, descricao")
    .eq("user_id", familyId)
    .order("data", { ascending: false })
    .order("created_at", { ascending: false });
  if (error) throw new Error(error.message);
  return (data ?? []) as Movimento[];
}

function saldoDe(lista: Movimento[]) {
  return arredonda(
    lista.reduce((s, m) => s + (m.tipo === "deposito" ? 1 : -1) * Number(m.valor), 0)
  );
}

/** Receitas lançadas no mês e quanto já foi guardado nele. */
async function resumoDoMes(familyId: string, lista: Movimento[], dataIso: string) {
  const { inicio, fim } = limitesDoMes(dataIso);
  const { data, error } = await supabaseAdmin
    .from("transacoes")
    .select("valor")
    .eq("user_id", familyId)
    .eq("tipo", "receita")
    .gte("data_vencimento", inicio)
    .lt("data_vencimento", fim);
  if (error) throw new Error(error.message);
  const receitas = arredonda((data ?? []).reduce((s, t) => s + Number(t.valor), 0));
  const guardado = arredonda(
    lista
      .filter((m) => m.tipo === "deposito" && m.data >= inicio && m.data < fim)
      .reduce((s, m) => s + Number(m.valor), 0)
  );
  return { receitas, guardado, disponivel: arredonda(Math.max(0, receitas - guardado)) };
}

async function categoriaPoupanca(familyId: string): Promise<string> {
  const { data: existente } = await supabaseAdmin
    .from("categorias")
    .select("id")
    .eq("user_id", familyId)
    .ilike("nome", CATEGORIA_POUPANCA)
    .limit(1)
    .maybeSingle();
  if (existente) return existente.id;
  const { data, error } = await supabaseAdmin
    .from("categorias")
    .insert({ user_id: familyId, nome: CATEGORIA_POUPANCA, cor: "#0ea5e9" })
    .select("id")
    .single();
  if (error || !data) throw new Error(error?.message ?? "Não consegui criar a categoria Poupança");
  return data.id;
}

// GET /api/poupanca?data=AAAA-MM-DD  -> saldo, movimentos e resumo do mês dessa data (padrão: hoje)
export async function GET(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  const familyId = getFamilyId(auth.user);

  const dataParam = req.nextUrl.searchParams.get("data");
  const data = dataParam && /^\d{4}-\d{2}-\d{2}$/.test(dataParam) ? dataParam : hojeLocal();

  try {
    const lista = await movimentos(familyId);
    return NextResponse.json({
      saldo: saldoDe(lista),
      movimentos: lista,
      mes: await resumoDoMes(familyId, lista, data),
    });
  } catch (err) {
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao carregar a poupança" },
      { status: 400 }
    );
  }
}

// POST { tipo: "deposito" | "retirada", valor, data?, descricao? }
export async function POST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  const familyId = getFamilyId(auth.user);

  const body = await req.json().catch(() => ({}));
  const tipo = body.tipo;
  const valor = arredonda(Number(body.valor));
  const data: string = body.data ?? hojeLocal();
  const descricao = typeof body.descricao === "string" ? body.descricao.trim().slice(0, 120) || null : null;

  if (tipo !== "deposito" && tipo !== "retirada") {
    return NextResponse.json({ error: "Tipo inválido" }, { status: 400 });
  }
  if (!Number.isFinite(valor) || valor <= 0) {
    return NextResponse.json({ error: "Informe um valor maior que zero" }, { status: 400 });
  }
  if (typeof data !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(data) || Number.isNaN(Date.parse(data))) {
    return NextResponse.json({ error: "Data inválida" }, { status: 400 });
  }

  try {
    const lista = await movimentos(familyId);

    if (tipo === "deposito") {
      const mes = await resumoDoMes(familyId, lista, data);
      if (valor > mes.disponivel) {
        return NextResponse.json(
          {
            error:
              mes.receitas === 0
                ? "Não há receitas nesse mês para guardar."
                : `Você só pode guardar até ${mes.disponivel.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })} neste mês (receitas do mês menos o que já foi guardado).`,
          },
          { status: 400 }
        );
      }
      const { error } = await supabaseAdmin
        .from("poupanca_movimentos")
        .insert({ user_id: familyId, tipo, valor, data, descricao });
      if (error) throw new Error(error.message);
    } else {
      const saldo = saldoDe(lista);
      if (valor > saldo) {
        return NextResponse.json(
          {
            error: `Saldo da poupança insuficiente (${saldo.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}).`,
          },
          { status: 400 }
        );
      }
      // A retirada volta como receita já recebida no mês da retirada.
      const { data: tr, error: trErr } = await supabaseAdmin
        .from("transacoes")
        .insert({
          user_id: familyId,
          descricao: descricao ? `Retirada da poupança - ${descricao}` : "Retirada da poupança",
          valor,
          tipo: "receita",
          recorrencia: "unica",
          is_paid: true,
          data_vencimento: data,
          data_pagamento: data,
          categoria_id: await categoriaPoupanca(familyId),
        })
        .select("id")
        .single();
      if (trErr || !tr) throw new Error(trErr?.message ?? "Erro ao lançar a receita da retirada");

      const { error } = await supabaseAdmin
        .from("poupanca_movimentos")
        .insert({ user_id: familyId, tipo, valor, data, descricao, transacao_id: tr.id });
      if (error) {
        await supabaseAdmin.from("transacoes").delete().eq("id", tr.id);
        throw new Error(error.message);
      }
    }

    const nova = await movimentos(familyId);
    return NextResponse.json(
      { saldo: saldoDe(nova), movimentos: nova, mes: await resumoDoMes(familyId, nova, data) },
      { status: 201 }
    );
  } catch (err) {
    console.error("[poupanca] erro:", err);
    return NextResponse.json(
      { error: err instanceof Error ? err.message : "Erro ao registrar o movimento" },
      { status: 400 }
    );
  }
}
