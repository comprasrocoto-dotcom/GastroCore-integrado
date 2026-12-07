import "server-only";
import { createClient } from "@/lib/supabase/server";

/**
 * Datos del módulo "Fabricaciones" (07/12) — reemplaza al "Registro de
 * Recetas" que corría aparte en Apps Script/Google Sheets. Es un registro
 * histórico de cada vez que se preparó (fabricó) una subreceta: quién,
 * cuándo, cuánto se preparó en total, y cuánto se usó realmente de cada
 * insumo de la receta (comparado contra lo que la receta dice en teoría).
 * NO descuenta ni afecta ningún inventario/stock — Gastro Central no tiene
 * ese módulo todavía (confirmado con Mariluz el 07/12).
 */

export type OpcionSubrecetaFabricar = {
  id: string;
  etiqueta: string;
  unidad_codigo: string | null;
  rendimiento: number | null;
};

/**
 * Lista de subrecetas para elegir en "Nueva fabricación" — a diferencia de
 * `listarSubrecetasParaPicker` (lib/data/ingredientes.ts, usada para elegir
 * una subreceta como INGREDIENTE de otra receta), acá además hace falta el
 * `rendimiento` teórico para mostrarlo y guardarlo como referencia.
 */
export async function listarSubrecetasParaFabricar(sedeId: string): Promise<OpcionSubrecetaFabricar[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("subrecetas")
    .select("id, nombre, unidad_rendimiento_codigo, rendimiento")
    .eq("sede_id", sedeId)
    .eq("activo", true)
    .order("nombre");

  if (error || !data) return [];
  return data.map((s) => ({
    id: s.id as string,
    etiqueta: s.nombre as string,
    unidad_codigo: s.unidad_rendimiento_codigo as string | null,
    rendimiento: s.rendimiento === null ? null : Number(s.rendimiento),
  }));
}

export type IngredienteTeorico = {
  tipo_item: "insumo" | "subreceta";
  insumo_id: string | null;
  subreceta_id: string | null;
  nombre_item: string;
  unidad_codigo: string | null;
  cantidad_teorica: number;
  orden: number;
};

/**
 * Trae, en una sola consulta, la receta teórica (igual a la de
 * `listarIngredientesDeSubreceta`, ver lib/data/ingredientes.ts) de TODAS
 * las subrecetas de una sede, agrupada por subreceta — se manda entera al
 * navegador como prop de `FabricacionForm` (igual de grande que la lista
 * de insumos que ya recibe InsumoAutocomplete en Recetas/Subrecetas), así
 * al elegir una subreceta no hace falta ir al servidor a buscar su receta.
 */
export async function listarIngredientesTeoricosPorSubreceta(
  sedeId: string
): Promise<Record<string, IngredienteTeorico[]>> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("ingredientes_receta")
    .select(
      "subreceta_duena_id, tipo_item, insumo_id, subreceta_id, cantidad, unidad_codigo, orden, insumos(articulo), subrecetas!subreceta_id(nombre)"
    )
    .eq("sede_id", sedeId)
    .not("subreceta_duena_id", "is", null)
    .order("orden");

  if (error || !data) return {};

  const porSubreceta: Record<string, IngredienteTeorico[]> = {};
  for (const fila of data) {
    const duenaId = fila.subreceta_duena_id as string;
    const insumo = fila.insumos as unknown as { articulo: string } | null;
    const subreceta = fila.subrecetas as unknown as { nombre: string } | null;
    if (!porSubreceta[duenaId]) porSubreceta[duenaId] = [];
    porSubreceta[duenaId].push({
      tipo_item: fila.tipo_item as "insumo" | "subreceta",
      insumo_id: fila.insumo_id as string | null,
      subreceta_id: fila.subreceta_id as string | null,
      nombre_item: insumo ? insumo.articulo : subreceta?.nombre ?? "—",
      unidad_codigo: fila.unidad_codigo as string | null,
      cantidad_teorica: Number(fila.cantidad),
      orden: fila.orden as number,
    });
  }
  return porSubreceta;
}

export type LineaFabricacion = {
  tipoItem: "insumo" | "subreceta";
  insumoId: string | null;
  subrecetaId: string | null;
  nombreItem: string;
  unidadCodigo: string | null;
  cantidadTeorica: number;
  cantidadReal: number;
  orden: number;
};

/**
 * Crea una fabricación completa (encabezado + detalle de ingredientes) en
 * un solo paso — la usa el formulario de "Nueva fabricación"
 * (FabricacionForm), que arma la lista de ingredientes en el navegador
 * (precargada desde `listarIngredientesTeoricosPorSubreceta`) y solo al
 * final manda todo junto, igual que `crearSubrecetaConIngredientes`.
 */
export async function crearFabricacionConIngredientes(datos: {
  sedeId: string;
  subrecetaId: string;
  usuarioId: string;
  cantidadPreparada: number;
  unidadCodigo: string | null;
  rendimientoTeorico: number | null;
  observacion: string | null;
  lineas: LineaFabricacion[];
}): Promise<{ id: string } | { error: string }> {
  const supabase = createClient();

  const { data: fabricacion, error: errorFab } = await supabase
    .from("fabricaciones")
    .insert({
      sede_id: datos.sedeId,
      subreceta_id: datos.subrecetaId,
      usuario_id: datos.usuarioId,
      cantidad_preparada: datos.cantidadPreparada,
      unidad_codigo: datos.unidadCodigo,
      rendimiento_teorico: datos.rendimientoTeorico,
      observacion: datos.observacion,
    })
    .select("id")
    .single();

  if (errorFab || !fabricacion) {
    return { error: `No se pudo crear la fabricación: ${errorFab?.message}` };
  }

  if (datos.lineas.length > 0) {
    const { error: errorLineas } = await supabase.from("fabricaciones_ingredientes").insert(
      datos.lineas.map((l) => ({
        fabricacion_id: fabricacion.id,
        sede_id: datos.sedeId,
        tipo_item: l.tipoItem,
        insumo_id: l.insumoId,
        subreceta_id: l.subrecetaId,
        nombre_item: l.nombreItem,
        unidad_codigo: l.unidadCodigo,
        cantidad_teorica: l.cantidadTeorica,
        cantidad_real: l.cantidadReal,
        orden: l.orden,
      }))
    );
    if (errorLineas) {
      return { error: `Se creó la fabricación pero no se pudo guardar el detalle de ingredientes: ${errorLineas.message}` };
    }
  }

  return { id: fabricacion.id as string };
}

