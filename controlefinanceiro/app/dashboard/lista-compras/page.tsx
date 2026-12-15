"use client";

import { useEffect, useState } from "react";
import { apiFetch } from "@/lib/api";
import NotaFiscalScanner from "./NotaFiscalScanner";

type Item = {
  id: string;
  nome: string;
  quantidade: string | null;
  valor_estimado: number | string | null;
  comprado: boolean;
  data_compra: string | null; // AAAA-MM-DD
};

const emptyForm = { nome: "", quantidade: "", valor_estimado: "" };

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function toNumber(value: Item["valor_estimado"]): number {
  const n = Number(value);
  return Number.isFinite(n) ? n : 0;
}

const MS_DIA = 86400000;

// "2026-12-06" -> "06/12/2026" (sem passar por Date, para não deslocar o fuso).
function formatData(iso: string) {
  const [a, m, d] = iso.split("-");
  return `${d}/${m}/${a}`;
}

function diasEntre(deIso: string, ateIso: string) {
  return Math.round((Date.parse(ateIso) - Date.parse(deIso)) / MS_DIA);
}

function hojeIso() {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}

function textoDias(n: number) {
  if (n <= 0) return "hoje";
  return n === 1 ? "há 1 dia" : `há ${n} dias`;
}

// Mesma chave para "Arroz  Tio João" e "arroz tio joao".
function chaveProduto(nome: string) {
  return nome
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();
}

const inputClass =
  "block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50";

