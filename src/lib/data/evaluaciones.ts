import "server-only";
import { createClient } from "@/lib/supabase/server";
import {
  RUBRICA_CATEGORIAS,
  TOLERANCIA_CANTIDAD_PCT,
  calcularNivel,
  calcularFoco,
  type Rubrica,
} from "@/lib/evaluaciones-rubrica";

/**
 * Datos del módulo "Evaluaciones" (19/12, a pedido de Mariluz: "crearles una
 * página de evaluación de conocimiento de las recetas" a los jefes de
 * cocina, para que midan qué saben los cocineros y en qué enfocarlos). Ver
 * `lib/evaluaciones-rubrica.ts` para el diseño completo de la evaluación
 * (cuestionario autocalificado + rúbrica de observación).
 *
 * Por ahora solo se puede evaluar recetas/subrecetas que ya tienen ficha
 * técnica cargada (preparación/emplatado) — confirmado con Mariluz el
 * 19/12: 146 de 825 recetas y 53 de 495 subrecetas la tienen hoy; a medida
 * que se completen más, aparecen solas en el selector.
 */

export type ItemEvaluable = { id: string; tipo: "receta" | "subreceta"; nombre: string };

export async function listarItemsEvaluables(sedeId: string): Promise<ItemEvaluable[]> {
  const supabase = createClient();
  const [{ data: deRecetas }, { data: deSubrecetas }] = await Promise.all([
    supabase
      .from("fichas_tecnicas")
      .select("receta_id, recetas!inner(id, nombre, activo, sede_id)")
      .eq("recetas.sede_id", sedeId)
      .eq("recetas.activo", true),
    supabase
      .from("fichas_tecnicas_subreceta")
      .select("subreceta_id, subrecetas!inner(id, nombre, activo, sede_id)")
      .eq("subrecetas.sede_id", sedeId)
      .eq("subrecetas.activo", true),
  ]);

  const vistos = new Set<string>();
  const items: ItemEvaluable[] = [];
  for (const f of deRecetas ?? []) {
    const r = f.recetas as unknown as { id: string; nombre: string } | null;
    if (r && !vistos.has(`receta-${r.id}`)) {
      vistos.add(`receta-${r.id}`);
      items.push({ id: r.id, tipo: "receta", nombre: r.nombre });
    }
  }
  for (const f of deSubrecetas ?? []) {
    const s = f.subrecetas as unknown as { id: string; nombre: string } | null;
    if (s && !vistos.has(`subreceta-${s.id}`)) {
      vistos.add(`subreceta-${s.id}`);
      items.push({ id: s.id, tipo: "subreceta", nombre: s.nombre });
    }
  }
  items.sort((a, b) => a.nombre.localeCompare(b.nombre));
  return items;
}

export type IngredienteEvaluable = {
  insumo_id: string;
  nombre_item: string;
  unidad_codigo: string | null;
  cantidad_teorica: number;
};

/**
 * Los insumos reales de una receta/subreceta para armar el cuestionario.
 * A propósito solo trae líneas `tipo_item = 'insumo'` (deja afuera las
 * subrecetas-como-ingrediente): así los distractores salen todos de la
 * misma tabla `insumos`, sin mezclar dos catálogos distintos en una sola
 * pregunta de selección múltiple.
 */
export async function obtenerIngredientesDeItem(
  tipo: "receta" | "subreceta",
  itemId: string
): Promise<IngredienteEvaluable[]> {
  const supabase = createClient();
  const columna = tipo === "receta" ? "receta_id" : "subreceta_duena_id";
  const { data, error } = await supabase
    .from("ingredientes_receta")
    .select("insumo_id, cantidad, unidad_codigo, tipo_item, orden, insumos(articulo)")
    .eq(columna, itemId)
    .eq("tipo_item", "insumo")
    .order("orden");

  if (error || !data) return [];
  return data
    .filter((f) => f.insumo_id)
    .map((f) => {
      const insumo = f.insumos as unknown as { articulo: string } | null;
      return {
        insumo_id: f.insumo_id as string,
        nombre_item: insumo?.articulo ?? "—",
        unidad_codigo: f.unidad_codigo as string | null,
        cantidad_teorica: Number(f.cantidad),
      };
    });
}

export type Distractor = { insumo_id: string; nombre_item: string };

