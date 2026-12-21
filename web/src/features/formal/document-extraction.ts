import { unzipSync, strFromU8 } from "fflate";

export type ExtractedPage = { number: number; lines: string[] };
export type OrganogramEvidence = {
  name: string;
  format: "PDF" | "PPTX";
  pages: ExtractedPage[];
};
export type DocumentRow = {
  level: string;
  unit: string;
  parent: string;
  position: string;
  positionKey: string;
  reportsTo?: string;
  memberId?: string | null;
  profileId?: string | null;
  sourcePage?: number;
};
const MAX_PAGES = 80;
const MAX_LINES = 100;
const MAX_FILE = 15_000_000;
const MAX_EXCERPT = 1000;
const clip = (text: string) =>
  text
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, "")
    .replace(/^ +| +$/g, "")
    .slice(0, MAX_EXCERPT);
const nonempty = (lines: string[]) =>
  lines
    .map(clip)
    .filter((line) => line.trim())
    .slice(0, MAX_LINES);

export function extractSlides(
  bytes: Uint8Array,
  readXML: (xml: string) => Document,
) {
  const slide = /^ppt\/slides\/slide([1-9]\d*)\.xml$/;
  const slideNamespace =
    "http://schemas.openxmlformats.org/presentationml/2006/main";
  const drawingNamespace =
    "http://schemas.openxmlformats.org/drawingml/2006/main";
  const orderFiles = new Set([
    "ppt/presentation.xml",
    "ppt/_rels/presentation.xml.rels",
  ]);
  if (bytes.length > MAX_FILE)
    throw Error("Escolha uma apresentação de até 15 MB.");
  let total = 0,
    slides = 0;
  const entries = unzipSync(bytes, {
    filter(entry) {
      const isSlide = slide.test(entry.name);
      if (!isSlide && !orderFiles.has(entry.name)) return false;
      if (isSlide) slides++;
      total += entry.originalSize;
      if (
        slides > MAX_PAGES ||
        entry.originalSize > 750_000 ||
        total > 4_000_000
      )
        throw Error(
          "A apresentação excede o limite de extração. Divida o arquivo em partes.",
        );
      return true;
    },
  });
  function xmlDoc(data: Uint8Array) {
    const xml = strFromU8(data);
    if (/<!DOCTYPE|<!ENTITY/i.test(xml))
      throw Error("O XML da apresentação não é compatível.");
    return readXML(xml);
  }
  const order = new Map<string, number>();
  const deck = entries["ppt/presentation.xml"],
    relations = entries["ppt/_rels/presentation.xml.rels"];
  if (deck && relations) {
    const rels = new Map(
      Array.from(
        xmlDoc(relations).getElementsByTagNameNS("*", "Relationship"),
      ).map((node) => [node.getAttribute("Id"), node.getAttribute("Target")]),
    );
    const ns =
      "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
    for (const [index, node] of Array.from(
      xmlDoc(deck).getElementsByTagNameNS(slideNamespace, "sldId"),
    ).entries()) {
      const target = rels.get(node.getAttributeNS(ns, "id"));
      if (target && slide.test("ppt/" + target))
        order.set("ppt/" + target, index + 1);
    }
  }
  return Object.entries(entries)
    .flatMap(([name, data]) => {
      const match = slide.exec(name);
      if (!match) return [];
      const dom = xmlDoc(data);
      if (
        dom.documentElement.localName !== "sld" ||
        dom.documentElement.namespaceURI !== slideNamespace
      )
        throw Error("Uma página da apresentação não pôde ser lida.");
      const root = dom.documentElement;
      const text = (element: Element) =>
        Array.from(element.getElementsByTagNameNS(drawingNamespace, "t"))
          .map((node) => node.textContent ?? "")
          .join("");
      const rows = Array.from(
        root.getElementsByTagNameNS(drawingNamespace, "tr"),
      ).map((row) =>
        Array.from(row.getElementsByTagNameNS(drawingNamespace, "tc"))
          .map(text)
          .join("\t"),
      );
      const lines = Array.from(
        root.getElementsByTagNameNS(drawingNamespace, "p"),
      )
        .filter((paragraph) => {
          for (
            let parent = paragraph.parentElement;
            parent;
            parent = parent.parentElement
          )
            if (parent.localName === "tc") return false;
          return true;
        })
        .map(text);
      return [
        {
          number: order.get(name) ?? Number(match[1]),
          lines: nonempty([...lines, ...rows]),
        },
      ];
    })
    .sort((a, b) => a.number - b.number);
}

type PdfItem = {
  str: string;
  transform: number[];
  width: number;
  hasEOL: boolean;
};
export function pdfLines(items: PdfItem[]) {
  const lines: { y: number; pieces: PdfItem[] }[] = [];
  for (const item of items.slice(0, 8_000)) {
    if (!item.str.trim()) continue;
    const y = item.transform[5];
    const line = lines.find((row) => Math.abs(row.y - y) <= 2);
    if (line) line.pieces.push(item);
    else lines.push({ y, pieces: [item] });
  }
  return nonempty(
    lines
      .sort((a, b) => b.y - a.y)
      .map((line) => {
        const pieces = line.pieces.sort(
          (a, b) => a.transform[4] - b.transform[4],
        );
        return pieces
          .map((item, index) => {
            if (index === 0) return item.str;
            const previous = pieces[index - 1];
            const gap =
              item.transform[4] - (previous.transform[4] + previous.width);
            return (gap > 12 ? "\t" : " ") + item.str;
          })
          .join("");
      }),
  );
}

