import { PDFDocument, StandardFonts, rgb, type RGB, type PDFFont, type PDFPage } from "pdf-lib";
import { ZONA_HORARIA_COLOMBIA } from "@/lib/fecha";

type IngredienteLinea = {
  tipo_item: "insumo" | "subreceta";
  nombre_item: string;
  unidad_codigo: string | null;
  cantidad_teorica: number;
  cantidad_real: number;
};

type FabricacionDatos = {
  fecha: string;
  sede_nombre: string | null;
  subreceta_nombre: string;
  cantidad_preparada: number;
  unidad_codigo: string | null;
  rendimiento_teorico: number | null;
  responsable_nombre: string;
  observacion: string | null;
};

const ANCHO = 595.28; // A4
const ALTO = 841.89;
const MARGEN = 40;
const ANCHO_UTIL = ANCHO - MARGEN * 2;

const AZUL: RGB = rgb(0.118, 0.227, 0.373); // #1E3A5F — mismo azul de marca que el resto de los PDF
const AZUL_CLARO: RGB = rgb(0.29, 0.56, 0.89);
const GRIS: RGB = rgb(0.42, 0.46, 0.52);
const GRIS_CLARO: RGB = rgb(0.85, 0.86, 0.88);
const NEGRO: RGB = rgb(0.12, 0.13, 0.15);
const FILA_PAR: RGB = rgb(0.96, 0.97, 0.98);
const BLANCO: RGB = rgb(1, 1, 1);

/** "50,6" si tiene fracción, "50" si es entero. */
function formatCantidad(n: number): string {
  const redondeado = Math.round(n * 10) / 10;
  return Number.isInteger(redondeado) ? String(redondeado) : redondeado.toFixed(1).replace(".", ",");
}

const COLUMNAS = [
  { titulo: "Ingrediente", ancho: 230, alinear: "izq" as const },
  { titulo: "Tipo", ancho: 80, alinear: "izq" as const },
  { titulo: "Unidad", ancho: 60, alinear: "izq" as const },
  { titulo: "Cant. teórica", ancho: 70, alinear: "der" as const },
  { titulo: "Cant. real", ancho: 70, alinear: "der" as const },
];
const ALTO_FILA_TABLA = 18;
const ALTO_HEADER_TABLA = 22;

/**
 * Genera el PDF de una fabricación con el mismo diseño que ya usan los PDF
 * de Recetas/Subrecetas — encabezado con nombre/sede/fecha, tarjetas de
 * indicadores arriba, tabla ingrediente por ingrediente comparando lo
 * teórico contra lo realmente usado, con soporte multi-página. No muestra
 * costos: Fabricaciones es un registro de producción, no de costeo.
 */
