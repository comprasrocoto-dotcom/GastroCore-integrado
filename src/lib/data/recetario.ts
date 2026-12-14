import "server-only";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { obtenerFichaPorSubreceta } from "./fichas-subrecetas";

export type RecetarioItem = {
  id: string;
  tipo: "receta" | "subreceta";
  nombre: string;
  familia_nombre: string | null;
  centrocosto: string | null;
  rendimiento: number | null;
  unidad_rendimiento_codigo: string | null;
  foto_url: string | null;
  ingredientes_count: number;
  // Null si la receta/subreceta es de esta misma sede. Si no, es el
  // nombre de la sede "catálogo" de la marca de la que se trajo prestada
  // (ver `obtenerSedeCatalogo` más abajo) — para que la tarjeta avise de
  // dónde sale, en vez de parecer propia de acá.
  origenSedeNombre: string | null;
};

export type RecetarioDetalle = {
  id: string;
  tipo: "receta" | "subreceta";
  nombre: string;
  familia_nombre: string | null;
  rendimiento: number | null;
  unidad_rendimiento_codigo: string | null;
  tiempo_min: number | null;
  preparacion: string | null;
  emplatado: string | null;
  notas: string | null;
  foto_url: string | null;
  ingredientes: { descripcion: string; cantidad: number; unidad_codigo: string | null }[];
};

// Cualquier cliente de Supabase sirve acá (el normal, con RLS, o el de
// service_role) — las dos funciones de abajo solo usan `.from(...)`, sin
// depender de nada específico de uno u otro.
type ClienteSupabase = ReturnType<typeof createClient>;

function contarPorId(filas: { [k: string]: unknown }[] | null, campo: string): Map<string, number> {
  const mapa = new Map<string, number>();
  for (const fila of filas ?? []) {
    const id = fila[campo] as string;
    mapa.set(id, (mapa.get(id) ?? 0) + 1);
  }
  return mapa;
}

async function listarRecetasDeSede(
  supabase: ClienteSupabase,
  sedeId: string
): Promise<Omit<RecetarioItem, "origenSedeNombre">[]> {
  const { data: recetas } = await supabase
    .from("recetario_publico")
    .select("receta_id, receta_nombre, familia_nombre, centrocosto, rendimiento, unidad_rendimiento_codigo, foto_url, activo")
    .eq("sede_id", sedeId)
    .eq("activo", true);

  const ids = (recetas ?? []).map((r) => r.receta_id as string);
  const { data: ingredientes } =
    ids.length > 0
      ? await supabase.from("recetario_publico_ingredientes").select("receta_id").in("receta_id", ids)
      : { data: [] };
  const conteo = contarPorId(ingredientes, "receta_id");

  return (recetas ?? []).map((r) => ({
    id: r.receta_id as string,
    tipo: "receta" as const,
    nombre: r.receta_nombre as string,
    familia_nombre: r.familia_nombre as string | null,
    centrocosto: r.centrocosto as string | null,
    rendimiento: r.rendimiento === null ? null : Number(r.rendimiento),
    unidad_rendimiento_codigo: r.unidad_rendimiento_codigo as string | null,
    foto_url: r.foto_url as string | null,
    ingredientes_count: conteo.get(r.receta_id as string) ?? 0,
  }));
}

