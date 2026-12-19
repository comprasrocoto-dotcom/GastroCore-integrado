"use client";

import { useMemo, useState, useTransition } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { crearEvaluacionAction, obtenerDatosItemAction, type EstadoEvaluacion } from "./actions";
import { RUBRICA_CATEGORIAS, ESCALA_RUBRICA, type RubricaCategoria, type Rubrica } from "@/lib/evaluaciones-rubrica";
import type { ItemEvaluable, IngredienteEvaluable, FichaTecnicaTexto } from "@/lib/data/evaluaciones";

type Opcion = { insumo_id: string; nombre_item: string; era_real: boolean };

const RUBRICA_INICIAL = Object.fromEntries(
  RUBRICA_CATEGORIAS.map((c) => [c.key, { puntaje: 0, observacion: "" }])
) as Rubrica;

function BotonGuardar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="btn-primary disabled:opacity-50">
      {pending ? "Guardando…" : "Guardar evaluación"}
    </button>
  );
}

/**
 * "Nueva evaluación" (19/12, a pedido de Mariluz: página para que los jefes
 * de cocina evalúen el conocimiento de recetas/subrecetas de los
 * cocineros). Combina dos partes en un solo formulario (ver
 * lib/evaluaciones-rubrica.ts para el diseño completo):
 *  1) Cuestionario: lo responde el cocinero acá mismo, en esta pantalla —
 *     marca qué insumos lleva la receta (de una lista que mezcla los reales
 *     con algunos que no lo son) y cuánto de cada uno. Se autocalifica solo
 *     al guardar, del lado del servidor (`calificarCuestionario`).
 *  2) Rúbrica: la llena el jefe de cocina mientras observa/conversa con el
 *     cocinero — 4 categorías de 1 a 5, con la ficha técnica a la vista
 *     como referencia para "Dominio del método de preparación".
 */
