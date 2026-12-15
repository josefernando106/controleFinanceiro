"use client";

import { useEffect, useMemo, useState } from "react";
import { apiFetch } from "@/lib/api";
import { MESES } from "@/lib/meses";
import PoupancaPanel from "./PoupancaPanel";
import { formatDateBR, parseLocalDate, todayLocalISO } from "@/lib/dates";

type Transacao = {
  id: string;
  descricao: string;
  valor: number;
  tipo: "receita" | "despesa";
  recorrencia: string;
  is_paid: boolean;
  data_vencimento: string;
  data_pagamento: string | null;
  categoria_id: string | null;
  origem_id?: string | null; // preenchido nas ocorrências geradas de uma recorrência
};

type Categoria = { id: string; nome: string; cor: string | null };

const RECORRENCIAS = ["unica", "mensal", "semanal", "anual"];
const RECORRENCIA_LABELS: Record<string, string> = {
  unica: "Única",
  mensal: "Mensal",
  semanal: "Semanal",
  anual: "Anual",
};

const emptyForm = {
  descricao: "",
  valor: "",
  recorrencia: "unica",
  data_vencimento: todayLocalISO(),
  is_paid: false,
  categoria_id: "",
  recorrente: false, // editando um lançamento que faz parte de uma recorrência
  aplicarSeguintes: true,
};

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

