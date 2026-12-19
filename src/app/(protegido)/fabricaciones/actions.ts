"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getUsuarioActual, puedeEliminarFabricaciones, tieneModulo } from "@/lib/auth/usuario-actual";
import {
  crearFabricacionConIngredientes,
  eliminarFabricacion as eliminarFabricacionDB,
  type LineaFabricacion,
} from "@/lib/data/fabricaciones";
import {
  solicitarRobotsFabricacionAhora,
  relanzarFabricacionesAtascadasHiopos,
} from "@/lib/data/robots-fabricacion";

export type EstadoFabricacion = { error: string | null };

function parsearLineas(formData: FormData): LineaFabricacion[] | null {
  try {
    const crudo = JSON.parse(String(formData.get("ingredientes_json") ?? "[]"));
    if (!Array.isArray(crudo)) return [];
    return crudo.map((l) => ({
      tipoItem: l.tipoItem === "subreceta" ? "subreceta" : "insumo",
      insumoId: l.tipoItem === "subreceta" ? null : l.insumoId ? String(l.insumoId) : null,
      subrecetaId: l.tipoItem === "subreceta" ? (l.subrecetaId ? String(l.subrecetaId) : null) : null,
      nombreItem: String(l.nombreItem ?? "—"),
      unidadCodigo: l.unidadCodigo ? String(l.unidadCodigo) : null,
      cantidadTeorica: Number(l.cantidadTeorica) || 0,
      cantidadReal: Number(l.cantidadReal) || 0,
      orden: Number(l.orden) || 0,
    }));
  } catch {
    return null;
  }
}

/**
 * Registra una fabricación (encabezado + detalle de ingredientes) — la usa
 * "Nueva fabricación" (FabricacionForm). El "responsable" se toma del
 * usuario que tiene la sesión iniciada, nunca de un campo que mande el
 * navegador (confirmado con Mariluz el 07/12: no es un campo de texto
 * libre como en el sistema viejo).
 */
export async function crearFabricacion(
  _estadoPrevio: EstadoFabricacion,
  formData: FormData
): Promise<EstadoFabricacion> {
  const usuario = await getUsuarioActual();
  if (!usuario) {
    return { error: "Tu sesión expiró. Volvé a iniciar sesión e intentá de nuevo." };
  }

  const sedeId = String(formData.get("sede_id") ?? "");
  const subrecetaId = String(formData.get("subreceta_id") ?? "");
  const cantidadPreparada = Number(formData.get("cantidad_preparada") ?? NaN);

  if (!sedeId || !subrecetaId) {
    return { error: "Elegí qué subreceta se preparó." };
  }
  if (!Number.isFinite(cantidadPreparada) || cantidadPreparada <= 0) {
    return { error: "Ingresá la cantidad total que se preparó." };
  }

  const observacion = String(formData.get("observacion") ?? "").trim();

  const lineas = parsearLineas(formData);
  if (lineas === null) {
    return { error: "No se pudo leer el detalle de ingredientes." };
  }

  // (11/12, a pedido de Mariluz) La observación solo es obligatoria cuando
  // algún insumo quedó con cantidad real 0 — esta validación tiene que
  // repetirse acá, del lado del servidor, porque el `required` del
  // formulario (FabricacionForm.tsx) es solo una ayuda visual: alguien
  // podría saltarla enviando el formulario igual.
  const algunInsumoEnCero = lineas.some((l) => l.cantidadReal === 0);
  if (algunInsumoEnCero && !observacion) {
    return { error: "Algún insumo quedó en 0: contá en la observación qué pasó." };
  }

  const resultado = await crearFabricacionConIngredientes({
    sedeId,
    subrecetaId,
    usuarioId: usuario.id,
    cantidadPreparada,
    unidadCodigo: String(formData.get("unidad_codigo") ?? "") || null,
    rendimientoTeorico: Number(formData.get("rendimiento_teorico") ?? 0) || null,
    observacion: observacion || null,
    numeroErp: String(formData.get("numero_erp") ?? "").trim() || null,
    lineas,
  });

  if ("error" in resultado) {
    return { error: resultado.error };
  }

  revalidatePath("/fabricaciones");
  redirect(`/fabricaciones/${resultado.id}?sede=${sedeId}`);
}

/**
 * Elimina un registro de fabricación — solo Admin y Chef pueden hacerlo
 * (confirmado con Mariluz el 07/12, ver `puedeEliminarFabricaciones`). La
 * usa `BotonEliminarFabricacion` tanto desde el historial como desde el
 * detalle de una fabricación.
 */
export async function eliminarFabricacionAction(formData: FormData) {
  const usuario = await getUsuarioActual();
  if (!usuario || !puedeEliminarFabricaciones(usuario)) {
    throw new Error("No tenés permiso para eliminar fabricaciones.");
  }

  const id = String(formData.get("id") ?? "");
  const sedeId = String(formData.get("sede_id") ?? "");
  const todas = String(formData.get("todas") ?? "") === "1";
  if (!id) return;

  const resultado = await eliminarFabricacionDB(id);
  if ("error" in resultado) {
    throw new Error(resultado.error);
  }

  revalidatePath("/fabricaciones");
  if (!sedeId) {
    redirect("/fabricaciones");
  }
  redirect(`/fabricaciones?sede=${sedeId}${todas ? "&todas=1" : ""}`);
}

/**
 * "Iniciar Fabricaciones" (16/12, a pedido de Mariluz): le avisa a los
 * robots de Hiopos (vigilante.js, corriendo en las PCs) que revisen AHORA
 * si hay fabricaciones pendientes, igual que el botón "Iniciar" de la
 * página de Pedidos del Banco de Facturas. No registra nada acá mismo:
 * solo deja la señal (tabla "robots") para que el robot la recoja en su
 * próximo ciclo (máximo ~20 segundos después).
 */
export async function solicitarRobotFabricacionAction() {
  const usuario = await getUsuarioActual();
  if (!usuario || !tieneModulo(usuario, "fabricaciones")) {
    throw new Error("No tenés permiso para esto.");
  }
  await solicitarRobotsFabricacionAhora();
  revalidatePath("/fabricaciones");
}

/**
 * "Relanzar atascadas" (19/12, a pedido de Mariluz): las fabricaciones que
 * quedaron en "enviando" por más de 30 min (el robot las tomó pero algo le
 * impidió terminar — login, ERP caído, etc.) vuelven a "pendiente" para que
 * el robot las tome de nuevo en su próximo ciclo, igual que si fueran
 * nuevas. Antes esto solo lo podía hacer el asistente a mano en la base de
 * datos; pide confirmación en pantalla (BotonRelanzarAtascadas.tsx) porque
 * toca datos reales. `sede_ids` viene del mismo listado que ya calculó la
 * página para mostrar el aviso (ver page.tsx) — nunca se recalculan acá para
 * no relanzar sedes distintas a las que el usuario está mirando.
 */
export async function relanzarAtascadasAction(formData: FormData) {
  const usuario = await getUsuarioActual();
  if (!usuario || !tieneModulo(usuario, "fabricaciones")) {
    throw new Error("No tenés permiso para esto.");
  }
  const sedeIds = String(formData.get("sede_ids") ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  const resultado = await relanzarFabricacionesAtascadasHiopos(sedeIds);
  if ("error" in resultado) {
    throw new Error(resultado.error);
  }
  revalidatePath("/fabricaciones");
}
