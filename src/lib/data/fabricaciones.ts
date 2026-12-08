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

/**
 * Historial de fabricaciones de UNA subreceta puntual (07/12, a pedido de
 * Mariluz: poder ver el historial de fabricaciones desde la propia
 * pantalla de la subreceta) — a diferencia de `listarFabricaciones`, que
 * filtra por nombre (texto libre, para el buscador del historial
 * general), acá se filtra por `subreceta_id` exacto.
 */
export async function listarFabricacionesPorSubreceta(
  subrecetaId: string,
  limite = 20
): Promise<FilaFabricacion[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("fabricaciones")
    .select("id, fecha, cantidad_preparada, unidad_codigo, observacion, subrecetas(nombre), usuarios(nombre)")
    .eq("subreceta_id", subrecetaId)
    .order("fecha", { ascending: false })
    .limit(limite);

  if (error || !data) return [];

  return data.map((fila) => {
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
  });
}

/**
 * Elimina un registro de fabricación (y, en cascada por FK, su detalle de
 * ingredientes). Borrado permanente, sin papelera — confirmado con
 * Mariluz el 07/12. El chequeo de QUIÉN puede llamar a esto
 * (`puedeEliminarFabricaciones`) vive en la capa de arriba (actions.ts),
 * no acá ni en RLS: la policy de `fabricaciones` solo aísla por sede,
 * igual que el resto del sistema.
 */
export async function eliminarFabricacion(id: string): Promise<{ ok: true } | { error: string }> {
  const supabase = createClient();
  const { error } = await supabase.from("fabricaciones").delete().eq("id", id);
  if (error) return { error: `No se pudo eliminar la fabricación: ${error.message}` };
  return { ok: true };
}

export type EstadisticaIngrediente = {
  nombre_item: string;
  unidad_codigo: string | null;
  promedio_teorico: number;
  promedio_real: number;
  desviacion_pct: number;
  veces: number;
  alerta: boolean;
};

export type EstadisticaSubreceta = {
  subreceta_id: string;
  subreceta_nombre: string;
  ingredientes: EstadisticaIngrediente[];
  desviacion_pct: number;
  veces_fabricada: number;
  responsables_distintos: number;
  tieneAlerta: boolean;
};

/**
 * Estadística "real vs. teórico" por receta (07/12, a pedido de Mariluz:
 * detectar si el consumo de alguna receta se está incrementando respecto
 * a lo que dice el recetario; ajustado el 08/12, dos veces, a pedido de
 * Mariluz, para que se parezca a la pestaña "Recetas" del "Diagnóstico de
 * Recetas" del sistema viejo de Apps Script — Mariluz mandó el link de esa
 * pantalla como referencia de cómo la quiere ver). Por cada subreceta que
 * ya se fabricó al menos una vez, promedia —ingrediente por ingrediente, a
 * través de TODAS sus fabricaciones— la cantidad teórica contra la
 * cantidad real registrada; `desviacion_pct` es el PROMEDIO SIMPLE de esos
 * desvíos por ingrediente (un número por receta, para poder ordenarlas de
 * peor a mejor), y se marca con `alerta`/`tieneAlerta` cuando el VALOR
 * ABSOLUTO de ese promedio supera el margen de tolerancia — igual que el
 * sistema viejo, que marca tanto cuando se usa de más como cuando se usa
 * de menos (confirmado con Mariluz: no se marca cualquier desvío, solo el
 * que supera ese margen, para no alertar por la merma normal de cocina).
 * `responsables_distintos` cuenta cuántos usuarios distintos fabricaron
 * esa receta (el "cocineros" del sistema viejo). El detalle ingrediente
 * por ingrediente sigue disponible en `ingredientes`, para quien quiera
 * ver qué insumo específico está empujando el desvío de la receta.
 */
