"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api";
import { MESES } from "@/lib/meses";
import { formatDateBR, parseLocalDate } from "@/lib/dates";

type Transacao = {
  id: string;
  descricao: string;
  valor: number;
  tipo: "receita" | "despesa";
  is_paid: boolean;
  data_vencimento: string;
  categoria_id: string | null;
};

type MovimentoPoupanca = { tipo: "deposito" | "retirada"; valor: number | string; data: string };

type Categoria = { id: string; nome: string; cor: string | null };

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function agruparPorCategoria(
periodo: Transacao[],
categorias: Categoria[],
tipo: "receita" | "despesa"
) {
  const mapa = new Map<string, { nome: string; cor: string; receita: number; despesa: number }>();
  for (const t of periodo) {
    if (t.tipo !== tipo) continue;
    const cat = categorias.find((c) => c.id === t.categoria_id);
    const chave = cat ? cat.id : "sem";
    const item = mapa.get(chave) ?? {
      nome: cat ? cat.nome : "Sem categoria",
      cor: cat?.cor || "#8e95b5",
      receita: 0,
      despesa: 0,
    };
    item[t.tipo] += Number(t.valor);
    mapa.set(chave, item);
  }
  return Array.from(mapa.values()).sort((a, b) => b[tipo] - a[tipo]);
}