async function listarSubrecetasDeSede(
  supabase: ClienteSupabase,
  sedeId: string
): Promise<Omit<RecetarioItem, "origenSedeNombre">[]> {
  const { data: subrecetas } = await supabase
    .from("recetario_publico_subrecetas")
    .select("subreceta_id, subreceta_nombre, familia_nombre, centrocosto, rendimiento, unidad_rendimiento_codigo, foto_url, activo")
    .eq("sede_id", sedeId)
    .eq("activo", true);

  const ids = (subrecetas ?? []).map((s) => s.subreceta_id as string);
  const { data: ingredientes } =
    ids.length > 0
      ? await supabase
          .from("recetario_publico_ingredientes_subreceta")
          .select("subreceta_id")
          .in("subreceta_id", ids)
      : { data: [] };
  const conteo = contarPorId(ingredientes, "subreceta_id");

  return (subrecetas ?? []).map((s) => ({
    id: s.subreceta_id as string,
    tipo: "subreceta" as const,
    nombre: s.subreceta_nombre as string,
    familia_nombre: s.familia_nombre as string | null,
    centrocosto: s.centrocosto as string | null,
    rendimiento: s.rendimiento === null ? null : Number(s.rendimiento),
    unidad_rendimiento_codigo: s.unidad_rendimiento_codigo as string | null,
    foto_url: s.foto_url as string | null,
    ingredientes_count: conteo.get(s.subreceta_id as string) ?? 0,
  }));
}

/**
 * La sede "catálogo" de la marca de `sedeId` (si hay una distinta de
 * `sedeId`) — la que tiene `visible_selector_general = true`, igual
 * criterio que ya usa `getSedesFisicasOcultas` en lib/data/sedes.ts para
 * distinguir la sede "de verdad" (Recetas/Insumos/Costeo) de las sedes
 * físicas de producción (Laureles, Provenza, Amsterdam, Ciudad del Río,
 * etc.) que solo registran Fabricaciones.
 *
 * La sede propia (`sedeId`) se lee con el cliente normal: `sede_visible()`
 * ya la deja ver porque está en `usuario_sedes` del usuario. Pero la sede
 * catálogo de al lado NO — `sedes_lectura` solo amplía a "toda la marca"
 * cuando `usuarios.marca_id` está cargado, y para las cuentas que llegan
 * acá (asignadas por `usuario_sedes`, ej. "Malanga", Carlos Mario Salazar,
 * Cesar Augusto, Patricia, "Recetario Bar") esa columna queda en null —
 * así que sin el cliente de service_role esta consulta siempre daría
 * vacío y el Recetario prestado nunca llegaría a mostrarse (14/12).
 */
async function obtenerSedeCatalogo(
  supabase: ClienteSupabase,
  sedeId: string
): Promise<{ id: string; nombre: string } | null> {
  const { data: propia } = await supabase.from("sedes").select("marca_id").eq("id", sedeId).maybeSingle();
  if (!propia) return null;

  let adminClient;
  try {
    adminClient = createAdminClient();
  } catch {
    return null;
  }

  const { data: catalogo } = await adminClient
    .from("sedes")
    .select("id, nombre")
    .eq("marca_id", propia.marca_id as string)
    .eq("visible_selector_general", true)
    .eq("activo", true)
    .neq("id", sedeId)
    .limit(1)
    .maybeSingle();

  if (!catalogo) return null;
  return { id: catalogo.id as string, nombre: catalogo.nombre as string };
}

/**
 * Recetario para cocina: recetas + subrecetas de la sede, sin costos ni
 * precios, listas para armar tarjetas con categoría (familia), Centro de
 * Costo (Bar/Cocina, cuando esté cargado en `familias.centrocosto`) y
 * cantidad de ingredientes. Lee de las vistas `recetario_publico*`
 * (security_invoker = true), así que la RLS de siempre sigue filtrando
 * por sede.
 *
 * 12/12 (reporte de Mariluz: "no me sale nada de recetas" para un
 * usuario de Malanga Ciudad del Río): las sedes físicas de producción no
 * tienen su propio Recetario — las recetas y subrecetas de cada marca
 * viven solo en su sede "catálogo" (ver `obtenerSedeCatalogo`). Así que
 * si esta sede no tiene recetas propias, se muestran las de la sede
 * catálogo de su marca (y lo mismo, por separado, para subrecetas) —
 * confirmado con Mariluz. Esa lectura entre sedes necesita el cliente de
 * service_role porque la RLS no deja ver recetas de otra sede aunque sea
 * de la misma marca; por eso cada tarjeta prestada queda marcada con
 * `origenSedeNombre` (la pantalla le agrega un aviso de dónde sale).
 */
