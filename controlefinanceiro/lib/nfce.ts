// Leitura de NFC-e (cupom fiscal eletrônico) a partir do link do QR Code.
//
// O QR Code do cupom aponta para uma página da SEFAZ do estado com os itens
// da compra. Não existe API única: cada estado serve o seu HTML. Este parser
// cobre o layout mais comum (usado por SP, PR, RS, SC, GO e outros), em que
// cada item é uma linha <tr> com os spans txtTit / Rqtd / RUN / RvlUnit / valor.

export type ItemNota = {
  nome: string;
  quantidade: string | null;
  valor: number | null;
};

export type NotaLida = {
  loja: string | null;
  /** Data da compra (emissão) em AAAA-MM-DD, ou null se não achou. */
  data: string | null;
  itens: ItemNota[];
};

/** Procura a data de emissão no HTML ("Emissão: 06/12/2026 18:19:09"). */
export function lerDataEmissao(html: string): string | null {
  const texto = decodeHtml(html);
  const m =
    texto.match(/Emiss[ãa]o[^0-9]{0,40}(\d{2})\/(\d{2})\/(\d{4})/i) ??
    texto.match(/(\d{2})\/(\d{2})\/(\d{4})\s+\d{2}:\d{2}/);
  if (!m) return null;
  const [, dd, mm, aaaa] = m;
  const d = new Date(Number(aaaa), Number(mm) - 1, Number(dd));
  if (d.getFullYear() !== Number(aaaa) || d.getMonth() !== Number(mm) - 1 || d.getDate() !== Number(dd)) {
    return null;
  }
  return `${aaaa}-${mm}-${dd}`;
}

/**
 * Só aceitamos links de portais do governo (*.gov.br). Isso evita que a rota
 * seja usada para fazer o servidor buscar endereços arbitrários (SSRF).
 */
export function validarUrlNfce(raw: string): URL | null {
  let url: URL;
  try {
    url = new URL(raw.trim());
  } catch {
    return null;
  }
  if (url.protocol !== "https:" && url.protocol !== "http:") return null;
  if (url.username || url.password) return null;
  if (url.port && url.port !== "80" && url.port !== "443") return null;
  if (!url.hostname.endsWith(".gov.br")) return null;
  return url;
}

function decodeHtml(s: string): string {
  return s
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/gi, " ")
    .replace(/&amp;/gi, "&")
    .replace(/&quot;/gi, '"')
    .replace(/&#0*39;|&apos;/gi, "'")
    .replace(/&lt;/gi, "<")
    .replace(/&gt;/gi, ">")
    .replace(/&#x([0-9a-f]+);/gi, (_, h: string) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/\s+/g, " ")
    .trim();
}

/** "1.234,56" -> 1234.56 ; "0,452" -> 0.452 ; "2" -> 2 */
function parseNumeroBR(s: string): number | null {
  const m = s.match(/\d[\d.]*(?:,\d+)?/);
  if (!m) return null;
  const n = Number(m[0].replace(/\./g, "").replace(",", "."));
  return Number.isFinite(n) ? n : null;
}

function spanPorClasse(html: string, classe: string): string | null {
  const re = new RegExp(
    `<span[^>]*class=["'][^"']*\\b${classe}\\b[^"']*["'][^>]*>([\\s\\S]*?)</span>`,
    "i"
  );
  const m = html.match(re);
  return m ? decodeHtml(m[1]) : null;
}

/** Remove o rótulo ("Qtde.:", "UN:", "Vl. Unit.:") que vem antes do valor. */
function semRotulo(s: string | null): string {
  return (s ?? "").replace(/^[^:]*:\s*/, "").trim();
}

export function lerNotaHtml(html: string): NotaLida {
  // O nome da loja costuma vir num <div class="txtTopo">, não num <span>.
  const lojaMatch = html.match(
    /<(div|span)[^>]*class=["'][^"']*\btxtTopo\b[^"']*["'][^>]*>([\s\S]*?)<\/\1>/i
  );
  const loja = lojaMatch ? decodeHtml(lojaMatch[2]) || null : null;
  const itens: ItemNota[] = [];

  for (const linha of html.split(/<tr\b/i)) {
    if (!/\bRqtd\b/.test(linha)) continue;

    const nome = spanPorClasse(linha, "txtTit");
    if (!nome) continue;

    const qtdTexto = semRotulo(spanPorClasse(linha, "Rqtd"));
    const un = semRotulo(spanPorClasse(linha, "RUN"));
    const unitario = parseNumeroBR(semRotulo(spanPorClasse(linha, "RvlUnit")));
    const qtd = parseNumeroBR(qtdTexto);

    let valor = parseNumeroBR(spanPorClasse(linha, "valor") ?? "");
    if (valor == null && unitario != null && qtd != null) {
      valor = Math.round(unitario * qtd * 100) / 100;
    }

    const quantidade = [qtdTexto, un].filter(Boolean).join(" ") || null;
    itens.push({ nome, quantidade, valor });
  }

  return { loja, data: lerDataEmissao(html), itens };
}

/** Decodifica o corpo respeitando o charset (as SEFAZ misturam UTF-8 e ISO-8859-1). */
export function decodificarCorpo(buf: ArrayBuffer, contentType: string | null): string {
  const charset = contentType?.match(/charset=([^;\s]+)/i)?.[1]?.toLowerCase();
  if (charset && !charset.includes("utf-8") && !charset.includes("utf8")) {
    try {
      return new TextDecoder(charset).decode(buf);
    } catch {
      // charset desconhecido: cai para a tentativa abaixo
    }
  }
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(buf);
  } catch {
    return new TextDecoder("iso-8859-1").decode(buf);
  }
}
