import Link from "next/link";
import { getUsuarioActual, tieneModulo } from "@/lib/auth/usuario-actual";
import { getSedesVisibles, resolverSedeActiva } from "@/lib/data/sedes";
import { listarEvaluaciones, listarNombresCocineros } from "@/lib/data/evaluaciones";
import { ZONA_HORARIA_COLOMBIA } from "@/lib/fecha";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-CO", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: ZONA_HORARIA_COLOMBIA,
  });

function claseChipNivel(nivel: string) {
  if (nivel === "Dominado") return "chip chip-success";
  if (nivel === "En desarrollo") return "chip chip-warning";
  return "chip chip-danger";
}

/**
 * Historial de Evaluaciones (19/12, a pedido de Mariluz) — cada vez que un
 * jefe de cocina evaluó el conocimiento de un cocinero sobre una receta o
 * subreceta. El filtro "Cocinero" sirve como historial individual: elegir
 * un nombre muestra solo sus evaluaciones pasadas, para ver su evolución.
 */
export default async function EvaluacionesPage({
  searchParams,
}: {
  searchParams: { sede?: string; cocinero?: string };
}) {
  const usuario = await getUsuarioActual();
  if (!usuario) return null;

  if (!tieneModulo(usuario, "evaluaciones")) {
    return <p style={{ color: "var(--muted)" }}>No tenés permiso para ver esta pantalla.</p>;
  }

  const sedesVisibles = await getSedesVisibles();
  const sedeActiva = resolverSedeActiva(usuario, sedesVisibles, searchParams.sede);
  if (!sedeActiva) return <p style={{ color: "var(--muted)" }}>No hay ninguna sede disponible.</p>;

  const cocineroFiltro = searchParams.cocinero?.trim() || undefined;
  const [evaluaciones, nombresCocineros] = await Promise.all([
    listarEvaluaciones(sedeActiva.id, cocineroFiltro),
    listarNombresCocineros(sedeActiva.id),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="eyebrow">
            {sedeActiva.marca_nombre} / {sedeActiva.nombre}
          </p>
          <h1 className="text-xl font-semibold">Evaluaciones de conocimiento</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Evaluá cuánto sabe cada cocinero de una receta o subreceta — insumos, cantidades y método de
            preparación — y en qué debería enfocarse.
          </p>
        </div>
        <Link href={`/evaluaciones/nueva?sede=${sedeActiva.id}`} className="btn-primary">
          + Nueva evaluación
        </Link>
      </div>

      <form className="flex flex-wrap items-end gap-3" method="get">
        <input type="hidden" name="sede" value={sedeActiva.id} />
        <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--muted)" }}>
          Cocinero
          <select
            name="cocinero"
            defaultValue={cocineroFiltro ?? ""}
            className="w-56 rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
          >
            <option value="">Todos</option>
            {nombresCocineros.map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </label>
        <button type="submit" className="btn-secondary">
          Filtrar
        </button>
      </form>

      <div className="card overflow-hidden">
        <div className="erp-scroll">
          <table className="erp-table">
            <thead>
              <tr>
                <th>Fecha</th>
                <th>Cocinero</th>
                <th>Receta/Subreceta</th>
                <th className="text-right">Cuestionario</th>
                <th className="text-right">Rúbrica</th>
                <th className="text-right">Total</th>
                <th>Nivel</th>
                <th>Jefe de cocina</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {evaluaciones.map((e) => (
                <tr key={e.id}>
                  <td style={{ color: "var(--muted)" }}>{fecha(e.fecha)}</td>
                  <td className="font-medium">{e.cocinero_nombre}</td>
                  <td>{e.item_nombre}</td>
                  <td className="text-right fin-value">{Math.round(e.puntaje_cuestionario)}%</td>
                  <td className="text-right fin-value">{Math.round(e.puntaje_rubrica)}%</td>
                  <td className="text-right fin-value">{Math.round(e.puntaje_total)}%</td>
                  <td>
                    <span className={claseChipNivel(e.nivel)}>{e.nivel}</span>
                  </td>
                  <td style={{ color: "var(--muted)" }}>{e.evaluador_nombre ?? "—"}</td>
                  <td className="text-right">
                    <Link href={`/evaluaciones/${e.id}?sede=${sedeActiva.id}`} className="fab-btn-ver">
                      Ver
                    </Link>
                  </td>
                </tr>
              ))}
              {evaluaciones.length === 0 && (
                <tr>
                  <td colSpan={9} className="px-4 py-6 text-center text-slate-400">
                    Todavía no hay evaluaciones registradas.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