export async function listarEstadisticaConsumo(
  sedeId: string,
  margenPct = 10
): Promise<EstadisticaSubreceta[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("fabricaciones_ingredientes")
    .select(
      "nombre_item, unidad_codigo, cantidad_teorica, cantidad_real, fabricaciones!inner(id, subreceta_id, sede_id, usuario_id, subrecetas(nombre))"
    )
    .eq("fabricaciones.sede_id", sedeId);

  if (error || !data) return [];

  type Acumulado = {
    nombre_item: string;
    unidad_codigo: string | null;
    sumaTeorica: number;
    sumaReal: number;
    n: number;
  };
  const porSubreceta = new Map<
    string,
    {
      nombre: string;
      porIngrediente: Map<string, Acumulado>;
      fabricacionIds: Set<string>;
      responsableIds: Set<string>;
    }
  >();

  for (const fila of data) {
    const fab = fila.fabricaciones as unknown as {
      id: string;
      subreceta_id: string;
      usuario_id: string | null;
      subrecetas: { nombre: string } | null;
    };
    if (!fab?.subreceta_id) continue;

    if (!porSubreceta.has(fab.subreceta_id)) {
      porSubreceta.set(fab.subreceta_id, {
        nombre: fab.subrecetas?.nombre ?? "—",
        porIngrediente: new Map(),
        fabricacionIds: new Set(),
        responsableIds: new Set(),
      });
    }
    const grupo = porSubreceta.get(fab.subreceta_id)!;
    if (fab.id) grupo.fabricacionIds.add(fab.id);
    if (fab.usuario_id) grupo.responsableIds.add(fab.usuario_id);

    const clave = `${fila.nombre_item}|${fila.unidad_codigo ?? ""}`;
    if (!grupo.porIngrediente.has(clave)) {
      grupo.porIngrediente.set(clave, {
        nombre_item: fila.nombre_item as string,
        unidad_codigo: fila.unidad_codigo as string | null,
        sumaTeorica: 0,
        sumaReal: 0,
        n: 0,
      });
    }
    const acumulado = grupo.porIngrediente.get(clave)!;
    acumulado.sumaTeorica += Number(fila.cantidad_teorica);
    acumulado.sumaReal += Number(fila.cantidad_real);
    acumulado.n += 1;
  }

  const resultado: EstadisticaSubreceta[] = [];
  for (const [subrecetaId, grupo] of porSubreceta) {
    const ingredientes: EstadisticaIngrediente[] = [];
    for (const acumulado of grupo.porIngrediente.values()) {
      const promedioTeorico = acumulado.sumaTeorica / acumulado.n;
      const promedioReal = acumulado.sumaReal / acumulado.n;
      const desviacionPct =
        promedioTeorico > 0 ? ((promedioReal - promedioTeorico) / promedioTeorico) * 100 : 0;
      ingredientes.push({
        nombre_item: acumulado.nombre_item,
        unidad_codigo: acumulado.unidad_codigo,
        promedio_teorico: promedioTeorico,
        promedio_real: promedioReal,
        desviacion_pct: desviacionPct,
        veces: acumulado.n,
        alerta: Math.abs(desviacionPct) > margenPct,
      });
    }
    ingredientes.sort((a, b) => Math.abs(b.desviacion_pct) - Math.abs(a.desviacion_pct));

    const desviacionPromedio =
      ingredientes.length > 0
        ? ingredientes.reduce((acc, i) => acc + i.desviacion_pct, 0) / ingredientes.length
        : 0;

    resultado.push({
      subreceta_id: subrecetaId,
      subreceta_nombre: grupo.nombre,
      ingredientes,
      desviacion_pct: desviacionPromedio,
      veces_fabricada: grupo.fabricacionIds.size,
      responsables_distintos: grupo.responsableIds.size,
      tieneAlerta: Math.abs(desviacionPromedio) > margenPct,
    });
  }

  resultado.sort(
    (a, b) =>
      Math.abs(b.desviacion_pct) - Math.abs(a.desviacion_pct) ||
      a.subreceta_nombre.localeCompare(b.subreceta_nombre)
  );
  return resultado;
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
