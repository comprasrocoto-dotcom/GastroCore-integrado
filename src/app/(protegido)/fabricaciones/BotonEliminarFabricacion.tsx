"use client";

import { eliminarFabricacionAction } from "./actions";

/**
 * Botón "Eliminar" para un registro de Fabricaciones (07/12, a pedido de
 * Mariluz). Mismo patrón que `insumos/BotonEliminarInsumo.tsx`: pide
 * confirmación antes de mandar el formulario porque el borrado es
 * permanente (no hay papelera). Solo se renderiza del lado del servidor
 * cuando `puedeEliminarFabricaciones(usuario)` da true — este botón en sí
 * no vuelve a chequear el permiso, la action sí (ver ./actions.ts).
 */
export default function BotonEliminarFabricacion({
  id,
  sedeId,
  etiqueta,
  volverTodas = false,
  className = "fab-btn-eliminar",
}: {
  id: string;
  sedeId: string;
  etiqueta: string;
  /** Si el historial estaba mostrando "todas las marcas juntas" (11/12) al
   * eliminar, volver ahí mismo en vez de perder ese estado. */
  volverTodas?: boolean;
  className?: string;
}) {
  return (
    <form
      action={eliminarFabricacionAction}
      onSubmit={(e) => {
        if (
          !confirm(
            `¿Eliminar la fabricación de "${etiqueta}" de verdad? Esta acción no se puede deshacer.`
          )
        ) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="id" value={id} />
      <input type="hidden" name="sede_id" value={sedeId} />
      {volverTodas && <input type="hidden" name="todas" value="1" />}
      <button type="submit" className={className}>
        Eliminar
      </button>
    </form>
  );
}
