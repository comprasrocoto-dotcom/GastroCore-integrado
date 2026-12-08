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
  className = "fab-btn-eliminar",
}: {
  id: string;
  sedeId: string;
  etiqueta: string;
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
      <button type="submit" className={className}>
        Eliminar
      </button>
    </form>
  );
}