export async function extractPdf(
  bytes: Uint8Array,
  pdfjs: Pick<typeof import("pdfjs-dist"), "getDocument">,
): Promise<ExtractedPage[]> {
  const task = pdfjs.getDocument({
    data: bytes,
    useSystemFonts: false,
    disableFontFace: true,
  });
  const timeout = AbortSignal.timeout(20_000);
  const abort = () => {
    void task.destroy().catch(() => {});
  };
  timeout.addEventListener("abort", abort, { once: true });
  try {
    const pdf = await task.promise;
    if (pdf.numPages > MAX_PAGES)
      throw Error("Divida o PDF em arquivos de até " + MAX_PAGES + " páginas.");
    const pages: ExtractedPage[] = [];
    for (let number = 1; number <= pdf.numPages; number++) {
      const page = await pdf.getPage(number);
      const text = await page.getTextContent();
      pages.push({
        number,
        lines: pdfLines(text.items.filter((item) => "str" in item)),
      });
      page.cleanup();
    }
    return pages;
  } catch (error) {
    if (timeout.aborted)
      throw Error(
        "O tempo de leitura do PDF terminou. Tente um arquivo menor.",
      );
    throw error;
  } finally {
    timeout.removeEventListener("abort", abort);
    await task.destroy();
  }
}

export async function extractOrganogramDocument(
  file: File,
): Promise<OrganogramEvidence> {
  if (file.size > MAX_FILE) throw Error("Escolha um arquivo de até 15 MB.");
  const bytes = new Uint8Array(await file.arrayBuffer());
  const format = /\.pdf$/i.test(file.name) ? "PDF" : "PPTX";
  let pages;
  if (format === "PDF") {
    const { default: worker } =
      await import("pdfjs-dist/build/pdf.worker.min.mjs?url");
    const pdfjs = await import("pdfjs-dist");
    pdfjs.GlobalWorkerOptions.workerSrc = worker;
    pages = await extractPdf(bytes, pdfjs);
  } else
    pages = extractSlides(bytes, (xml) =>
      new DOMParser().parseFromString(xml, "application/xml"),
    );
  if (!pages.length) throw Error("Nenhuma página ou slide pôde ser lido.");
  return { name: file.name, format, pages };
}

const keys: Record<string, keyof DocumentRow> = {
  nivel: "level",
  unidade: "unit",
  unidade_pai: "parent",
  posicao: "position",
  chave: "positionKey",
  reporte: "reportsTo",
  membro_id: "memberId",
  cargo_id: "profileId",
};
const required = ["level", "unit", "position", "positionKey"] as const;
function normalized(value: string) {
  return value
    .trim()
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/\s+/g, "_");
}
function build(
  values: Partial<Record<keyof DocumentRow, string>>,
  number: number,
): DocumentRow | null {
  if (required.some((key) => !values[key]?.trim() || values[key]!.length > 180))
    return null;
  return {
    level: values.level!,
    unit: values.unit!,
    parent: values.parent ?? "",
    position: values.position!,
    positionKey: values.positionKey!,
    ...(values.reportsTo === undefined ? {} : { reportsTo: values.reportsTo }),
    ...(values.memberId === undefined
      ? {}
      : { memberId: values.memberId || null }),
    ...(values.profileId === undefined
      ? {}
      : { profileId: values.profileId || null }),
    sourcePage: number,
  };
}

export function suggestDocumentRows(pages: ExtractedPage[]) {
  const rows: DocumentRow[] = [];
  for (const page of pages) {
    let columns: (keyof DocumentRow | undefined)[] = [];
    let divider = /[;\t]/;
    let fields: Partial<Record<keyof DocumentRow, string>> = {};
    const flush = () => {
      const row = build(fields, page.number);
      if (row) rows.push(row);
      fields = {};
    };
    for (const line of page.lines) {
      const parts = line
        .split(line.includes("\t") ? /\t/ : /;/)
        .map((cell) => cell.trim());
      const header = parts.map((token) => keys[normalized(token)]);
      if (required.every((key) => header.includes(key))) {
        flush();
        columns = header;
        divider = line.includes("\t") ? /\t/ : /;/;
        continue;
      }
      const label = /^([^:]+):\s*(.*)$/.exec(line);
      const key = label && keys[normalized(label[1])];
      if (key && label) {
        if (Object.hasOwn(fields, key)) flush();
        fields[key] = label[2].trim();
        continue;
      }
      const cells = line.split(divider).map((cell) => cell.trim());
      if (!columns.length || cells.length !== columns.length) continue;
      const row = build(
        Object.fromEntries(
          columns.flatMap((key, index) => (key ? [[key, cells[index]]] : [])),
        ),
        page.number,
      );
      if (row) rows.push(row);
    }
    flush();
  }
  return rows;
}
