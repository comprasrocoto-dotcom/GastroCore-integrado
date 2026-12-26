import { NextResponse } from "next/server";
import { getUsuarioActual, tieneModulo } from "@/lib/auth/usuario-actual";
import {
  getSedesVisibles,
  getSedeIdsParaConsultar,
  getSedeIdsParaConsultarTodasLasMarcas,
  resolverSedeActiva,
} from "@/lib/data/sedes";
import { listarFabricaciones } from "@/lib/data/fabricaciones";
import { generarExcelFabricaciones } from "@/lib/excel/fabricaciones";

/**
 * Descarga en Excel el Historial de Fabricaciones (26/12, botón "Descargar
 * Excel" a pedido de Mariluz), respetando los mismos filtros (Desde, Hasta,
 * Subreceta, Responsable, Documento Hiopos) y el interruptor "Ver todas las
 * marcas juntas" que estén activos en `/fabricaciones` — mismos datos que
 * ya se ven en pantalla, en un solo Excel con todas las filas en vez de
 * tener que copiarlas a mano.
 */
export async function GET(req: Request) {
  const usuario = await getUsuarioActual();
  if (!usuario) {
    return NextResponse.json({ error: "No autenticado." }, { status: 401 });
  }
  if (!tieneModulo(usuario, "fabricaciones")) {
    return NextResponse.json({ error: "No tenés permiso para ver esta pantalla." }, { status: 403 });
  }

  const url = new URL(req.url);
  const sedeId = url.searchParams.get("sede") ?? "";
  const desde = url.searchParams.get("desde") ?? undefined;
  const hasta = url.searchParams.get("hasta") ?? undefined;
  const subreceta = url.searchParams.get("subreceta") ?? undefined;
  const responsable = url.searchParams.get("responsable") ?? undefined;
  const documento = url.searchParams.get("documento") ?? undefined;
  const todasParam = url.searchParams.get("todas") === "1";

  const sedesVisibles = await getSedesVisibles();
  const sedeActiva = resolverSedeActiva(usuario, sedesVisibles, sedeId);
  if (!sedeActiva) {
    return NextResponse.json({ error: "Sede no encontrada." }, { status: 404 });
  }

  const puedeVerTodas = sedesVisibles.length > 1;
  const verTodas = puedeVerTodas && todasParam;

  const sedeIds = verTodas
    ? await getSedeIdsParaConsultarTodasLasMarcas(sedesVisibles)
    : await getSedeIdsParaConsultar(sedeActiva);
  const mostrarColumnaSede = sedeIds.length > 1;

  const fabricaciones = await listarFabricaciones(sedeIds, {
    fechaDesde: desde,
    fechaHasta: hasta,
    subreceta,
    responsable,
    documentoHiopos: documento,
  });

  const detalleFiltros = [
    desde ? `desde "${desde}"` : null,
    hasta ? `hasta "${hasta}"` : null,
    subreceta ? `subreceta "${subreceta}"` : null,
    responsable ? `responsable "${responsable}"` : null,
    documento ? `documento "${documento}"` : null,
  ].filter((p): p is string => p !== null);

  const tituloEncabezado = verTodas ? "Todas las marcas" : `${sedeActiva.marca_nombre} / ${sedeActiva.nombre}`;

  const buffer = await generarExcelFabricaciones({
    tituloEncabezado,
    fabricaciones,
    mostrarColumnaSede,
    verTodas,
    detalleFiltros,
  });

  const fecha = new Date().toISOString().slice(0, 10);
  const nombreArchivo = `Gastro Central - Fabricaciones - ${verTodas ? "Todas las marcas" : sedeActiva.nombre} - ${fecha}.xlsx`.replace(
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
