import ExcelJS from "exceljs";
import { foodCost, utilidad } from "@/lib/costeo";
import { ZONA_HORARIA_COLOMBIA } from "@/lib/fecha";

const AZUL = "FF1E3A5F"; // mismo azul de marca (#1E3A5F) que el resto de la app, en ARGB para exceljs
const BLANCO = "FFFFFFFF";
const GRIS_SUBTITULO = "FF64748B";
const GRIS_GENERADO = "FF94A3B8";
const GRIS_ENCABEZADO = "FF334155";
const CEBRA = "FFF8FAFC";
const AMBAR_CLARO = "FFFEF3C7"; // mismo tono del campo editable "Precio sugerido" en pantalla

const FORMATO_MONEDA_ENTERA = '"$"#,##0';
const FORMATO_PORCENTAJE = "0.0%";

export type FilaDetallePanelExcel = {
  nombre: string;
  familiaNombre: string;
  costoPorcion: number;
  precioReal: number | null;
  iva: number;
  precioSugeridoPanel: number;
  activo: boolean;
};

/**
 * Arma el Excel de "Detalle por receta" del Panel Ejecutivo (30/11, a
 * pedido de Mariluz: "que me descargue con las formulas para poder
 * ajustar... y me muestre el costo y la utilidad"). Mismos datos que ya
 * se ven en esa tabla, con las mismas fórmulas de `lib/costeo.ts`
 * (foodCost, utilidad) — pero acá "Food Cost resultante" y "Utilidad"
 * quedan como fórmulas de Excel sobre la columna "Precio sugerido", para
 * que al cambiar ese precio en la planilla se recalculen solas, igual que
 * en pantalla. La columna "IVA" queda al final solo para que la fórmula
 * tenga de dónde leer el IVA de cada receta — no es una columna nueva de
 * la tabla, es el mismo IVA que ya usa el cálculo en pantalla.
 */
export async function generarExcelPanelDetalle(datos: {
  sedeNombre: string;
  filas: FilaDetallePanelExcel[];
  detalleFiltros: string[];
}): Promise<Buffer> {
  const { sedeNombre, filas, detalleFiltros } = datos;

  const wb = new ExcelJS.Workbook();
  wb.creator = "Gastro Central";
  wb.created = new Date();
  wb.properties.date1904 = false;
  // Fuerza a Excel a recalcular todas las fórmulas al abrir el archivo,
  // así "Food Cost resultante" y "Utilidad" siempre arrancan al día.
  wb.calcProperties.fullCalcOnLoad = true;

  const sh = wb.addWorksheet("Detalle por receta", { views: [{ showGridLines: false }] });
  sh.columns = [
    { key: "receta", width: 32 },
    { key: "familia", width: 18 },
    { key: "costoPlato", width: 14 },
    { key: "precioActual", width: 14 },
    { key: "foodCostActual", width: 16 },
    { key: "precioSugerido", width: 18 },
    { key: "foodCostResultante", width: 18 },
    { key: "utilidad", width: 14 },
    { key: "estado", width: 10 },
    { key: "iva", width: 10 },
  ];

  const filaTitulo = sh.addRow([sedeNombre]);
  sh.mergeCells(filaTitulo.number, 1, filaTitulo.number, 10);
  filaTitulo.getCell(1).font = { bold: true, size: 18, color: { argb: AZUL } };
  filaTitulo.height = 26;

  const filaSubtitulo = sh.addRow(["Panel Ejecutivo — Detalle por receta"]);
  sh.mergeCells(filaSubtitulo.number, 1, filaSubtitulo.number, 10);
  filaSubtitulo.getCell(1).font = { size: 12, color: { argb: GRIS_SUBTITULO } };

  const generado = new Date().toLocaleString("es-CO", {
    day: "2-digit",
    month: "2-digit",
    year: "numeric",
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: ZONA_HORARIA_COLOMBIA,
  });
  const partesGenerado = [`Generado: ${generado}`, `${filas.length} receta(s)`, ...detalleFiltros];
  const filaGenerado = sh.addRow([partesGenerado.join("   ·   ")]);
  sh.mergeCells(filaGenerado.number, 1, filaGenerado.number, 10);
  filaGenerado.getCell(1).font = { size: 9, color: { argb: GRIS_GENERADO } };

  const filaNota = sh.addRow([
    'Editá la columna amarilla "Precio sugerido" — "Food Cost resultante" y "Utilidad" se recalculan solas.',
  ]);
  sh.mergeCells(filaNota.number, 1, filaNota.number, 10);
  filaNota.getCell(1).font = { size: 9, italic: true, color: { argb: GRIS_GENERADO } };

  sh.addRow([]);

  const filaEncabezado = sh.addRow([
    "Receta",
    "Familia",
    "Costo plato",
    "Precio actual",
    "Food Cost actual",
    "Precio sugerido (editable)",
    "Food Cost resultante",
    "Utilidad",
    "Estado",
    "IVA",
  ]);
  filaEncabezado.eachCell({ includeEmpty: true }, (celda) => {
    celda.font = { bold: true, size: 10, color: { argb: BLANCO } };
    celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GRIS_ENCABEZADO } };
  });
  filaEncabezado.height = 20;

  filas.forEach((f, idx) => {
    const precioSugerido = Math.round(f.precioSugeridoPanel);
    const foodCostActualResult = f.precioReal ? foodCost(f.costoPorcion, f.precioReal, f.iva) : "";
    const foodCostResultanteResult = foodCost(f.costoPorcion, precioSugerido, f.iva);
    const utilidadResult = utilidad(precioSugerido, f.costoPorcion);

    const fila = sh.addRow([
      f.nombre,
      f.familiaNombre,
      f.costoPorcion,
      f.precioReal ?? "",
      null,
      precioSugerido,
      null,
      null,
      f.activo ? "Activo" : "Inactivo",
      f.iva,
    ]);
    const n = fila.number;

    fila.getCell(3).numFmt = FORMATO_MONEDA_ENTERA;
    fila.getCell(4).numFmt = FORMATO_MONEDA_ENTERA;

    fila.getCell(5).value = {
      formula: `IF(D${n}="","",C${n}/(D${n}/(1+J${n})))`,
      result: foodCostActualResult,
    };
    fila.getCell(5).numFmt = FORMATO_PORCENTAJE;

    fila.getCell(6).numFmt = FORMATO_MONEDA_ENTERA;

    fila.getCell(7).value = {
      formula: `C${n}/(F${n}/(1+J${n}))`,
      result: foodCostResultanteResult,
    };
    fila.getCell(7).numFmt = FORMATO_PORCENTAJE;

    fila.getCell(8).value = { formula: `F${n}-C${n}`, result: utilidadResult };
    fila.getCell(8).numFmt = FORMATO_MONEDA_ENTERA;

    fila.getCell(10).numFmt = FORMATO_PORCENTAJE;

    fila.font = { size: 10 };
    if (idx % 2 === 1) {
      fila.eachCell({ includeEmpty: true }, (celda) => {
        if (celda.col !== "F") {
          celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: CEBRA } };
        }
      });
    }
    // La columna "Precio sugerido" siempre queda resaltada en amarillo
    // (es la editable), incluso en filas cebra.
    fila.getCell(6).fill = { type: "pattern", pattern: "solid", fgColor: { argb: AMBAR_CLARO } };
    fila.getCell(6).font = { size: 10, bold: true };
  });

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