/** Insumos de la misma sede que NO son parte de la receta, para mezclar
 * entre las opciones de la pregunta "¿qué insumos lleva?" — si el cocinero
 * marca alguno de estos, resta puntaje en `calificarCuestionario`. */
export async function obtenerDistractoresInsumos(
  sedeId: string,
  excluirIds: string[],
  cantidad: number
): Promise<Distractor[]> {
  const supabase = createClient();
  // Trae un lote y filtra los reales en JS (en vez de un `.not(...,"in",...)`
  // en la consulta) — más simple y sin riesgo de armar mal el filtro con
  // una lista de ids que puede ser larga.
  const { data, error } = await supabase
    .from("insumos")
    .select("id, articulo")
    .eq("sede_id", sedeId)
    .eq("activo", true)
    .limit(400);
  if (error || !data || data.length === 0) return [];

  const excluidos = new Set(excluirIds);
  const candidatos = data.filter((i) => !excluidos.has(i.id as string));
  const barajados = [...candidatos].sort(() => Math.random() - 0.5);
  return barajados.slice(0, cantidad).map((i) => ({ insumo_id: i.id as string, nombre_item: i.articulo as string }));
}

export type FichaTecnicaTexto = {
  preparacion: string | null;
  emplatado: string | null;
  tiempo_min: number | null;
  gramaje_porcion: number | null;
};

/** Texto de la ficha técnica — se muestra al jefe de cocina como referencia
 * mientras llena la rúbrica de "Dominio del método de preparación" (nunca
 * se le muestra al cocinero antes/durante el cuestionario). */
export async function obtenerFichaTecnicaDeItem(
  tipo: "receta" | "subreceta",
  itemId: string
): Promise<FichaTecnicaTexto | null> {
  const supabase = createClient();
  const tabla = tipo === "receta" ? "fichas_tecnicas" : "fichas_tecnicas_subreceta";
  const columna = tipo === "receta" ? "receta_id" : "subreceta_id";
  const { data, error } = await supabase
    .from(tabla)
    .select("preparacion, emplatado, tiempo_min, gramaje_porcion")
    .eq(columna, itemId)
    .order("actualizado_en", { ascending: false })
    .limit(1)
    .maybeSingle();
  if (error || !data) return null;
  return {
    preparacion: (data.preparacion as string | null) ?? null,
    emplatado: (data.emplatado as string | null) ?? null,
    tiempo_min: data.tiempo_min === null ? null : Number(data.tiempo_min),
    gramaje_porcion: data.gramaje_porcion === null ? null : Number(data.gramaje_porcion),
  };
}

export type RespuestaInsumo = { insumo_id: string; marcado: boolean; cantidad: number | null };

export type DetalleCuestionarioInsumo = {
  insumo_id: string;
  nombre_item: string;
  unidad_codigo: string | null;
  cantidad_teorica: number;
  marcado_por_cocinero: boolean;
  cantidad_respondida: number | null;
  dentro_de_tolerancia: boolean;
};

/**
 * Autocalifica el cuestionario comparando lo que respondió el cocinero
 * contra la receta real (nunca al revés — el cocinero no ve esta función).
 *
 * Parte A (qué insumos lleva): acierto = insumo real marcado; error = algo
 * que no es de la receta marcado igual. `puntajeInsumos` resta un error por
 * cada acierto, para que tildar "todo" no dé 100.
 * Parte B (cantidades): solo cuenta sobre los insumos reales que SÍ marcó
 * bien — si la cantidad que puso queda a ±10% (TOLERANCIA_CANTIDAD_PCT) de
 * la cantidad real, suma.
 */
