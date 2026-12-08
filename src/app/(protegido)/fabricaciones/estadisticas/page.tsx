import Link from "next/link";
import { getUsuarioActual, tieneModulo } from "@/lib/auth/usuario-actual";
import { getSedesVisibles, resolverSedeActiva } from "@/lib/data/sedes";
import { listarEstadisticaConsumo } from "@/lib/data/fabricaciones";

const MARGEN_PCT = 10;

const numero = (n: number) =>
  n.toLocaleString("es-CO", { maximumFractionDigits: 2, minimumFractionDigits: 0 });

/**
 * "Estadísticas" de Fabricaciones (07/12, a pedido de Mariluz; ajustado el
 * 08/12 para que la vista principal sea POR RECETA, no por insumo —
 * Mariluz pidió que se vea igual que la pestaña "Recetas" del sistema
 * viejo de Apps Script). Cada receta aparece una sola vez, ordenada de
 * mayor a menor desvío (en valor absoluto), con un único número de
 * "Desvío promedio" — el promedio de los desvíos de todos sus
 * ingredientes — y marcada cuando ese promedio supera el margen de
 * tolerancia (confirmado con Mariluz: no se marca cualquier desvío, solo
 * el que supera ese margen, para no alertar por la merma normal de
 * cocina). El detalle ingrediente por ingrediente queda adentro de cada
 * receta, en una sección que se puede abrir ("Ver detalle por
 * ingrediente"); las recetas con alerta vienen abiertas de entrada. Ver
 * `listarEstadisticaConsumo` en lib/data/fabricaciones.ts.
 */
export default async function EstadisticasFabricacionesPage({
  searchParams,
}: {
  searchParams: { sede?: string };
}) {
  const usuario = await getUsuarioActual();
  if (!usuario) return null;

  if (!tieneModulo(usuario, "fabricaciones")) {
    return (
      <p style={{ color: "var(--muted)" }}>
        No tenés permiso para ver esta pantalla.
      </p>
    );
  }

  const sedesVisibles = await getSedesVisibles();
  const sedeActiva = resolverSedeActiva(usuario, sedesVisibles, searchParams.sede);
  if (!sedeActiva) return <p style={{ color: "var(--muted)" }}>No hay ninguna sede disponible.</p>;

  const estadistica = await listarEstadisticaConsumo(sedeActiva.id, MARGEN_PCT);
  const conAlerta = estadistica.filter((s) => s.tieneAlerta).length;

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="eyebrow">{sedeActiva.marca_nombre} / {sedeActiva.nombre}</p>
        <h1 className="text-xl font-semibold">Fabricaciones · Estadísticas de consumo</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Una fila por receta, ordenadas de mayor a menor desvío: compara el promedio de lo
          realmente usado contra lo que dice el recetario, a través de todas las fabricaciones
          registradas.
        </p>
      </div>

      <div className="flex gap-1">
        <Link href={`/fabricaciones?sede=${sedeActiva.id}`} className="fab-tab">
          Historial
        </Link>
        <span className="fab-tab activo">Estadísticas</span>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            Recetas con fabricaciones
          </p>
          <p className="mt-2 text-3xl font-bold">{estadistica.length}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            Con consumo incrementado (+{MARGEN_PCT}%)
          </p>
          <p className="mt-2 text-3xl font-bold" style={{ color: conAlerta > 0 ? "#B45309" : "var(--ink)" }}>
            {conAlerta}
          </p>
        </div>
      </div>

      {estadistica.length === 0 && (
        <p className="card p-6 text-center text-sm" style={{ color: "var(--muted)" }}>
          Todavía no hay suficientes fabricaciones registradas para calcular esta estadística.
        </p>
      )}

      <div className="flex flex-col gap-3">
        {estadistica.map((s) => (
          <section key={s.subreceta_id} className="card overflow-hidden">
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-sm font-semibold">{s.subreceta_nombre}</p>
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  {s.veces_fabricada} {s.veces_fabricada === 1 ? "fabricación" : "fabricaciones"} ·{" "}
                  {s.ingredientes.length} {s.ingredientes.length === 1 ? "ingrediente" : "ingredientes"}
                </p>
              </div>
              <span
                className={s.tieneAlerta ? "fab-chip-alerta text-base" : "text-base font-semibold"}
                style={s.tieneAlerta ? undefined : { color: "var(--muted)" }}
              >
                {s.desviacion_pct > 0 ? "+" : ""}
                {numero(s.desviacion_pct)}%
              </span>
            </div>
            <details className="border-t" style={{ borderColor: "var(--line)" }} open={s.tieneAlerta}>
              <summary className="cursor-pointer select-none px-4 py-2 text-xs font-semibold" style={{ color: "var(--muted)" }}>
                Ver detalle por ingrediente
              </summary>
              <div className="erp-scroll">
                <table className="erp-table fab-table">
                  <thead>
                    <tr>
                      <th>Ingrediente</th>
                      <th>Unidad</th>
                      <th className="text-right">Promedio teórico</th>
                      <th className="text-right">Promedio real</th>
                      <th className="text-right">Desvío</th>
                      <th className="text-right">Veces fabricado</th>
                    </tr>
                  </thead>
                  <tbody>
                    {s.ingredientes.map((i) => (
                      <tr key={`${i.nombre_item}-${i.unidad_codigo}`}>
                        <td className="font-medium">{i.nombre_item}</td>
                        <td style={{ color: "var(--muted)" }}>{i.unidad_codigo ?? "—"}</td>
                        <td className="whitespace-nowrap text-right font-mono text-xs text-slate-600">
                          {numero(i.promedio_teorico)}
                        </td>
                        <td className="text-right fin-value">{numero(i.promedio_real)}</td>
                        <td className="text-right">
                          {i.alerta ? (
                            <span className="fab-chip-alerta">
                              {i.desviacion_pct > 0 ? "+" : ""}
                              {numero(i.desviacion_pct)}%
                            </span>
                          ) : (
                            <span style={{ color: "var(--muted)" }}>
                              {i.desviacion_pct > 0 ? "+" : ""}
                              {numero(i.desviacion_pct)}%
                            </span>
                          )}
                        </td>
                        <td className="text-right" style={{ color: "var(--muted)" }}>
                          {i.veces}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </details>
          </section>
        ))}
      </div>
    </div>
  );
}