export default function EvaluacionForm({ sedeId, items }: { sedeId: string; items: ItemEvaluable[] }) {
  const [estado, formAction] = useFormState<EstadoEvaluacion, FormData>(crearEvaluacionAction, {
    error: null,
  });
  const [, startTransition] = useTransition();

  const [itemKey, setItemKey] = useState("");
  const [cocineroNombre, setCocineroNombre] = useState("");
  const [cargando, setCargando] = useState(false);
  const [opciones, setOpciones] = useState<Opcion[]>([]);
  const [reales, setReales] = useState<IngredienteEvaluable[]>([]);
  const [fichaTecnica, setFichaTecnica] = useState<FichaTecnicaTexto | null>(null);
  const [marcados, setMarcados] = useState<Record<string, boolean>>({});
  const [cantidades, setCantidades] = useState<Record<string, string>>({});
  const [rubrica, setRubrica] = useState<Rubrica>(RUBRICA_INICIAL);
  const [observacionesGenerales, setObservacionesGenerales] = useState("");
  const [errorLocal, setErrorLocal] = useState<string | null>(null);

  const itemElegido = useMemo(() => {
    if (!itemKey) return null;
    const [tipo, id] = itemKey.split(":");
    return items.find((i) => i.tipo === tipo && i.id === id) ?? null;
  }, [itemKey, items]);

  function elegirItem(valor: string) {
    setItemKey(valor);
    setOpciones([]);
    setReales([]);
    setFichaTecnica(null);
    setMarcados({});
    setCantidades({});
    setRubrica(RUBRICA_INICIAL);
    if (!valor) return;

    const [tipo, id] = valor.split(":") as ["receta" | "subreceta", string];
    setCargando(true);
    startTransition(async () => {
      try {
        const datos = await obtenerDatosItemAction(sedeId, tipo, id);
        setReales(datos.ingredientes);
        setFichaTecnica(datos.fichaTecnica);
        const todas: Opcion[] = [
          ...datos.ingredientes.map((i) => ({ insumo_id: i.insumo_id, nombre_item: i.nombre_item, era_real: true })),
          ...datos.distractores.map((d) => ({ insumo_id: d.insumo_id, nombre_item: d.nombre_item, era_real: false })),
        ].sort(() => Math.random() - 0.5);
        setOpciones(todas);
      } finally {
        setCargando(false);
      }
    });
  }

  function alternarMarcado(insumoId: string, marcado: boolean) {
    setMarcados((prev) => ({ ...prev, [insumoId]: marcado }));
  }

  function cambiarCantidad(insumoId: string, valor: string) {
    setCantidades((prev) => ({ ...prev, [insumoId]: valor }));
  }

  function cambiarRubrica(categoria: RubricaCategoria, campo: "puntaje" | "observacion", valor: number | string) {
    setRubrica((prev) => ({ ...prev, [categoria]: { ...prev[categoria], [campo]: valor } }));
  }

  const respuestasJson = JSON.stringify(
    opciones.map((o) => ({
      insumo_id: o.insumo_id,
      marcado: !!marcados[o.insumo_id],
      cantidad: cantidades[o.insumo_id] ? Number(cantidades[o.insumo_id]) : null,
    }))
  );
  const realesJson = JSON.stringify(reales);
  const opcionesJson = JSON.stringify(opciones);
  const rubricaJson = JSON.stringify(rubrica);

  const rubricaCompleta = RUBRICA_CATEGORIAS.every((c) => rubrica[c.key].puntaje > 0);

  function alEnviar(e: React.FormEvent<HTMLFormElement>) {
    if (!itemElegido) {
      setErrorLocal("Elegí qué receta o subreceta se evalúa.");
      e.preventDefault();
      return;
    }
    if (!cocineroNombre.trim()) {
      setErrorLocal("Escribí el nombre del cocinero evaluado.");
      e.preventDefault();
      return;
    }
    if (!rubricaCompleta) {
      setErrorLocal("Calificá las 4 categorías de la rúbrica (1 a 5) antes de guardar.");
      e.preventDefault();
      return;
    }
    setErrorLocal(null);
  }

  return (
    <form action={formAction} onSubmit={alEnviar} className="flex flex-col gap-4">
      <input type="hidden" name="sede_id" value={sedeId} />
      <input type="hidden" name="tipo" value={itemElegido?.tipo ?? ""} />
      <input type="hidden" name="item_id" value={itemElegido?.id ?? ""} />
      <input type="hidden" name="cocinero_nombre" value={cocineroNombre} />
      <input type="hidden" name="respuestas_json" value={respuestasJson} />
      <input type="hidden" name="reales_json" value={realesJson} />
      <input type="hidden" name="opciones_json" value={opcionesJson} />
      <input type="hidden" name="rubrica_json" value={rubricaJson} />
      <input type="hidden" name="observaciones_generales" value={observacionesGenerales} />

      <div className="card grid gap-4 p-5 lg:grid-cols-2">
        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Receta / Subreceta</span>
          <select
            value={itemKey}
            onChange={(e) => elegirItem(e.target.value)}
            className="rounded-md border border-slate-200 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
          >
            <option value="">Elegí una...</option>
            {items.map((i) => (
              <option key={`${i.tipo}:${i.id}`} value={`${i.tipo}:${i.id}`}>
                {i.tipo === "receta" ? "Receta" : "Subreceta"} · {i.nombre}
              </option>
            ))}
          </select>
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Cocinero evaluado</span>
          <input
            type="text"
            value={cocineroNombre}
            onChange={(e) => setCocineroNombre(e.target.value)}
            placeholder="Nombre del cocinero..."
            className="rounded-md border border-slate-200 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
          />
        </label>
      </div>

      {cargando && (
        <p className="text-sm" style={{ color: "var(--muted)" }}>
          Cargando receta…
        </p>
      )}

      {!cargando && itemElegido && opciones.length > 0 && (
        <>
          <div className="card p-5">
            <p className="eyebrow">Parte 1 · Cuestionario (lo responde el cocinero)</p>
            <h2 className="mt-1 text-lg font-semibold">
              ¿Qué insumos lleva esta {itemElegido.tipo === "receta" ? "receta" : "subreceta"} y cuánto de cada uno?
            </h2>
            <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
              Marcá solo los insumos que de verdad lleva, y escribí la cantidad que recordás de cada uno que
              marques. Se autocalifica solo contra la receta real — no hace falta que lo revise el jefe de cocina.
            </p>
            <div className="mt-4 overflow-hidden rounded-lg border" style={{ borderColor: "var(--line)" }}>
              <table className="erp-table">
                <thead>
                  <tr>
                    <th></th>
                    <th>Insumo</th>
                    <th className="text-right">Cantidad</th>
                  </tr>
                </thead>
                <tbody>
                  {opciones.map((o) => (
                    <tr key={o.insumo_id}>
                      <td>
                        <input
                          type="checkbox"
                          checked={!!marcados[o.insumo_id]}
                          onChange={(e) => alternarMarcado(o.insumo_id, e.target.checked)}
                        />
                      </td>
                      <td className="font-medium">{o.nombre_item}</td>
                      <td className="text-right">
                        <input
                          type="number"
                          step="any"
                          disabled={!marcados[o.insumo_id]}
                          value={cantidades[o.insumo_id] ?? ""}
                          onChange={(e) => cambiarCantidad(o.insumo_id, e.target.value)}
                          placeholder="Cantidad..."
                          className="w-28 rounded-md border border-slate-200 px-1.5 py-1 text-right text-sm outline-none focus:border-[#1E3A5F] disabled:bg-slate-50"
                        />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>

          <div className="card p-5">
            <p className="eyebrow">Parte 2 · Rúbrica de observación (la llena el jefe de cocina)</p>
            <h2 className="mt-1 text-lg font-semibold">Mientras el cocinero prepara o explica la receta</h2>

            {fichaTecnica && (fichaTecnica.preparacion || fichaTecnica.emplatado) && (
              <div className="fab-ficha mt-3">
                <p className="fab-ficha-titulo">📋 Ficha técnica (referencia para calificar el método)</p>
                {fichaTecnica.preparacion && (
                  <p className="text-sm">
                    <span className="fab-ficha-label">Preparación: </span>
                    {fichaTecnica.preparacion}
                  </p>
                )}
                {fichaTecnica.emplatado && (
                  <p className="mt-2 text-sm">
                    <span className="fab-ficha-label">Emplatado: </span>
                    {fichaTecnica.emplatado}
                  </p>
                )}
              </div>
            )}

            <div className="mt-4 flex flex-col gap-4">
              {RUBRICA_CATEGORIAS.map((cat) => (
                <div key={cat.key} className="rounded-lg border p-3" style={{ borderColor: "var(--line)" }}>
                  <p className="font-medium">{cat.label}</p>
                  <p className="text-xs" style={{ color: "var(--muted)" }}>
                    {cat.ayuda}
                  </p>
                  <div className="mt-2 flex flex-wrap gap-2">
                    {ESCALA_RUBRICA.map((e) => (
                      <button
                        key={e.valor}
                        type="button"
                        onClick={() => cambiarRubrica(cat.key, "puntaje", e.valor)}
                        className={
                          "rounded-full px-3 py-1 text-xs font-semibold transition-colors " +
                          (rubrica[cat.key].puntaje === e.valor
                            ? "bg-[#1E3A5F] text-white"
                            : "bg-slate-100 text-slate-600 hover:bg-slate-200")
                        }
                      >
                        {e.valor} · {e.etiqueta}
                      </button>
                    ))}
                  </div>
                  <textarea
                    value={rubrica[cat.key].observacion}
                    onChange={(e) => cambiarRubrica(cat.key, "observacion", e.target.value)}
                    rows={2}
                    placeholder="Observación (opcional)..."
                    className="mt-2 w-full rounded-md border border-slate-200 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
                  />
                </div>
              ))}
            </div>
          </div>

          <label className="card flex flex-col gap-1 p-5">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Observaciones generales (opcional)
            </span>
            <textarea
              value={observacionesGenerales}
              onChange={(e) => setObservacionesGenerales(e.target.value)}
              rows={2}
              className="rounded-md border border-slate-200 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
            />
          </label>
        </>
      )}

      {(errorLocal || estado.error) && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {errorLocal ?? estado.error}
        </p>
      )}

      {itemElegido && opciones.length > 0 && (
        <div>
          <BotonGuardar />
        </div>
      )}
    </form>
  );
}
