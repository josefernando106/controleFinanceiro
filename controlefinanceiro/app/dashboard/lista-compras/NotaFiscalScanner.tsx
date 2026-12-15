"use client";

import { useEffect, useRef, useState } from "react";
import jsQR from "jsqr";
import { apiFetch } from "@/lib/api";

type ItemNota = { nome: string; quantidade: string | null; valor: number | null };
type Nota = { loja: string | null; data: string | null; itens: ItemNota[] };

// BarcodeDetector ainda não está nos tipos do TypeScript.
type BarcodeDetectorLike = { detect(src: ImageBitmapSource): Promise<{ rawValue: string }[]> };
type BarcodeDetectorCtor = new (opts: { formats: string[] }) => BarcodeDetectorLike;

// Lê um QR Code de um vídeo ou imagem: BarcodeDetector quando existe, jsQR como alternativa.
async function lerQr(src: HTMLVideoElement | ImageBitmap): Promise<string | null> {
  const Ctor = (window as unknown as { BarcodeDetector?: BarcodeDetectorCtor }).BarcodeDetector;
  if (Ctor) {
    try {
      const codes = await new Ctor({ formats: ["qr_code"] }).detect(src);
      if (codes[0]?.rawValue) return codes[0].rawValue;
    } catch {
      // cai para o jsQR
    }
  }
  const w = src instanceof HTMLVideoElement ? src.videoWidth : src.width;
  const h = src instanceof HTMLVideoElement ? src.videoHeight : src.height;
  if (!w || !h) {
    console.warn("[nfce] fonte sem dimensões", { w, h });
    return null;
  }
  // Cupom térmico fotografado costuma sair borrado: reduzir a imagem, esticar o
  // contraste e suavizar um pouco ajuda o jsQR. Foto estática tenta mais combinações
  // que o vídeo, que roda em loop.
  const larguras = src instanceof HTMLVideoElement ? [800, 500] : [600, 800, 400, 300, 1000, 1280];
  const modos: Array<"suave" | "contraste" | "cru"> =
    src instanceof HTMLVideoElement ? ["suave", "cru"] : ["suave", "contraste", "cru"];
  for (const max of larguras) {
    const scale = Math.min(1, max / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale);
    canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d", { willReadFrequently: true });
    if (!ctx) {
      console.warn("[nfce] canvas 2d indisponível");
      return null;
    }
    ctx.drawImage(src, 0, 0, canvas.width, canvas.height);
    const original = ctx.getImageData(0, 0, canvas.width, canvas.height);
    for (const modo of modos) {
      const img = modo === "cru" ? original : preprocessar(original, modo === "suave");
      const found = jsQR(img.data, img.width, img.height, { inversionAttempts: "attemptBoth" });
      console.debug("[nfce] jsQR", { tentativa: `${canvas.width}x${canvas.height}`, modo, achou: !!found });
      if (found?.data) return found.data;
    }
  }
  return null;
}

// Tons de cinza + contraste esticado (percentis 2%–98%) + desfoque 3x3 opcional.
function preprocessar(img: ImageData, suavizar: boolean): ImageData {
  const { width: w, height: h, data } = img;
  const n = w * h;
  let gray = new Float32Array(n);
  const hist = new Uint32Array(256);
  for (let i = 0; i < n; i++) {
    const g = 0.299 * data[i * 4] + 0.587 * data[i * 4 + 1] + 0.114 * data[i * 4 + 2];
    gray[i] = g;
    hist[g | 0]++;
  }
  let acc = 0;
  let lo = 0;
  let hi = 255;
  for (let v = 0; v < 256; v++) {
    acc += hist[v];
    if (acc >= n * 0.02) { lo = v; break; }
  }
  acc = 0;
  for (let v = 255; v >= 0; v--) {
    acc += hist[v];
    if (acc >= n * 0.02) { hi = v; break; }
  }
  const range = Math.max(1, hi - lo);
  for (let i = 0; i < n; i++) gray[i] = Math.min(255, Math.max(0, ((gray[i] - lo) / range) * 255));

  if (suavizar) {
    const out = new Float32Array(n);
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        let sum = 0;
        let cnt = 0;
        for (let dy = -1; dy <= 1; dy++) {
          const yy = y + dy;
          if (yy < 0 || yy >= h) continue;
          for (let dx = -1; dx <= 1; dx++) {
            const xx = x + dx;
            if (xx < 0 || xx >= w) continue;
            sum += gray[yy * w + xx];
            cnt++;
          }
        }
        out[y * w + x] = sum / cnt;
      }
    }
    gray = out;
  }

  const result = new Uint8ClampedArray(n * 4);
  for (let i = 0; i < n; i++) {
    result[i * 4] = result[i * 4 + 1] = result[i * 4 + 2] = gray[i];
    result[i * 4 + 3] = 255;
  }
  return new ImageData(result, w, h);
}

