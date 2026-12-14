"use client";

import { useEffect, useMemo, useState } from "react";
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
};

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default function Dashboard() {
  const [transacoes, setTransacoes] = useState<Transacao[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  const now = new Date();
  const [mes, setMes] = useState(now.getMonth());
  const [ano, setAno] = useState(now.getFullYear());

  useEffect(() => {
    async function load() {
      setLoading(true);
      setError("");
      try {
        // `ate` faz a API gerar as ocorrências recorrentes até o mês exibido
        const res = await apiFetch(`/api/transacoes?ate=${ano}-${mes + 1}`);
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        setTransacoes(data.transacoes ?? []);
      } catch (err) {
        setError(err instanceof Error ? err.message : "Erro ao carregar dados");
      } finally {
        setLoading(false);
      }
    }
    load();
  }, [mes, ano]);

  const anosDisponiveis = useMemo(() => {
    const anos = new Set(transacoes.map((t) => parseLocalDate(t.data_vencimento).getFullYear()));
    anos.add(new Date().getFullYear());
    anos.add(new Date().getFullYear() + 1); // permite planejar o ano seguinte
    return Array.from(anos).sort((a, b) => b - a);
  }, [transacoes]);

  const transacoesDoMes = useMemo(
    () =>
      transacoes.filter((t) => {
        const d = parseLocalDate(t.data_vencimento);
        return d.getMonth() === mes && d.getFullYear() === ano;
      }),
    [transacoes, mes, ano]
  );

  const totalReceitas = transacoesDoMes
    .filter((t) => t.tipo === "receita")
    .reduce((sum, t) => sum + Number(t.valor), 0);
  const totalDespesas = transacoesDoMes
    .filter((t) => t.tipo === "despesa")
    .reduce((sum, t) => sum + Number(t.valor), 0);
  const soma = (lista: Transacao[]) => lista.reduce((sum, t) => sum + Number(t.valor), 0);
  const recebido = soma(transacoesDoMes.filter((t) => t.tipo === "receita" && t.is_paid));
  const pago = soma(transacoesDoMes.filter((t) => t.tipo === "despesa" && t.is_paid));
  const aReceber = totalReceitas - recebido;
  const aPagar = totalDespesas - pago;
  // Saldo atual = o que já entrou menos o que já saiu; previsto = tudo do mês.
  const saldoAtual = recebido - pago;
  const saldoPrevisto = totalReceitas - totalDespesas;
  const pct = (parte: number, total: number) =>
    total > 0 ? Math.min(100, Math.round((parte / total) * 100)) : 0;

  const recentes = [...transacoes]
    .sort(
      (a, b) =>
        parseLocalDate(b.data_vencimento).getTime() - parseLocalDate(a.data_vencimento).getTime()
    )
    .slice(0, 6);

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">Dashboard</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Visão geral das suas finanças
          </p>
        </div>
        <div className="flex gap-2">
          <select
            value={mes}
            onChange={(e) => setMes(Number(e.target.value))}
            className="rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
          >
            {MESES.map((m, i) => (
              <option key={m} value={i}>{m}</option>
            ))}
          </select>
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

      {loading ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Carregando…</p>
      ) : (
        <>
          {/* Saldos: o que já aconteceu x o que está previsto */}
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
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
              <p className="text-sm text-zinc-500 dark:text-zinc-400">Saldo previsto do mês</p>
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
          </div>

          {/* Comparativo: realizado x previsto */}
          <div className="space-y-5 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
            <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
              Realizado x previsto — {MESES[mes]}/{ano}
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
