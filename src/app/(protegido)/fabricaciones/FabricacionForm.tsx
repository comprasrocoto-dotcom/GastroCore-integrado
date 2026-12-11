"use client";

import { useMemo, useState } from "react";
import { useFormState, useFormStatus } from "react-dom";
import { crearFabricacion, type EstadoFabricacion } from "./actions";
import { CampoNumero } from "@/components/CampoNumero";
import SubrecetaAutocomplete from "@/components/SubrecetaAutocomplete";
import GuiaRapidaFabricacion from "./GuiaRapidaFabricacion";
import type { OpcionSubrecetaFabricar, IngredienteTeorico } from "@/lib/data/fabricaciones";
import type { SedeFisica } from "@/lib/data/sedes";

type Linea = IngredienteTeorico & { cantidadReal: number };

function BotonGuardar() {
  const { pending } = useFormStatus();
  return (
    <button type="submit" disabled={pending} className="fab-btn-nueva disabled:opacity-50">
      {pending ? "Guardando…" : "Guardar registro"}
    </button>
  );
}

/**
 * "Nueva fabricación" (07/12) — mismo flujo que tenía "Registro de Recetas"
 * en Apps Script/Google Sheets: elegir una subreceta, ver su receta teórica
 * (lo que dice la receta de cada insumo) e ingresar cuánto se preparó en
 * total y cuánto se usó REALMENTE de cada insumo (incluyendo merma). No
 * escala nada automáticamente: la cantidad teórica que se muestra es la de
 * la receta tal cual, igual que el sistema viejo.
 */
