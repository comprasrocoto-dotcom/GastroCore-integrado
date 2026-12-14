import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import type { UsuarioActual } from "@/lib/auth/usuario-actual";

export type SedeConMarca = {
  id: string;
  nombre: string;
  marca_id: string;
  marca_nombre: string;
};

function mapearSedes(
  data: { id: unknown; nombre: unknown; marca_id: unknown; marcas: unknown }[]
): SedeConMarca[] {
  return data.map((fila) => {
    const marca = fila.marcas as unknown as { nombre: string } | null;
    return {
      id: fila.id as string,
      nombre: fila.nombre as string,
      marca_id: fila.marca_id as string,
      marca_nombre: marca?.nombre ?? "",
    };
  });
}

/**
 * Marcas y sedes visibles para el usuario actual, ya filtradas por RLS
 * (sede_aislamiento / marcas_lectura / sedes_lectura) — no hace falta
 * repetir el filtro acá, alcanza con pedirle a Supabase los datos. Desde
 * el 26/10 esto puede traer más de una sede también para un Chef/Lector
 * (antes siempre traía como mucho una), porque sede_visible() ahora
 * revisa la tabla usuario_sedes en vez de una sola sede fija.
 *
 * Primero se pide solo la sede "catálogo" de cada marca
 * (visible_selector_general=true) — es el caso normal, para que el
 * selector general no se llene de sedes físicas de producción que no
 * tienen su propio Recetario/Recetas/Insumos. Pero si eso da vacío (14/12,
 * caso real: empleados como "Malanga", Carlos Mario Salazar, Cesar
 * Augusto, Patricia o "Recetario Bar", a quienes en Usuarios se les asignó
 * directamente una sede física — ej. Malanga Ciudad del Río — y no la
 * sede catálogo de su marca), se usan las sedes físicas que sí puede ver:
 * si no, para esas cuentas nunca habría ninguna sede activa y cualquier
 * pantalla protegida se cortaría en "No hay ninguna sede disponible",
 * aunque tengan permiso de verdad para usar la app.
 */
export async function getSedesVisibles(): Promise<SedeConMarca[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sedes")
    .select("id, nombre, marca_id, marcas(nombre)")
    .eq("activo", true)
    .eq("visible_selector_general", true)
    .order("nombre");

  if (error) return [];
  if (data && data.length > 0) return mapearSedes(data);

  const { data: fisicas, error: errorFisicas } = await supabase
    .from("sedes")
    .select("id, nombre, marca_id, marcas(nombre)")
    .eq("activo", true)
    .eq("visible_selector_general", false)
    .order("nombre");

  if (errorFisicas || !fisicas) return [];
  return mapearSedes(fisicas);
}

/**
 * La sede "catálogo" de una marca (`visible_selector_general = true`,
 * `activo = true`) — la única que tiene Recetas/Subrecetas/Insumos
 * cargados, ver el comentario de `getSedesFisicasOcultas` más abajo. Se
 * usa con el cliente de service_role a propósito: un empleado asignado
 * solo a una sede física por `usuario_sedes` (14/12, caso real: "Malanga",
 * Carlos Mario Salazar, Cesar Augusto, Patricia, "Recetario Bar") no puede
 * leer esa fila por RLS aunque sea de su propia marca (`sedes_lectura`
 * solo amplía a "toda la marca" cuando `usuarios.marca_id` está cargado, y
 * para estas cuentas queda en null). Devuelve `null` si la marca no tiene
 * ninguna sede catálogo activa, o si falta la service_role key.
 */
export async function obtenerSedeCatalogoDeMarca(marcaId: string): Promise<SedeConMarca | null> {
  let adminClient;
  try {
    adminClient = createAdminClient();
  } catch {
    return null;
  }

  const { data, error } = await adminClient
    .from("sedes")
    .select("id, nombre, marca_id, marcas(nombre)")
    .eq("marca_id", marcaId)
    .eq("visible_selector_general", true)
    .eq("activo", true)
    .limit(1)
    .maybeSingle();

  if (error || !data) return null;
  return mapearSedes([data])[0] ?? null;
}

export type SedeFisica = { id: string; nombre: string };

