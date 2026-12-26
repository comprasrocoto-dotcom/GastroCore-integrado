import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { obtenerSedeCatalogoDeMarca } from "./sedes";

// Cualquier cliente de Supabase sirve en las dos funciones de abajo (el
// normal, con RLS, o el de service_role) — solo usan `.from(...)`.
type ClienteSupabase = ReturnType<typeof createClient>;

/**
 * Completa, con el cliente de service_role, el nombre de subrecetas y
 * usuarios que un `select` con RLS no pudo traer (14/12, reporte de
 * Mariluz: "en las sedes no sale el nombre de la receta"). El historial de
 * Fabricaciones de una sede física trae filas que SÍ son de esa sede (eso
 * ya lo filtra bien la RLS), pero el nombre de la subreceta usada (que
 * vive en la sede catálogo) o el del responsable (que puede ser de otra
 * sede física de la misma marca) quedan en null si la sesión del usuario
 * no puede ver esa fila puntual — mismo motivo que ya resolvimos para el
 * Recetario y el buscador de subrecetas. Solo trae el nombre (nunca
 * costos ni otros campos), así que no expone nada más de lo que ya se
 * mostraba en la tarjeta de Mariluz (admin de marca).
 */
async function resolverNombresConAdmin(
  subrecetaIds: string[],
  usuarioIds: string[]
): Promise<{ subrecetas: Map<string, string>; usuarios: Map<string, string> }> {
  const subrecetas = new Map<string, string>();
  const usuarios = new Map<string, string>();
  if (subrecetaIds.length === 0 && usuarioIds.length === 0) return { subrecetas, usuarios };

  let adminClient;
  try {
    adminClient = createAdminClient();
  } catch {
    return { subrecetas, usuarios };
  }

  const [{ data: subs }, { data: users }] = await Promise.all([
    subrecetaIds.length > 0
      ? adminClient.from("subrecetas").select("id, nombre").in("id", subrecetaIds)
      : Promise.resolve({ data: [] as { id: string; nombre: string }[] }),
    usuarioIds.length > 0
      ? adminClient.from("usuarios").select("id, nombre").in("id", usuarioIds)
      : Promise.resolve({ data: [] as { id: string; nombre: string }[] }),
  ]);

  for (const s of subs ?? []) subrecetas.set(s.id as string, s.nombre as string);
  for (const u of users ?? []) usuarios.set(u.id as string, u.nombre as string);

  return { subrecetas, usuarios };
}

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
  /** Código del insumo "SUB.…" que representa a esta subreceta (ej.
   * "SUB011") — se muestra como "Código" en "Nueva fabricación", igual
   * que en el "Registro de Recetas" viejo (11/12, a pedido de Mariluz).
   * Puede venir `null` si la subreceta todavía no tiene insumo asociado. */
  codigo: string | null;
  unidad_codigo: string | null;
  rendimiento: number | null;
};

/**
 * Lista de subrecetas para elegir en "Nueva fabricación" — a diferencia de
 * `listarSubrecetasParaPicker` (lib/data/ingredientes.ts, usada para elegir
 * una subreceta como INGREDIENTE de otra receta), acá además hace falta el
 * `rendimiento` teórico para mostrarlo y guardarlo como referencia.
 */
