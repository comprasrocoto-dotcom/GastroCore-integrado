import Link from "next/link";
import { getUsuarioActual, tieneModulo, puedeEliminarFabricaciones } from "@/lib/auth/usuario-actual";
import {
  getSedesVisibles,
  getSedeIdsParaConsultar,
  getSedeIdsParaConsultarTodasLasMarcas,
  resolverSedeActiva,
} from "@/lib/data/sedes";
import { listarFabricaciones } from "@/lib/data/fabricaciones";
import {
  listarEstadoRobotsFabricacion,
  contarFabricacionesPendientesHiopos,
  contarFabricacionesAtascadasHiopos,
} from "@/lib/data/robots-fabricacion";
import { ZONA_HORARIA_COLOMBIA } from "@/lib/fecha";
import BotonEliminarFabricacion from "./BotonEliminarFabricacion";
import BotonIniciarRobot from "./BotonIniciarRobot";
import BotonRelanzarAtascadas from "./BotonRelanzarAtascadas";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-CO", {
    dateStyle: "short",
    timeStyle: "short",
    timeZone: ZONA_HORARIA_COLOMBIA,
  });

const haceCuanto = (iso: string | null) => {
  if (!iso) return null;
  const minutos = Math.round((Date.now() - new Date(iso).getTime()) / 60000);
  if (minutos < 1) return "hace un momento";
  if (minutos < 60) return `hace ${minutos} min`;
  const horas = Math.round(minutos / 60);
  if (horas < 24) return `hace ${horas} h`;
  return fecha(iso);
};

/**
 * Historial de Fabricaciones (07/12) — reemplaza al "Registro de Recetas"
 * que corría en Apps Script/Google Sheets: mismos filtros (fecha,
 * subreceta, responsable) que tenía el sistema viejo, más uno nuevo (26/12,
 * a pedido de Mariluz) para buscar por Documento Hiopos — útil para ubicar
 * rápido una fabricación puntual cuando ya se conoce su número de
 * documento. También tiene (26/12, a pedido de Mariluz) un botón para
 * descargar en Excel lo que se ve en pantalla, respetando los mismos
 * filtros — ver lib/excel/fabricaciones.ts. Es solo un registro histórico,
 * no afecta ningún stock — ver lib/data/fabricaciones.ts.
 */
