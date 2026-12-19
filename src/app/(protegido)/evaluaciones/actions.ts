"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getUsuarioActual, tieneModulo } from "@/lib/auth/usuario-actual";
import {
  obtenerIngredientesDeItem,
  obtenerDistractoresInsumos,
  obtenerFichaTecnicaDeItem,
  calificarCuestionario,
  guardarEvaluacion,
  type IngredienteEvaluable,
  type RespuestaInsumo,
} from "@/lib/data/evaluaciones";
import { RUBRICA_CATEGORIAS, type Rubrica } from "@/lib/evaluaciones-rubrica";

export type EstadoEvaluacion = { error: string | null };

/**
 * La llama directo `EvaluacionForm` (sin pasar por un `<form>`, igual que
 * `BotonIniciarRobot` con `solicitarRobotFabricacionAction`) apenas se
 * elige una receta/subreceta: trae sus insumos reales, algunos distractores
 * de la misma sede (para mezclar en la pregunta de selección múltiple del
 * cuestionario) y el texto de la ficha técnica (referencia para la rúbrica).
 */
export async function obtenerDatosItemAction(
  sedeId: string,
  tipo: "receta" | "subreceta",
  itemId: string
) {
  const usuario = await getUsuarioActual();
  if (!usuario || !tieneModulo(usuario, "evaluaciones")) {
    throw new Error("No tenés permiso para esto.");
  }

  const ingredientes = await obtenerIngredientesDeItem(tipo, itemId);
  const cantidadDistractores = Math.min(6, Math.max(3, ingredientes.length));
  const [distractores, fichaTecnica] = await Promise.all([
    obtenerDistractoresInsumos(
      sedeId,
      ingredientes.map((i) => i.insumo_id),
      cantidadDistractores
    ),
    obtenerFichaTecnicaDeItem(tipo, itemId),
  ]);

  return { ingredientes, distractores, fichaTecnica };
}

/**
 * Guarda una evaluación completa (cuestionario + rúbrica) — la usa
 * `EvaluacionForm`. La calificación del cuestionario se hace acá, del lado
 * del servidor, contra `reales_json` (los insumos reales que ya trajo
 * `obtenerDatosItemAction`) — nunca se confía en un puntaje que mande el
 * navegador.
 */
export async function crearEvaluacionAction(
  _estadoPrevio: EstadoEvaluacion,
  formData: FormData
): Promise<EstadoEvaluacion> {
  const usuario = await getUsuarioActual();
  if (!usuario || !tieneModulo(usuario, "evaluaciones")) {
    return { error: "No tenés permiso para esto." };
  }

  const sedeId = String(formData.get("sede_id") ?? "");
  const tipo = String(formData.get("tipo") ?? "");
  const itemId = String(formData.get("item_id") ?? "");
  const cocineroNombre = String(formData.get("cocinero_nombre") ?? "").trim();

  if (!sedeId || (tipo !== "receta" && tipo !== "subreceta") || !itemId) {
    return { error: "Elegí qué receta o subreceta se evalúa." };
  }
  if (!cocineroNombre) {
    return { error: "Escribí el nombre del cocinero evaluado." };
  }

  let reales: IngredienteEvaluable[];
  let respuestas: RespuestaInsumo[];
  let opcionesMostradas: { insumo_id: string; nombre_item: string; era_real: boolean }[];
  try {
    reales = JSON.parse(String(formData.get("reales_json") ?? "[]"));
    respuestas = JSON.parse(String(formData.get("respuestas_json") ?? "[]"));
    opcionesMostradas = JSON.parse(String(formData.get("opciones_json") ?? "[]"));
  } catch {
    return { error: "No se pudo leer el cuestionario — volvé a elegir la receta/subreceta." };
  }

  let rubrica: Rubrica;
  try {
    rubrica = JSON.parse(String(formData.get("rubrica_json") ?? "{}"));
  } catch {
    return { error: "No se pudo leer la rúbrica." };
  }
  for (const cat of RUBRICA_CATEGORIAS) {
    const valor = rubrica?.[cat.key]?.puntaje;
    if (typeof valor !== "number" || valor < 1 || valor > 5) {
      return { error: `Calificá la categoría "${cat.label}" de la rúbrica (1 a 5) antes de guardar.` };
    }
  }

  const { puntajeInsumos, puntajeCantidades, detalle } = calificarCuestionario(reales, respuestas);
  const observacionesGenerales = String(formData.get("observaciones_generales") ?? "").trim() || null;

  const resultado = await guardarEvaluacion({
    sedeId,
    tipo,
    itemId,
    cocineroNombre,
    evaluadorId: usuario.id,
    cuestionario: { puntajeInsumos, puntajeCantidades, detalle, opcionesMostradas },
    rubrica,
    observacionesGenerales,
  });

  if ("error" in resultado) {
    return { error: resultado.error };
  }

  revalidatePath("/evaluaciones");
  redirect(`/evaluaciones/${resultado.id}?sede=${sedeId}`);
}
