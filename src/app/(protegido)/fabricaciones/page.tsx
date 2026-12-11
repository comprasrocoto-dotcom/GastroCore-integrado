import Link from "next/link";
import { getUsuarioActual, tieneModulo, puedeEliminarFabricaciones } from "@/lib/auth/usuario-actual";
import { getSedesVisibles, getSedeIdsParaConsultar, resolverSedeActiva } from "@/lib/data/sedes";
import { listarFabricaciones } from "@/lib/data/fabricaciones";
import BotonEliminarFabricacion from "./BotonEliminarFabricacion";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-CO", { dateStyle: "short", timeStyle: "short" });

/**
 * Historial de Fabricaciones (07/12) — reemplaza al "Registro de Recetas"
 * que corría en Apps Script/Google Sheets: mismos tres filtros (fecha,
 * subreceta, responsable) que tenía el sistema viejo. Es solo un registro
 * histórico, no afecta ningún stock — ver lib/data/fabricaciones.ts.
 */
export default async function FabricacionesPage({
  searchParams,
}: {
  searchParams: { sede?: string; desde?: string; hasta?: string; subreceta?: string; responsable?: string };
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

  const sedeIds = await getSedeIdsParaConsultar(sedeActiva);
  const mostrarColumnaSede = sedeIds.length > 1;

  const fabricaciones = await listarFabricaciones(sedeIds, {
    fechaDesde: searchParams.desde,
    fechaHasta: searchParams.hasta,
    subreceta: searchParams.subreceta,
    responsable: searchParams.responsable,
  });

  const puedeEliminar = puedeEliminarFabricaciones(usuario);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="eyebrow">{sedeActiva.marca_nombre} / {sedeActiva.nombre}</p>
          <h1 className="text-xl font-semibold">Fabricaciones · Registro de producción</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Historial de cada vez que se preparó una subreceta, con lo usado realmente de cada
            ingrediente.
          </p>
        </div>
        <Link href={`/fabricaciones/nueva?sede=${sedeActiva.id}`} className="fab-btn-nueva">
          + Nueva fabricación
        </Link>
      </div>

      <div className="flex gap-1">
        <span className="fab-tab activo">Historial</span>
        <Link href={`/fabricaciones/estadisticas?sede=${sedeActiva.id}`} className="fab-tab">
          Estadísticas
        </Link>
        <Link href={`/fabricaciones/asistente?sede=${sedeActiva.id}`} className="fab-tab">
          Asistente
        </Link>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            Mostrando
          </p>
          <p className="mt-2 text-3xl font-bold">{fabricaciones.length}</p>
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-3" method="get">
        <input type="hidden" name="sede" value={sedeActiva.id} />
        <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--muted)" }}>
          Desde
          <input
            type="date"
            name="desde"
            defaultValue={searchParams.desde ?? ""}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--muted)" }}>
          Hasta
          <input
            type="date"
            name="hasta"
            defaultValue={searchParams.hasta ?? ""}
            className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--muted)" }}>
          Subreceta
          <input
            name="subreceta"
            defaultValue={searchParams.subreceta ?? ""}
            placeholder="Buscar por nombre..."
            className="w-48 rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
          />
        </label>
        <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--muted)" }}>
          Responsable
          <input
            name="responsable"
            defaultValue={searchParams.responsable ?? ""}
            placeholder="Buscar por nombre..."
            className="w-48 rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
          />
        </label>
        <button type="submit" className="btn-secondary">Filtrar</button>
      </form>

      <div className="card overflow-hidden">
        <div className="erp-scroll">
          <table className="erp-table fab-table">
            <thead>
              <tr>
                <th>Fecha</th>
                {mostrarColumnaSede && <th>Sede</th>}
                <th>Subreceta</th>
                <th className="text-right">Cantidad preparada</th>
                <th>Responsable</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {fabricaciones.map((f) => (
                <tr key={f.id}>
                  <td style={{ color: "var(--muted)" }}>{fecha(f.fecha)}</td>
                  {mostrarColumnaSede && (
                    <td style={{ color: "var(--muted)" }}>{f.sede_nombre}</td>
                  )}
                  <td className="font-medium">
                    {f.subreceta_nombre} {f.tiene_observacion && <span title="Tiene observación">📝</span>}
                  </td>
                  <td className="text-right fin-value">
                    {f.cantidad_preparada} {f.unidad_codigo ?? ""}
                  </td>
                  <td style={{ color: "var(--muted)" }}>{f.responsable_nombre}</td>
                  <td className="text-right">
                    <div className="flex justify-end gap-2">
                      <Link href={`/fabricaciones/${f.id}?sede=${sedeActiva.id}`} className="fab-btn-ver">
                        Ver
                      </Link>
                      {puedeEliminar && (
                        <BotonEliminarFabricacion id={f.id} sedeId={sedeActiva.id} etiqueta={f.subreceta_nombre} />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {fabricaciones.length === 0 && (
                <tr>
                  <td colSpan={mostrarColumnaSede ? 6 : 5} className="px-4 py-6 text-center text-slate-400">
                    Todavía no hay fabricaciones registradas.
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