function formatCurrency(value: number) {
  return value.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

const inputClass =
  "block w-full rounded-lg border border-zinc-300 bg-white px-3 py-2 text-sm text-zinc-900 focus:border-brand-500 focus:outline-none dark:border-zinc-700 dark:bg-zinc-900 dark:text-zinc-50";
const secondaryBtn =
  "rounded-lg border border-zinc-300 px-4 py-2 text-sm font-medium text-zinc-700 hover:bg-zinc-50 disabled:opacity-50 dark:border-zinc-700 dark:text-zinc-300 dark:hover:bg-zinc-900";
const primaryBtn =
  "rounded-lg bg-brand-600 px-4 py-2 text-sm font-semibold text-white hover:bg-brand-700 disabled:opacity-50";

export default function NotaFiscalScanner({ onImported }: { onImported: () => void }) {
  const [open, setOpen] = useState(false);
  const [cameraOk, setCameraOk] = useState(false);
  const [scanning, setScanning] = useState(false);
  const [link, setLink] = useState("");
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [nota, setNota] = useState<Nota | null>(null);
  const [dataCompra, setDataCompra] = useState("");
  const [lancarDespesa, setLancarDespesa] = useState(true);
  const [marcados, setMarcados] = useState<Set<number>>(new Set());
  const videoRef = useRef<HTMLVideoElement>(null);

  useEffect(() => {
    setCameraOk(!!navigator.mediaDevices?.getUserMedia);
  }, []);

  async function buscarNota(url: string) {
    setLoading(true);
    setError("");
    try {
      const res = await apiFetch("/api/lista-compras/nfce", {
        method: "POST",
        body: JSON.stringify({ url }),
      });
      const data = await res.json().catch(() => ({}));
      console.log("[nfce] resposta da API", { status: res.status, ok: res.ok, data });
      if (!res.ok) throw new Error(data.error ?? `Erro ${res.status} ao ler a nota`);
      setNota(data);
      setDataCompra(data.data ?? "");
      setMarcados(new Set(data.itens.map((_: ItemNota, i: number) => i)));
    } catch (err) {
      console.error("[nfce] falha ao buscar a nota", err);
      setError(err instanceof Error ? err.message : "Erro ao ler a nota");
    } finally {
      setLoading(false);
    }
  }

  // Câmera: lê o QR Code em loop até achar um.
  useEffect(() => {
    if (!scanning) return;
    let stream: MediaStream | null = null;
    let timer: ReturnType<typeof setInterval> | null = null;
    let cancelled = false;

    (async () => {
      try {
        stream = await navigator.mediaDevices.getUserMedia({
          video: { facingMode: "environment" },
        });
        if (cancelled || !videoRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        videoRef.current.srcObject = stream;
        await videoRef.current.play();
        let busy = false;
        timer = setInterval(async () => {
          if (busy || cancelled || !videoRef.current) return;
          busy = true;
          const code = await lerQr(videoRef.current).catch(() => null);
          busy = false;
          if (code && !cancelled) {
            cancelled = true;
            setScanning(false);
            buscarNota(code);
          }
        }, 300);
      } catch {
        setScanning(false);
        setError("Não consegui acessar a câmera. Cole o link do QR Code abaixo.");
      }
    })();

    return () => {
      cancelled = true;
      if (timer) clearInterval(timer);
      stream?.getTracks().forEach((t) => t.stop());
    };
  }, [scanning]);

  async function lerImagem(file: File | undefined) {
    if (!file) return;
    setError("");
    console.log("[nfce] foto recebida", { nome: file.name, tipo: file.type, bytes: file.size });
    let bitmap: ImageBitmap;
    try {
      bitmap = await createImageBitmap(file);
    } catch (err) {
      console.error("[nfce] não consegui abrir a imagem", err);
      setError(
        `Não consegui abrir essa imagem (${file.type || "formato desconhecido"}). Tente um JPG ou PNG, ou cole o link.`
      );
      return;
    }
    try {
      const code = await lerQr(bitmap);
      console.log("[nfce] QR lido:", code);
      if (!code) {
        setError("Não encontrei um QR Code nessa imagem. Aproxime, enquadre só o QR Code e evite reflexo.");
        return;
      }
      await buscarNota(code);
    } catch (err) {
      console.error("[nfce] erro ao ler a foto", err);
      setError(err instanceof Error ? err.message : "Erro ao ler o QR Code da imagem.");
    }
  }

  function fechar() {
    setOpen(false);
    setScanning(false);
    setNota(null);
    setLink("");
    setError("");
  }

  async function importar() {
    if (!nota) return;
    setSaving(true);
    setError("");
    try {
      const itens = nota.itens
        .filter((_, i) => marcados.has(i))
        .map((i) => ({ nome: i.nome, quantidade: i.quantidade, valor_estimado: i.valor }));
      const res = await apiFetch("/api/lista-compras/importar", {
        method: "POST",
        body: JSON.stringify({
          itens,
          data_compra: dataCompra || null,
          loja: nota.loja,
          lancar_despesa: lancarDespesa,
        }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onImported();
      fechar();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Erro ao importar itens");
    } finally {
      setSaving(false);
    }
  }

  if (!open) {
    return (
      <button onClick={() => setOpen(true)} className={secondaryBtn}>
        Importar nota fiscal
      </button>
    );
  }

  const totalMarcado = nota
    ? nota.itens.reduce((s, i, idx) => (marcados.has(idx) ? s + (i.valor ?? 0) : s), 0)
    : 0;

  return (
    <div className="w-full basis-full space-y-4 rounded-xl border border-zinc-200 bg-white p-5 dark:border-zinc-800 dark:bg-zinc-950">
      <div className="flex items-center justify-between">
        <p className="text-sm font-medium text-zinc-700 dark:text-zinc-300">
          Importar nota fiscal (NFC-e)
        </p>
        <button onClick={fechar} className="text-sm font-medium text-zinc-500 hover:text-zinc-700 dark:text-zinc-400">
          Fechar
        </button>
      </div>

      {error && (
        <div className="rounded-lg bg-red-50 px-4 py-3 text-sm text-red-600 dark:bg-red-900/20 dark:text-red-400">
          {error}
        </div>
      )}

      {!nota ? (
        <>
          {scanning && (
            <div className="space-y-2">
              <video
                ref={videoRef}
                muted
                playsInline
                className="aspect-square w-full max-w-sm rounded-lg bg-black object-cover"
              />
              <p className="text-xs text-zinc-500 dark:text-zinc-400">
                Aponte a câmera para o QR Code do cupom.
              </p>
            </div>
          )}

          <div className="flex flex-wrap gap-2">
            {cameraOk && (
              <button
                onClick={() => {
                  setError("");
                  setScanning((s) => !s);
                }}
                disabled={loading}
                className={primaryBtn}
              >
                {scanning ? "Parar câmera" : "Escanear com a câmera"}
              </button>
            )}
            <label className={`${secondaryBtn} cursor-pointer`}>
              Enviar foto do QR Code
              <input
                type="file"
                accept="image/*"
                className="hidden"
                onChange={(e) => {
                  lerImagem(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
          </div>

          <form
            onSubmit={(e) => {
              e.preventDefault();
              if (link.trim()) buscarNota(link.trim());
            }}
            className="flex gap-2"
          >
            <input
              value={link}
              onChange={(e) => setLink(e.target.value)}
              placeholder="Ou cole aqui o link do QR Code"
              aria-label="Link do QR Code da nota"
              className={inputClass}
            />
            <button type="submit" disabled={loading || !link.trim()} className={primaryBtn}>
              {loading ? "Lendo…" : "Buscar"}
            </button>
          </form>
          {!cameraOk && (
            <p className="text-xs text-zinc-500 dark:text-zinc-400">
              A câmera exige conexão HTTPS (ou localhost).
            </p>
          )}
        </>
      ) : (
        <>
          <p className="text-sm text-zinc-500 dark:text-zinc-400">
            {nota.loja ? `${nota.loja} · ` : ""}
            {nota.itens.length} itens encontrados. Desmarque o que não quiser importar.
          </p>
          <label className="flex flex-wrap items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            Data da compra
            <input
              type="date"
              value={dataCompra}
              onChange={(e) => setDataCompra(e.target.value)}
              max={new Date().toISOString().slice(0, 10)}
              className={`${inputClass} !w-auto`}
            />
            {!dataCompra && (
              <span className="text-xs text-amber-600 dark:text-amber-400">
                Não achei a data na nota. Informe para entrar no histórico.
              </span>
            )}
          </label>
          <label className="flex items-center gap-2 text-sm text-zinc-700 dark:text-zinc-300">
            <input
              type="checkbox"
              checked={lancarDespesa}
              onChange={(e) => setLancarDespesa(e.target.checked)}
              className="h-4 w-4 cursor-pointer rounded border-zinc-300 accent-brand-600"
            />
            Lançar o total selecionado como despesa (categoria Mercado)
          </label>
          <ul className="divide-y divide-zinc-200 rounded-xl border border-zinc-200 dark:divide-zinc-800 dark:border-zinc-800">
            {nota.itens.map((item, idx) => (
              <li key={idx} className="flex items-center gap-3 px-4 py-3">
                <input
                  type="checkbox"
                  checked={marcados.has(idx)}
                  onChange={() =>
                    setMarcados((prev) => {
                      const next = new Set(prev);
                      if (next.has(idx)) next.delete(idx);
                      else next.add(idx);
                      return next;
                    })
                  }
                  aria-label={`Importar ${item.nome}`}
                  className="h-5 w-5 shrink-0 cursor-pointer rounded border-zinc-300 accent-brand-600"
                />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-medium text-zinc-900 dark:text-zinc-50">{item.nome}</p>
                  {item.quantidade && (
                    <p className="text-xs text-zinc-500 dark:text-zinc-400">{item.quantidade}</p>
                  )}
                </div>
                {item.valor != null && (
                  <span className="text-sm tabular-nums text-zinc-700 dark:text-zinc-300">
                    {formatCurrency(item.valor)}
                  </span>
                )}
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span className="text-sm text-zinc-500 dark:text-zinc-400">
              Total selecionado:{" "}
              <strong className="text-zinc-900 dark:text-zinc-50">{formatCurrency(totalMarcado)}</strong>
            </span>
            <div className="flex gap-2">
              <button onClick={() => setNota(null)} className={secondaryBtn}>
                Voltar
              </button>
              <button onClick={importar} disabled={saving || marcados.size === 0} className={primaryBtn}>
                {saving ? "Importando…" : `Importar ${marcados.size} itens`}
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
