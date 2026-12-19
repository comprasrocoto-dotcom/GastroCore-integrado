import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * (16/12) Estado de los robots que conectan Fabricaciones con Hiopos — para
 * el botón "Iniciar Fabricaciones" del Historial (mismo espíritu que el
 * botón "Iniciar" de la página de Pedidos del Banco de Facturas). Usa el
 * cliente de service_role porque la tabla "robots" tiene RLS activado sin
 * ninguna política (a propósito: nadie entra ahí salvo por las funciones
 * fabricacion_bot_* o desde el servidor). Nunca se selecciona la columna
 * "llave".
 */
export type EstadoRobotFabricacion = {
  nombre: string;
  activo: boolean;
  ultimoLatidoEn: string | null;
  ultimoEstado: string | null;
  ultimoDetalle: string | null;
  solicitudEn: string | null;
};

export async function listarEstadoRobotsFabricacion(): Promise<EstadoRobotFabricacion[]> {
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return [];
  }
  const { data, error } = await admin
    .from("robots")
    .select("nombre, activo, ultimo_latido_en, ultimo_estado, ultimo_detalle, solicitud_en")
    .like("nombre", "fabricaciones%")
    .order("nombre");
  if (error || !data) return [];
  return data.map((r) => ({
    nombre: r.nombre as string,
    activo: r.activo as boolean,
    ultimoLatidoEn: r.ultimo_latido_en as string | null,
    ultimoEstado: r.ultimo_estado as string | null,
    ultimoDetalle: r.ultimo_detalle as string | null,
    solicitudEn: r.solicitud_en as string | null,
  }));
}

/** Cuántas fabricaciones (en las sedes dadas) todavía no se subieron a Hiopos. */
export async function contarFabricacionesPendientesHiopos(sedeIds: string[]): Promise<number> {
  if (sedeIds.length === 0) return 0;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return 0;
  }
  const { count } = await admin
    .from("fabricaciones")
    .select("id", { count: "exact", head: true })
    .in("sede_id", sedeIds)
    .in("estado_hiopos", ["pendiente", "revision"]);
  return count ?? 0;
}

/**
 * (19/12, a pedido de Mariluz) Cuántas fabricaciones llevan "enviando" sin
 * resolverse hace rato (más de 30 min) — el robot las tomó pero algo le
 * impidió terminar (login, ERP caído, etc.). No se cuentan como
 * "pendientes" arriba porque técnicamente el robot ya las agarró, pero si
 * llevan mucho tiempo así es señal de que el robot necesita revisión, no
 * que ya estén en camino.
 *
 * (19/12, correción el mismo día) La primera versión comparaba contra
 * `hiopos_actualizado_en`, pero el robot REESCRIBE esa columna cada vez
 * que vuelve a intentar (cada ~18 min), aunque la fabricación sea la
 * misma y lleve días sin poder subirse — entonces nunca llegaba a pasar
 * 30 min y el aviso nunca aparecía, por más atascado que estuviera en
 * realidad (se confirmó con datos reales: filas con `creado_en` de hace
 * 3 días, pero `hiopos_actualizado_en` de hace minutos). Ahora se compara
 * contra `creado_en` (la fecha en que se creó la fabricación, que el
 * robot nunca toca), que sí refleja cuánto tiempo real lleva sin subirse.
 */
export async function contarFabricacionesAtascadasHiopos(sedeIds: string[]): Promise<number> {
  if (sedeIds.length === 0) return 0;
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return 0;
  }
  const haceTreintaMin = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const { count } = await admin
    .from("fabricaciones")
    .select("id", { count: "exact", head: true })
    .in("sede_id", sedeIds)
    .eq("estado_hiopos", "enviando")
    .lt("creado_en", haceTreintaMin);
  return count ?? 0;
}

/**
 * (19/12, a pedido de Mariluz) Devuelve a "pendiente" las fabricaciones que
 * llevan atascadas en "enviando" hace más de 30 min — el mismo grupo exacto
 * que cuenta `contarFabricacionesAtascadasHiopos` arriba (mismas sedes,
 * mismo corte de 30 min contra `creado_en`), para no relanzar nada que el
 * aviso de arriba no esté mostrando. Así el robot las vuelve a tomar en su
 * próximo ciclo como si fueran nuevas. Antes esto solo lo podía hacer el
 * asistente a mano con una consulta directa a la base de datos; ahora lo
 * dispara el botón "Relanzar atascadas" del panel (con confirmación en
 * pantalla, ver BotonRelanzarAtascadas.tsx) para que Mariluz no tenga que
 * pedirlo cada vez. No toca `hiopos_intentos` ni `hiopos_error`: quedan
 * como historial de los intentos previos.
 */
export async function relanzarFabricacionesAtascadasHiopos(
  sedeIds: string[]
): Promise<{ ok: true; cantidad: number } | { error: string }> {
  if (sedeIds.length === 0) return { ok: true, cantidad: 0 };
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return { error: "No se pudo conectar con la base de datos." };
  }
  const haceTreintaMin = new Date(Date.now() - 30 * 60 * 1000).toISOString();
  const { data, error } = await admin
    .from("fabricaciones")
    .update({ estado_hiopos: "pendiente" })
    .in("sede_id", sedeIds)
    .eq("estado_hiopos", "enviando")
    .lt("creado_en", haceTreintaMin)
    .select("id");
  if (error) return { error: error.message };
  return { ok: true, cantidad: data?.length ?? 0 };
}

/**
 * Pide que los robots activos revisen AHORA si hay fabricaciones
 * pendientes, sin esperar su ciclo automático (hasta 3 minutos). No
 * registra ni toca ninguna fabricación acá mismo: solo deja la señal para
 * que el robot (vigilante.js, corriendo en la PC) la recoja.
 */
export async function solicitarRobotsFabricacionAhora(): Promise<
  { ok: true } | { error: string }
> {
  let admin;
  try {
    admin = createAdminClient();
  } catch {
    return { error: "No se pudo conectar con la base de datos." };
  }
  const { error } = await admin.rpc("fabricacion_solicitar_ahora");
  if (error) return { error: error.message };
  return { ok: true };
}