export default async function FabricacionesPage({
  searchParams,
}: {
  searchParams: {
    sede?: string;
    desde?: string;
    hasta?: string;
    subreceta?: string;
    responsable?: string;
    documento?: string;
    todas?: string;
  };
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

  // (11/12, a pedido de Mariluz) "Ver todas las marcas juntas" — solo tiene
  // sentido si hay más de una marca visible; no cambia ningún permiso, solo
  // junta en una sola consulta lo que el usuario ya podía ver marca por
  // marca. Recetas/Insumos/Costeo/Nueva fabricación no usan esto.
  const puedeVerTodas = sedesVisibles.length > 1;
  const verTodas = puedeVerTodas && searchParams.todas === "1";

  const sedeIds = verTodas
    ? await getSedeIdsParaConsultarTodasLasMarcas(sedesVisibles)
    : await getSedeIdsParaConsultar(sedeActiva);
  const mostrarColumnaSede = sedeIds.length > 1;

  const [fabricaciones, robotsFabricacion, pendientesHiopos, atascadasHiopos] = await Promise.all([
    listarFabricaciones(sedeIds, {
      fechaDesde: searchParams.desde,
      fechaHasta: searchParams.hasta,
      subreceta: searchParams.subreceta,
      responsable: searchParams.responsable,
      documentoHiopos: searchParams.documento,
    }),
    listarEstadoRobotsFabricacion(),
    contarFabricacionesPendientesHiopos(sedeIds),
    contarFabricacionesAtascadasHiopos(sedeIds),
  ]);

  const puedeEliminar = puedeEliminarFabricaciones(usuario);
  const paramsBase = new URLSearchParams();
  if (searchParams.desde) paramsBase.set("desde", searchParams.desde);
  if (searchParams.hasta) paramsBase.set("hasta", searchParams.hasta);
  if (searchParams.subreceta) paramsBase.set("subreceta", searchParams.subreceta);
  if (searchParams.responsable) paramsBase.set("responsable", searchParams.responsable);
  if (searchParams.documento) paramsBase.set("documento", searchParams.documento);
  const paramsConTodas = new URLSearchParams(paramsBase);
  paramsConTodas.set("sede", sedeActiva.id);
  paramsConTodas.set("todas", "1");
  const paramsSinTodas = new URLSearchParams(paramsBase);
  paramsSinTodas.set("sede", sedeActiva.id);

  const paramsSedeYTodas = new URLSearchParams({ sede: sedeActiva.id });
  if (verTodas) paramsSedeYTodas.set("todas", "1");
  const hrefEstadisticas = `/fabricaciones/estadisticas?${paramsSedeYTodas.toString()}`;
  const hrefVer = (id: string) => `/fabricaciones/${id}?${paramsSedeYTodas.toString()}`;

  // (26/12, a pedido de Mariluz) Mismos filtros que ya están aplicados en
  // pantalla, para que el Excel descargado traiga exactamente lo que se ve.
  const paramsDescarga = new URLSearchParams(paramsBase);
  paramsDescarga.set("sede", sedeActiva.id);
  if (verTodas) paramsDescarga.set("todas", "1");
  const urlDescarga = `/fabricaciones/exportar/descargar?${paramsDescarga.toString()}`;

  const robotsActivos = robotsFabricacion.filter((r) => r.activo);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-center justify-between">
        <div>
          <p className="eyebrow">{verTodas ? "Todas las marcas" : `${sedeActiva.marca_nombre} / ${sedeActiva.nombre}`}</p>
          <h1 className="text-xl font-semibold">Fabricaciones · Registro de producción</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Historial de cada vez que se preparó una subreceta, con lo usado realmente de cada
            ingrediente.
          </p>
        </div>
        <div className="flex items-center gap-2">
          <a href={urlDescarga} className="btn-secondary">
            Descargar Excel
          </a>
          <Link href={`/fabricaciones/nueva?sede=${sedeActiva.id}`} className="fab-btn-nueva">
            + Nueva fabricación
          </Link>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          <span className="fab-tab activo">Historial</span>
          <Link href={hrefEstadisticas} className="fab-tab">
            Estadísticas
          </Link>
          <Link href={`/fabricaciones/asistente?sede=${sedeActiva.id}`} className="fab-tab">
            Asistente
          </Link>
        </div>

        {puedeVerTodas && (
          <Link
            href={`/fabricaciones?${(verTodas ? paramsSinTodas : paramsConTodas).toString()}`}
            className="text-xs underline"
            style={{ color: "var(--muted)" }}
          >
            {verTodas ? "Ver solo esta marca" : "Ver todas las marcas juntas"}
          </Link>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            Mostrando
          </p>
          <p className="mt-2 text-3xl font-bold">{fabricaciones.length}</p>
        </div>

        {/* (16/12) Robot de Hiopos: mismo espíritu que el panel de la página de
            Pedidos del Banco de Facturas — cuántas faltan por subir, cuándo
            revisó el robot por última vez, y un botón para pedirle que revise
            ya en vez de esperar su ciclo automático (hasta 3 min). */}
        <div className="card p-4 sm:col-span-2">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            Robot de Hiopos
          </p>
          <div className="mt-2 flex flex-wrap items-center gap-3">
            <p className="text-3xl font-bold">
              {pendientesHiopos}
              <span className="ml-2 text-xs font-normal" style={{ color: "var(--muted)" }}>
                pendiente{pendientesHiopos === 1 ? "" : "s"} de subir a Hiopos
              </span>
            </p>
          </div>
          <div className="mt-2 flex flex-col gap-1">
            {robotsActivos.length === 0 && (
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                Todavía no hay ningún robot activo para esta marca.
              </p>
            )}
            {robotsActivos.map((r) => (
              <p key={r.nombre} className="text-xs" style={{ color: "var(--muted)" }}>
                {r.nombre.replace("fabricaciones-", "")}:{" "}
                {r.ultimoLatidoEn ? `revisó por última vez ${haceCuanto(r.ultimoLatidoEn)}` : "todavía no se ha conectado"}
                {r.solicitudEn && " · solicitud enviada, esperando que el robot la recoja"}
              </p>
            ))}
            {atascadasHiopos > 0 && (
              <p className="text-xs font-medium" style={{ color: "var(--muted)" }}>
                ⚠️ {atascadasHiopos} atascada{atascadasHiopos === 1 ? "" : "s"} hace más de 30 min en
                &quot;enviando&quot; sin subirse — revisa el robot.
              </p>
            )}
          </div>
          <div className="mt-3 flex flex-wrap gap-2">
            <BotonIniciarRobot />
            {atascadasHiopos > 0 && (
              <BotonRelanzarAtascadas sedeIds={sedeIds} cantidad={atascadasHiopos} />
            )}
          </div>
        </div>
      </div>

      <form className="flex flex-wrap items-end gap-3" method="get">
        <input type="hidden" name="sede" value={sedeActiva.id} />
        {verTodas && <input type="hidden" name="todas" value="1" />}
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
        <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--muted)" }}>
          Documento Hiopos
          <input
            name="documento"
            defaultValue={searchParams.documento ?? ""}
            placeholder="Buscar por documento..."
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
                <th>Documento Hiopos</th>
                <th></th>
              </tr>
            </thead>
            <tbody>
              {fabricaciones.map((f) => (
                <tr key={f.id}>
                  <td style={{ color: "var(--muted)" }}>{fecha(f.fecha)}</td>
                  {mostrarColumnaSede && (
                    <td style={{ color: "var(--muted)" }}>
                      {verTodas ? `${f.marca_nombre} · ${f.sede_nombre}` : f.sede_nombre}
                    </td>
                  )}
                  <td className="font-medium">
                    {f.subreceta_nombre} {f.tiene_observacion && <span title="Tiene observación">📝</span>}
                  </td>
                  <td className="text-right fin-value">
                    {f.cantidad_preparada} {f.unidad_codigo ?? ""}
                  </td>
                  <td style={{ color: "var(--muted)" }}>{f.responsable_nombre}</td>
                  <td style={{ color: "var(--muted)" }}>
                    {f.hiopos_documento ?? f.numero_erp ?? (
                      <span className="text-xs">
                        {f.estado_hiopos === "enviando"
                          ? "enviando…"
                          : f.estado_hiopos === "pendiente"
                            ? "pendiente"
                            : "—"}
                      </span>
                    )}
                  </td>
                  <td className="text-right">
                    <div className="flex justify-end gap-2">
                      <Link href={hrefVer(f.id)} className="fab-btn-ver">
                        Ver
                      </Link>
                      {puedeEliminar && (
                        <BotonEliminarFabricacion
                          id={f.id}
                          sedeId={sedeActiva.id}
                          volverTodas={verTodas}
                          etiqueta={f.subreceta_nombre}
                        />
                      )}
                    </div>
                  </td>
                </tr>
              ))}
              {fabricaciones.length === 0 && (
                <tr>
                  <td colSpan={mostrarColumnaSede ? 7 : 6} className="px-4 py-6 text-center text-slate-400">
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
