import { supabaseAdmin } from "./supabase-server";
import { addDaysISO, addMonthsClamped } from "./dates";

// "sempre" é um valor antigo, tratado como "mensal".
export const RECORRENCIAS_VALIDAS = ["unica", "mensal", "semanal", "anual", "sempre"];
const RECORRENCIAS_QUE_REPETEM = ["mensal", "semanal", "anual", "sempre"];

/** Até quantos meses à frente de hoje as ocorrências podem ser geradas. */
const MAX_MESES_A_FRENTE = 24;

/** n-ésima ocorrência depois de `base`, sempre calculada a partir da data
 * original (evita acumular o "encurtamento" de 31/jan → 28/fev → 28/mar...). */
function dataDaOcorrencia(base: string, recorrencia: string, n: number): string {
  switch (recorrencia) {
    case "semanal":
      return addDaysISO(base, 7 * n);
    case "anual":
      return addMonthsClamped(base, 12 * n);
    default:
      return addMonthsClamped(base, n);
  }
}

/**
 * Último dia do mês até onde as ocorrências devem existir: o mês pedido em
 * `ate` ("AAAA-MM"), nunca antes do mês atual nem além de MAX_MESES_A_FRENTE.
 */
export function limiteDeGeracao(ate: string | null): string {
  const hoje = new Date();
  const indiceAtual = hoje.getFullYear() * 12 + hoje.getMonth();
  let indice = indiceAtual;

  const match = ate?.match(/^(\d{4})-(\d{1,2})$/);
  if (match) {
    const pedido = Number(match[1]) * 12 + Number(match[2]) - 1;
    if (Number(match[2]) >= 1 && Number(match[2]) <= 12 && pedido > indice) {
      indice = pedido;
    }
  }
  indice = Math.min(indice, indiceAtual + MAX_MESES_A_FRENTE);

  const ano = Math.floor(indice / 12);
  const mes = (indice % 12) + 1;
  const ultimoDia = new Date(ano, mes, 0).getDate();
  return `${ano.toString().padStart(4, "0")}-${mes.toString().padStart(2, "0")}-${ultimoDia
    .toString()
    .padStart(2, "0")}`;
}

type Modelo = {
  id: string;
  user_id: string;
  descricao: string;
  valor: number;
  tipo: string;
  recorrencia: string;
  data_vencimento: string;
  categoria_id: string | null;
  recorrencia_gerada_ate: string | null;
};

/**
 * Cria as ocorrências das transações recorrentes da família até `limite`.
 *
 * - A transação original ("modelo") tem origem_id nulo e recorrência que repete.
 * - Cada ocorrência é uma transação normal ("unica", em aberto) com origem_id
 *   apontando para o modelo, para poder ser paga/editada individualmente.
 * - recorrencia_gerada_ate guarda até onde já foi gerado: uma ocorrência que o
 *   usuário excluir não volta a ser criada.
 * - O índice único (origem_id, data_vencimento) impede duplicatas se duas
 *   requisições gerarem ao mesmo tempo.
 */
export async function gerarOcorrencias(familyId: string, limite: string): Promise<void> {
  const { data: modelos, error } = await supabaseAdmin
    .from("transacoes")
    .select(
      "id, user_id, descricao, valor, tipo, recorrencia, data_vencimento, categoria_id, recorrencia_gerada_ate"
    )
    .eq("user_id", familyId)
    .is("origem_id", null)
    .in("recorrencia", RECORRENCIAS_QUE_REPETEM);

  if (error) throw error;

  const novas: Record<string, unknown>[] = [];
  const modelosAtualizados: string[] = [];

  for (const modelo of (modelos ?? []) as Modelo[]) {
    const base = modelo.data_vencimento.slice(0, 10);
    const jaGeradoAte = (modelo.recorrencia_gerada_ate ?? base).slice(0, 10);
    if (jaGeradoAte >= limite) continue;

    // Limite de iterações só como proteção contra laço infinito.
    for (let n = 1; n <= 5000; n++) {
      const data = dataDaOcorrencia(base, modelo.recorrencia, n);
      if (data > limite) break;
      if (data <= jaGeradoAte) continue;
      novas.push({
        user_id: modelo.user_id,
        descricao: modelo.descricao,
        valor: modelo.valor,
        tipo: modelo.tipo,
        recorrencia: "unica",
        is_paid: false,
        data_vencimento: data,
        data_pagamento: null,
        categoria_id: modelo.categoria_id,
        origem_id: modelo.id,
      });
    }
    modelosAtualizados.push(modelo.id);
  }

  if (novas.length > 0) {
    const { error: insertError } = await supabaseAdmin
      .from("transacoes")
      .upsert(novas, { onConflict: "origem_id,data_vencimento", ignoreDuplicates: true });
    if (insertError) throw insertError;
  }

  if (modelosAtualizados.length > 0) {
    const { error: updateError } = await supabaseAdmin
      .from("transacoes")
      .update({ recorrencia_gerada_ate: limite })
      .in("id", modelosAtualizados);
    if (updateError) throw updateError;
  }
}

/** A categoria existe e é da família? null/undefined = "sem categoria", sempre aceito. */
export async function categoriaValida(
  categoriaId: unknown,
  familyId: string
): Promise<boolean> {
  if (categoriaId === undefined || categoriaId === null || categoriaId === "") return true;
  if (typeof categoriaId !== "string") return false;
  const { data, error } = await supabaseAdmin
    .from("categorias")
    .select("id")
    .eq("id", categoriaId)
    .eq("user_id", familyId)
    .maybeSingle();
  return !error && !!data;
}
