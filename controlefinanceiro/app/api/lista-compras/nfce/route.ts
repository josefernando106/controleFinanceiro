import { NextRequest, NextResponse } from "next/server";
import { getAuthUser } from "@/lib/auth-server";
import { decodificarCorpo, lerNotaHtml, validarUrlNfce } from "@/lib/nfce";

const MAX_BYTES = 3 * 1024 * 1024;
const MAX_REDIRECTS = 4;

// Recebe o link lido do QR Code da NFC-e, busca a página da SEFAZ e devolve os
// itens para revisão. Não grava nada: a gravação é feita em /importar.
export async function POST(req: NextRequest) {
  const auth = await getAuthUser(req);
  if (!auth) {
    return NextResponse.json({ error: "Token não fornecido" }, { status: 401 });
  }

  const { url: raw } = await req.json().catch(() => ({ url: null }));
  let url = typeof raw === "string" ? validarUrlNfce(raw) : null;
  if (!url) {
    console.warn("[nfce] URL rejeitada:", typeof raw === "string" ? raw.slice(0, 200) : raw);
    return NextResponse.json(
      { error: "Esse QR Code não parece ser de uma nota fiscal (NFC-e)." },
      { status: 400 }
    );
  }

  try {
    // Segue redirecionamentos manualmente para revalidar o host a cada salto.
    let res: Response | null = null;
    for (let i = 0; i <= MAX_REDIRECTS; i++) {
      res = await fetch(url, {
        redirect: "manual",
        signal: AbortSignal.timeout(15000),
        headers: {
          "User-Agent": "Mozilla/5.0 (compatible; ControleFinanceiro/1.0)",
          Accept: "text/html,application/xhtml+xml",
        },
      });
      console.log("[nfce] fetch", { salto: i, host: url.hostname, path: url.pathname, status: res.status });
      const location = res.headers.get("location");
      if (res.status >= 300 && res.status < 400 && location) {
        const next = validarUrlNfce(new URL(location, url).toString());
        if (!next) {
          return NextResponse.json(
            { error: "A SEFAZ redirecionou para um endereço não permitido." },
            { status: 502 }
          );
        }
        url = next;
        continue;
      }
      break;
    }

    if (!res || !res.ok) {
      return NextResponse.json(
        { error: `A SEFAZ não respondeu como esperado (status ${res?.status ?? "?"}).` },
        { status: 502 }
      );
    }

    const buf = await res.arrayBuffer();
    if (buf.byteLength > MAX_BYTES) {
      return NextResponse.json({ error: "Resposta da SEFAZ grande demais." }, { status: 502 });
    }

    const nota = lerNotaHtml(decodificarCorpo(buf, res.headers.get("content-type")));
    if (nota.itens.length === 0) {
      console.warn("[nfce] 0 itens lidos. Início do HTML:", decodificarCorpo(buf, res.headers.get("content-type")).slice(0, 500));
      return NextResponse.json(
        {
          error:
            "Não consegui ler os itens dessa nota. O site da SEFAZ do seu estado pode usar um layout diferente.",
        },
        { status: 422 }
      );
    }

    return NextResponse.json(nota);
  } catch (err) {
    console.error("[nfce] erro ao acessar a SEFAZ:", err);
    return NextResponse.json(
      { error: "Não foi possível acessar o site da SEFAZ. Tente novamente." },
      { status: 502 }
    );
  }
}
