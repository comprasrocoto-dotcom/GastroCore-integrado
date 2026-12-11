"use client";

import { useRef, useState } from "react";
import InsumoAutocomplete, { type ItemOpt } from "./InsumoAutocomplete";

export type LineaImportada = {
  itemId: string;
  tipoItem: "insumo" | "subreceta";
  unidad: string;
  cantidad: number;
  mermaPct: number; // porcentaje (0-100), igual que el resto del formulario
};

type FilaCsv = {
  articuloCsv: string;
  cantidad: number;
  mermaPct: number;
  /** "Unidades" del archivo (= cantidad real esperada) — solo se usa para
   * avisar si no coincide con lo que da cantidad/merma, nunca se guarda. */
  cantidadRealCsv: number | null;
  /** "" si no hubo coincidencia automática por nombre. */
  itemId: string;
};

function norm(s: string): string {
  return (s || "")
    .toString()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9 ]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

/** Números en formato es-CO: "." como separador de miles, "," como
 * decimal — ej. "2.800" = 2800, "11,62107649" = 11.62107649. */
function parseNumeroEs(s: string): number {
  const limpio = (s ?? "").toString().trim().replace(/\./g, "").replace(",", ".");
  const n = Number(limpio);
  return Number.isFinite(n) ? n : 0;
}

/** Parser simple separado por ";" (formato de exportación de Hiopos/ERP) —
 * no es RFC4180 completo (no maneja comillas con ";" adentro), pero
 * alcanza para este tipo de archivo. */
function parsearCsv(texto: string): string[][] {
  return texto
    .split(/\r?\n/)
    .filter((l) => l.trim() !== "")
    .map((linea) => linea.split(";").map((c) => c.trim()));
}

function num(n: number): string {
  return (n || 0).toLocaleString("es-CO", { maximumFractionDigits: 2 });
}

/**
 * Importador de ingredientes por archivo plano (12/11, a pedido de
 * Mariluz, con el CSV de ejemplo "Componentes.csv" que mandó): extrae
 * Artículo/Unidades Netas/Unidad Medida/% Merma/Unidades de un CSV
 * separado por ";" (export de Hiopos/ERP) y arma las líneas de
 * ingredientes, matcheando cada "Artículo" por nombre exacto contra los
 * insumos/subrecetas ya cargados en el sistema (mismo listado que usa el
 * buscador manual). Antes de agregar nada se previsualiza fila por fila —
 * igual que ya hace el importador de costos de Insumos — y las filas sin
 * coincidencia automática se resuelven a mano o se descartan; nada se
 * guarda todavía acá, solo se agregan como líneas nuevas a la tabla de
 * Ingredientes (se guardan recién cuando se guarda la receta/subreceta
 * completa, como las líneas cargadas a mano).
 */