export async function listarSubrecetasParaFabricar(
  sedeId: string,
  supabase: ClienteSupabase = createClient()
): Promise<OpcionSubrecetaFabricar[]> {
  const { data, error } = await supabase
    .from("subrecetas")
    .select("id, nombre, unidad_rendimiento_codigo, rendimiento, insumos(referencia)")
    .eq("sede_id", sedeId)
    .eq("activo", true)
    .order("nombre");

  if (error || !data) return [];
  return data.map((s) => {
    const insumo = s.insumos as unknown as { referencia: string | null } | null;
    return {
      id: s.id as string,
      etiqueta: s.nombre as string,
      codigo: insumo?.referencia ?? null,
      unidad_codigo: s.unidad_rendimiento_codigo as string | null,
      rendimiento: s.rendimiento === null ? null : Number(s.rendimiento),
    };
  });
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
  sedeId: string,
  supabase: ClienteSupabase = createClient()
): Promise<Record<string, IngredienteTeorico[]>> {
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

/**
 * Subrecetas + receta teórica para "Nueva fabricación" (y "Cargar una
 * fabricación nueva" del Asistente), ya resueltas para la sede activa que
 * corresponda. Las subrecetas viven solo en la sede "catálogo" de cada
 * marca (ver `obtenerSedeCatalogoDeMarca` en lib/data/sedes.ts) — así que
 * si `sedeActiva` es una sede física de producción sin subrecetas propias
 * (14/12, reporte de Mariluz: "no deja hacer las fabricaciones en ciudad
 * del río", para el usuario "Malanga" asignado directo a esa sede física),
 * se traen prestadas de la sede catálogo con el cliente de service_role —
 * mismo criterio que ya usa el Recetario. El campo "Sede física de
 * producción" del formulario no cambia: sigue siendo donde de verdad se
 * guarda la fabricación.
 */
export async function obtenerSubrecetasParaFabricar(sedeActiva: {
  id: string;
  marca_id: string;
}): Promise<{
  subrecetas: OpcionSubrecetaFabricar[];
  ingredientesPorSubreceta: Record<string, IngredienteTeorico[]>;
}> {
  const catalogo = await obtenerSedeCatalogoDeMarca(sedeActiva.marca_id);
  const prestado = !!catalogo && catalogo.id !== sedeActiva.id;

  if (!prestado) {
    const [subrecetas, ingredientesPorSubreceta] = await Promise.all([
      listarSubrecetasParaFabricar(sedeActiva.id),
      listarIngredientesTeoricosPorSubreceta(sedeActiva.id),
    ]);
    return { subrecetas, ingredientesPorSubreceta };
  }

  let adminClient;
  try {
    adminClient = createAdminClient();
  } catch {
    // Sin SUPABASE_SERVICE_ROLE_KEY cargada no se puede traer el Recetario
    // prestado — se sigue mostrando vacío en vez de romper la pantalla.
    return { subrecetas: [], ingredientesPorSubreceta: {} };
  }

  const [subrecetas, ingredientesPorSubreceta] = await Promise.all([
    listarSubrecetasParaFabricar(catalogo.id, adminClient),
    listarIngredientesTeoricosPorSubreceta(catalogo.id, adminClient),
  ]);
  return { subrecetas, ingredientesPorSubreceta };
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
  /** N° de documento del ERP/Hiopos, cargado a mano (opcional, 11/12 a
   * pedido de Mariluz) — ver el comentario de la columna `numero_erp`. */
  numeroErp: string | null;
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
      numero_erp: datos.numeroErp,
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
  sede_nombre: string;
  /** Marca de la sede de esta fila (11/12, a pedido de Mariluz) — hace
   * falta para el interruptor "Ver todas las marcas juntas" de Historial:
   * cuando se muestra más de una marca a la vez, la columna "Sede" se
   * acompaña con la marca para no confundir, por ejemplo, la "Malanga"
   * catálogo con la "Malanga Ciudad del Río" física. */
  marca_nombre: string;
  /** Número de documento ERP escrito a mano (campo viejo, ver comentario
   * en `crearFabricacionConIngredientes`). */
  numero_erp: string | null;
  /** (16/12) Número de documento que el ROBOT de Hiopos escribe solo al
   * registrar la fabricación — ver `fabricacion_bot_hecho` en Supabase.
   * Si una fila tiene los dos (`numero_erp` Y `hiopos_documento`), se
   * muestra el del robot por ser el más confiable/reciente. */
  hiopos_documento: string | null;
  /** (16/12) Estado del envío al robot: null (fabricación vieja, de antes
   * del robot), 'pendiente', 'enviando', 'enviado'. Solo informativo. */
  estado_hiopos: string | null;
};

/**
 * Historial de fabricaciones, con los mismos tres filtros que tenía el
 * "Registro de Recetas" viejo: fecha, nombre de la subreceta y
 * responsable. `fechaDesde`/`fechaHasta` son fechas (YYYY-MM-DD) tal como
 * las manda un <input type="date">.
 *
 * Desde el 11/12 recibe una LISTA de sedes en vez de una sola: para una
 * marca normal (un solo local) sigue siendo un arreglo de un elemento,
 * sin cambios; para Rocoto/Malanga, que ahora registran cada fabricación
 * en su sede física real (Laureles, Provenza, etc.) en vez de en la sede
 * "catálogo", acá se le pasan todas las sedes físicas de la marca para
 * que el historial de la pantalla siga mostrando todo junto.
 */
export async function listarFabricaciones(
  sedeIds: string[],
  filtros?: {
    fechaDesde?: string;
    fechaHasta?: string;
    subreceta?: string;
    responsable?: string;
    documentoHiopos?: string;
  }
): Promise<FilaFabricacion[]> {
  const supabase = createClient();
  let query = supabase
    .from("fabricaciones")
    .select(
      "id, fecha, subreceta_id, usuario_id, cantidad_preparada, unidad_codigo, observacion, numero_erp, hiopos_documento, estado_hiopos, subrecetas(nombre), usuarios(nombre), sedes(nombre, marcas(nombre))"
    )
    .in("sede_id", sedeIds)
    .order("fecha", { ascending: false })
    .limit(500);

  if (filtros?.fechaDesde) query = query.gte("fecha", `${filtros.fechaDesde}T00:00:00`);
  if (filtros?.fechaHasta) query = query.lte("fecha", `${filtros.fechaHasta}T23:59:59`);

  const { data, error } = await query;
  if (error || !data) return [];

  const faltanSubreceta = new Set<string>();
  const faltanUsuario = new Set<string>();
  for (const fila of data) {
    if (!fila.subrecetas && fila.subreceta_id) faltanSubreceta.add(fila.subreceta_id as string);
    if (!fila.usuarios && fila.usuario_id) faltanUsuario.add(fila.usuario_id as string);
  }
  const nombres = await resolverNombresConAdmin(Array.from(faltanSubreceta), Array.from(faltanUsuario));

  const qSubreceta = filtros?.subreceta?.trim().toLowerCase();
  const qResponsable = filtros?.responsable?.trim().toLowerCase();
  const qDocumento = filtros?.documentoHiopos?.trim().toLowerCase();

  return data
    .map((fila) => {
      const subreceta = fila.subrecetas as unknown as { nombre: string } | null;
      const usuario = fila.usuarios as unknown as { nombre: string } | null;
      const sede = fila.sedes as unknown as { nombre: string; marcas: { nombre: string } | null } | null;
      return {
        id: fila.id as string,
        fecha: fila.fecha as string,
        subreceta_nombre:
          subreceta?.nombre ?? nombres.subrecetas.get(fila.subreceta_id as string) ?? "—",
        cantidad_preparada: Number(fila.cantidad_preparada),
        unidad_codigo: fila.unidad_codigo as string | null,
        responsable_nombre: usuario?.nombre ?? nombres.usuarios.get(fila.usuario_id as string) ?? "—",
        tiene_observacion: Boolean((fila.observacion as string | null)?.trim()),
        sede_nombre: sede?.nombre ?? "—",
        marca_nombre: sede?.marcas?.nombre ?? "—",
        numero_erp: (fila.numero_erp as string | null) ?? null,
        hiopos_documento: (fila.hiopos_documento as string | null) ?? null,
        estado_hiopos: (fila.estado_hiopos as string | null) ?? null,
      };
    })
    .filter((f) => (qSubreceta ? f.subreceta_nombre.toLowerCase().includes(qSubreceta) : true))
    .filter((f) => (qResponsable ? f.responsable_nombre.toLowerCase().includes(qResponsable) : true))
    .filter((f) =>
      // Busca en el mismo dato que se muestra en la columna "Documento
      // Hiopos" de la tabla (26/12, a pedido de Mariluz): el documento de
      // Hiopos si ya se subió, o el número ERP si todavía no.
      qDocumento
        ? `${f.hiopos_documento ?? ""} ${f.numero_erp ?? ""}`.toLowerCase().includes(qDocumento)
        : true
    );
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
    .select(
      "id, fecha, subreceta_id, usuario_id, cantidad_preparada, unidad_codigo, observacion, numero_erp, hiopos_documento, estado_hiopos, subrecetas(nombre), usuarios(nombre), sedes(nombre, marcas(nombre))"
    )
    .eq("subreceta_id", subrecetaId)
    .order("fecha", { ascending: false })
    .limit(limite);

  if (error || !data) return [];

  const faltanSubreceta = new Set<string>();
  const faltanUsuario = new Set<string>();
  for (const fila of data) {
    if (!fila.subrecetas && fila.subreceta_id) faltanSubreceta.add(fila.subreceta_id as string);
    if (!fila.usuarios && fila.usuario_id) faltanUsuario.add(fila.usuario_id as string);
  }
  const nombres = await resolverNombresConAdmin(Array.from(faltanSubreceta), Array.from(faltanUsuario));

  return data.map((fila) => {
    const subreceta = fila.subrecetas as unknown as { nombre: string } | null;
    const usuario = fila.usuarios as unknown as { nombre: string } | null;
    const sede = fila.sedes as unknown as { nombre: string; marcas: { nombre: string } | null } | null;
    return {
      id: fila.id as string,
      fecha: fila.fecha as string,
      subreceta_nombre: subreceta?.nombre ?? nombres.subrecetas.get(fila.subreceta_id as string) ?? "—",
      cantidad_preparada: Number(fila.cantidad_preparada),
      unidad_codigo: fila.unidad_codigo as string | null,
      responsable_nombre: usuario?.nombre ?? nombres.usuarios.get(fila.usuario_id as string) ?? "—",
      tiene_observacion: Boolean((fila.observacion as string | null)?.trim()),
      sede_nombre: sede?.nombre ?? "—",
      marca_nombre: sede?.marcas?.nombre ?? "—",
      numero_erp: (fila.numero_erp as string | null) ?? null,
      hiopos_documento: (fila.hiopos_documento as string | null) ?? null,
      estado_hiopos: (fila.estado_hiopos as string | null) ?? null,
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

/** Margen de tolerancia por defecto (±10%) para marcar alerta en las tres
 * vistas de Estadísticas — exportado para que el Asistente (09/12) use
 * siempre el mismo número que la pantalla de Estadísticas, sin duplicarlo. */
export const MARGEN_TOLERANCIA_PCT = 10;

export type IngredienteConDesvio = {
  nombre_item: string;
  unidad_codigo: string | null;
  cantidad_teorica: number;
  cantidad_real: number;
  desviacion_pct: number;
  fuera_de_margen: boolean;
};

export type ResumenDesvioFabricacion = {
  ingredientes: IngredienteConDesvio[];
  /** Cuántos insumos de ESTA fabricación quedaron fuera del margen. */
  cantidad_fuera_de_margen: number;
  /** El |desvío%| más grande entre los insumos de esta fabricación (0 si
   * no hay ninguno, o si todos dieron justo la cantidad teórica). */
  peor_desvio_pct: number;
};

/**
 * Arma, para UNA fabricación puntual (no un promedio histórico como
 * `construirEstadisticaIngredientes`), el desvío de cada insumo contra lo
 * que la receta pedía en teoría — 11/12, a pedido de Mariluz: mostrar al
 * cerrar/ver la fabricación si hubo desvío de mercancía y en qué margen.
 * Usa el mismo margen de tolerancia que Estadísticas (`MARGEN_TOLERANCIA_PCT`,
 * confirmado con Mariluz) para que un insumo se marque "fuera de margen"
 * con el mismo criterio en toda la app.
 */
export function calcularResumenDesvio(
  ingredientes: { nombre_item: string; unidad_codigo: string | null; cantidad_teorica: number; cantidad_real: number }[],
  margenPct = MARGEN_TOLERANCIA_PCT
): ResumenDesvioFabricacion {
  const conDesvio = ingredientes.map((i) => {
    const desviacionPct =
      i.cantidad_teorica > 0 ? ((i.cantidad_real - i.cantidad_teorica) / i.cantidad_teorica) * 100 : 0;
    return {
      nombre_item: i.nombre_item,
      unidad_codigo: i.unidad_codigo,
      cantidad_teorica: i.cantidad_teorica,
      cantidad_real: i.cantidad_real,
      desviacion_pct: desviacionPct,
      fuera_de_margen: Math.abs(desviacionPct) > margenPct,
    };
  });

  const peorDesvioPct = conDesvio.reduce(
    (peor, i) => (Math.abs(i.desviacion_pct) > Math.abs(peor) ? i.desviacion_pct : peor),
    0
  );

  return {
    ingredientes: conDesvio,
    cantidad_fuera_de_margen: conDesvio.filter((i) => i.fuera_de_margen).length,
    peor_desvio_pct: peorDesvioPct,
  };
}

export type EstadisticaIngrediente = {
  nombre_item: string;
  unidad_codigo: string | null;
  promedio_teorico: number;
  promedio_real: number;
  desviacion_pct: number;
  veces: number;
  alerta: boolean;
  /** (total real − total teórico) de este ingrediente × su costo actual
   * (`insumos.coste` o `subrecetas.costo_unitario`) — ver nota de
   * `impacto_monetario` más abajo sobre por qué usa el costo DE HOY. */
  impacto_monetario: number;
};

export type EstadisticaSubreceta = {
  subreceta_id: string;
  subreceta_nombre: string;
  ingredientes: EstadisticaIngrediente[];
  desviacion_pct: number;
  veces_fabricada: number;
  responsables_distintos: number;
  impacto_monetario: number;
  tieneAlerta: boolean;
};

/**
 * Igual que `EstadisticaSubreceta`, pero agrupado por responsable en vez
 * de por receta (09/12, a pedido de Mariluz: "que el punto de venta pueda
 * revisar qué persona tiene menos rendimiento en los productos"). Mismo
 * cálculo exacto, solo cambia la clave de agrupación: acá `ingredientes`
 * junta TODAS las fabricaciones de esa persona, sin importar qué receta
 * era, para ver en qué insumos puntuales le está yendo peor.
 */
export type EstadisticaResponsable = {
  usuario_id: string;
  usuario_nombre: string;
  ingredientes: EstadisticaIngrediente[];
  desviacion_pct: number;
  veces_fabricada: number;
  recetas_distintas: number;
  impacto_monetario: number;
  tieneAlerta: boolean;
};

/** Un punto de la tendencia semanal (09/12, a pedido de Mariluz: "ver la
 * tendencia en el tiempo"). Agregado de TODA la sede, no por receta —
 * con el poco volumen que hay todavía por receta/semana el dato queda
 * demasiado ruidoso; esto responde "¿el problema en general está
 * mejorando o empeorando?". `desviacion_abs_promedio` es el promedio,
 * entre todas las fabricaciones de esa semana, del desvío absoluto de
 * cada una (el promedio de |desvío| de sus propios ingredientes) — un
 * número que sube sin importar si el desvío fue de más o de menos. */
export type PuntoTendenciaSemanal = {
  /** Lunes de esa semana, YYYY-MM-DD. */
  semana_inicio: string;
  desviacion_abs_promedio: number;
  fabricaciones: number;
};

type FilaCrudaEstadistica = {
  fabricacionId: string;
  fecha: string;
  subrecetaId: string;
  subrecetaNombre: string;
  usuarioId: string;
  usuarioNombre: string;
  nombreItem: string;
  unidadCodigo: string | null;
  cantidadTeorica: number;
  cantidadReal: number;
  /** Costo unitario ACTUAL (de hoy) del insumo o subreceta de esta línea,
   * `insumos.coste` o `subrecetas.costo_unitario` según corresponda. NO
   * es el costo que tenía el insumo el día que se fabricó — eso no se
   * guardó en `fabricaciones_ingredientes` — así que `impacto_monetario`
   * en todo este archivo es una estimación con los costos de HOY
   * aplicados al desvío histórico, no el costo real de cada momento. */
  costoUnitarioActual: number;
};

/**
 * Trae, en una sola consulta, cada línea de ingrediente de cada
 * fabricación de la sede (o sedes — ver comentario de `listarFabricaciones`
 * del 11/12 sobre Rocoto/Malanga) — es la base compartida de la que se
 * arman las tres vistas de Estadísticas (`listarEstadisticaConsumo`,
 * `listarEstadisticaPorResponsable` y `listarTendenciaSemanal`), para no
 * repetir la consulta ni la lógica de armado tres veces.
 */
async function obtenerFilasCrudasEstadistica(sedeIds: string[]): Promise<FilaCrudaEstadistica[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("fabricaciones_ingredientes")
    .select(
      "nombre_item, unidad_codigo, cantidad_teorica, cantidad_real, tipo_item, insumos(coste), subrecetas!subreceta_id(costo_unitario), fabricaciones!inner(id, fecha, subreceta_id, sede_id, usuario_id, subrecetas(nombre), usuarios(nombre))"
    )
    .in("fabricaciones.sede_id", sedeIds);

  if (error || !data) return [];

  type FabConJoins = {
    id: string;
    fecha: string;
    subreceta_id: string | null;
    usuario_id: string | null;
    subrecetas: { nombre: string } | null;
    usuarios: { nombre: string } | null;
  };

  // Mismo caso que en `listarFabricaciones` (14/12): para un empleado de
  // una sede física, el nombre de la subreceta o del responsable puede
  // venir null por RLS aunque la fabricación en sí sea bien visible.
  const faltanSubreceta = new Set<string>();
  const faltanUsuario = new Set<string>();
  for (const fila of data) {
    const fab = fila.fabricaciones as unknown as FabConJoins;
    if (fab?.subreceta_id && !fab.subrecetas) faltanSubreceta.add(fab.subreceta_id);
    if (fab?.usuario_id && !fab.usuarios) faltanUsuario.add(fab.usuario_id);
  }
  const nombres = await resolverNombresConAdmin(Array.from(faltanSubreceta), Array.from(faltanUsuario));

  const filas: FilaCrudaEstadistica[] = [];
  for (const fila of data) {
    const fab = fila.fabricaciones as unknown as FabConJoins;
    if (!fab?.subreceta_id || !fab.usuario_id) continue;

    const insumo = fila.insumos as unknown as { coste: number } | null;
    const subrecetaIngrediente = fila.subrecetas as unknown as { costo_unitario: number } | null;
    const costoUnitarioActual =
      fila.tipo_item === "insumo"
        ? Number(insumo?.coste ?? 0)
        : Number(subrecetaIngrediente?.costo_unitario ?? 0);

    filas.push({
      fabricacionId: fab.id,
      fecha: fab.fecha,
      subrecetaId: fab.subreceta_id,
      subrecetaNombre: fab.subrecetas?.nombre ?? nombres.subrecetas.get(fab.subreceta_id) ?? "—",
      usuarioId: fab.usuario_id,
      usuarioNombre: fab.usuarios?.nombre ?? nombres.usuarios.get(fab.usuario_id) ?? "—",
      nombreItem: fila.nombre_item as string,
      unidadCodigo: fila.unidad_codigo as string | null,
      cantidadTeorica: Number(fila.cantidad_teorica),
      cantidadReal: Number(fila.cantidad_real),
      costoUnitarioActual,
    });
  }
  return filas;
}

type AcumuladoIngrediente = {
  nombre_item: string;
  unidad_codigo: string | null;
  sumaTeorica: number;
  sumaReal: number;
  n: number;
  costoUnitarioActual: number;
};

/** Arma la lista de `EstadisticaIngrediente` a partir de un grupo de
 * filas crudas (de una receta, o de un responsable) — ver el comentario
 * de `FilaCrudaEstadistica.costoUnitarioActual` sobre el impacto en plata. */
function construirEstadisticaIngredientes(
  filas: FilaCrudaEstadistica[],
  margenPct: number
): EstadisticaIngrediente[] {
  const porIngrediente = new Map<string, AcumuladoIngrediente>();
  for (const fila of filas) {
    const clave = `${fila.nombreItem}|${fila.unidadCodigo ?? ""}`;
    if (!porIngrediente.has(clave)) {
      porIngrediente.set(clave, {
        nombre_item: fila.nombreItem,
        unidad_codigo: fila.unidadCodigo,
        sumaTeorica: 0,
        sumaReal: 0,
        n: 0,
        costoUnitarioActual: fila.costoUnitarioActual,
      });
    }
    const acumulado = porIngrediente.get(clave)!;
    acumulado.sumaTeorica += fila.cantidadTeorica;
    acumulado.sumaReal += fila.cantidadReal;
    acumulado.n += 1;
  }

  const ingredientes: EstadisticaIngrediente[] = [];
  for (const acumulado of porIngrediente.values()) {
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
      impacto_monetario: (acumulado.sumaReal - acumulado.sumaTeorica) * acumulado.costoUnitarioActual,
    });
  }
  ingredientes.sort((a, b) => Math.abs(b.desviacion_pct) - Math.abs(a.desviacion_pct));
  return ingredientes;
}

function promedioDesviacion(ingredientes: EstadisticaIngrediente[]): number {
  if (ingredientes.length === 0) return 0;
  return ingredientes.reduce((acc, i) => acc + i.desviacion_pct, 0) / ingredientes.length;
}

function impactoMonetarioTotal(ingredientes: EstadisticaIngrediente[]): number {
  return ingredientes.reduce((acc, i) => acc + i.impacto_monetario, 0);
}

/**
 * Estadística "real vs. teórico" por receta (07/12, a pedido de Mariluz:
 * detectar si el consumo de alguna receta se está incrementando respecto
 * a lo que dice el recetario; ajustado el 08/12 y el 09/12, a pedido de
 * Mariluz, para que se parezca a la pestaña "Recetas" del "Diagnóstico de
 * Recetas" del sistema viejo de Apps Script, y para sumar el impacto en
 * plata). Por cada subreceta que ya se fabricó al menos una vez, promedia
 * —ingrediente por ingrediente, a través de TODAS sus fabricaciones— la
 * cantidad teórica contra la cantidad real registrada; `desviacion_pct` es
 * el PROMEDIO SIMPLE de esos desvíos por ingrediente (un número por
 * receta, para poder ordenarlas de peor a mejor), y se marca con
 * `alerta`/`tieneAlerta` cuando el VALOR ABSOLUTO de ese promedio supera
 * el margen de tolerancia — igual que el sistema viejo, que marca tanto
 * cuando se usa de más como cuando se usa de menos (confirmado con
 * Mariluz: no se marca cualquier desvío, solo el que supera ese margen,
 * para no alertar por la merma normal de cocina). `responsables_distintos`
 * cuenta cuántos usuarios distintos fabricaron esa receta (el "cocineros"
 * del sistema viejo). El detalle ingrediente por ingrediente sigue
 * disponible en `ingredientes`.
 */
export async function listarEstadisticaConsumo(
  sedeIds: string[],
  margenPct = MARGEN_TOLERANCIA_PCT
): Promise<EstadisticaSubreceta[]> {
  const filas = await obtenerFilasCrudasEstadistica(sedeIds);

  const porSubreceta = new Map<
    string,
    {
      nombre: string;
      filas: FilaCrudaEstadistica[];
      fabricacionIds: Set<string>;
      responsableIds: Set<string>;
    }
  >();

  for (const fila of filas) {
    if (!porSubreceta.has(fila.subrecetaId)) {
      porSubreceta.set(fila.subrecetaId, {
        nombre: fila.subrecetaNombre,
        filas: [],
        fabricacionIds: new Set(),
        responsableIds: new Set(),
      });
    }
    const grupo = porSubreceta.get(fila.subrecetaId)!;
    grupo.filas.push(fila);
    grupo.fabricacionIds.add(fila.fabricacionId);
    grupo.responsableIds.add(fila.usuarioId);
  }

  const resultado: EstadisticaSubreceta[] = [];
  for (const [subrecetaId, grupo] of porSubreceta) {
    const ingredientes = construirEstadisticaIngredientes(grupo.filas, margenPct);
    const desviacionPromedio = promedioDesviacion(ingredientes);
    resultado.push({
      subreceta_id: subrecetaId,
      subreceta_nombre: grupo.nombre,
      ingredientes,
      desviacion_pct: desviacionPromedio,
      veces_fabricada: grupo.fabricacionIds.size,
      responsables_distintos: grupo.responsableIds.size,
      impacto_monetario: impactoMonetarioTotal(ingredientes),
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

/**
 * Lo mismo que `listarEstadisticaConsumo`, pero agrupado por responsable
 * en vez de por receta (09/12, a pedido de Mariluz — ver el comentario de
 * `EstadisticaResponsable`). Útil para que el encargado de un punto de
 * venta vea qué persona tiene, en promedio, el desvío más grande (de más
 * o de menos) en lo que fabrica.
 */
export async function listarEstadisticaPorResponsable(
  sedeIds: string[],
  margenPct = MARGEN_TOLERANCIA_PCT
): Promise<EstadisticaResponsable[]> {
  const filas = await obtenerFilasCrudasEstadistica(sedeIds);

  const porResponsable = new Map<
    string,
    {
      nombre: string;
      filas: FilaCrudaEstadistica[];
      fabricacionIds: Set<string>;
      subrecetaIds: Set<string>;
    }
  >();

  for (const fila of filas) {
    if (!porResponsable.has(fila.usuarioId)) {
      porResponsable.set(fila.usuarioId, {
        nombre: fila.usuarioNombre,
        filas: [],
        fabricacionIds: new Set(),
        subrecetaIds: new Set(),
      });
    }
    const grupo = porResponsable.get(fila.usuarioId)!;
    grupo.filas.push(fila);
    grupo.fabricacionIds.add(fila.fabricacionId);
    grupo.subrecetaIds.add(fila.subrecetaId);
  }

  const resultado: EstadisticaResponsable[] = [];
  for (const [usuarioId, grupo] of porResponsable) {
    const ingredientes = construirEstadisticaIngredientes(grupo.filas, margenPct);
    const desviacionPromedio = promedioDesviacion(ingredientes);
    resultado.push({
      usuario_id: usuarioId,
      usuario_nombre: grupo.nombre,
      ingredientes,
      desviacion_pct: desviacionPromedio,
      veces_fabricada: grupo.fabricacionIds.size,
      recetas_distintas: grupo.subrecetaIds.size,
      impacto_monetario: impactoMonetarioTotal(ingredientes),
      tieneAlerta: Math.abs(desviacionPromedio) > margenPct,
    });
  }

  resultado.sort(
    (a, b) =>
      Math.abs(b.desviacion_pct) - Math.abs(a.desviacion_pct) ||
      a.usuario_nombre.localeCompare(b.usuario_nombre)
  );
  return resultado;
}

/** Lunes (en UTC) de la semana de `fechaIso`, como "YYYY-MM-DD". */
function lunesDeLaSemana(fechaIso: string): string {
  const fecha = new Date(fechaIso);
  const d = new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate()));
  const dia = d.getUTCDay(); // 0 = domingo … 6 = sábado
  const offset = dia === 0 ? -6 : 1 - dia; // lunes = 1
  d.setUTCDate(d.getUTCDate() + offset);
  return d.toISOString().slice(0, 10);
}

/**
 * Tendencia semanal del desvío, para toda la sede (09/12, a pedido de
 * Mariluz: "ver la tendencia en el tiempo" — ver el comentario de
 * `PuntoTendenciaSemanal` sobre por qué es agregado de toda la sede y no
 * por receta). Con poco volumen todavía va a verse con pocas semanas —
 * se va llenando solo a medida que se cargan más fabricaciones.
 */
export async function listarTendenciaSemanal(sedeIds: string[]): Promise<PuntoTendenciaSemanal[]> {
  const filas = await obtenerFilasCrudasEstadistica(sedeIds);

  const porFabricacion = new Map<string, { fecha: string; desviacionesAbs: number[] }>();
  for (const fila of filas) {
    if (!porFabricacion.has(fila.fabricacionId)) {
      porFabricacion.set(fila.fabricacionId, { fecha: fila.fecha, desviacionesAbs: [] });
    }
    const desviacionPct =
      fila.cantidadTeorica > 0
        ? ((fila.cantidadReal - fila.cantidadTeorica) / fila.cantidadTeorica) * 100
        : 0;
    porFabricacion.get(fila.fabricacionId)!.desviacionesAbs.push(Math.abs(desviacionPct));
  }

  const porSemana = new Map<string, { suma: number; n: number }>();
  for (const { fecha, desviacionesAbs } of porFabricacion.values()) {
    if (desviacionesAbs.length === 0) continue;
    const promedioFabricacion =
      desviacionesAbs.reduce((a, b) => a + b, 0) / desviacionesAbs.length;
    const semana = lunesDeLaSemana(fecha);
    if (!porSemana.has(semana)) porSemana.set(semana, { suma: 0, n: 0 });
    const grupo = porSemana.get(semana)!;
    grupo.suma += promedioFabricacion;
    grupo.n += 1;
  }

  return Array.from(porSemana.entries())
    .map(([semana_inicio, { suma, n }]) => ({
      semana_inicio,
      desviacion_abs_promedio: suma / n,
      fabricaciones: n,
    }))
    .sort((a, b) => a.semana_inicio.localeCompare(b.semana_inicio));
}

export type DetalleFabricacion = {
  id: string;
  fecha: string;
  sede_id: string;
  sede_nombre: string | null;
  /**
   * Marca a la que pertenece la sede de esta fabricación (11/12) — hace
   * falta para armar el link de "Volver" con la sede CATÁLOGO de la
   * marca (la que usan Recetas/Insumos/Costeo y aparece en el selector
   * general), ya que `sede_id` puede ser una sede física que solo existe
   * para Fabricaciones (ver `getSedesFisicasOcultas`) y no aparece en ese
   * selector.
   */
  marca_id: string | null;
  subreceta_nombre: string;
  cantidad_preparada: number;
  unidad_codigo: string | null;
  rendimiento_teorico: number | null;
  responsable_nombre: string;
  observacion: string | null;
  /** N° de documento del ERP/Hiopos cargado a mano (11/12), o `null` si no
   * se cargó ninguno. */
  numero_erp: string | null;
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
      "id, fecha, sede_id, subreceta_id, usuario_id, cantidad_preparada, unidad_codigo, rendimiento_teorico, observacion, numero_erp, sedes(nombre, marca_id), subrecetas(nombre), usuarios(nombre)"
    )
    .eq("id", id)
    .single();

  if (error || !data) return null;

  const { data: ingredientes } = await supabase
    .from("fabricaciones_ingredientes")
    .select("tipo_item, nombre_item, unidad_codigo, cantidad_teorica, cantidad_real, orden")
    .eq("fabricacion_id", id)
    .order("orden");

  const sede = data.sedes as unknown as { nombre: string; marca_id: string } | null;
  const subreceta = data.subrecetas as unknown as { nombre: string } | null;
  const usuario = data.usuarios as unknown as { nombre: string } | null;

  const nombres = await resolverNombresConAdmin(
    !subreceta && data.subreceta_id ? [data.subreceta_id as string] : [],
    !usuario && data.usuario_id ? [data.usuario_id as string] : []
  );

  return {
    id: data.id as string,
    fecha: data.fecha as string,
    sede_id: data.sede_id as string,
    sede_nombre: sede?.nombre ?? null,
    marca_id: sede?.marca_id ?? null,
    subreceta_nombre: subreceta?.nombre ?? nombres.subrecetas.get(data.subreceta_id as string) ?? "—",
    cantidad_preparada: Number(data.cantidad_preparada),
    unidad_codigo: data.unidad_codigo as string | null,
    rendimiento_teorico: data.rendimiento_teorico === null ? null : Number(data.rendimiento_teorico),
    responsable_nombre: usuario?.nombre ?? nombres.usuarios.get(data.usuario_id as string) ?? "—",
    observacion: data.observacion as string | null,
    numero_erp: data.numero_erp as string | null,
    ingredientes: (ingredientes ?? []).map((i) => ({
      tipo_item: i.tipo_item as "insumo" | "subreceta",
      nombre_item: i.nombre_item as string,
      unidad_codigo: i.unidad_codigo as string | null,
      cantidad_teorica: Number(i.cantidad_teorica),
      cantidad_real: Number(i.cantidad_real),
    })),
  };
}

/**
 * Margen de tolerancia para la estadística de RENDIMIENTO (16/12, a pedido
 * de Mariluz, a partir de un ejemplo que mandó de "SUB. PASTA ROCOTO"): ver
 * si lo que de verdad se preparó (`cantidad_preparada`) rinde más o menos
 * que lo que la receta promete (`rendimiento_teorico`) — distinto del
 * desvío de INGREDIENTES de arriba (`MARGEN_TOLERANCIA_PCT`), que es otra
 * cosa y usa otro margen. Acá la lógica, confirmada con Mariluz, es de UNA
 * SOLA dirección: VERDE si rindió igual o más que el teórico (con este
 * margen de colchón hacia abajo), ROJO (alerta) solo si cayó más de este
 * margen por DEBAJO del teórico. Rendir de más, por mucho que sea, nunca
 * se marca en rojo con este criterio — ver el comentario de
 * `listarRendimientoPorReceta` sobre un hallazgo relacionado con esto.
 */
export const MARGEN_RENDIMIENTO_PCT = 5;

export type FabricacionConRendimiento = {
  fabricacion_id: string;
  fecha: string;
  cantidad_preparada: number;
  rendimiento_teorico: number;
  unidad_codigo: string | null;
  desviacion_pct: number;
  en_alerta: boolean;
};

export type EstadisticaRendimiento = {
  id: string;
  nombre: string;
  veces: number;
  /** "cocineros distintos" en la vista por receta, "recetas distintas" en la vista por responsable. */
  otrosDistintos: number;
  desviacion_pct: number;
  enAlerta: boolean;
  fabricaciones: FabricacionConRendimiento[];
};

type FilaCrudaRendimiento = {
  fabricacionId: string;
  fecha: string;
  subrecetaId: string;
  subrecetaNombre: string;
  usuarioId: string;
  usuarioNombre: string;
  cantidadPreparada: number;
  rendimientoTeorico: number;
  unidadCodigo: string | null;
};

/**
 * Trae, de la tabla `fabricaciones` directamente (no de
 * `fabricaciones_ingredientes`, que es la base de las estadísticas de
 * consumo de arriba), cada fabricación de la sede con su `cantidad_
 * preparada` y `rendimiento_teorico` — es la base compartida de
 * `listarRendimientoPorReceta` y `listarRendimientoPorResponsable`.
 * `desde`/`hasta` (16/12, a pedido de Mariluz) filtran por `fecha`, en
 * formato ISO (acepta fecha sola, ej. "2026-12-01", o con hora); se dejan
 * opcionales para no romper nada si en el futuro se llama sin rango.
 */
async function obtenerFilasCrudasRendimiento(
  sedeIds: string[],
  desde?: string,
  hasta?: string
): Promise<FilaCrudaRendimiento[]> {
  const supabase = createClient();
  let consulta = supabase
    .from("fabricaciones")
    .select(
      "id, fecha, subreceta_id, usuario_id, cantidad_preparada, rendimiento_teorico, unidad_codigo, subrecetas(nombre), usuarios(nombre)"
    )
    .in("sede_id", sedeIds)
    .not("rendimiento_teorico", "is", null)
    .gt("rendimiento_teorico", 0);

  if (desde) consulta = consulta.gte("fecha", desde);
  if (hasta) consulta = consulta.lte("fecha", hasta);

  const { data, error } = await consulta;
  if (error || !data) return [];

  type FabConJoins = {
    id: string;
    fecha: string;
    subreceta_id: string | null;
    usuario_id: string | null;
    cantidad_preparada: number;
    rendimiento_teorico: number;
    unidad_codigo: string | null;
    subrecetas: { nombre: string } | null;
    usuarios: { nombre: string } | null;
  };

  // Mismo caso de RLS que `obtenerFilasCrudasEstadistica` (14/12): el
  // nombre de la subreceta o del responsable puede venir null aunque la
  // fabricación en sí sea visible.
  const faltanSubreceta = new Set<string>();
  const faltanUsuario = new Set<string>();
  for (const fila of data as unknown as FabConJoins[]) {
    if (fila.subreceta_id && !fila.subrecetas) faltanSubreceta.add(fila.subreceta_id);
    if (fila.usuario_id && !fila.usuarios) faltanUsuario.add(fila.usuario_id);
  }
  const nombres = await resolverNombresConAdmin(Array.from(faltanSubreceta), Array.from(faltanUsuario));

  const filas: FilaCrudaRendimiento[] = [];
  for (const fila of data as unknown as FabConJoins[]) {
    if (!fila.subreceta_id || !fila.usuario_id) continue;
    filas.push({
      fabricacionId: fila.id,
      fecha: fila.fecha,
      subrecetaId: fila.subreceta_id,
      subrecetaNombre: fila.subrecetas?.nombre ?? nombres.subrecetas.get(fila.subreceta_id) ?? "—",
      usuarioId: fila.usuario_id,
      usuarioNombre: fila.usuarios?.nombre ?? nombres.usuarios.get(fila.usuario_id) ?? "—",
      cantidadPreparada: Number(fila.cantidad_preparada),
      rendimientoTeorico: Number(fila.rendimiento_teorico),
      unidadCodigo: fila.unidad_codigo,
    });
  }
  return filas;
}

function construirRendimiento(
  filas: FilaCrudaRendimiento[],
  margenPct: number
): FabricacionConRendimiento[] {
  return filas
    .map((f) => {
      const desviacionPct = ((f.cantidadPreparada - f.rendimientoTeorico) / f.rendimientoTeorico) * 100;
      return {
        fabricacion_id: f.fabricacionId,
        fecha: f.fecha,
        cantidad_preparada: f.cantidadPreparada,
        rendimiento_teorico: f.rendimientoTeorico,
        unidad_codigo: f.unidadCodigo,
        desviacion_pct: desviacionPct,
        en_alerta: desviacionPct < -margenPct,
      };
    })
    .sort((a, b) => a.desviacion_pct - b.desviacion_pct);
}

function promedioRendimiento(fabs: FabricacionConRendimiento[]): number {
  if (fabs.length === 0) return 0;
  return fabs.reduce((acc, f) => acc + f.desviacion_pct, 0) / fabs.length;
}

/**
 * Estadística de RENDIMIENTO por receta (16/12, a pedido de Mariluz — ver
 * el comentario de `MARGEN_RENDIMIENTO_PCT`). HALLAZGO a tener en cuenta,
 * reportado junto con esta función: con los datos de hoy, casi todas las
 * fabricaciones cargadas por el robot de rocoto-malanga rinden MUY por
 * encima del teórico (de +40% a +650%), lo que con este criterio de una
 * sola dirección sale todo en verde — vale la pena que Mariluz revise
 * aparte, con calma, si ese sobre-rendimiento tan grande es normal o es un
 * dato mal cargado; esta estadística no lo decide por ella, solo lo
 * muestra tal cual está guardado.
 */
export async function listarRendimientoPorReceta(
  sedeIds: string[],
  margenPct = MARGEN_RENDIMIENTO_PCT,
  desde?: string,
  hasta?: string
): Promise<EstadisticaRendimiento[]> {
  const filas = await obtenerFilasCrudasRendimiento(sedeIds, desde, hasta);
  const porSubreceta = new Map<
    string,
    { nombre: string; filas: FilaCrudaRendimiento[]; responsables: Set<string> }
  >();
  for (const fila of filas) {
    if (!porSubreceta.has(fila.subrecetaId)) {
      porSubreceta.set(fila.subrecetaId, { nombre: fila.subrecetaNombre, filas: [], responsables: new Set() });
    }
    const grupo = porSubreceta.get(fila.subrecetaId)!;
    grupo.filas.push(fila);
    grupo.responsables.add(fila.usuarioId);
  }

  const resultado: EstadisticaRendimiento[] = [];
  for (const [subrecetaId, grupo] of porSubreceta) {
    const fabs = construirRendimiento(grupo.filas, margenPct);
    const desviacionPromedio = promedioRendimiento(fabs);
    resultado.push({
      id: subrecetaId,
      nombre: grupo.nombre,
      veces: fabs.length,
      otrosDistintos: grupo.responsables.size,
      desviacion_pct: desviacionPromedio,
      enAlerta: desviacionPromedio < -margenPct,
      fabricaciones: fabs,
    });
  }

  resultado.sort((a, b) => a.desviacion_pct - b.desviacion_pct || a.nombre.localeCompare(b.nombre));
  return resultado;
}

/**
 * Igual que `listarRendimientoPorReceta`, pero agrupado por responsable
 * (16/12, a pedido de Mariluz, para poder evaluar también por persona).
 */
export async function listarRendimientoPorResponsable(
  sedeIds: string[],
  margenPct = MARGEN_RENDIMIENTO_PCT,
  desde?: string,
  hasta?: string
): Promise<EstadisticaRendimiento[]> {
  const filas = await obtenerFilasCrudasRendimiento(sedeIds, desde, hasta);
  const porResponsable = new Map<
    string,
    { nombre: string; filas: FilaCrudaRendimiento[]; recetas: Set<string> }
  >();
  for (const fila of filas) {
    if (!porResponsable.has(fila.usuarioId)) {
      porResponsable.set(fila.usuarioId, { nombre: fila.usuarioNombre, filas: [], recetas: new Set() });
    }
    const grupo = porResponsable.get(fila.usuarioId)!;
    grupo.filas.push(fila);
    grupo.recetas.add(fila.subrecetaId);
  }

  const resultado: EstadisticaRendimiento[] = [];
  for (const [usuarioId, grupo] of porResponsable) {
    const fabs = construirRendimiento(grupo.filas, margenPct);
    const desviacionPromedio = promedioRendimiento(fabs);
    resultado.push({
      id: usuarioId,
      nombre: grupo.nombre,
      veces: fabs.length,
      otrosDistintos: grupo.recetas.size,
      desviacion_pct: desviacionPromedio,
      enAlerta: desviacionPromedio < -margenPct,
      fabricaciones: fabs,
    });
  }

  resultado.sort((a, b) => a.desviacion_pct - b.desviacion_pct || a.nombre.localeCompare(b.nombre));
  return resultado;
}