export async function generarPdfFabricacion(datos: {
  fabricacion: FabricacionDatos;
  ingredientes: IngredienteLinea[];
}): Promise<Uint8Array> {
  const { fabricacion, ingredientes } = datos;

  const pdf = await PDFDocument.create();
  const font = await pdf.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdf.embedFont(StandardFonts.HelveticaBold);

  const fechaGeneracion = new Date().toLocaleDateString("es-CO", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: ZONA_HORARIA_COLOMBIA,
  });
  const fechaFabricacion = new Date(fabricacion.fecha).toLocaleString("es-CO", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: ZONA_HORARIA_COLOMBIA,
  });
  const paginas: PDFPage[] = [];

  let page = pdf.addPage([ANCHO, ALTO]);
  paginas.push(page);
  let y = 0;

  function texto(
    t: string,
    x: number,
    yy: number,
    opts?: { size?: number; bold?: boolean; color?: RGB; derecha?: boolean; centro?: boolean; ancho?: number }
  ) {
    const size = opts?.size ?? 9;
    const f: PDFFont = opts?.bold ? fontBold : font;
    let xx = x;
    if (opts?.derecha && opts.ancho !== undefined) {
      xx = x + opts.ancho - f.widthOfTextAtSize(t, size);
    } else if (opts?.centro && opts.ancho !== undefined) {
      xx = x + (opts.ancho - f.widthOfTextAtSize(t, size)) / 2;
    }
    page.drawText(t, { x: xx, y: yy, size, font: f, color: opts?.color ?? NEGRO });
  }

  function rect(x: number, yy: number, w: number, h: number, opts: { fill?: RGB; stroke?: RGB; strokeW?: number }) {
    page.drawRectangle({
      x,
      y: yy,
      width: w,
      height: h,
      color: opts.fill,
      borderColor: opts.stroke,
      borderWidth: opts.stroke ? opts.strokeW ?? 0.6 : undefined,
    });
  }

  function dibujarEncabezado(completo: boolean) {
    const alturaBanda = completo ? 86 : 50;
    rect(0, ALTO - alturaBanda, ANCHO, alturaBanda, { fill: AZUL });
    rect(0, ALTO - alturaBanda - 3, ANCHO, 3, { fill: AZUL_CLARO });

    texto(fabricacion.subreceta_nombre.toUpperCase(), MARGEN, ALTO - 34, { size: 17, bold: true, color: BLANCO });
    if (completo) {
      texto("FABRICACIÓN · REGISTRO DE PRODUCCIÓN", MARGEN, ALTO - 52, { size: 9, color: rgb(0.82, 0.87, 0.93) });
    }

    const sede = fabricacion.sede_nombre ?? "";
    const wSede = fontBold.widthOfTextAtSize(sede, 10);
    page.drawText(sede, { x: ANCHO - MARGEN - wSede, y: ALTO - 24, size: 10, font: fontBold, color: BLANCO });
    const wFecha = font.widthOfTextAtSize(fechaGeneracion, 8);
    page.drawText(fechaGeneracion, {
      x: ANCHO - MARGEN - wFecha,
      y: ALTO - 37,
      size: 8,
      color: rgb(0.82, 0.87, 0.93),
      font,
    });

    y = ALTO - alturaBanda - 3 - (completo ? 30 : 20);
  }

  function dibujarTarjetas() {
    const gap = 10;
    const anchoTarjeta = (ANCHO_UTIL - gap * 2) / 3;
    const alturaTarjeta = 42;
    const tarjetas: [string, string][] = [
      [
        "Cantidad preparada",
        `${fabricacion.cantidad_preparada} ${fabricacion.unidad_codigo ?? ""}`.trim(),
      ],
      [
        "Rendimiento teórico",
        `${fabricacion.rendimiento_teorico ?? "—"} ${fabricacion.unidad_codigo ?? ""}`.trim(),
      ],
      ["Responsable / Fecha", `${fabricacion.responsable_nombre}`],
    ];
    tarjetas.forEach(([label, valor], idx) => {
      const x = MARGEN + idx * (anchoTarjeta + gap);
      rect(x, y - alturaTarjeta, anchoTarjeta, alturaTarjeta, {
        fill: rgb(0.975, 0.98, 0.985),
        stroke: GRIS_CLARO,
        strokeW: 0.6,
      });
      texto(label.toUpperCase(), x + 10, y - 16, { size: 7, color: GRIS });
      texto(valor, x + 10, y - 32, { size: 12.5, bold: true, color: AZUL });
    });
    y -= alturaTarjeta + 10;
    texto(fechaFabricacion, MARGEN, y, { size: 8, color: GRIS });
    y -= 20;
  }

  function dibujarEncabezadoTabla() {
    rect(MARGEN, y - ALTO_HEADER_TABLA, ANCHO_UTIL, ALTO_HEADER_TABLA, { fill: AZUL });
    let x = MARGEN;
    for (const col of COLUMNAS) {
      texto(col.titulo, x + (col.alinear === "der" ? -6 : 8), y - 15, {
        size: 8,
        bold: true,
        color: BLANCO,
        derecha: col.alinear === "der",
        ancho: col.alinear === "der" ? col.ancho : undefined,
      });
      x += col.ancho;
    }
    y -= ALTO_HEADER_TABLA;
  }

  function nuevaPagina(conEncabezadoCompleto: boolean) {
    page = pdf.addPage([ANCHO, ALTO]);
    paginas.push(page);
    dibujarEncabezado(conEncabezadoCompleto);
    if (!conEncabezadoCompleto) y -= 4;
    dibujarEncabezadoTabla();
  }

  // --- Contenido ---
  dibujarEncabezado(true);
  dibujarTarjetas();
  dibujarEncabezadoTabla();

  if (ingredientes.length === 0) {
    texto("Esta fabricación no tiene ingredientes registrados.", MARGEN + 8, y - 14, { size: 9, color: GRIS });
    y -= ALTO_FILA_TABLA;
  }

  ingredientes.forEach((ing, idx) => {
    if (y - ALTO_FILA_TABLA < 90) {
      nuevaPagina(false);
    }
    if (idx % 2 === 0) {
      rect(MARGEN, y - ALTO_FILA_TABLA, ANCHO_UTIL, ALTO_FILA_TABLA, { fill: FILA_PAR });
    }

    const filaValores = [
      ing.nombre_item.length > 38 ? ing.nombre_item.slice(0, 37) + "…" : ing.nombre_item,
      ing.tipo_item === "subreceta" ? "Subreceta" : "Insumo",
      ing.unidad_codigo ?? "—",
      formatCantidad(ing.cantidad_teorica),
      formatCantidad(ing.cantidad_real),
    ];

    let x = MARGEN;
    filaValores.forEach((valor, i) => {
      const col = COLUMNAS[i];
      texto(valor, x + (col.alinear === "der" ? -6 : 8), y - 13, {
        size: 8.5,
        derecha: col.alinear === "der",
        ancho: col.alinear === "der" ? col.ancho : undefined,
      });
      x += col.ancho;
    });
    y -= ALTO_FILA_TABLA;
  });

  if (fabricacion.observacion) {
    if (y - 40 < 90) {
      nuevaPagina(false);
    }
    y -= 14;
    texto("OBSERVACIÓN", MARGEN, y, { size: 7.5, bold: true, color: GRIS });
    y -= 13;
    texto(fabricacion.observacion, MARGEN, y, { size: 8.5, color: NEGRO });
    y -= 10;
  }

  // Pie de página (se agrega al final, ya con el total de páginas conocido)
  const totalPaginas = paginas.length;
  const sedeTexto = `${fabricacion.sede_nombre ?? "Gastro Central"} · Fabricaciones — GastroCore`;
  paginas.forEach((p, idx) => {
    p.drawLine({ start: { x: MARGEN, y: 44 }, end: { x: ANCHO - MARGEN, y: 44 }, thickness: 0.5, color: GRIS_CLARO });
    p.drawText(sedeTexto, { x: MARGEN, y: 32, size: 7.5, font, color: GRIS });
    const txtPagina = `Página ${idx + 1} de ${totalPaginas}`;
    const wPagina = font.widthOfTextAtSize(txtPagina, 7.5);
    p.drawText(txtPagina, { x: ANCHO - MARGEN - wPagina, y: 32, size: 7.5, font, color: GRIS });
  });

  return pdf.save();
}