export default function FabricacionForm({
  sedeId,
  usuarioNombre,
  subrecetas,
  ingredientesPorSubreceta,
  sedesFisicas,
}: {
  sedeId: string;
  usuarioNombre: string;
  subrecetas: OpcionSubrecetaFabricar[];
  ingredientesPorSubreceta: Record<string, IngredienteTeorico[]>;
  /**
   * Locales físicos reales de la marca (11/12) donde esta fabricación
   * pudo haberse hecho — ej. Rocoto Laureles/Provenza/Amsterdam. Si viene
   * vacío (el caso normal: una marca = un solo local), no se agrega
   * ningún campo nuevo y la fabricación queda ligada a `sedeId` tal como
   * siempre. Si trae opciones, se vuelve obligatorio elegir una y esa es
   * la que se manda como `sede_id` en vez de la sede "catálogo".
   */
  sedesFisicas: SedeFisica[];
}) {
  const [estado, formAction] = useFormState<EstadoFabricacion, FormData>(crearFabricacion, {
    error: null,
  });

  const [subrecetaId, setSubrecetaId] = useState("");
  const [cantidadPreparada, setCantidadPreparada] = useState(0);
  const [observacion, setObservacion] = useState("");
  const [lineas, setLineas] = useState<Linea[]>([]);
  const [sedeFisicaId, setSedeFisicaId] = useState("");
  const [numeroErp, setNumeroErp] = useState("");
  const [errorLocal, setErrorLocal] = useState<string | null>(null);
  const [mostrarGuia, setMostrarGuia] = useState(false);

  const sedeParaGuardar = sedesFisicas.length > 0 ? sedeFisicaId : sedeId;

  // (11/12, a pedido de Mariluz) La observación solo es obligatoria cuando
  // algún insumo quedó con cantidad real 0 — ya sea porque realmente no se
  // usó nada de ese insumo, o porque se olvidaron de cargarlo (las líneas
  // arrancan en 0 hasta que se editan). En cualquier otro caso queda
  // opcional, como un comentario libre.
  const algunInsumoEnCero = useMemo(() => lineas.some((l) => l.cantidadReal === 0), [lineas]);

  const subrecetaElegida = useMemo(
    () => subrecetas.find((s) => s.id === subrecetaId) ?? null,
    [subrecetas, subrecetaId]
  );

  function elegirSubreceta(item: OpcionSubrecetaFabricar) {
    setSubrecetaId(item.id);
    setCantidadPreparada(0);
    const teoricas = ingredientesPorSubreceta[item.id] ?? [];
    setLineas(teoricas.map((l) => ({ ...l, cantidadReal: 0 })));
  }

  function cambiarCantidadReal(idx: number, n: number) {
    setLineas((prev) => prev.map((l, i) => (i === idx ? { ...l, cantidadReal: n } : l)));
  }

  const ingredientesJson = JSON.stringify(
    lineas.map((l) => ({
      tipoItem: l.tipo_item,
      insumoId: l.insumo_id,
      subrecetaId: l.subreceta_id,
      nombreItem: l.nombre_item,
      unidadCodigo: l.unidad_codigo,
      cantidadTeorica: l.cantidad_teorica,
      cantidadReal: l.cantidadReal,
      orden: l.orden,
    }))
  );

  function alEnviar(e: React.FormEvent<HTMLFormElement>) {
    if (sedesFisicas.length > 0 && !sedeFisicaId) {
      setErrorLocal("Elegí en cuál sede física se hizo esta fabricación.");
      e.preventDefault();
      return;
    }
    if (!subrecetaId) {
      setErrorLocal("Elegí qué subreceta se preparó.");
      e.preventDefault();
      return;
    }
    if (!cantidadPreparada || cantidadPreparada <= 0) {
      setErrorLocal("Ingresá la cantidad total que se preparó.");
      e.preventDefault();
      return;
    }
    if (algunInsumoEnCero && !observacion.trim()) {
      setErrorLocal("Algún insumo quedó en 0: contá en la observación qué pasó.");
      e.preventDefault();
      return;
    }
    setErrorLocal(null);
  }

  return (
    <form action={formAction} onSubmit={alEnviar} className="flex flex-col gap-4">
      <input type="hidden" name="sede_id" value={sedeParaGuardar} />
      <input type="hidden" name="subreceta_id" value={subrecetaId} />
      <input type="hidden" name="cantidad_preparada" value={cantidadPreparada} />
      <input type="hidden" name="unidad_codigo" value={subrecetaElegida?.unidad_codigo ?? ""} />
      <input type="hidden" name="rendimiento_teorico" value={subrecetaElegida?.rendimiento ?? ""} />
      <input type="hidden" name="observacion" value={observacion} />
      <input type="hidden" name="numero_erp" value={numeroErp} />
      <input type="hidden" name="ingredientes_json" value={ingredientesJson} />

      <div className="flex justify-end">
        <button
          type="button"
          onClick={() => setMostrarGuia(true)}
          className="text-sm text-slate-500 hover:underline"
        >
          ℹ️ Guía rápida
        </button>
      </div>

      {mostrarGuia && <GuiaRapidaFabricacion onCerrar={() => setMostrarGuia(false)} />}

      <div className="card grid gap-4 p-5 lg:grid-cols-2">
        {sedesFisicas.length > 0 && (
          <label className="flex flex-col gap-1 lg:col-span-2">
            <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
              Sede física de producción <span style={{ color: "var(--danger)" }}>*</span>
            </span>
            <select
              value={sedeFisicaId}
              onChange={(e) => setSedeFisicaId(e.target.value)}
              required
              className="rounded-md border border-slate-200 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
            >
              <option value="">Selecciona el local donde se hizo...</option>
              {sedesFisicas.map((s) => (
                <option key={s.id} value={s.id}>
                  {s.nombre}
                </option>
              ))}
            </select>
          </label>
        )}

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Subreceta</span>
          <SubrecetaAutocomplete value={subrecetaId} items={subrecetas} onSelect={elegirSubreceta} />
        </label>

        <label className="flex flex-col gap-1">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">Responsable</span>
          <span className="rounded-md border border-slate-200 bg-slate-50 px-2 py-1.5 text-sm text-slate-600">
            {usuarioNombre}
          </span>
        </label>

        <div className="rounded-xl bg-[#F8FAFC] p-3 lg:col-span-2">
          {/* Mismas 5 "fichas" que mostraba el "Registro de Recetas" viejo
              de Apps Script (Referencia/Código/Unidad/Rendimiento/Cantidad
              Preparada) — 11/12, a pedido de Mariluz. */}
          <div className="grid gap-3 sm:grid-cols-5">
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Referencia</p>
              <p className="mt-0.5 font-medium text-ink">{subrecetaElegida?.etiqueta ?? "—"}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Código</p>
              <p className="mt-0.5 font-medium text-ink">{subrecetaElegida?.codigo ?? "—"}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Unidad de medida</p>
              <p className="mt-0.5 font-medium text-ink">{subrecetaElegida?.unidad_codigo ?? "—"}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Rendimiento teórico</p>
              <p className="mt-0.5 font-medium text-ink">{subrecetaElegida?.rendimiento ?? "—"}</p>
            </div>
            <div>
              <p className="text-[10px] font-semibold uppercase tracking-wide text-slate-400">Cantidad preparada</p>
              <CampoNumero
                valor={cantidadPreparada}
                onCambio={setCantidadPreparada}
                decimales={2}
                placeholder="Ej: 1.000,50"
                className="mt-0.5 w-full rounded-md border border-slate-200 bg-white px-2 py-1 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </div>
          </div>
        </div>

        <label className="flex flex-col gap-1 lg:col-span-2">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
            N° de documento en Hiopos / ERP (opcional)
          </span>
          <input
            type="text"
            value={numeroErp}
            onChange={(e) => setNumeroErp(e.target.value)}
            placeholder="Si ya lo cargaste en Hiopos, anotá acá el número..."
            className="rounded-md border border-slate-200 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
          />
        </label>

        <label className="flex flex-col gap-1 lg:col-span-2">
          <span className="text-xs font-medium uppercase tracking-wide text-slate-500">
            Observación {algunInsumoEnCero && <span style={{ color: "var(--danger)" }}>*</span>}
          </span>
          <textarea
            value={observacion}
            onChange={(e) => setObservacion(e.target.value)}
            required={algunInsumoEnCero}
            rows={2}
            placeholder={
              algunInsumoEnCero
                ? "Algún insumo quedó en 0: contá qué pasó (obligatorio)..."
                : "Contá cómo salió la preparación (opcional)..."
            }
            className="rounded-md border border-slate-200 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
          />
        </label>
      </div>

      <div className="fab-comentario">
        <p className="font-semibold">💬 Comentario de la Receta</p>
        <p className="mt-2">
          👨‍🍳 Equipo, deben ingresar la cantidad total de cada ingrediente que salió del
          inventario, incluyendo la merma; es decir, lo que se pierde al pelar, limpiar, cortar o
          manipular el producto.
        </p>
        <p className="mt-2">
          📌 Ejemplo: si toman 1.000 g de papa y después de pelarla quedan 850 g, deben registrar
          los 1.000 g completos.
        </p>
        <p className="mt-2">
          También revisen siempre la unidad de medida: 🔹 g = gramos; 🔹 oz = onzas; 🔹 ml =
          mililitros; 🔹 uds = unidades
        </p>
        <p className="mt-2">
          Como las recetas todavía están en proceso de estandarización, necesitamos que registren
          lo realmente utilizado y no solamente la cantidad indicada en la receta. Ante cualquier
          duda, consulten con el Líder de Cocina o escriban al WhatsApp de Compras e Inventarios:
          📲 3147995183.
        </p>
      </div>

      <div className="card overflow-hidden">
        <div className="erp-scroll">
          <table className="erp-table fab-table">
            <thead>
              <tr>
                <th>Artículo</th>
                <th>Unidad</th>
                <th className="text-right">Cantidad teórica</th>
                <th className="text-right">Cantidad real usada</th>
              </tr>
            </thead>
            <tbody>
              {lineas.map((l, idx) => (
                <tr key={`${l.tipo_item}-${l.insumo_id ?? l.subreceta_id}-${idx}`}>
                  <td className="font-medium">{l.nombre_item}</td>
                  <td style={{ color: "var(--muted)" }}>{l.unidad_codigo ?? "—"}</td>
                  <td className="whitespace-nowrap text-right font-mono text-xs text-slate-600">
                    {l.cantidad_teorica}
                  </td>
                  <td className="text-right">
                    <CampoNumero
                      valor={l.cantidadReal}
                      onCambio={(n) => cambiarCantidadReal(idx, n)}
                      decimales={2}
                      className="w-28 rounded-md border border-slate-200 px-1.5 py-1.5 text-right text-sm outline-none focus:border-[#1E3A5F]"
                    />
                  </td>
                </tr>
              ))}
              {subrecetaId && lineas.length === 0 && (
                <tr>
                  <td colSpan={4} className="px-4 py-6 text-center text-slate-400">
                    Esta subreceta todavía no tiene ingredientes cargados.
                  </td>
                </tr>
              )}
              {!subrecetaId && (
                <tr>
                  <td colSpan={4} className="px-4 py-8 text-center text-sm text-slate-400">
                    Elegí una subreceta arriba para ver su receta.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>

      {(errorLocal || estado.error) && (
        <p className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700" role="alert">
          {errorLocal ?? estado.error}
        </p>
      )}

      <div>
        <BotonGuardar />
      </div>
    </form>
  );
}
