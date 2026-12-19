"use client";

import { relanzarAtascadasAction } from "./actions";

/**
 * Botón "Relanzar atascadas" (19/12, a pedido de Mariluz): devuelve a
 * "pendiente" las fabricaciones que llevan atascadas en "enviando" hace más
 * de 30 min (mismas que cuenta el aviso de arriba), para que el robot las
 * vuelva a tomar en su próximo ciclo. Mismo patrón que
 * BotonEliminarFabricacion.tsx: pide confirmación antes de mandar el
 * formulario porque toca datos reales. Solo se renderiza (del lado del
 * servidor, en page.tsx) cuando hay al menos una atascada.
 */
export default function BotonRelanzarAtascadas({
  sedeIds,
  cantidad,
}: {
  sedeIds: string[];
  cantidad: number;
}) {
  return (
    <form
      action={relanzarAtascadasAction}
      onSubmit={(e) => {
        if (
          !confirm(
            `¿Relanzar ${cantidad} fabricacion${cantidad === 1 ? "" : "es"} atascada${
              cantidad === 1 ? "" : "s"
            }? Vuelven a "pendiente" y el robot las va a intentar subir a Hiopos de nuevo en su próximo ciclo.`
          )
        ) {
          e.preventDefault();
        }
      }}
    >
      <input type="hidden" name="sede_ids" value={sedeIds.join(",")} />
      <button type="submit" className="btn-secondary">
        ↻ Relanzar atascadas
      </button>
    </form>
  );
}
