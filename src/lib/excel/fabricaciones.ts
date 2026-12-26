import ExcelJS from "exceljs";
import type { FilaFabricacion } from "@/lib/data/fabricaciones";
import { ZONA_HORARIA_COLOMBIA } from "@/lib/fecha";

const AZUL = "FF1E3A5F"; // mismo azul de marca (#1E3A5F) que el resto de la app, en ARGB para exceljs
const BLANCO = "FFFFFFFF";
const GRIS_SUBTITULO = "FF64748B";
const GRIS_GENERADO = "FF94A3B8";
const GRIS_ENCABEZADO = "FF334155";
const CEBRA = "FFF8FAFC";

/** Mismo texto que se ve en la columna "Documento Hiopos" de la tabla en
 * pantalla (`/fabricaciones`): el documento del robot si ya se subió, el
 * número ERP escrito a mano si todavía no, o el estado del envío si
 * ninguno de los dos existe todavía. */
function textoDocumentoHiopos(f: FilaFabricacion): string {
  if (f.hiopos_documento) return f.hiopos_documento;
  if (f.numero_erp) return f.numero_erp;
  if (f.estado_hiopos === "enviando") return "enviando…";
  if (f.estado_hiopos === "pendiente") return "pendiente";
  return "—";
}

/** Mismo texto que se ve en la columna "Cantidad preparada" de la tabla. */
function textoCantidad(f: FilaFabricacion): string {
  return f.unidad_codigo ? `${f.cantidad_preparada} ${f.unidad_codigo}` : `${f.cantidad_preparada}`;
}

/**
 * Arma el Excel del Historial de Fabricaciones (26/12, botón "Descargar
 * Excel" a pedido de Mariluz): una sola hoja con una fila por fabricación,
 * respetando los filtros (fecha, subreceta, responsable, Documento Hiopos)
 * y el interruptor "Ver todas las marcas juntas" que estén activos en
 * pantalla — las mismas columnas y los mismos datos que ya se ven en
 * `/fabricaciones`, no se calcula nada nuevo acá.
 */
export async function generarExcelFabricaciones(datos: {
  tituloEncabezado: string;
  fabricaciones: FilaFabricacion[];
  mostrarColumnaSede: boolean;
  verTodas: boolean;
  detalleFiltros: string[];
}): Promise<Buffer> {
  const { tituloEncabezado, fabricaciones, mostrarColumnaSede, verTodas, detalleFiltros } = datos;

  const wb = new ExcelJS.Workbook();
  wb.creator = "Gastro Central";
  wb.created = new Date();
  wb.properties.date1904 = false;

  const sh = wb.addWorksheet("Fabricaciones", { views: [{ showGridLines: false }] });
  const columnas = [
    { key: "fecha", width: 16 },
    ...(mostrarColumnaSede ? [{ key: "sede", width: 26 }] : []),
    { key: "subreceta", width: 40 },
    { key: "cantidad", width: 18 },
    { key: "responsable", width: 22 },
    { key: "documento", width: 16 },
  ];
  sh.columns = columnas;
  const totalColumnas = columnas.length;

  const filaTitulo = sh.addRow([tituloEncabezado]);
  sh.mergeCells(filaTitulo.number, 1, filaTitulo.number, totalColumnas);
  filaTitulo.getCell(1).font = { bold: true, size: 18, color: { argb: AZUL } };
  filaTitulo.height = 26;

  const filaSubtitulo = sh.addRow(["Historial de Fabricaciones"]);
  sh.mergeCells(filaSubtitulo.number, 1, filaSubtitulo.number, totalColumnas);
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
  const partesGenerado = [`Generado: ${generado}`, `${fabricaciones.length} fabricación(es)`, ...detalleFiltros];
  const filaGenerado = sh.addRow([partesGenerado.join("   ·   ")]);
  sh.mergeCells(filaGenerado.number, 1, filaGenerado.number, totalColumnas);
  filaGenerado.getCell(1).font = { size: 9, color: { argb: GRIS_GENERADO } };

  sh.addRow([]);

  const encabezados = [
    "Fecha",
    ...(mostrarColumnaSede ? ["Sede"] : []),
    "Subreceta",
    "Cantidad preparada",
    "Responsable",
    "Documento Hiopos",
  ];
  const filaEncabezado = sh.addRow(encabezados);
  filaEncabezado.eachCell({ includeEmpty: true }, (celda) => {
    celda.font = { bold: true, size: 10, color: { argb: BLANCO } };
    celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: GRIS_ENCABEZADO } };
  });
  filaEncabezado.height = 20;

  fabricaciones.forEach((f, idx) => {
    const valores = [
      new Date(f.fecha).toLocaleString("es-CO", {
        dateStyle: "short",
        timeStyle: "short",
        timeZone: ZONA_HORARIA_COLOMBIA,
      }),
      ...(mostrarColumnaSede ? [verTodas ? `${f.marca_nombre} · ${f.sede_nombre}` : f.sede_nombre] : []),
      f.subreceta_nombre,
      textoCantidad(f),
      f.responsable_nombre,
      textoDocumentoHiopos(f),
    ];
    const fila = sh.addRow(valores);
    fila.font = { size: 10 };
    if (idx % 2 === 1) {
      fila.eachCell({ includeEmpty: true }, (celda) => {
        celda.fill = { type: "pattern", pattern: "solid", fgColor: { argb: CEBRA } };
      });
    }
  });

  const buffer = await wb.xlsx.writeBuffer();
  return Buffer.from(buffer);
}
