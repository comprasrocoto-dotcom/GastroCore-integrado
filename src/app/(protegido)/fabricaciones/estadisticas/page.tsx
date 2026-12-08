import Link from "next/link";
import { getUsuarioActual, tieneModulo } from "@/lib/auth/usuario-actual";
import { getSedesVisibles, resolverSedeActiva } from "@/lib/data/sedes";
import { listarEstadisticaConsumo, type EstadisticaSubreceta } from "@/lib/data/fabricaciones";

const MARGEN_PCT = 10;
// Umbral para pintar en rojo ("fuerte") en vez de en ámbar ("moderada") — no
// venía definido por Mariluz, así que se usó 3 veces el margen normal como
// criterio simple; si lo quiere distinto, se ajusta acá nomás.
const MARGEN_FUERTE_PCT = MARGEN_PCT * 3;
// Cuántas recetas entran en el gráfico de barras (igual que el "Diagnóstico
// de Recetas" viejo, que tampoco mostraba ahí TODAS las recetas, solo las
// que más se salen de lo normal).
const MAX_BARRAS = 15;

const numero = (n: number) =>
  n.toLocaleString("es-CO", { maximumFractionDigits: 2, minimumFractionDigits: 0 });

const conSigno = (n: number) => `${n > 0 ? "+" : ""}${numero(n)}%`;

function severidad(pct: number): "fuerte" | "moderada" {
  return Math.abs(pct) >= MARGEN_FUERTE_PCT ? "fuerte" : "moderada";
}

function claseChip(pct: number) {
  return severidad(pct) === "fuerte" ? "fab-chip-alerta-fuerte" : "fab-chip-alerta";
}

function colorBarra(pct: number) {
  return severidad(pct) === "fuerte" ? "#DC2626" : "#F59E0B";
}

function direccion(pct: number) {
  return pct > 0 ? "se echa de más" : pct < 0 ? "se echa de menos" : "sin desvío";
}

function pista(pct: number) {
  if (pct > 0) {
    return "Revisá si se está botando mucho producto al limpiarlo, o si la receta pide de menos.";
  }
  if (pct < 0) {
    return "Revisá si las porciones están saliendo pequeñas, o si la receta pide de más.";
  }
  return null;
}

function TablaIngredientes({ s }: { s: EstadisticaSubreceta }) {
  return (
    <details className="border-t" style={{ borderColor: "var(--line)" }}>
      <summary
        className="cursor-pointer select-none px-4 py-2 text-xs font-semibold"
        style={{ color: "var(--muted)" }}
      >
        Ver detalle por ingrediente ({s.ingredientes.length})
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
                    <span className={claseChip(i.desviacion_pct)}>{conSigno(i.desviacion_pct)}</span>
                  ) : (
                    <span style={{ color: "var(--muted)" }}>{conSigno(i.desviacion_pct)}</span>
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
  );
}

/**
 * "Estadísticas" de Fabricaciones (07/12, a pedido de Mariluz; rediseñada
 * el 08/12 para que se parezca al "Diagnóstico de Recetas" del sistema
 * viejo de Apps Script — Mariluz mandó el link de esa pantalla como
 * referencia exacta de cómo la quiere). Por cada subreceta que ya se
 * fabricó al menos una vez, promedia —ingrediente por ingrediente, a
 * través de TODAS sus fabricaciones— la cantidad teórica contra la
 * cantidad real registrada; `desviacion_pct` (ver
 * `listarEstadisticaConsumo` en lib/data/fabricaciones.ts) es el promedio
 * simple de esos desvíos por ingrediente, UN SOLO NÚMERO POR RECETA. Se
 * marca "con alerta" cuando el valor absoluto de ese promedio supera el
 * margen de tolerancia — tanto si se usa de más como si se usa de menos,
 * igual que el sistema viejo — y, dentro de las que tienen alerta, se
 * pinta en rojo ("fuerte") a las que superan 3 veces ese margen y en
 * ámbar ("moderada") al resto (umbral propio, no venía definido). Estas
 * dos pantallas replican lo que mostraba el sistema viejo: un gráfico de
 * barras con las recetas que más se salen de lo normal, y una lista de
 * tarjetas filtrable con el detalle de cada una (cocineros distintos,
 * veces fabricada, y una pista de qué revisar según si el desvío es de
 * más o de menos). Las recetas sin alerta quedan en una sección aparte,
 * colapsada, con el detalle ingrediente por ingrediente siempre
 * disponible para cualquier receta.
 */