export async function listarRecetario(sedeId: string): Promise<RecetarioItem[]> {
  const supabase = createClient();

  const [recetasPropias, subrecetasPropias] = await Promise.all([
    listarRecetasDeSede(supabase, sedeId),
    listarSubrecetasDeSede(supabase, sedeId),
  ]);

  let recetas: RecetarioItem[] = recetasPropias.map((r) => ({ ...r, origenSedeNombre: null }));
  let subrecetas: RecetarioItem[] = subrecetasPropias.map((s) => ({ ...s, origenSedeNombre: null }));

  if (recetasPropias.length === 0 || subrecetasPropias.length === 0) {
    const catalogo = await obtenerSedeCatalogo(supabase, sedeId);
    if (catalogo) {
      try {
        const adminClient = createAdminClient();
        if (recetasPropias.length === 0) {
          const prestadas = await listarRecetasDeSede(adminClient, catalogo.id);
          recetas = prestadas.map((r) => ({ ...r, origenSedeNombre: catalogo.nombre }));
        }
        if (subrecetasPropias.length === 0) {
          const prestadas = await listarSubrecetasDeSede(adminClient, catalogo.id);
          subrecetas = prestadas.map((s) => ({ ...s, origenSedeNombre: catalogo.nombre }));
        }
      } catch {
        // Sin SUPABASE_SERVICE_ROLE_KEY cargada no se puede traer el
        // Recetario de la sede catálogo — se sigue mostrando lo propio
        // (vacío en este caso) en vez de romper toda la pantalla.
      }
    }
  }

  return [...recetas, ...subrecetas].sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

export async function obtenerDetalleRecetario(
  tipo: "receta" | "subreceta",
  id: string
): Promise<RecetarioDetalle | null> {
  const supabase = createClient();

  if (tipo === "receta") {
    const [{ data: receta }, { data: ingredientes }] = await Promise.all([
      supabase.from("recetario_publico").select("*").eq("receta_id", id).maybeSingle(),
      supabase
        .from("recetario_publico_ingredientes")
        .select("orden, descripcion, cantidad, unidad_codigo")
        .eq("receta_id", id)
        .order("orden"),
    ]);
    // Si la RLS normal no deja ver esta receta es, casi siempre, porque
    // es de la sede catálogo de otra sede física de la misma marca (ver
    // `listarRecetario` arriba) — se reintenta con service_role antes de
    // darla por no encontrada.
    if (!receta) return await obtenerDetalleRecetaConAdmin(id);
    return {
      id: receta.receta_id,
      tipo: "receta",
      nombre: receta.receta_nombre,
      familia_nombre: receta.familia_nombre,
      rendimiento: receta.rendimiento === null ? null : Number(receta.rendimiento),
      unidad_rendimiento_codigo: receta.unidad_rendimiento_codigo,
      tiempo_min: receta.tiempo_min === null ? null : Number(receta.tiempo_min),
      preparacion: receta.preparacion,
      emplatado: receta.emplatado,
      notas: receta.notas,
      foto_url: receta.foto_url,
      ingredientes: (ingredientes ?? []).map((i) => ({
        descripcion: i.descripcion,
        cantidad: Number(i.cantidad),
        unidad_codigo: i.unidad_codigo,
      })),
    };
  }

  const [{ data: subreceta }, { data: ingredientes }, ficha] = await Promise.all([
    supabase.from("recetario_publico_subrecetas").select("*").eq("subreceta_id", id).maybeSingle(),
    supabase
      .from("recetario_publico_ingredientes_subreceta")
      .select("orden, descripcion, cantidad, unidad_codigo")
      .eq("subreceta_id", id)
      .order("orden"),
    // La preparación/paso a paso de una subreceta se carga desde su propia
    // pantalla de edición (/subrecetas/[id]) y se guarda en
    // `fichas_tecnicas_subreceta` (ver `guardarFichaSubreceta` en
    // subrecetas/actions.ts) — hasta esta corrección, el Recetario nunca la
    // leía y siempre mostraba estos campos vacíos (7/12, reporte de
    // Mariluz: "no está saliendo el paso a paso" para subrecetas).
    obtenerFichaPorSubreceta(id),
  ]);
  if (!subreceta) return await obtenerDetalleSubrecetaConAdmin(id);
  return {
    id: subreceta.subreceta_id,
    tipo: "subreceta",
    nombre: subreceta.subreceta_nombre,
    familia_nombre: subreceta.familia_nombre,
    rendimiento: subreceta.rendimiento === null ? null : Number(subreceta.rendimiento),
    unidad_rendimiento_codigo: subreceta.unidad_rendimiento_codigo,
    tiempo_min: ficha?.tiempo_min ?? null,
    preparacion: ficha?.preparacion ?? null,
    emplatado: ficha?.emplatado ?? null,
    notas: ficha?.notas ?? null,
    foto_url: subreceta.foto_url,
    ingredientes: (ingredientes ?? []).map((i) => ({
      descripcion: i.descripcion,
      cantidad: Number(i.cantidad),
      unidad_codigo: i.unidad_codigo,
    })),
  };
}

async function obtenerDetalleRecetaConAdmin(id: string): Promise<RecetarioDetalle | null> {
  let adminClient;
  try {
    adminClient = createAdminClient();
  } catch {
    return null;
  }

  const [{ data: receta }, { data: ingredientes }] = await Promise.all([
    adminClient.from("recetario_publico").select("*").eq("receta_id", id).maybeSingle(),
    adminClient
      .from("recetario_publico_ingredientes")
      .select("orden, descripcion, cantidad, unidad_codigo")
      .eq("receta_id", id)
      .order("orden"),
  ]);
  if (!receta) return null;

  return {
    id: receta.receta_id,
    tipo: "receta",
    nombre: receta.receta_nombre,
    familia_nombre: receta.familia_nombre,
    rendimiento: receta.rendimiento === null ? null : Number(receta.rendimiento),
    unidad_rendimiento_codigo: receta.unidad_rendimiento_codigo,
    tiempo_min: receta.tiempo_min === null ? null : Number(receta.tiempo_min),
    preparacion: receta.preparacion,
    emplatado: receta.emplatado,
    notas: receta.notas,
    foto_url: receta.foto_url,
    ingredientes: (ingredientes ?? []).map((i) => ({
      descripcion: i.descripcion,
      cantidad: Number(i.cantidad),
      unidad_codigo: i.unidad_codigo,
    })),
  };
}

async function obtenerDetalleSubrecetaConAdmin(id: string): Promise<RecetarioDetalle | null> {
  let adminClient;
  try {
    adminClient = createAdminClient();
  } catch {
    return null;
  }

  const [{ data: subreceta }, { data: ingredientes }, ficha] = await Promise.all([
    adminClient.from("recetario_publico_subrecetas").select("*").eq("subreceta_id", id).maybeSingle(),
    adminClient
      .from("recetario_publico_ingredientes_subreceta")
      .select("orden, descripcion, cantidad, unidad_codigo")
      .eq("subreceta_id", id)
      .order("orden"),
    obtenerFichaPorSubreceta(id),
  ]);
  if (!subreceta) return null;

  return {
    id: subreceta.subreceta_id,
    tipo: "subreceta",
    nombre: subreceta.subreceta_nombre,
    familia_nombre: subreceta.familia_nombre,
    rendimiento: subreceta.rendimiento === null ? null : Number(subreceta.rendimiento),
    unidad_rendimiento_codigo: subreceta.unidad_rendimiento_codigo,
    tiempo_min: ficha?.tiempo_min ?? null,
    preparacion: ficha?.preparacion ?? null,
    emplatado: ficha?.emplatado ?? null,
    notas: ficha?.notas ?? null,
    foto_url: subreceta.foto_url,
    ingredientes: (ingredientes ?? []).map((i) => ({
      descripcion: i.descripcion,
      cantidad: Number(i.cantidad),
      unidad_codigo: i.unidad_codigo,
    })),
  };
}
