import { NextResponse } from "next/server";
import { listarRecetas } from "@/lib/data/recetas";
import { listarFamiliasConSubfamilias } from "@/lib/data/familias";
import { obtenerConfiguracionCosteo } from "@/lib/data/configuracion";
import { getSedesVisibles } from "@/lib/data/sedes";
import { calcularResumenCosteo, precioSugeridoPanel } from "@/lib/costeo";
import { generarExcelPanelDetalle, type FilaDetallePanelExcel } from "@/lib/excel/panelDetalle";

/**
 * Descarga en Excel la tabla "Detalle por receta" del Panel Ejecutivo
 * (30/11, a pedido de Mariluz), respetando el filtro de Familia y de
 * Estado que estén activos en pantalla — mismos datos, mismo orden y
 * mismas fórmulas que ya usa `/panel` (lib/costeo.ts), solo que acá
 * "Food Cost resultante" y "Utilidad" quedan como fórmulas de Excel sobre
 * la columna "Precio sugerido" en vez de valores fijos.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const sedeId = url.searchParams.get("sede") ?? "";
  const familiaFiltro = url.searchParams.get("familia") ?? "";
  const estadoFiltro = url.searchParams.get("estado") ?? "activos";

  if (!sedeId) {
    return NextResponse.json({ error: "Falta la sede." }, { status: 400 });
  }

  const sedesVisibles = await getSedesVisibles();
  const sede = sedesVisibles.find((s) => s.id === sedeId);
  if (!sede) {
    return NextResponse.json({ error: "Sede no encontrada." }, { status: 404 });
  }

  const [todas, familias, config] = await Promise.all([
    listarRecetas(sedeId),
    familiaFiltro ? listarFamiliasConSubfamilias(sedeId) : Promise.resolve([]),
    obtenerConfiguracionCosteo(sedeId),
  ]);

  const enFamilia = todas.filter((r) => (familiaFiltro ? r.familia_id === familiaFiltro : true));

  // Mismo filtro de Estado y mismo orden (Food Cost actual descendente)
  // que la tabla "Detalle por receta" de /panel — no se inventa nada.
  const detalleBase = enFamilia.filter((r) => {
    if (estadoFiltro === "todos") return true;
    if (estadoFiltro === "inactivos") return !r.activo;
    return r.activo;
  });
  const detalleOrdenado = [...detalleBase].sort((a, b) => {
    const fcA = a.precio_real
      ? calcularResumenCosteo(a.costo_porcion, a.precio_real, { fcObjetivo: config.fcObjetivo, iva: a.iva }).foodCost
      : -1;
    const fcB = b.precio_real
      ? calcularResumenCosteo(b.costo_porcion, b.precio_real, { fcObjetivo: config.fcObjetivo, iva: b.iva }).foodCost
      : -1;
    return fcB - fcA;
  });

  const filas: FilaDetallePanelExcel[] = detalleOrdenado.map((r) => ({
    nombre: r.nombre,
    familiaNombre: r.familia_nombre ?? "Sin familia",
    costoPorcion: r.costo_porcion,
    precioReal: r.precio_real,
    iva: r.iva,
    precioSugeridoPanel: precioSugeridoPanel(r.costo_porcion, config.fcObjetivoPanel, r.iva),
    activo: r.activo,
  }));

  const detalleFiltros = [
    familiaFiltro ? `familia "${familias.find((f) => f.id === familiaFiltro)?.nombre ?? familiaFiltro}"` : null,
    `estado "${estadoFiltro}"`,
  ].filter((p): p is string => p !== null);

  const buffer = await generarExcelPanelDetalle({ sedeNombre: sede.nombre, filas, detalleFiltros });

  const fecha = new Date().toISOString().slice(0, 10);
  const nombreArchivo = `Gastro Central - Panel Ejecutivo - Detalle por receta - ${sede.nombre} - ${fecha}.xlsx`.replace(
    /[\\/:*?"<>|]/g,
    "-"
  );
  // El nombre de la sede puede traer tildes/ñ: se manda un nombre ASCII de
  // respaldo (`filename`) y el real codificado (`filename*`, RFC 5987) para
  // que los navegadores que sí lo soportan muestren el nombre completo.
  const nombreAscii = nombreArchivo.normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/[^\x20-\x7E]/g, "_");

  return new NextResponse(Buffer.from(buffer), {
    headers: {
      "Content-Type": "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet",
      "Content-Disposition": `attachment; filename="${nombreAscii}"; filename*=UTF-8''${encodeURIComponent(nombreArchivo)}`,
    },
  });
}