export function calificarCuestionario(
  reales: IngredienteEvaluable[],
  respuestas: RespuestaInsumo[]
): { puntajeInsumos: number; puntajeCantidades: number; detalle: DetalleCuestionarioInsumo[] } {
  const idsReales = new Set(reales.map((r) => r.insumo_id));
  const marcados = respuestas.filter((r) => r.marcado);
  const aciertos = marcados.filter((r) => idsReales.has(r.insumo_id));
  const falsos = marcados.filter((r) => !idsReales.has(r.insumo_id));

  const puntajeInsumos =
    reales.length === 0
      ? 0
      : Math.max(0, Math.min(100, ((aciertos.length - falsos.length) / reales.length) * 100));

  let dentroDeTolerancia = 0;
  const detalle: DetalleCuestionarioInsumo[] = reales.map((real) => {
    const resp = respuestas.find((r) => r.insumo_id === real.insumo_id);
    const marcoBien = !!resp?.marcado;
    const cantidad = resp?.cantidad ?? null;
    const diferenciaPct =
      cantidad === null || real.cantidad_teorica === 0
        ? null
        : Math.abs(cantidad - real.cantidad_teorica) / real.cantidad_teorica;
    const dentroTolerancia = marcoBien && diferenciaPct !== null && diferenciaPct <= TOLERANCIA_CANTIDAD_PCT;
    if (dentroTolerancia) dentroDeTolerancia++;
    return {
      insumo_id: real.insumo_id,
      nombre_item: real.nombre_item,
      unidad_codigo: real.unidad_codigo,
      cantidad_teorica: real.cantidad_teorica,
      marcado_por_cocinero: marcoBien,
      cantidad_respondida: cantidad,
      dentro_de_tolerancia: dentroTolerancia,
    };
  });

  const puntajeCantidades = reales.length === 0 ? 0 : (dentroDeTolerancia / reales.length) * 100;

  return { puntajeInsumos, puntajeCantidades, detalle };
}

export async function guardarEvaluacion(datos: {
  sedeId: string;
  tipo: "receta" | "subreceta";
  itemId: string;
  cocineroNombre: string;
  evaluadorId: string;
  cuestionario: {
    puntajeInsumos: number;
    puntajeCantidades: number;
    detalle: DetalleCuestionarioInsumo[];
    opcionesMostradas: { insumo_id: string; nombre_item: string; era_real: boolean }[];
  };
  rubrica: Rubrica;
  observacionesGenerales: string | null;
}): Promise<{ id: string } | { error: string }> {
  const supabase = createClient();

  const puntajeCuestionario = (datos.cuestionario.puntajeInsumos + datos.cuestionario.puntajeCantidades) / 2;
  const valoresRubrica = RUBRICA_CATEGORIAS.map((c) => datos.rubrica[c.key]?.puntaje ?? 0);
  const puntajeRubrica = (valoresRubrica.reduce((a, b) => a + b, 0) / valoresRubrica.length) * 20;
  const puntajeTotal = (puntajeCuestionario + puntajeRubrica) / 2;
  const nivel = calcularNivel(puntajeTotal);
  const foco = calcularFoco({
    puntajeInsumosQuiz: datos.cuestionario.puntajeInsumos,
    puntajeCantidadesQuiz: datos.cuestionario.puntajeCantidades,
    rubrica: datos.rubrica,
  });

  const { data, error } = await supabase
    .from("evaluaciones_conocimiento")
    .insert({
      sede_id: datos.sedeId,
      tipo_item: datos.tipo,
      receta_id: datos.tipo === "receta" ? datos.itemId : null,
      subreceta_id: datos.tipo === "subreceta" ? datos.itemId : null,
      cocinero_nombre: datos.cocineroNombre,
      evaluador_id: datos.evaluadorId,
      cuestionario: datos.cuestionario,
      puntaje_cuestionario: puntajeCuestionario,
      rubrica: datos.rubrica,
      puntaje_rubrica: puntajeRubrica,
      puntaje_total: puntajeTotal,
      nivel,
      foco_recomendado: `${foco.etiqueta}: ${foco.sugerencia}`,
      observaciones_generales: datos.observacionesGenerales,
    })
    .select("id")
    .single();

  if (error || !data) return { error: error?.message ?? "No se pudo guardar la evaluación." };
  return { id: data.id as string };
}

export type EvaluacionFila = {
  id: string;
  fecha: string;
  cocinero_nombre: string;
  tipo_item: "receta" | "subreceta";
  item_nombre: string;
  puntaje_cuestionario: number;
  puntaje_rubrica: number;
  puntaje_total: number;
  nivel: string;
  foco_recomendado: string | null;
  evaluador_nombre: string | null;
};