export default function Dashboard() {
  const [transacoes, setTransacoes] = useState<Transacao[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [poupanca, setPoupanca] = useState<{ saldo: number; movimentos: MovimentoPoupanca[] }>({
    saldo: 0,
    movimentos: [],
  });
  const [visao, setVisao] = useState<"mensal" | "anual">("mensal");
  const [filtroTipo, setFiltroTipo] = useState<"todos" | "receita" | "despesa">("todos");
  const [filtroCategoria, setFiltroCategoria] = useState("");

  const now = new Date();
  const [mes, setMes] = useState(now.getMonth());
  const [ano, setAno] = useState(now.getFullYear());

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError("");
      try {
        // `ate` faz a API gerar as ocorrências recorrentes até o mês exibido
        const [res, catRes, poupRes] = await Promise.all([
          apiFetch(`/api/transacoes?ate=${ano}-${visao === "anual" ? 12 : mes + 1}`),
          apiFetch("/api/categorias"),
          apiFetch("/api/poupanca"),
        ]);
        const data = await res.json();
        const catData = await catRes.json();
        if (!res.ok) throw new Error(data.error);
        setTransacoes(data.transacoes ?? []);
        if (poupRes.ok) {
          const p = await poupRes.json();
          setPoupanca({ saldo: Number(p.saldo) || 0, movimentos: p.movimentos ?? [] });
        }
        setCategorias(catRes.ok ? (catData.categorias ?? []) : []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erro ao carregar dados");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [mes, ano, visao]);

  const anosDisponiveis = useMemo(() => {
    const anos = new Set(transacoes.map((t) => parseLocalDate(t.data_vencimento).getFullYear()));
    anos.add(new Date().getFullYear());
    anos.add(new Date().getFullYear() + 1); // permite planejar o ano seguinte
    return Array.from(anos).sort((a, b) => b - a);
  }, [transacoes]);

  // Filtros de tipo e categoria valem para todo o painel.
  const filtradas = useMemo(
    () =>
      transacoes.filter(
        (t) =>
          (filtroTipo === "todos" || t.tipo === filtroTipo) &&
          (!filtroCategoria ||
            (filtroCategoria === "sem" ? !t.categoria_id : t.categoria_id === filtroCategoria))
      ),
    [transacoes, filtroTipo, filtroCategoria]
  );

  // Período exibido: o mês escolhido ou o ano inteiro.
  const periodo = useMemo(
    () =>
      filtradas.filter((t) => {
        const d = parseLocalDate(t.data_vencimento);
        return d.getFullYear() === ano && (visao === "anual" || d.getMonth() === mes);
      }),
    [filtradas, mes, ano, visao]
  );
  const rotuloPeriodo = visao === "anual" ? String(ano) : `${MESES[mes]}/${ano}`;

  // Um relatório por tipo: despesas por categoria e receitas por categoria.
  const porCategoria = useMemo(() => agruparPorCategoria(periodo, categorias, "despesa"), [periodo, categorias]);
  const porCategoriaReceita = useMemo(() => agruparPorCategoria(periodo, categorias, "receita"), [periodo, categorias]);

  // Valor guardado na poupança no período sai das receitas (a retirada volta como receita).
  const guardadoNoPeriodo = useCallback(
    (ano_: number, mes_: number | null) =>
      filtroTipo === "despesa" || filtroCategoria
        ? 0
        : poupanca.movimentos
          .filter((m) => {
            if (m.tipo !== "deposito") return false;
            const d = parseLocalDate(m.data);
            return d.getFullYear() === ano_ && (mes_ === null || d.getMonth() === mes_);
          })
          .reduce((sum, m) => sum + Number(m.valor), 0),
    [poupanca, filtroTipo, filtroCategoria]
  );

  const porMes = useMemo(
    () =>
      MESES.map((nome, i) => {
        const doMes = filtradas.filter((t) => {
          const d = parseLocalDate(t.data_vencimento);
          return d.getFullYear() === ano && d.getMonth() === i;
        });
        const receita =
          doMes.filter((t) => t.tipo === "receita").reduce((a, t) => a + Number(t.valor), 0) -
          guardadoNoPeriodo(ano, i);
        const despesa = doMes.filter((t) => t.tipo === "despesa").reduce((a, t) => a + Number(t.valor), 0);
        return { nome, receita, despesa, saldo: receita - despesa };
      }),
    [filtradas, ano, guardadoNoPeriodo]
  );

  const guardado = guardadoNoPeriodo(ano, visao === "anual" ? null : mes);

  const totalReceitas = -guardado + periodo
    .filter((t) => t.tipo === "receita")
    .reduce((sum, t) => sum + Number(t.valor), 0);
  const totalDespesas = periodo
    .filter((t) => t.tipo === "despesa")
    .reduce((sum, t) => sum + Number(t.valor), 0);
  const soma = (lista: Transacao[]) => lista.reduce((sum, t) => sum + Number(t.valor), 0);
  const recebido = soma(periodo.filter((t) => t.tipo === "receita" && t.is_paid)) - guardado;
  const pago = soma(periodo.filter((t) => t.tipo === "despesa" && t.is_paid));
  const aReceber = totalReceitas - recebido;
  const aPagar = totalDespesas - pago;
  const contasEmAberto = periodo.filter((t) => t.tipo === "despesa" && !t.is_paid).length;
  const tudoPago = aPagar < 0.005;
  // Saldo atual = o que já entrou menos o que já saiu; previsto = tudo do mês.
  const saldoAtual = recebido - pago;
  const saldoPrevisto = totalReceitas - totalDespesas;
  const pct = (parte: number, total: number) =>
    total > 0 ? Math.min(100, Math.round((parte / total) * 100)) : 0;

  const recentes = [...filtradas]
    .sort(
      (a, b) =>
        parseLocalDate(b.data_vencimento).getTime() - parseLocalDate(a.data_vencimento).getTime()
    )
    .slice(0, 6);

  function renderRelatorio(
    tipo: "receita" | "despesa",
    dados: { nome: string; cor: string; receita: number; despesa: number }[]
  ) {
    const plural = tipo === "despesa" ? "despesas" : "receitas";
    const total = dados.reduce((t, c) => t + c[tipo], 0);
    const maior = Math.max(...dados.map((c) => c[tipo]), 1);
    const corBarra = tipo === "despesa" ? "bg-red-500" : "bg-emerald-500";
    const corTexto =
      tipo === "despesa"
        ? "text-red-600 dark:text-red-400"
        : "text-emerald-600 dark:text-emerald-400";
    return (
      <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
        <div className="flex items-baseline justify-between gap-2">
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            Relatório {visao} de {plural} por categoria — {rotuloPeriodo}
          </p>
          {total > 0 && (
            <span className={`text-sm font-semibold tabular-nums ${corTexto}`}>
              {formatCurrency(total)}
            </span>
          )}
        </div>
        {dados.length === 0 ? (
          <p className="text-sm text-zinc-400">Nenhuma {tipo} no período.</p>
        ) : (
          <div className="space-y-3">
            {dados.map((c) => (
              <div key={c.nome} className="space-y-1">
                <div className="flex items-center justify-between text-sm">
                  <span className="inline-flex items-center gap-2 font-medium text-zinc-900 dark:text-zinc-50">
                    <span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: c.cor }} />
                    {c.nome}
                  </span>
                  <span className={`text-xs tabular-nums ${corTexto}`}>
                    {tipo === "despesa" ? "-" : "+"}
                    {formatCurrency(c[tipo])}
                  </span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-900">
                  <div className={`h-full rounded-full ${corBarra}`} style={{ width: `${(c[tipo] / maior) * 100}%` }} />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">Dashboard</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Visão geral das suas finanças
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <div className="flex rounded-lg bg-zinc-200 p-1 text-sm font-medium dark:bg-zinc-900">
            {(["mensal", "anual"] as const).map((v) => (
              <button
                key={v}
                type="button"
                onClick={() => setVisao(v)}
                className={`rounded-md px-3 py-1 capitalize ${visao === v ? "bg-brand-600 text-white" : "text-zinc-600 dark:text-zinc-400"}`}
              >
                {v}
              </button>
            ))}
          </div>
          {visao === "mensal" && (
          <select
            value={mes}
            onChange={(e) => setMes(Number(e.target.value))}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
          >
            {MESES.map((m, i) => (
              <option key={m} value={i}>{m}</option>
            ))}
          </select>
          )}
          <select
            value={ano}
            onChange={(e) => setAno(Number(e.target.value))}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
          >
            {anosDisponiveis.map((a) => (
              <option key={a} value={a}>{a}</option>
            ))}
          </select>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
          {error}
        </div>
      )}

      <div className="flex flex-wrap items-center gap-3 rounded-xl border border-zinc-200 bg-white p-3 dark:border-zinc-800 dark:bg-zinc-950">
        <span className="text-sm font-medium text-zinc-500 dark:text-zinc-400">Filtros</span>
        <div className="flex rounded-lg bg-zinc-100 p-1 text-sm font-medium dark:bg-zinc-900">
          {([["todos", "Todos"], ["receita", "Receitas"], ["despesa", "Despesas"]] as const).map(([v, label]) => (
            <button
              key={v}
              type="button"
              onClick={() => setFiltroTipo(v)}
              className={`rounded-md px-3 py-1 ${filtroTipo === v ? "bg-white text-brand-700 shadow-sm dark:bg-zinc-800 dark:text-brand-400" : "text-zinc-500"}`}
            >
              {label}
            </button>
          ))}
        </div>
        <select
          value={filtroCategoria}
          onChange={(e) => setFiltroCategoria(e.target.value)}
          className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
        >
          <option value="">Todas as categorias</option>
          {categorias.map((c) => (
            <option key={c.id} value={c.id}>{c.nome}</option>
          ))}
          <option value="sem">Sem categoria</option>
        </select>
        {(filtroTipo !== "todos" || filtroCategoria) && (
          <button
            type="button"
            onClick={() => { setFiltroTipo("todos"); setFiltroCategoria(""); }}
            className="text-sm font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400"
          >
            Limpar
          </button>
        )}
      </div>

      {loading ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Carregando…</p>
      ) : (
        <>
          {/* Saldos: o que já aconteceu x o que está previsto */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <p className="text-sm text-zinc-500 dark:text-zinc-400">Saldo atual</p>
              <p
                className={`mt-1 text-2xl font-bold ${
                  saldoAtual >= 0
                    ? "text-zinc-900 dark:text-zinc-50"
                    : "text-red-600 dark:text-red-400"
                }`}
              >
                {formatCurrency(saldoAtual)}
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Recebido − pago até agora
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <p className="text-sm text-zinc-500 dark:text-zinc-400">Saldo previsto {visao === "anual" ? "do ano" : "do mês"}</p>
              <p
                className={`mt-1 text-2xl font-bold ${
                  saldoPrevisto >= 0
                    ? "text-zinc-900 dark:text-zinc-50"
                    : "text-red-600 dark:text-red-400"
                }`}
              >
                {formatCurrency(saldoPrevisto)}
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                Se tudo for recebido e pago
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <p className="text-sm text-zinc-500 dark:text-zinc-400">Contas que faltam pagar</p>
              <p
                className={`mt-1 text-2xl font-bold ${
                  tudoPago
                    ? "text-emerald-600 dark:text-emerald-400"
                    : "text-red-600 dark:text-red-400"
                }`}
              >
                {formatCurrency(tudoPago ? 0 : aPagar)}
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {tudoPago
                  ? `Tudo pago ${visao === "anual" ? "no ano" : "no mês"}`
                  : `${contasEmAberto} ${contasEmAberto === 1 ? "conta em aberto" : "contas em aberto"}`}
              </p>
            </div>
            <div className="rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
              <p className="text-sm text-zinc-500 dark:text-zinc-400">Poupança</p>
              <p className="mt-1 text-2xl font-bold text-sky-600 dark:text-sky-400">
                {formatCurrency(poupanca.saldo)}
              </p>
              <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                {guardado > 0
                  ? `Guardado no período: ${formatCurrency(guardado)} (fora das receitas)`
                  : "Valor guardado, fora das receitas e despesas"}
              </p>
            </div>
          </div>

          {/* Comparativo: realizado x previsto */}
          <div className="space-y-5 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Realizado x previsto — {rotuloPeriodo}
            </p>

            {[
              {
                titulo: "Receitas",
                feito: recebido,
                falta: aReceber,
                total: totalReceitas,
                labelFeito: "Já recebi",
                labelFalta: "Falta receber",
                barra: "bg-emerald-500",
                texto: "text-emerald-600 dark:text-emerald-400",
              },
              {
                titulo: "Despesas",
                feito: pago,
                falta: aPagar,
                total: totalDespesas,
                labelFeito: "Já paguei",
                labelFalta: "Falta pagar",
                barra: "bg-red-500",
                texto: "text-red-600 dark:text-red-400",
              },
            ].map((b) => (
              <div key={b.titulo} className="space-y-2">
                <div className="flex items-baseline justify-between text-sm">
                  <span className="font-medium text-zinc-900 dark:text-zinc-50">{b.titulo}</span>
                  <span className="text-xs text-zinc-500 dark:text-zinc-400">
                    Previsto: {formatCurrency(b.total)}
                  </span>
                </div>
                <div className="h-3 w-full overflow-hidden rounded-full bg-zinc-100 dark:bg-zinc-900">
                  <div
                    className={`h-full rounded-full ${b.barra} transition-all`}
                    style={{ width: `${pct(b.feito, b.total)}%` }}
                  />
                </div>
                <div className="flex justify-between text-xs">
                  <span className="text-zinc-500 dark:text-zinc-400">
                    {b.labelFeito}:{" "}
                    <strong className={b.texto}>{formatCurrency(b.feito)}</strong>{" "}
                    ({pct(b.feito, b.total)}%)
                  </span>
                  <span className="text-zinc-500 dark:text-zinc-400">
                    {b.labelFalta}:{" "}
                    <strong className="text-zinc-900 dark:text-zinc-50">
                      {formatCurrency(b.falta)}
                    </strong>
                  </span>
                </div>
              </div>
            ))}
          </div>

          {/* Relatórios por categoria: despesas e receitas em blocos separados */}
          <div className="grid grid-cols-1 gap-6 lg:grid-cols-2">
            {renderRelatorio("despesa", porCategoria)}
            {renderRelatorio("receita", porCategoriaReceita)}
          </div>

          {/* Relatório anual: mês a mês */}
          {visao === "anual" && (
            <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
              <table className="w-full text-left text-sm">
                <thead className="bg-zinc-50 text-xs uppercase text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
                  <tr>
                    <th className="px-5 py-3 font-medium">Mês</th>
                    <th className="px-5 py-3 text-right font-medium">Receitas</th>
                    <th className="px-5 py-3 text-right font-medium">Despesas</th>
                    <th className="px-5 py-3 text-right font-medium">Saldo</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-zinc-100 bg-white dark:divide-zinc-900 dark:bg-zinc-950">
                  {porMes.map((m) => (
                    <tr key={m.nome}>
                      <td className="px-5 py-2.5 font-medium text-zinc-900 dark:text-zinc-50">{m.nome}</td>
                      <td className="px-5 py-2.5 text-right text-emerald-600 dark:text-emerald-400">{formatCurrency(m.receita)}</td>
                      <td className="px-5 py-2.5 text-right text-red-600 dark:text-red-400">{formatCurrency(m.despesa)}</td>
                      <td className={`px-5 py-2.5 text-right font-semibold ${m.saldo >= 0 ? "text-zinc-900 dark:text-zinc-50" : "text-red-600 dark:text-red-400"}`}>
                        {formatCurrency(m.saldo)}
                      </td>
                    </tr>
                  ))}
                </tbody>
                <tfoot className="bg-zinc-50 font-semibold dark:bg-zinc-900">
                  <tr>
                    <td className="px-5 py-3 text-zinc-900 dark:text-zinc-50">Total {ano}</td>
                    <td className="px-5 py-3 text-right text-emerald-600 dark:text-emerald-400">{formatCurrency(totalReceitas)}</td>
                    <td className="px-5 py-3 text-right text-red-600 dark:text-red-400">{formatCurrency(totalDespesas)}</td>
                    <td className="px-5 py-3 text-right text-zinc-900 dark:text-zinc-50">{formatCurrency(saldoPrevisto)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}

          {/* Recent transactions */}
          <div className="rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950">
            <div className="border-b border-zinc-200 px-5 py-4 dark:border-zinc-800">
              <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
                Lançamentos recentes
              </p>
            </div>
            {recentes.length === 0 ? (
              <p className="px-5 py-8 text-center text-sm text-zinc-400">
                Nenhum lançamento ainda.
              </p>
            ) : (
              <ul className="divide-y divide-zinc-100 dark:divide-zinc-900">
                {recentes.map((t) => (
                  <li key={t.id} className="flex items-center justify-between px-5 py-3">
                    <div>
                      <p className="text-sm font-medium text-zinc-900 dark:text-zinc-50">
                        {t.descricao}
                      </p>
                      <p className="text-xs text-zinc-500 dark:text-zinc-400">
                        {formatDateBR(t.data_vencimento)} ·{" "}
                        {t.is_paid ? "Pago" : "Em aberto"}
                      </p>
                    </div>
                    <span
                      className={`text-sm font-semibold ${
                        t.tipo === "receita"
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-red-600 dark:text-red-400"
                      }`}
                    >
                      {t.tipo === "receita" ? "+" : "-"}
                      {formatCurrency(Number(t.valor))}
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        </>
      )}
    </div>
  );
}
