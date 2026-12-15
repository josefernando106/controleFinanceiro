"use client";

import { useCallback, useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import { formatDateBR, todayLocalISO } from "@/lib/dates";

type Movimento = {
  id: string;
  tipo: "deposito" | "retirada";
  valor: number | string;
  data: string;
  descricao: string | null;
};
type Estado = {
  saldo: number;
  movimentos: Movimento[];
  mes: { receitas: number; guardado: number; disponivel: number };
};

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

const inputClass =
  "block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50";

/**
 * Poupança: valor guardado fora das receitas e despesas. Guardar só é possível
 * até o total de receitas do mês; retirar devolve o valor como receita.
 */
export default function PoupancaPanel({
  mes,
  ano,
  onClose,
  onChanged,
}: {
  mes: number; // 0-11
  ano: number;
  onClose: () => void;
  onChanged: () => void; // recarrega as receitas (a retirada cria uma)
}) {
  const hoje = todayLocalISO();
  const primeiroDia = `${ano}-${String(mes + 1).padStart(2, "0")}-01`;
  const [estado, setEstado] = useState<Estado | null>(null);
  const [valor, setValor] = useState("");
  const [data, setData] = useState(hoje.startsWith(primeiroDia.slice(0, 7)) ? hoje : primeiroDia);
  const [descricao, setDescricao] = useState("");
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  const carregar = useCallback(async () => {
    try {
      const res = await apiFetch(`/api/poupanca?data=${primeiroDia}`);
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setEstado(json);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar a poupança");
    }
  }, [primeiroDia]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function mover(tipo: "deposito" | "retirada") {
    const v = Number(valor.replace(",", "."));
    if (!Number.isFinite(v) || v <= 0) {
      setError("Informe um valor maior que zero.");
      return;
    }
    setSaving(true);
    setError("");
    try {
      const res = await apiFetch("/api/poupanca", {
        method: "POST",
        body: JSON.stringify({ tipo, valor: v, data, descricao }),
      });
      const json = await res.json();
      if (!res.ok) throw new Error(json.error);
      setValor("");
      setDescricao("");
      await carregar();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao registrar");
    } finally {
      setSaving(false);
    }
  }

  async function desfazer(m: Movimento) {
    if (!confirm("Desfazer este movimento?")) return;
    setError("");
    try {
      const res = await apiFetch(`/api/poupanca/${m.id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 204) {
        const json = await res.json();
        throw new Error(json.error);
      }
      await carregar();
      onChanged();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao desfazer");
    }
  }

  return (
    <div className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">Poupança</p>
        <button onClick={onClose} className="text-sm font-medium text-zinc-500 hover:text-zinc-700 dark:text-zinc-400">
          Fechar
        </button>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
          {error}
        </div>
      )}

      {!estado ? (
        !error && <p className="text-sm text-zinc-500 dark:text-zinc-400">Carregando…</p>
      ) : (
        <>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-3">
            <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-900">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Guardado (saldo)</p>
              <p className="text-lg font-bold text-sky-600 dark:text-sky-400">{formatCurrency(estado.saldo)}</p>
            </div>
            <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-900">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Receitas do mês</p>
              <p className="text-lg font-bold text-zinc-900 dark:text-zinc-50">{formatCurrency(estado.mes.receitas)}</p>
            </div>
            <div className="rounded-lg bg-zinc-50 p-3 dark:bg-zinc-900">
              <p className="text-xs text-zinc-500 dark:text-zinc-400">Pode guardar neste mês</p>
              <p className="text-lg font-bold text-zinc-900 dark:text-zinc-50">{formatCurrency(estado.mes.disponivel)}</p>
              {estado.mes.guardado > 0 && (
                <p className="text-xs text-zinc-500 dark:text-zinc-400">
                  Já guardado: {formatCurrency(estado.mes.guardado)}
                </p>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_2fr]">
            <input
              inputMode="decimal"
              value={valor}
              onChange={(e) => setValor(e.target.value)}
              placeholder="Valor"
              aria-label="Valor"
              className={inputClass}
            />
            <input
              type="date"
              value={data}
              onChange={(e) => setData(e.target.value)}
              aria-label="Data"
              className={inputClass}
            />
            <input
              value={descricao}
              onChange={(e) => setDescricao(e.target.value)}
              placeholder="Observação (opcional)"
              aria-label="Observação"
              className={inputClass}
            />
          </div>
          <div className="flex flex-wrap gap-2">
            <button
              onClick={() => mover("deposito")}
              disabled={saving}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              Guardar
            </button>
            <button
              onClick={() => mover("retirada")}
              disabled={saving || estado.saldo <= 0}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
            >
              Retirar (volta para receita)
            </button>
          </div>

          {estado.movimentos.length > 0 && (
            <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
              {estado.movimentos.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-4 py-2.5 text-sm">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium text-zinc-900 dark:text-zinc-50">
                      {m.tipo === "deposito" ? "Guardado" : "Retirado"}
                      {m.descricao ? ` · ${m.descricao}` : ""}
                    </p>
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{formatDateBR(m.data)}</p>
                  </div>
                  <span
                    className={`tabular-nums ${
                      m.tipo === "deposito" ? "text-sky-600 dark:text-sky-400" : "text-emerald-600 dark:text-emerald-400"
                    }`}
                  >
                    {m.tipo === "deposito" ? "+" : "-"}
                    {formatCurrency(Number(m.valor))}
                  </span>
                  <button
                    onClick={() => desfazer(m)}
                    className="text-xs font-medium text-red-600 hover:text-red-700 dark:text-red-400"
                  >
                    Desfazer
                  </button>
                </li>
              ))}
            </ul>
          )}
        </>
      )}
    </div>
  );
}