export type FilaFabricacion = {
  id: string;
  fecha: string;
  subreceta_nombre: string;
  cantidad_preparada: number;
  unidad_codigo: string | null;
  responsable_nombre: string;
  tiene_observacion: boolean;
};

/**
 * Historial de fabricaciones de una sede, con los mismos tres filtros que
 * tenía el "Registro de Recetas" viejo: fecha, nombre de la subreceta y
 * responsable. `fechaDesde`/`fechaHasta` son fechas (YYYY-MM-DD) tal como
 * las manda un <input type="date">.
 */
export async function listarFabricaciones(
  sedeId: string,
  filtros?: { fechaDesde?: string; fechaHasta?: string; subreceta?: string; responsable?: string }
): Promise<FilaFabricacion[]> {
  const supabase = createClient();
  let query = supabase
    .from("fabricaciones")
    .select(
      "id, fecha, cantidad_preparada, unidad_codigo, observacion, subrecetas(nombre), usuarios(nombre)"
    )
    .eq("sede_id", sedeId)
    .order("fecha", { ascending: false })
    .limit(500);

  if (filtros?.fechaDesde) query = query.gte("fecha", `${filtros.fechaDesde}T00:00:00`);
  if (filtros?.fechaHasta) query = query.lte("fecha", `${filtros.fechaHasta}T23:59:59`);

  const { data, error } = await query;
  if (error || !data) return [];

  const qSubreceta = filtros?.subreceta?.trim().toLowerCase();
  const qResponsable = filtros?.responsable?.trim().toLowerCase();

  return data
    .map((fila) => {
      const subreceta = fila.subrecetas as unknown as { nombre: string } | null;
      const usuario = fila.usuarios as unknown as { nombre: string } | null;
      return {
        id: fila.id as string,
        fecha: fila.fecha as string,
        subreceta_nombre: subreceta?.nombre ?? "—",
        cantidad_preparada: Number(fila.cantidad_preparada),
        unidad_codigo: fila.unidad_codigo as string | null,
        responsable_nombre: usuario?.nombre ?? "—",
        tiene_observacion: Boolean((fila.observacion as string | null)?.trim()),
      };
    })
    .filter((f) => (qSubreceta ? f.subreceta_nombre.toLowerCase().includes(qSubreceta) : true))
    .filter((f) => (qResponsable ? f.responsable_nombre.toLowerCase().includes(qResponsable) : true));
}

export type DetalleFabricacion = {
  id: string;
  fecha: string;
  sede_id: string;
  sede_nombre: string | null;
  subreceta_nombre: string;
  cantidad_preparada: number;
  unidad_codigo: string | null;
  rendimiento_teorico: number | null;
  responsable_nombre: string;
  observacion: string | null;
  ingredientes: {
    tipo_item: "insumo" | "subreceta";
    nombre_item: string;
    unidad_codigo: string | null;
    cantidad_teorica: number;
    cantidad_real: number;
  }[];
};

export async function obtenerFabricacion(id: string): Promise<DetalleFabricacion | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("fabricaciones")
    .select(
      "id, fecha, sede_id, cantidad_preparada, unidad_codigo, rendimiento_teorico, observacion, sedes(nombre), subrecetas(nombre), usuarios(nombre)"
    )
    .eq("id", id)
    .single();

  if (error || !data) return null;

  const { data: ingredientes } = await supabase
    .from("fabricaciones_ingredientes")
    .select("tipo_item, nombre_item, unidad_codigo, cantidad_teorica, cantidad_real, orden")
    .eq("fabricacion_id", id)
    .order("orden");

  const sede = data.sedes as unknown as { nombre: string } | null;
  const subreceta = data.subrecetas as unknown as { nombre: string } | null;
  const usuario = data.usuarios as unknown as { nombre: string } | null;

  return {
    id: data.id as string,
    fecha: data.fecha as string,
    sede_id: data.sede_id as string,
    sede_nombre: sede?.nombre ?? null,
    subreceta_nombre: subreceta?.nombre ?? "—",
    cantidad_preparada: Number(data.cantidad_preparada),
    unidad_codigo: data.unidad_codigo as string | null,
    rendimiento_teorico: data.rendimiento_teorico === null ? null : Number(data.rendimiento_teorico),
    responsable_nombre: usuario?.nombre ?? "—",
    observacion: data.observacion as string | null,
    ingredientes: (ingredientes ?? []).map((i) => ({
      tipo_item: i.tipo_item as "insumo" | "subreceta",
      nombre_item: i.nombre_item as string,
      unidad_codigo: i.unidad_codigo as string | null,
      cantidad_teorica: Number(i.cantidad_teorica),
      cantidad_real: Number(i.cantidad_real),
    })),
  };
}