export async function listarEvaluaciones(sedeId: string, cocineroNombre?: string): Promise<EvaluacionFila[]> {
  const supabase = createClient();
  let query = supabase
    .from("evaluaciones_conocimiento")
    .select(
      "id, fecha, cocinero_nombre, tipo_item, puntaje_cuestionario, puntaje_rubrica, puntaje_total, nivel, foco_recomendado, recetas(nombre), subrecetas(nombre), usuarios(nombre)"
    )
    .eq("sede_id", sedeId)
    .order("fecha", { ascending: false });
  if (cocineroNombre) query = query.eq("cocinero_nombre", cocineroNombre);

  const { data, error } = await query;
  if (error || !data) return [];
  return data.map((f) => {
    const receta = f.recetas as unknown as { nombre: string } | null;
    const subreceta = f.subrecetas as unknown as { nombre: string } | null;
    const evaluador = f.usuarios as unknown as { nombre: string } | null;
    return {
      id: f.id as string,
      fecha: f.fecha as string,
      cocinero_nombre: f.cocinero_nombre as string,
      tipo_item: f.tipo_item as "receta" | "subreceta",
      item_nombre: receta?.nombre ?? subreceta?.nombre ?? "—",
      puntaje_cuestionario: Number(f.puntaje_cuestionario),
      puntaje_rubrica: Number(f.puntaje_rubrica),
      puntaje_total: Number(f.puntaje_total),
      nivel: f.nivel as string,
      foco_recomendado: f.foco_recomendado as string | null,
      evaluador_nombre: evaluador?.nombre ?? null,
    };
  });
}

export type EvaluacionDetalle = {
  id: string;
  sede_id: string;
  fecha: string;
  cocinero_nombre: string;
  tipo_item: "receta" | "subreceta";
  item_nombre: string;
  puntaje_cuestionario: number;
  puntaje_rubrica: number;
  puntaje_total: number;
  nivel: string;
  foco_recomendado: string | null;
  evaluador_nombre: string | null;
  observaciones_generales: string | null;
  cuestionario: {
    puntajeInsumos: number;
    puntajeCantidades: number;
    detalle: DetalleCuestionarioInsumo[];
    opcionesMostradas: { insumo_id: string; nombre_item: string; era_real: boolean }[];
  };
  rubrica: Rubrica;
};

export async function obtenerEvaluacion(id: string): Promise<EvaluacionDetalle | null> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("evaluaciones_conocimiento")
    .select(
      "id, sede_id, fecha, cocinero_nombre, tipo_item, puntaje_cuestionario, puntaje_rubrica, puntaje_total, nivel, foco_recomendado, observaciones_generales, cuestionario, rubrica, recetas(nombre), subrecetas(nombre), usuarios(nombre)"
    )
    .eq("id", id)
    .single();

  if (error || !data) return null;
  const receta = data.recetas as unknown as { nombre: string } | null;
  const subreceta = data.subrecetas as unknown as { nombre: string } | null;
  const evaluador = data.usuarios as unknown as { nombre: string } | null;

  return {
    id: data.id as string,
    sede_id: data.sede_id as string,
    fecha: data.fecha as string,
    cocinero_nombre: data.cocinero_nombre as string,
    tipo_item: data.tipo_item as "receta" | "subreceta",
    item_nombre: receta?.nombre ?? subreceta?.nombre ?? "—",
    puntaje_cuestionario: Number(data.puntaje_cuestionario),
    puntaje_rubrica: Number(data.puntaje_rubrica),
    puntaje_total: Number(data.puntaje_total),
    nivel: data.nivel as string,
    foco_recomendado: data.foco_recomendado as string | null,
    evaluador_nombre: evaluador?.nombre ?? null,
    observaciones_generales: data.observaciones_generales as string | null,
    cuestionario: data.cuestionario as EvaluacionDetalle["cuestionario"],
    rubrica: data.rubrica as Rubrica,
  };
}

/** Nombres de cocineros ya evaluados en esta sede, para el selector del
 * historial — se guardan como texto libre (no son usuarios del sistema),
 * así que se arman a partir de lo ya cargado, sin catálogo aparte. */
export async function listarNombresCocineros(sedeId: string): Promise<string[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("evaluaciones_conocimiento")
    .select("cocinero_nombre")
    .eq("sede_id", sedeId);
  if (error || !data) return [];
  return Array.from(new Set(data.map((f) => f.cocinero_nombre as string))).sort((a, b) => a.localeCompare(b));
}
