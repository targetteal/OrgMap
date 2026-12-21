import test from "node:test";
import assert from "node:assert/strict";
import PDFDocument from "pdfkit";
import * as pdfjs from "pdfjs-dist/legacy/build/pdf.mjs";
import { JSDOM } from "jsdom";
import { strToU8, zipSync } from "fflate";
import {
  extractPdf,
  extractSlides,
  suggestDocumentRows,
} from "./document-extraction";

test("PDF extraction preserves page provenance and proposes labeled fields", async () => {
  const document = new PDFDocument({ size: "A4", margin: 42 });
  const buffers: Buffer[] = [];
  const stream = new Promise<Buffer>((resolve, reject) => {
    document.on("data", (chunk) => buffers.push(chunk));
    document.on("end", () => resolve(Buffer.concat(buffers)));
    document.on("error", reject);
  });
  document.text("Notas de implantacao");
  document.addPage();
  document
    .text("Nivel: Gerencia")
    .text("Unidade: Suporte")
    .text("Posicao: Coordenacao")
    .text("Chave: S1")
    .text("Reporte: D1");
  document.end();
  const pdf = await stream;
  const pages = await extractPdf(new Uint8Array(pdf), {
    getDocument: (data) =>
      pdfjs.getDocument({
        ...(data as object),
        standardFontDataUrl: new URL(
          "../../../../node_modules/pdfjs-dist/standard_fonts/",
          import.meta.url,
        ).pathname,
      }),
  });
  assert.equal(pages.length, 2);
  assert.deepEqual(suggestDocumentRows(pages), [
    {
      level: "Gerencia",
      unit: "Suporte",
      parent: "",
      position: "Coordenacao",
      positionKey: "S1",
      reportsTo: "D1",
      sourcePage: 2,
    },
  ]);
});

test("PowerPoint extraction reads native table cells in presentation order", () => {
  const ns = "http://schemas.openxmlformats.org/presentationml/2006/main";
  const drawing = "http://schemas.openxmlformats.org/drawingml/2006/main";
  const ids =
    "http://schemas.openxmlformats.org/officeDocument/2006/relationships";
  const rels = "http://schemas.openxmlformats.org/package/2006/relationships";
  const cells = (row: string[]) =>
    "<a:tr>" +
    row
      .map(
        (value) =>
          "<a:tc><a:p><a:r><a:t>" + value + "</a:t></a:r></a:p></a:tc>",
      )
      .join("") +
    "</a:tr>";
  const pack = zipSync({
    "ppt/presentation.xml": strToU8(
      '<p:presentation xmlns:p="' +
        ns +
        '" xmlns:r="' +
        ids +
        '"><p:sldIdLst><p:sldId r:id="r2"/><p:sldId r:id="r1"/></p:sldIdLst></p:presentation>',
    ),
    "ppt/_rels/presentation.xml.rels": strToU8(
      '<Relationships xmlns="' +
        rels +
        '"><Relationship Id="r1" Target="slides/slide1.xml"/><Relationship Id="r2" Target="slides/slide2.xml"/></Relationships>',
    ),
    "ppt/slides/slide1.xml": strToU8(
      '<p:sld xmlns:p="' +
        ns +
        '" xmlns:a="' +
        drawing +
        '"><a:tbl>' +
        cells(["Nível", "Unidade", "Posição", "Chave"]) +
        cells(["Diretoria", "Operações", "Diretora", "D1"]) +
        "</a:tbl></p:sld>",
    ),
    "ppt/slides/slide2.xml": strToU8(
      '<p:sld xmlns:p="' +
        ns +
        '" xmlns:a="' +
        drawing +
        '"><a:p><a:r><a:t>Introdução</a:t></a:r></a:p></p:sld>',
    ),
  });
  const dom = new JSDOM("");
  try {
    const articles = extractSlides(pack, (content) =>
      new dom.window.DOMParser().parseFromString(content, "application/xml"),
    );
    assert.equal(articles[0].lines[0], "Introdução");
    assert.deepEqual(suggestDocumentRows(articles), [
      {
        level: "Diretoria",
        unit: "Operações",
        parent: "",
        position: "Diretora",
        positionKey: "D1",
        sourcePage: 2,
      },
    ]);
  } finally {
    dom.window.close();
  }
});