export default function ListaComprasPage() {
  const [itens, setItens] = useState<Item[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [form, setForm] = useState(emptyForm);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  async function load() {
    setError("");
    try {
      const res = await apiFetch("/api/lista-compras");
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setItens(data.itens ?? []);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar a lista");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
  }, []);

  function startEdit(item: Item) {
    setEditingId(item.id);
    setForm({
      nome: item.nome,
      quantidade: item.quantidade ?? "",
      valor_estimado: item.valor_estimado == null ? "" : String(item.valor_estimado),
    });
  }

  function cancelEdit() {
    setEditingId(null);
    setForm(emptyForm);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!form.nome.trim()) return;
    setSaving(true);
    setError("");
    try {
      const valor = form.valor_estimado.replace(",", ".").trim();
      const payload = {
        nome: form.nome,
        quantidade: form.quantidade.trim() || null,
        valor_estimado: valor === "" ? null : Number(valor),
      };
      const res = await apiFetch(
        editingId ? `/api/lista-compras/${editingId}` : "/api/lista-compras",
        { method: editingId ? "PUT" : "POST", body: JSON.stringify(payload) }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      cancelEdit();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar item");
    } finally {
      setSaving(false);
    }
  }

  async function toggleComprado(item: Item) {
    // Atualiza na hora; se a API falhar, recarrega o estado real.
    setItens((prev) =>
      prev.map((i) => (i.id === item.id ? { ...i, comprado: !i.comprado } : i))
    );
    try {
      const res = await apiFetch(`/api/lista-compras/${item.id}`, {
        method: "PUT",
        body: JSON.stringify({ comprado: !item.comprado }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar item");
      await load();
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Excluir este item?")) return;
    setError("");
    try {
      const res = await apiFetch(`/api/lista-compras/${id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 204) {
        const data = await res.json();
        throw new Error(data.error);
      }
      if (editingId === id) cancelEdit();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir item");
    }
  }

  async function limparComprados() {
    if (!confirm("Remover todos os itens já comprados? Isso também apaga o histórico de datas de compra.")) return;
    setError("");
    try {
      const res = await apiFetch("/api/lista-compras", { method: "DELETE" });
      if (!res.ok && res.status !== 204) {
        const data = await res.json();
        throw new Error(data.error);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao limpar comprados");
    }
  }

  const pendentes = itens.filter((i) => !i.comprado);
  const comprados = itens.filter((i) => i.comprado);
  const totalPendente = pendentes.reduce((s, i) => s + toNumber(i.valor_estimado), 0);
  const totalComprado = comprados.reduce((s, i) => s + toNumber(i.valor_estimado), 0);

  // Datas distintas de compra de cada produto, da mais antiga para a mais nova.
  const datasPorProduto = new Map<string, string[]>();
  for (const i of comprados) {
    if (!i.data_compra) continue;
    const k = chaveProduto(i.nome);
    const lista = datasPorProduto.get(k) ?? [];
    if (!lista.includes(i.data_compra)) lista.push(i.data_compra);
    datasPorProduto.set(k, lista);
  }
  for (const lista of datasPorProduto.values()) lista.sort();

  // Compras agrupadas por dia, da mais recente para a mais antiga; sem data por último.
  const grupos = new Map<string, Item[]>();
  for (const i of comprados) {
    const k = i.data_compra ?? "";
    grupos.set(k, [...(grupos.get(k) ?? []), i]);
  }
  const gruposOrdenados = [...grupos.entries()].sort(([a], [b]) => {
    if (!a) return 1;
    if (!b) return -1;
    return b.localeCompare(a);
  });
  const hoje = hojeIso();

  // "Anterior: 20/11/2026 · durou 16 dias" para itens comprados mais de uma vez.
  function historicoItem(item: Item): string | null {
    if (!item.data_compra) return null;
    const datas = datasPorProduto.get(chaveProduto(item.nome)) ?? [];
    const idx = datas.indexOf(item.data_compra);
    if (idx <= 0) return "Primeira compra registrada";
    const anterior = datas[idx - 1];
    return `Compra anterior: ${formatData(anterior)} · ${diasEntre(anterior, item.data_compra)} dias depois`;
  }

  function renderItem(item: Item) {
    const historico = item.comprado ? historicoItem(item) : null;
    return (
      <li
        key={item.id}
        className="flex items-center gap-3 px-4 py-3"
      >
        <input
          type="checkbox"
          checked={item.comprado}
          onChange={() => toggleComprado(item)}
          aria-label={`Marcar ${item.nome} como comprado`}
          className="h-5 w-5 shrink-0 cursor-pointer rounded border-zinc-300 accent-brand-600"
        />
        <div className="min-w-0 flex-1">
          <p
            className={`truncate text-sm font-medium ${
              item.comprado
                ? "text-zinc-400 line-through dark:text-zinc-500"
                : "text-zinc-900 dark:text-zinc-50"
            }`}
          >
            {item.nome}
          </p>
          {item.quantidade && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{item.quantidade}</p>
          )}
          {historico && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">{historico}</p>
          )}
        </div>
        {item.valor_estimado != null && (
          <span
            className={`text-sm tabular-nums ${
              item.comprado ? "text-zinc-400 dark:text-zinc-500" : "text-zinc-700 dark:text-zinc-300"
            }`}
          >
            {formatCurrency(toNumber(item.valor_estimado))}
          </span>
        )}
        <div className="flex gap-3">
          <button
            onClick={() => startEdit(item)}
            className="text-sm font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400"
          >
            Editar
          </button>
          <button
            onClick={() => handleDelete(item.id)}
            className="text-sm font-medium text-red-600 hover:text-red-700 dark:text-red-400"
          >
            Excluir
          </button>
        </div>
      </li>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">Lista de compras</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Compartilhada com toda a família
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {comprados.length > 0 && (
            <button
              onClick={limparComprados}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
            >
              Limpar comprados ({comprados.length})
            </button>
          )}
        </div>
      </div>

      <NotaFiscalScanner onImported={load} />

      {error && (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
          {error}
        </div>
      )}

      <form
        onSubmit={handleSubmit}
        className="space-y-3 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950"
      >
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          {editingId ? "Editar item" : "Adicionar item"}
        </p>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[2fr_1fr_1fr_auto]">
          <input
            required
            value={form.nome}
            onChange={(e) => setForm({ ...form, nome: e.target.value })}
            placeholder="Item (ex: Arroz)"
            aria-label="Item"
            className={inputClass}
          />
          <input
            value={form.quantidade}
            onChange={(e) => setForm({ ...form, quantidade: e.target.value })}
            placeholder="Qtd (ex: 2 kg)"
            aria-label="Quantidade"
            className={inputClass}
          />
          <input
            inputMode="decimal"
            value={form.valor_estimado}
            onChange={(e) => setForm({ ...form, valor_estimado: e.target.value })}
            placeholder="Valor estimado"
            aria-label="Valor estimado"
            pattern="[0-9]*[.,]?[0-9]{0,2}"
            className={inputClass}
          />
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="flex-1 rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {saving ? "Salvando…" : editingId ? "Salvar" : "Adicionar"}
            </button>
            {editingId && (
              <button
                type="button"
                onClick={cancelEdit}
                className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
              >
                Cancelar
              </button>
            )}
          </div>
        </div>
      </form>

      {loading ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Carregando…</p>
      ) : itens.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center dark:border-zinc-700">
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Sua lista está vazia. Adicione o primeiro item acima.
          </p>
        </div>
      ) : (
        <div className="space-y-6">
          <section className="space-y-2">
            <div className="flex items-baseline justify-between">
              <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
                A comprar ({pendentes.length})
              </h2>
              {totalPendente > 0 && (
                <span className="text-sm text-zinc-500 dark:text-zinc-400">
                  Estimado: <strong className="text-zinc-900 dark:text-zinc-50">{formatCurrency(totalPendente)}</strong>
                </span>
              )}
            </div>
            {pendentes.length === 0 ? (
              <p className="text-sm text-zinc-500 dark:text-zinc-400">Tudo comprado!</p>
            ) : (
              <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 bg-white dark:divide-zinc-800 dark:border-zinc-800 dark:bg-zinc-950">
                {pendentes.map(renderItem)}
              </ul>
            )}
          </section>

          {comprados.length > 0 && (
            <section className="space-y-2">
              <div className="flex items-baseline justify-between">
                <h2 className="text-sm font-semibold text-zinc-700 dark:text-zinc-300">
                  Comprados ({comprados.length})
                </h2>
                {totalComprado > 0 && (
                  <span className="text-sm text-zinc-500 dark:text-zinc-400">
                    {formatCurrency(totalComprado)}
                  </span>
                )}
              </div>
              <div className="space-y-2">
                {gruposOrdenados.map(([data, lista], idx) => {
                  const total = lista.reduce((t, i) => t + toNumber(i.valor_estimado), 0);
                  return (
                    <details
                      key={data || "sem-data"}
                      open={idx === 0}
                      className="group rounded-xl border border-zinc-200 bg-white dark:border-zinc-800 dark:bg-zinc-950"
                    >
                      <summary className="flex cursor-pointer list-none items-center justify-between gap-3 px-4 py-3">
                        <div>
                          <p className="text-sm font-semibold text-zinc-900 dark:text-zinc-50">
                            {data ? formatData(data) : "Sem data"}
                          </p>
                          <p className="text-xs text-zinc-500 dark:text-zinc-400">
                            {data ? `${textoDias(diasEntre(data, hoje))} · ` : ""}
                            {lista.length} {lista.length === 1 ? "item" : "itens"}
                          </p>
                        </div>
                        <div className="flex items-center gap-3">
                          {total > 0 && (
                            <span className="text-sm tabular-nums text-zinc-700 dark:text-zinc-300">
                              {formatCurrency(total)}
                            </span>
                          )}
                          <span aria-hidden className="text-zinc-400 transition-transform group-open:rotate-180">
                            ▾
                          </span>
                        </div>
                      </summary>
                      <ul className="divide-y divide-zinc-200 border-t border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
                        {lista.map(renderItem)}
                      </ul>
                    </details>
                  );
                })}
              </div>
            </section>
          )}
        </div>
      )}
    </div>
  );
}
