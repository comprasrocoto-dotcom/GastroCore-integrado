import "server-only";
import { createClient } from "@/lib/supabase/server";
import { MODULOS_DISPONIBLES, type Modulo } from "@/lib/auth/modulos";

/**
 * Antes de los roles reales (27/10) esto era literalmente
 * "Admin" | "Chef" | "Lector" — ahora es el nombre de cualquier fila de
 * `roles`, así que queda como `string`. Admin/Chef/Lector siguen
 * existiendo igual, son solo roles de sistema entre varios posibles.
 */
export type Rol = string;

// Reexportados para no romper los imports existentes que ya apuntan acá
// (ej. usuarios/actions.ts) — la lista en sí vive en ./modulos porque ese
// archivo NO tiene "server-only" y así CrearUsuarioForm/EditarUsuarioForm
// (componentes de cliente) pueden importarla sin arrastrar código de
// servidor al bundle del navegador.
export { MODULOS_DISPONIBLES, type Modulo };

export type UsuarioActual = {
  id: string;
  email: string;
  nombre: string;
  rol: Rol;
  /** Si el rol de este usuario tiene `acceso_total` en `roles` — esto es
   * lo que de verdad define "Admin multi-marca"/"Admin de una marca" (ver
   * esMaestro/esAdminDeMarca), ya no el nombre literal "Admin". */
  accesoTotal: boolean;
  marca_id: string | null;
  sede_id: string | null;
  activo: boolean;
  /** `null` = sin restricciones (ve todas las pantallas, como siempre
   * fue hasta ahora). Un array (aunque esté vacío) restringe la
   * navegación a esos módulos exactos. */
  modulos: string[] | null;
  /** `null` = sin restricción de área. "BAR" o "COCINA" filtra Recetas y
   * Recetario por `familias.centrocosto`, igual que ya hacía la clave
   * compartida del Recetario (ver RecetarioClaveGate) pero atado a la
   * identidad del usuario, sin pedir ninguna clave. */
  area: "BAR" | "COCINA" | null;
};

export async function getUsuarioActual(): Promise<UsuarioActual | null> {
  const supabase = createClient();

  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) return null;

  const { data: usuario, error } = await supabase
    .from("usuarios")
    .select("id, email, nombre, rol, marca_id, sede_id, activo, modulos, area, roles(acceso_total)")
    .eq("id", user.id)
    .single();

  // Un usuario desactivado desde la pantalla "Usuarios" sigue existiendo
  // en Supabase Auth (podría iniciar sesión), pero acá se lo tratamos
  // como si no estuviera logueado — así el Layout protegido lo manda de
  // vuelta a /login en cualquier pantalla, sin tener que tocar nada en
  // Auth. `login/actions.ts` hace la misma revisión antes, para avisarle
  // con un mensaje claro en vez de dejarlo rebotando en silencio.
  if (error || !usuario || !usuario.activo) return null;

  const { roles, ...resto } = usuario as typeof usuario & {
    roles: { acceso_total: boolean } | null;
  };

  return {
    ...resto,
    accesoTotal: roles?.acceso_total ?? false,
  } as UsuarioActual;
}

export function esMaestro(usuario: Pick<UsuarioActual, "marca_id" | "accesoTotal">) {
  return usuario.accesoTotal && usuario.marca_id === null;
}

export function esAdminDeMarca(
  usuario: Pick<UsuarioActual, "marca_id" | "sede_id" | "accesoTotal">
) {
  return (
    usuario.accesoTotal &&
    usuario.marca_id !== null &&
    usuario.sede_id === null
  );
}

/**
 * ¿Puede este usuario ver/usar el módulo `modulo` (ej. "insumos")? El
 * Admin multi-marca siempre ve todo, sin excepción — administra el
 * sistema entero y es quien reparte estos mismos permisos. Para el
 * resto: `modulos === null` significa "sin restricciones" (así quedan
 * todos los usuarios existentes antes de este cambio, sin que nadie
 * pierda acceso a nada); si tiene un array cargado, solo ve lo que está
 * en esa lista.
 *
 * Se usa tanto para filtrar la navegación (HeaderProtegido) como para
 * bloquear la pantalla si alguien escribe la URL directamente (ver los
 * guards al principio de insumos/subrecetas/familias/configuracion).
 */
export function tieneModulo(
  usuario: Pick<UsuarioActual, "marca_id" | "rol" | "modulos" | "accesoTotal">,
  modulo: Modulo
) {
  if (esMaestro(usuario)) return true;
  if (!usuario.modulos) return true;
  return usuario.modulos.includes(modulo);
}

/**
 * ¿Puede este usuario eliminar un registro de Fabricaciones? Mariluz
 * confirmó el 07/12 que solo Admin y Chef pueden hacerlo (a diferencia del
 * resto del módulo, que lo ve cualquiera con "fabricaciones" habilitado) —
 * es un chequeo por nombre de rol, no por `accesoTotal`, porque hoy existe
 * otro rol ("Bartender") con acceso total que no debería poder borrar
 * fabricaciones. "Admin" y "Chef" son roles de sistema protegidos
 * (`es_sistema`): no se pueden borrar ni renombrar desde Configuración, así
 * que este chequeo por nombre es estable.
 */
export function puedeEliminarFabricaciones(usuario: Pick<UsuarioActual, "rol">) {
  return usuario.rol === "Admin" || usuario.rol === "Chef";
}