export default function ReceitasPage() {
  const [receitas, setReceitas] = useState<Transacao[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [showForm, setShowForm] = useState(false);
  const [showPoupanca, setShowPoupanca] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState(emptyForm);
  const [saving, setSaving] = useState(false);

  const now = new Date();
  const [mes, setMes] = useState(now.getMonth());
  const [ano, setAno] = useState(now.getFullYear());

  async function load() {
    setLoading(true);
    setError("");
    try {
      // `ate` faz a API gerar as ocorrências recorrentes até o mês exibido
      const [res, catRes] = await Promise.all([
        apiFetch(`/api/transacoes?ate=${ano}-${mes + 1}`),
        apiFetch("/api/categorias"),
      ]);
      const data = await res.json();
      const catData = await catRes.json();
      if (!res.ok) throw new Error(data.error);
      if (!catRes.ok) throw new Error(catData.error);
      setCategorias(catData.categorias ?? []);
      const todas: Transacao[] = data.transacoes ?? [];
      setReceitas(todas.filter((t) => t.tipo === "receita"));
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao carregar receitas");
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [mes, ano]);

  const anosDisponiveis = useMemo(() => {
    // parseLocalDate: new Date("AAAA-01-01") cai em 31/12 do ano anterior no fuso do Brasil
    const anos = new Set(receitas.map((r) => parseLocalDate(r.data_vencimento).getFullYear()));
    anos.add(new Date().getFullYear());
    anos.add(new Date().getFullYear() + 1); // permite planejar o ano seguinte
    return Array.from(anos).sort((a, b) => b - a);
  }, [receitas]);

  const receitasDoMes = useMemo(
    () =>
      receitas.filter((r) => {
        const d = parseLocalDate(r.data_vencimento);
        return d.getMonth() === mes && d.getFullYear() === ano;
      }),
    [receitas, mes, ano]
  );

  function categoriaOf(id: string | null) {
    return categorias.find((c) => c.id === id) || null;
  }

  function openNew() {
    setEditingId(null);
    setForm(emptyForm);
    setShowForm(true);
  }

  function openEdit(t: Transacao) {
    setEditingId(t.id);
    setForm({
      descricao: t.descricao,
      valor: String(t.valor),
      recorrencia: t.recorrencia,
      data_vencimento: t.data_vencimento.slice(0, 10),
      is_paid: t.is_paid,
      categoria_id: t.categoria_id || "",
      recorrente: !!t.origem_id || ["mensal", "semanal", "anual", "sempre"].includes(t.recorrencia),
      aplicarSeguintes: true,
    });
    setShowForm(true);
  }

  async function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    setSaving(true);
    setError("");
    try {
      const payload = {
        descricao: form.descricao,
        valor: Number(form.valor),
        tipo: "receita",
        recorrencia: form.recorrencia,
        is_paid: form.is_paid,
        data_vencimento: form.data_vencimento,
        data_pagamento: form.is_paid ? todayLocalISO() : null,
        categoria_id: form.categoria_id || null,
        aplicar_seguintes: !!editingId && form.recorrente && form.aplicarSeguintes,
      };
      const res = await apiFetch(
        editingId ? `/api/transacoes/${editingId}` : "/api/transacoes",
        {
          method: editingId ? "PUT" : "POST",
          body: JSON.stringify(payload),
        }
      );
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setShowForm(false);
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao salvar receita");
    } finally {
      setSaving(false);
    }
  }

  async function handleDelete(id: string) {
    if (!confirm("Excluir esta receita?")) return;
    setError("");
    try {
      const res = await apiFetch(`/api/transacoes/${id}`, { method: "DELETE" });
      if (!res.ok && res.status !== 204) {
        const data = await res.json();
        throw new Error(data.error);
      }
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao excluir receita");
    }
  }

  // Marca/desmarca como recebida sem abrir o formulário. Atualiza na hora e,
  // se a API falhar, recarrega o estado real.
  async function toggleRecebida(receita: Transacao) {
    const recebida = !receita.is_paid;
    const dataPagamento = recebida ? todayLocalISO() : null;
    setReceitas((prev) =>
      prev.map((r) =>
        r.id === receita.id ? { ...r, is_paid: recebida, data_pagamento: dataPagamento } : r
      )
    );
    try {
      const res = await apiFetch(`/api/transacoes/${receita.id}`, {
        method: "PUT",
        body: JSON.stringify({ is_paid: recebida, data_pagamento: dataPagamento }),
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao atualizar receita");
      await load();
    }
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-zinc-900 dark:text-zinc-50">Receitas</h1>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Seus lançamentos de entrada
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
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
          <button
            onClick={() => setShowPoupanca((v) => !v)}
            className="rounded-lg border border-sky-300 px-4 py-2.5 text-sm font-semibold text-sky-700 transition-colors hover:bg-sky-50 dark:border-sky-700 dark:text-sky-400 dark:hover:bg-sky-950"
          >
            Poupança
          </button>
          <button
            onClick={openNew}
            className="flex items-center gap-2 rounded-lg bg-brand-600 px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-brand-700"
          >
            <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth={2} stroke="currentColor" className="h-4 w-4">
              <path strokeLinecap="round" strokeLinejoin="round" d="M12 4.5v15m7.5-7.5h-15" />
            </svg>
            Nova receita
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
          {error}
        </div>
      )}

      {showPoupanca && (
        <PoupancaPanel
          key={`${ano}-${mes}`}
          mes={mes}
          ano={ano}
          onClose={() => setShowPoupanca(false)}
          onChanged={load}
        />
      )}

      {showForm && (
        <form
          onSubmit={handleSubmit}
          className="space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950"
        >
          <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
            {editingId ? "Editar receita" : "Nova receita"}
          </p>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <div className="sm:col-span-2">
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                Descrição
              </label>
              <input
                required
                value={form.descricao}
                onChange={(e) => setForm({ ...form, descricao: e.target.value })}
                placeholder="Ex: Salário, Freelance"
                className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                Valor
              </label>
              <input
                required
                type="number"
                step="0.01"
                min="0"
                value={form.valor}
                onChange={(e) => setForm({ ...form, valor: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                Recorrência
              </label>
              <select
                value={form.recorrencia}
                onChange={(e) => setForm({ ...form, recorrencia: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
              >
                {RECORRENCIAS.map((r) => (
                  <option key={r} value={r}>{RECORRENCIA_LABELS[r]}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                Data de vencimento
              </label>
              <input
                required
                type="date"
                value={form.data_vencimento}
                onChange={(e) => setForm({ ...form, data_vencimento: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-zinc-700 dark:text-zinc-300">
                Categoria
              </label>
              <select
                value={form.categoria_id}
                onChange={(e) => setForm({ ...form, categoria_id: e.target.value })}
                className="mt-1 block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50"
              >
                <option value="">Sem categoria</option>
                {categorias.map((c) => (
                  <option key={c.id} value={c.id}>{c.nome}</option>
                ))}
              </select>
              {categorias.length === 0 && (
                <p className="mt-1 text-xs text-zinc-500 dark:text-zinc-400">
                  Crie categorias (Salário, Freelance, Aluguel…) em Categorias.
                </p>
              )}
            </div>
            {editingId && form.recorrente && (
              <div className="sm:col-span-2 flex items-center gap-2">
                <input
                  id="aplicar_seguintes"
                  type="checkbox"
                  checked={form.aplicarSeguintes}
                  onChange={(e) => setForm({ ...form, aplicarSeguintes: e.target.checked })}
                  className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500 dark:border-zinc-600"
                />
                <label htmlFor="aplicar_seguintes" className="text-sm text-zinc-700 dark:text-zinc-300">
                  Aplicar valor, descrição e categoria a este e aos próximos lançamentos em aberto
                </label>
              </div>
            )}
            <div className="flex items-center gap-2 pt-6">
              <input
                id="is_paid"
                type="checkbox"
                checked={form.is_paid}
                onChange={(e) => setForm({ ...form, is_paid: e.target.checked })}
                className="h-4 w-4 rounded border-zinc-300 text-brand-600 focus:ring-brand-500 dark:border-zinc-600"
              />
              <label htmlFor="is_paid" className="text-sm text-zinc-700 dark:text-zinc-300">
                Já recebido
              </label>
            </div>
          </div>
          <div className="flex gap-2">
            <button
              type="submit"
              disabled={saving}
              className="rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50"
            >
              {saving ? "Salvando…" : "Salvar"}
            </button>
            <button
              type="button"
              onClick={() => setShowForm(false)}
              className="rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900"
            >
              Cancelar
            </button>
          </div>
        </form>
      )}

      {loading ? (
        <p className="text-sm text-zinc-500 dark:text-zinc-400">Carregando…</p>
      ) : receitasDoMes.length === 0 ? (
        <div className="rounded-xl border border-dashed border-zinc-300 p-10 text-center dark:border-zinc-700">
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            Nenhuma receita em {MESES[mes]}/{ano}.
          </p>
        </div>
      ) : (
        <div className="overflow-hidden rounded-xl border border-zinc-200 dark:border-zinc-800">
          <table className="w-full text-left text-sm">
            <thead className="bg-zinc-50 text-xs uppercase text-zinc-500 dark:bg-zinc-900 dark:text-zinc-400">
              <tr>
                <th className="w-10 px-5 py-3 font-medium">Recebida</th>
                <th className="px-5 py-3 font-medium">Descrição</th>
                <th className="px-5 py-3 font-medium">Categoria</th>
                <th className="px-5 py-3 font-medium">Vencimento</th>
                <th className="px-5 py-3 font-medium">Recorrência</th>
                <th className="px-5 py-3 font-medium">Status</th>
                <th className="px-5 py-3 text-right font-medium">Valor</th>
                <th className="px-5 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-100 bg-white dark:divide-zinc-900 dark:bg-zinc-950">
              {receitasDoMes.map((r) => (
                <tr key={r.id}>
                  <td className="px-5 py-3">
                    <input
                      type="checkbox"
                      checked={r.is_paid}
                      onChange={() => toggleRecebida(r)}
                      aria-label={`Marcar ${r.descricao} como recebida`}
                      className="h-5 w-5 cursor-pointer rounded border-zinc-300 accent-brand-600"
                    />
                  </td>
                  <td className="px-5 py-3 font-medium text-zinc-900 dark:text-zinc-50">
                    {r.descricao}
                  </td>
                  <td className="px-5 py-3">
                    {categoriaOf(r.categoria_id) ? (
                      <span className="inline-flex items-center gap-1.5 text-zinc-600 dark:text-zinc-400">
                        <span
                          className="h-2.5 w-2.5 rounded-full"
                          style={{ backgroundColor: categoriaOf(r.categoria_id)?.cor || "#71717a" }}
                        />
                        {categoriaOf(r.categoria_id)?.nome}
                      </span>
                    ) : (
                      <span className="text-zinc-400">—</span>
                    )}
                  </td>
                  <td className="px-5 py-3 text-zinc-500 dark:text-zinc-400">
                    {formatDateBR(r.data_vencimento)}
                  </td>
                  <td className="px-5 py-3 text-zinc-500 dark:text-zinc-400">
                    {r.origem_id
                      ? "Recorrente"
                      : RECORRENCIA_LABELS[r.recorrencia] || r.recorrencia}
                  </td>
                  <td className="px-5 py-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-xs font-medium ${
                        r.is_paid
                          ? "bg-emerald-50 text-emerald-700 dark:bg-emerald-500/10 dark:text-emerald-400"
                          : "bg-amber-50 text-amber-700 dark:bg-amber-500/10 dark:text-amber-400"
                      }`}
                    >
                      {r.is_paid ? "Recebido" : "Em aberto"}
                    </span>
                  </td>
                  <td className="px-5 py-3 text-right font-semibold text-emerald-600 dark:text-emerald-400">
                    {formatCurrency(Number(r.valor))}
                  </td>
                  <td className="px-5 py-3 text-right">
                    <button
                      onClick={() => openEdit(r)}
                      className="mr-3 text-sm font-medium text-brand-600 hover:text-brand-700 dark:text-brand-400"
                    >
                      Editar
                    </button>
                    <button
                      onClick={() => handleDelete(r.id)}
                      className="text-sm font-medium text-red-600 hover:text-red-700 dark:text-red-400"
                    >
                      Excluir
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
