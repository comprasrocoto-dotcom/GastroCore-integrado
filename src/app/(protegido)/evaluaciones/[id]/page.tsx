import Link from "next/link";
import { notFound } from "next/navigation";
import { getUsuarioActual, tieneModulo } from "@/lib/auth/usuario-actual";
import { obtenerEvaluacion } from "@/lib/data/evaluaciones";
import { RUBRICA_CATEGORIAS } from "@/lib/evaluaciones-rubrica";
import { ZONA_HORARIA_COLOMBIA } from "@/lib/fecha";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-CO", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: ZONA_HORARIA_COLOMBIA,
  });

/**
 * Detalle de una evaluación (19/12) — resultado completo: puntaje de cada
 * parte, nivel, foco a reforzar sugerido, y el detalle fila por fila del
 * cuestionario + la rúbrica, tal como quedaron guardados al crearla.
 */
export default async function EvaluacionDetallePage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { sede?: string };
}) {
  const usuario = await getUsuarioActual();
  if (!usuario) return null;

  if (!tieneModulo(usuario, "evaluaciones")) {
    return <p style={{ color: "var(--muted)" }}>No tenés permiso para ver esta pantalla.</p>;
  }

  const evaluacion = await obtenerEvaluacion(params.id);
  if (!evaluacion) return notFound();

  const hrefVolver = `/evaluaciones?sede=${searchParams.sede ?? evaluacion.sede_id}`;

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="eyebrow">{fecha(evaluacion.fecha)}</p>
          <h1 className="text-xl font-semibold">
            {evaluacion.cocinero_nombre} · {evaluacion.item_nombre}
          </h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Evaluado por {evaluacion.evaluador_nombre ?? "—"}
          </p>
        </div>
        <Link href={hrefVolver} className="text-sm text-slate-500 hover:underline">
          Volver
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-4">
          <p className="eyebrow">Cuestionario</p>
          <p className="mt-1 text-3xl font-bold">{Math.round(evaluacion.puntaje_cuestionario)}%</p>
        </div>
        <div className="card p-4">
          <p className="eyebrow">Rúbrica</p>
          <p className="mt-1 text-3xl font-bold">{Math.round(evaluacion.puntaje_rubrica)}%</p>
        </div>
        <div className="card p-4">
          <p className="eyebrow">Total · {evaluacion.nivel}</p>
          <p className="mt-1 text-3xl font-bold">{Math.round(evaluacion.puntaje_total)}%</p>
        </div>
      </div>

      {evaluacion.foco_recomendado && (
        <div className="fab-comentario">
          <p className="font-semibold">🎯 Foco a reforzar</p>
          <p className="mt-2">{evaluacion.foco_recomendado}</p>
        </div>
      )}

      <div className="card p-5">
        <p className="eyebrow">Parte 1 · Cuestionario (respondido por el cocinero)</p>
        <div className="mt-3 overflow-hidden rounded-lg border" style={{ borderColor: "var(--line)" }}>
          <table className="erp-table">
            <thead>
              <tr>
                <th>Insumo</th>
                <th>Marcado</th>
                <th className="text-right">Cantidad real</th>
                <th className="text-right">Respondió</th>
                <th>¿Dentro de tolerancia?</th>
              </tr>
            </thead>
            <tbody>
              {evaluacion.cuestionario.detalle.map((d) => (
                <tr key={d.insumo_id}>
                  <td className="font-medium">{d.nombre_item}</td>
                  <td>{d.marcado_por_cocinero ? "Sí" : "No"}</td>
                  <td className="text-right">
                    {d.cantidad_teorica} {d.unidad_codigo ?? ""}
                  </td>
                  <td className="text-right">{d.cantidad_respondida ?? "—"}</td>
                  <td>{d.dentro_de_tolerancia ? "✅" : "—"}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card p-5">
        <p className="eyebrow">Parte 2 · Rúbrica de observación</p>
        <div className="mt-3 flex flex-col gap-3">
          {RUBRICA_CATEGORIAS.map((cat) => (
            <div key={cat.key} className="rounded-lg border p-3" style={{ borderColor: "var(--line)" }}>
              <div className="flex items-center justify-between">
                <p className="font-medium">{cat.label}</p>
                <span className="chip chip-success">{evaluacion.rubrica[cat.key]?.puntaje ?? "—"} / 5</span>
              </div>
              {evaluacion.rubrica[cat.key]?.observacion && (
                <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
                  {evaluacion.rubrica[cat.key].observacion}
                </p>
              )}
            </div>
          ))}
        </div>
      </div>

      {evaluacion.observaciones_generales && (
        <div className="card p-5">
          <p className="eyebrow">Observaciones generales</p>
          <p className="mt-2 text-sm">{evaluacion.observaciones_generales}</p>
        </div>
      )}
    </div>
  );
}
