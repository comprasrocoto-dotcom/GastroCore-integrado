/**
 * Compara el estado de "antes" contra lo que se va a guardar, para que
 * `actualizarRecetaCompleta`/`actualizarSubrecetaCompleta` (recetas|
 * subrecetas/actions.ts) puedan distinguir un guardado que solo tocó la
 * lista de ingredientes de una edición general (22/12/2026, a pedido de
 * Mariluz: así el aviso por correo de un cambio puede mostrar el ícono de
 * chef solo cuando de verdad cambiaron los insumos, y no en cualquier
 * guardado). Antes de este archivo, el formulario de edición (que guarda
 * nombre/rendimiento/ingredientes todos juntos) siempre registraba
 * "edicion" en el historial, sin importar qué había cambiado en realidad.
 */

export type LineaComparable = {
  tipoItem: "insumo" | "subreceta";
  itemId: string;
  cantidad: number;
  unidadCodigo: string | null;
  mermaPct: number;
};

function redondear(n: number): number {
  return Math.round(n * 1e6) / 1e6;
}

function normalizarLineas(lineas: LineaComparable[]): string {
  return lineas
    .map(
      (l) =>
        `${l.tipoItem}:${l.itemId}:${redondear(l.cantidad)}:${l.unidadCodigo ?? ""}:${redondear(l.mermaPct)}`
    )
    .sort()
    .join("|");
}

/** true si la lista de ingredientes cambió: se agregó, se quitó, o alguna
 * línea cambió de cantidad/unidad/merma. El orden no importa. */
export function lineasCambiaron(viejas: LineaComparable[], nuevas: LineaComparable[]): boolean {
  return normalizarLineas(viejas) !== normalizarLineas(nuevas);
}

/** true si dos números "distintos" (con una tolerancia chica para evitar
 * falsos positivos de redondeo de punto flotante). `null` solo es igual a
 * `null`. */
export function numerosDistintos(
  a: number | null,
  b: number | null,
  epsilon = 1e-6
): boolean {
  if (a === null || b === null) return a !== b;
  return Math.abs(a - b) > epsilon;
}