export default function ImportarIngredientesArchivo({
  items,
  onImportar,
}: {
  items: ItemOpt[];
  onImportar: (lineas: LineaImportada[]) => void;
}) {
  const [abierto, setAbierto] = useState(false);
  const [filas, setFilas] = useState<FilaCsv[]>([]);
  const [nombreArchivo, setNombreArchivo] = useState("");
  const [error, setError] = useState<string | null>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  function alElegirArchivo(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (inputRef.current) inputRef.current.value = "";
    if (!file) return;
    setError(null);
    setNombreArchivo(file.name);

    const reader = new FileReader();
    reader.onload = () => {
      try {
        const texto = String(reader.result ?? "");
        const filasCrudas = parsearCsv(texto);
        if (filasCrudas.length < 2) {
          setError("El archivo no tiene filas de datos.");
          return;
        }
        const encabezado = filasCrudas[0].map((h) => norm(h));
        const idxArticulo = encabezado.findIndex((h) => h.includes("articulo"));
        const idxNetas = encabezado.findIndex((h) => h.includes("unidades netas"));
        const idxMerma = encabezado.findIndex((h) => h.includes("merma"));
        const idxReal = encabezado.findIndex((h) => h === "unidades");

        if (idxArticulo === -1 || idxNetas === -1 || idxMerma === -1) {
          setError(
            'El archivo debe tener las columnas "Artículo", "Unidades Netas" y "% Merma" (separadas por ";").'
          );
          return;
        }

        const procesadas: FilaCsv[] = [];
        for (const fila of filasCrudas.slice(1)) {
          const articulo = (fila[idxArticulo] ?? "").trim();
          if (!articulo) continue; // fila de totales u otra fila vacía
          const cantidad = parseNumeroEs(fila[idxNetas] ?? "0");
          const mermaPct = parseNumeroEs(fila[idxMerma] ?? "0");
          const cantidadRealCsv = idxReal >= 0 ? parseNumeroEs(fila[idxReal] ?? "0") : null;
          const coincidencia = items.find((it) => norm(it.articulo) === norm(articulo));
          procesadas.push({
            articuloCsv: articulo,
            cantidad,
            mermaPct,
            cantidadRealCsv,
            itemId: coincidencia?.id ?? "",
          });
        }

        if (procesadas.length === 0) {
          setError("No se encontró ninguna fila con ingredientes en el archivo.");
          return;
        }
        setFilas(procesadas);
        setAbierto(true);
      } catch {
        setError('No se pudo leer el archivo. Verificá que sea un CSV separado por ";".');
      }
    };
    reader.readAsText(file, "utf-8");
  }

  function elegirItemManual(idx: number, item: ItemOpt) {
    setFilas((p) => p.map((f, i) => (i === idx ? { ...f, itemId: item.id } : f)));
  }

  function quitarFila(idx: number) {
    setFilas((p) => p.filter((_, i) => i !== idx));
  }

  function cerrar() {
    setAbierto(false);
    setFilas([]);
    setNombreArchivo("");
  }

  function confirmar() {
    const lineas: LineaImportada[] = [];
    for (const f of filas) {
      if (!f.itemId) continue; // sin resolver: no se importa
      const item = items.find((it) => it.id === f.itemId);
      if (!item) continue;
      lineas.push({
        itemId: item.id,
        tipoItem: item.tipo_item,
        unidad: item.unidad ?? "",
        cantidad: f.cantidad,
        mermaPct: f.mermaPct,
      });
    }
    onImportar(lineas);
    cerrar();
  }

  const sinResolver = filas.filter((f) => !f.itemId).length;
  const listas = filas.filter((f) => f.itemId).length;

  return (
    <>
      <button
        type="button"
        onClick={() => inputRef.current?.click()}
        className="btn-secondary text-xs"
        title='Cargar ingredientes desde un CSV con columnas Artículo / Unidades Netas / Unidad Medida / % Merma / Unidades'
      >
        📄 Subir archivo plano
      </button>
      <input ref={inputRef} type="file" accept=".csv,text/csv" className="hidden" onChange={alElegirArchivo} />

      {error && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={() => setError(null)}>
          <div className="card w-full max-w-md p-5" onClick={(e) => e.stopPropagation()}>
            <p className="mb-3 text-sm text-red-700">{error}</p>
            <button type="button" onClick={() => setError(null)} className="btn-secondary w-full text-sm">
              Cerrar
            </button>
          </div>
        </div>
      )}

      {abierto && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/40 p-4" onClick={cerrar}>
          <div
            className="card max-h-[85vh] w-full max-w-3xl overflow-y-auto p-5"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="mb-1 flex items-center justify-between">
              <h3 className="font-display text-base font-semibold">Previsualizar importación</h3>
              <button type="button" onClick={cerrar} className="text-slate-400 hover:text-red-600">
                ✕
              </button>
            </div>
            <p className="mb-3 text-xs text-slate-500">
              {nombreArchivo} · {filas.length} fila(s). Revisá cada una antes de agregar — las que no tienen
              coincidencia automática necesitan que elijas el insumo a mano; las que dejes sin elegir no se
              importan.
            </p>
            {sinResolver > 0 && (
              <p className="mb-3 rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs text-amber-700">
                ⚠️ {sinResolver} ingrediente(s) sin coincidencia automática — elegí el insumo o esa fila se va a
                omitir.
              </p>
            )}

            <div className="erp-scroll max-h-[50vh]">
              <table className="erp-table">
                <thead>
                  <tr>
                    <th>Artículo (archivo)</th>
                    <th>Insumo en el sistema</th>
                    <th className="text-right">Cantidad</th>
                    <th className="text-right">% Merma</th>
                    <th className="text-center">Acción</th>
                  </tr>
                </thead>
                <tbody>
                  {filas.map((f, i) => {
                    const item = items.find((it) => it.id === f.itemId);
                    const cantRealEsperada = f.cantidad / (1 - Math.min(Math.max(f.mermaPct, 0), 94.9) / 100);
                    const noCoincideCantReal =
                      f.cantidadRealCsv !== null &&
                      f.cantidadRealCsv > 0 &&
                      Math.abs(cantRealEsperada - f.cantidadRealCsv) / f.cantidadRealCsv > 0.01;
                    return (
                      <tr key={i}>
                        <td className="text-sm">
                          {f.articuloCsv}
                          {noCoincideCantReal && (
                            <span
                              className="ml-1 cursor-help text-amber-500"
                              title={`La "Cant. real" del archivo (${num(
                                f.cantidadRealCsv ?? 0
                              )}) no coincide con cantidad/merma (${num(cantRealEsperada)}). Revisá esta fila.`}
                            >
                              ⚠️
                            </span>
                          )}
                        </td>
                        <td>
                          {item ? (
                            <span className="inline-flex items-center gap-1 rounded-md bg-emerald-50 px-2 py-1 text-xs text-emerald-700">
                              ✓ {item.articulo}
                            </span>
                          ) : (
                            <InsumoAutocomplete
                              value={f.itemId}
                              items={items}
                              onSelect={(it) => elegirItemManual(i, it)}
                              placeholder="Elegí el insumo…"
                            />
                          )}
                        </td>
                        <td className="whitespace-nowrap text-right font-mono text-xs text-slate-600">
                          {num(f.cantidad)}
                        </td>
                        <td className="whitespace-nowrap text-right font-mono text-xs text-slate-600">
                          {num(f.mermaPct)}%
                        </td>
                        <td className="text-center">
                          <button
                            type="button"
                            onClick={() => quitarFila(i)}
                            title="No importar esta fila"
                            className="text-slate-400 hover:text-red-600"
                          >
                            ✕
                          </button>
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>

            <div className="mt-4 flex justify-end gap-2">
              <button type="button" onClick={cerrar} className="btn-secondary text-sm">
                Cancelar
              </button>
              <button type="button" onClick={confirmar} disabled={listas === 0} className="btn-primary text-sm disabled:opacity-50">
                Agregar {listas} ingrediente{listas === 1 ? "" : "s"}
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}