/**
 * Sedes físicas de producción (11/12) que NO aparecen en el selector
 * general de arriba — hoy son los locales reales de Rocoto y Malanga
 * (Laureles, Provenza, Amsterdam, Ciudad del Río), agregados aparte de la
 * sede "catálogo" de cada marca para que Recetas/Insumos/Costeo sigan
 * funcionando exactamente igual que siempre (una sola sede por marca).
 * Solo las usa el selector propio de "Nueva fabricación": si una marca no
 * tiene ninguna (el caso normal, una marca = un solo local), esta función
 * devuelve un arreglo vacío y el formulario no agrega ningún campo nuevo.
 */
export async function getSedesFisicasOcultas(marcaId: string): Promise<SedeFisica[]> {
  const supabase = createClient();
  const { data, error } = await supabase
    .from("sedes")
    .select("id, nombre")
    .eq("marca_id", marcaId)
    .eq("activo", true)
    .eq("punto_fabricacion", true)
    .eq("visible_selector_general", false)
    .order("nombre");

  if (error || !data) return [];

  return data.map((fila) => ({ id: fila.id as string, nombre: fila.nombre as string }));
}

/**
 * Para pantallas que leen/agregan fabricaciones (Historial, Estadísticas,
 * Asistente): qué sede_id hay que incluir en la consulta. Para una marca
 * normal (sin sedes físicas propias) es solo la sede activa, igual que
 * siempre. Para Rocoto/Malanga incluye también sus locales físicos, para
 * que la pantalla de la marca siga mostrando todo junto aunque cada
 * fabricación quede guardada en su sede física real (no en la sede
 * "catálogo"). Se incluye la sede catálogo también por las dudas (nunca
 * está de más, no trae nada si no tiene fabricaciones propias).
 */
export async function getSedeIdsParaConsultar(
  sedeActiva: Pick<SedeConMarca, "id" | "marca_id">
): Promise<string[]> {
  const fisicas = await getSedesFisicasOcultas(sedeActiva.marca_id);
  return fisicas.length > 0 ? [sedeActiva.id, ...fisicas.map((s) => s.id)] : [sedeActiva.id];
}

/**
 * Para el interruptor "Ver todas las marcas juntas" de Historial y
 * Estadísticas (11/12, a pedido de Mariluz) — junta, para CADA marca que
 * el usuario ya puede ver (`sedesVisibles`, ya filtrado por RLS), su sede
 * catálogo más sus sedes físicas propias (igual que `getSedeIdsParaConsultar`,
 * pero para todas las marcas en vez de una sola). No cambia ningún
 * permiso: solo junta en una sola consulta lo que el usuario ya podía ver
 * marca por marca. Recetas/Insumos/Costeo/Fabricaciones (Nueva) no usan
 * esto — siguen funcionando con una sola marca a la vez.
 */
export async function getSedeIdsParaConsultarTodasLasMarcas(
  sedesVisibles: SedeConMarca[]
): Promise<string[]> {
  const unaPorMarca = new Map<string, SedeConMarca>();
  for (const s of sedesVisibles) {
    if (!unaPorMarca.has(s.marca_id)) unaPorMarca.set(s.marca_id, s);
  }
  const listas = await Promise.all(
    Array.from(unaPorMarca.values()).map((s) => getSedeIdsParaConsultar(s))
  );
  return Array.from(new Set(listas.flat()));
}

/**
 * Resuelve cuál es la sede "activa" para la pantalla actual, a partir de
 * las sedes que ya le dejaron ver (sedesVisibles, filtradas por RLS):
 * - Si solo tiene una sede visible (típico de un Chef/Lector con una
 *   sola sede asignada), esa es siempre la activa — el selector del
 *   header ni se muestra en ese caso (ver SelectorSede).
 * - Si tiene varias (Admin de marca, Admin multi-marca, o ahora también
 *   un Chef/Lector/Admin con varias sedes asignadas), se usa la que
 *   venga en el query param `?sede=` si es una de las visibles; si no
 *   hay ninguna válida, se usa la primera.
 *
 * El parámetro `usuario` ya no hace falta para esta cuenta — se deja en
 * la firma para no tener que tocar cada pantalla que la llama.
 */
export function resolverSedeActiva(
  _usuario: Pick<UsuarioActual, "sede_id">,
  sedesVisibles: SedeConMarca[],
  sedeParam: string | undefined
): SedeConMarca | null {
  if (sedesVisibles.length <= 1) {
    return sedesVisibles[0] ?? null;
  }

  if (sedeParam) {
    const encontrada = sedesVisibles.find((s) => s.id === sedeParam);
    if (encontrada) return encontrada;
  }

  return sedesVisibles[0] ?? null;
}
