"use client";

/**
 * Guía rápida para "Nueva fabricación" (11/12, a pedido de Mariluz) —
 * versión adaptada del "GUÍA RÁPIDA PARA COCINA" que tenía el "Registro de
 * Recetas" viejo de Apps Script. No es una copia textual: varios pasos del
 * sistema viejo (abrir un link guardado en una tablet, sede ya escrita y
 * bloqueada) no aplican acá, así que se reescribió pensando en cómo
 * funciona realmente esta pantalla.
 */
export default function GuiaRapidaFabricacion({ onCerrar }: { onCerrar: () => void }) {
  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4"
      onClick={onCerrar}
    >
      <div
        className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-xl bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-3 flex items-center justify-between">
          <h2 className="text-lg font-semibold">Guía rápida para registrar una fabricación</h2>
          <button type="button" onClick={onCerrar} className="text-slate-400 hover:text-slate-600">
            ✕
          </button>
        </div>
        <p className="mb-4 text-sm" style={{ color: "var(--muted)" }}>
          Cada vez que prepares una receta, registrala el mismo día. Son 5 pasos.
        </p>

        <ol className="flex flex-col gap-3">
          <li className="rounded-lg border border-slate-200 p-3">
            <p className="text-sm font-semibold">1. Elegí qué preparaste</p>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
              Buscá la subreceta por su nombre en el campo “Subreceta” y tocala en la lista (no
              basta con escribirla). Tu nombre aparece solo en “Responsable” — no hay que
              escribirlo.
            </p>
          </li>
          <li className="rounded-lg border border-slate-200 p-3">
            <p className="text-sm font-semibold">2. Escribí cuánto preparaste</p>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
              En “Cantidad preparada” poné el total que te salió de la preparación, en la misma
              unidad que diga la receta (gramos, unidades, etc.).
            </p>
          </li>
          <li className="rounded-lg border border-slate-200 p-3">
            <p className="text-sm font-semibold">3. Cargá lo que usaste de cada insumo</p>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
              Frente a cada ingrediente escribí en “Cantidad real usada” lo que de verdad usaste.
              La columna “Cantidad teórica” es solo la guía de la receta, no se cambia. Si no
              usaste un insumo, dejalo en 0 — no lo dejes vacío.
            </p>
          </li>
          <li className="rounded-lg border border-slate-200 p-3">
            <p className="text-sm font-semibold">4. Contá si pasó algo raro</p>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
              Si dejaste algún insumo en 0, la Observación se vuelve obligatoria: contá con tus
              palabras por qué no lo usaste (ej.: “no había laurel, se preparó sin él”). Si todo
              salió normal, la Observación queda opcional.
            </p>
          </li>
          <li className="rounded-lg border border-slate-200 p-3">
            <p className="text-sm font-semibold">5. Guardá y revisá</p>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
              Tocá “Guardar registro” una sola vez y esperá. Si quedó bien, la pantalla te lleva
              directo a la ficha de esa fabricación, con un resumen de lo que se guardó. Si algo
              falta, un mensaje en rojo te dice exactamente qué corregir.
            </p>
          </li>
        </ol>

        <div
          className="mt-4 rounded-lg p-3 text-sm"
          style={{ backgroundColor: "#FFFBEB", color: "#92400E" }}
        >
          <p className="font-semibold">⭐ Regla de oro: el cero siempre se explica</p>
          <p className="mt-1">
            Si algún insumo quedó en 0, el sistema te va a pedir completar la Observación — sin
            esa explicación no te deja guardar.
          </p>
        </div>
      </div>
    </div>
  );
}