export default async function EstadisticasFabricacionesPage({
  searchParams,
}: {
  searchParams: { sede?: string; q?: string };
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
  const alertadas = estadistica.filter((s) => s.tieneAlerta);
  const sinAlerta = estadistica.filter((s) => !s.tieneAlerta);

  const q = (searchParams.q ?? "").trim().toLowerCase();
  const alertadasFiltradas = q
    ? alertadas.filter((s) => s.subreceta_nombre.toLowerCase().includes(q))
    : alertadas;

  const paraGrafico = alertadas.slice(0, MAX_BARRAS);
  const maxAbs = Math.max(1, ...paraGrafico.map((s) => Math.abs(s.desviacion_pct)));

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="eyebrow">{sedeActiva.marca_nombre} / {sedeActiva.nombre}</p>
        <h1 className="text-xl font-semibold">Fabricaciones · Estadísticas de consumo</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Una fila por receta: compara el promedio de lo realmente usado contra lo que dice el
          recetario, a través de todas las fabricaciones registradas, y marca tanto cuando se usa
          de más como cuando se usa de menos.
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
            Con desvío fuera de margen (±{MARGEN_PCT}%)
          </p>
          <p className="mt-2 text-3xl font-bold" style={{ color: alertadas.length > 0 ? "#B45309" : "var(--ink)" }}>
            {alertadas.length}
          </p>
        </div>
      </div>

      {estadistica.length === 0 && (
        <p className="card p-6 text-center text-sm" style={{ color: "var(--muted)" }}>
          Todavía no hay suficientes fabricaciones registradas para calcular esta estadística.
        </p>
      )}

      {estadistica.length > 0 && alertadas.length === 0 && (
        <p className="card p-6 text-center text-sm" style={{ color: "var(--muted)" }}>
          Todas las recetas están dentro del margen de tolerancia (±{MARGEN_PCT}%). Ninguna necesita
          revisión por ahora.
        </p>
      )}

      {paraGrafico.length > 0 && (
        <section className="card p-4">
          <p className="text-sm font-semibold">¿Qué recetas se salen de lo normal?</p>
          <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
            Desvío % (− de menos | + de más), {paraGrafico.length === estadistica.length ? "todas las recetas" : `las ${paraGrafico.length} que más se salen`}.
          </p>
          <div className="mt-4 flex flex-col gap-2">
            {paraGrafico.map((s) => {
              const pct = s.desviacion_pct;
              const ancho = (Math.abs(pct) / maxAbs) * 50;
              const color = colorBarra(pct);
              return (
                <div key={s.subreceta_id} className="grid items-center gap-3" style={{ gridTemplateColumns: "180px 1fr 72px" }}>
                  <p className="truncate text-xs font-medium" title={s.subreceta_nombre}>
                    {s.subreceta_nombre}
                  </p>
                  <div className="relative h-4 overflow-hidden rounded" style={{ backgroundColor: "var(--line)" }}>
                    <div className="absolute inset-y-0" style={{ left: "50%", width: "1px", backgroundColor: "var(--muted)" }} />
                    <div
                      className="absolute inset-y-0 rounded"
                      style={
                        pct >= 0
                          ? { left: "50%", width: `${ancho}%`, backgroundColor: color }
                          : { right: "50%", width: `${ancho}%`, backgroundColor: color }
                      }
                    />
                  </div>
                  <span className="text-right text-xs font-semibold" style={{ color }}>
                    {conSigno(pct)}
                  </span>
                </div>
              );
            })}
          </div>
        </section>
      )}

      {alertadas.length > 0 && (
        <section className="flex flex-col gap-3">
          <div>
            <p className="text-sm font-semibold">Recetas que conviene revisar</p>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Ordenadas de mayor a menor desvío.
            </p>
          </div>

          <form method="get" className="flex items-end gap-3">
            <input type="hidden" name="sede" value={sedeActiva.id} />
            <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--muted)" }}>
              Filtrar receta
              <input
                name="q"
                defaultValue={searchParams.q ?? ""}
                placeholder="Buscar por nombre..."
                className="w-64 rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
              />
            </label>
            <button type="submit" className="btn-secondary">Filtrar</button>
            {q && (
              <Link href={`/fabricaciones/estadisticas?sede=${sedeActiva.id}`} className="text-xs underline" style={{ color: "var(--muted)" }}>
                Limpiar
              </Link>
            )}
          </form>

          <div className="flex flex-col gap-3">
            {alertadasFiltradas.map((s) => (
              <section key={s.subreceta_id} className="card overflow-hidden">
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="text-sm font-semibold">{s.subreceta_nombre}</p>
                    <p className="text-xs" style={{ color: "var(--muted)" }}>
                      {s.responsables_distintos} {s.responsables_distintos === 1 ? "cocinero" : "cocineros"} ·{" "}
                      {s.veces_fabricada} {s.veces_fabricada === 1 ? "vez" : "veces"} · {direccion(s.desviacion_pct)}
                    </p>
                    {pista(s.desviacion_pct) && (
                      <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
                        💡 {pista(s.desviacion_pct)}
                      </p>
                    )}
                  </div>
                  <span className={`${claseChip(s.desviacion_pct)} text-base`}>{conSigno(s.desviacion_pct)}</span>
                </div>
                <TablaIngredientes s={s} />
              </section>
            ))}
            {alertadasFiltradas.length === 0 && (
              <p className="card p-6 text-center text-sm" style={{ color: "var(--muted)" }}>
                Ninguna receta con alerta coincide con &quot;{searchParams.q}&quot;.
              </p>
            )}
          </div>
        </section>
      )}

      {sinAlerta.length > 0 && (
        <details className="card overflow-hidden">
          <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold" style={{ color: "var(--muted)" }}>
            Ver el resto de las recetas, dentro del margen ({sinAlerta.length})
          </summary>
          <div className="flex flex-col" style={{ borderTop: "1px solid var(--line)" }}>
            {sinAlerta.map((s) => (
              <section key={s.subreceta_id} className="border-b" style={{ borderColor: "var(--line)" }}>
                <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
                  <div>
                    <p className="text-sm font-semibold">{s.subreceta_nombre}</p>
                    <p className="text-xs" style={{ color: "var(--muted)" }}>
                      {s.responsables_distintos} {s.responsables_distintos === 1 ? "cocinero" : "cocineros"} ·{" "}
                      {s.veces_fabricada} {s.veces_fabricada === 1 ? "vez" : "veces"}
                    </p>
                  </div>
                  <span className="text-sm font-semibold" style={{ color: "var(--muted)" }}>
                    {conSigno(s.desviacion_pct)}
                  </span>
                </div>
                <TablaIngredientes s={s} />
              </section>
            ))}
          </div>
        </details>
      )}
    </div>
  );
}
