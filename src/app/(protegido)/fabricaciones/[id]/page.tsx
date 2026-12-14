import Link from "next/link";
import { notFound } from "next/navigation";
import { getUsuarioActual, tieneModulo, puedeEliminarFabricaciones } from "@/lib/auth/usuario-actual";
import { obtenerFabricacion, calcularResumenDesvio, MARGEN_TOLERANCIA_PCT } from "@/lib/data/fabricaciones";
import { getSedesVisibles } from "@/lib/data/sedes";
import { ZONA_HORARIA_COLOMBIA } from "@/lib/fecha";
import BotonEliminarFabricacion from "../BotonEliminarFabricacion";

const fecha = (iso: string) =>
  new Date(iso).toLocaleString("es-CO", {
    dateStyle: "long",
    timeStyle: "short",
    timeZone: ZONA_HORARIA_COLOMBIA,
  });

const conSigno = (n: number) => `${n > 0 ? "+" : ""}${n.toFixed(1)}%`;

/**
 * Detalle de una fabricación — solo lectura, igual que "Ver" en el
 * "Registro de Recetas" viejo: compara, ingrediente por ingrediente, lo
 * que la receta decía en teoría contra lo que realmente se usó.
 */
export default async function FabricacionDetallePage({
  params,
  searchParams,
}: {
  params: { id: string };
  searchParams: { todas?: string };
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

  const fabricacion = await obtenerFabricacion(params.id);
  if (!fabricacion) notFound();

  // La fabricación puede estar guardada en una sede física que solo existe
  // para este módulo (ver getSedesFisicasOcultas, 11/12) y que no aparece
  // en el selector general — para "Volver"/eliminar hace falta la sede
  // CATÁLOGO de su marca, la que sí reconoce el resto de las pantallas.
  const sedesVisibles = await getSedesVisibles();
  const sedeCatalogo =
    sedesVisibles.find((s) => s.marca_id === fabricacion.marca_id)?.id ?? fabricacion.sede_id;

  // (11/12) Si se vino desde el historial con "todas las marcas juntas"
  // activado, volver ahí mismo en vez de perder ese estado.
  const verTodas = searchParams.todas === "1";
  const hrefVolver = `/fabricaciones?sede=${sedeCatalogo}${verTodas ? "&todas=1" : ""}`;

  // (11/12, a pedido de Mariluz) Mensaje al cerrar/ver la fabricación: si
  // algún insumo quedó fuera del margen de tolerancia (el mismo ±10% que
  // ya usa Estadísticas), avisarlo acá mismo, con el peor desvío.
  // `calcularResumenDesvio` devuelve un arreglo en el MISMO orden que
  // `fabricacion.ingredientes` (uno a uno) — se empareja por posición, no
  // por nombre, para no confundir dos líneas que usen el mismo insumo.
  const resumenDesvio = calcularResumenDesvio(fabricacion.ingredientes);

  return (
    <div className="flex flex-col gap-6">
      <div>
        <p className="eyebrow">
          <Link href={hrefVolver} className="hover:underline">
            Fabricaciones
          </Link>{" "}
          / {fabricacion.subreceta_nombre}
          {fabricacion.sede_nombre && <> · {fabricacion.sede_nombre}</>}
        </p>
        <h1 className="mt-1 text-2xl font-semibold">{fabricacion.subreceta_nombre}</h1>
        <div className="mt-3 flex flex-wrap gap-2">
          <Link href={hrefVolver} className="btn-secondary">
            Volver
          </Link>
          <a
            href={`/fabricaciones/${fabricacion.id}/pdf`}
            className="fab-btn-pdf"
            target="_blank"
            rel="noopener noreferrer"
          >
            ⬇ Descargar PDF
          </a>
          {puedeEliminarFabricaciones(usuario) && (
            <BotonEliminarFabricacion
              id={fabricacion.id}
              sedeId={sedeCatalogo}
              volverTodas={verTodas}
              etiqueta={fabricacion.subreceta_nombre}
            />
          )}
        </div>
      </div>

      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <div className="card p-4">
          <p className="eyebrow">Cantidad preparada</p>
          <p className="mt-1 text-lg font-semibold fin-value">
            {fabricacion.cantidad_preparada} {fabricacion.unidad_codigo ?? ""}
          </p>
        </div>
        <div className="card p-4">
          <p className="eyebrow">Rendimiento teórico</p>
          <p className="mt-1 text-lg font-semibold fin-value">
            {fabricacion.rendimiento_teorico ?? "—"} {fabricacion.unidad_codigo ?? ""}
          </p>
        </div>
        <div className="card p-4">
          <p className="eyebrow">Responsable</p>
          <p className="mt-1 text-sm font-medium">{fabricacion.responsable_nombre}</p>
        </div>
        <div className="card p-4">
          <p className="eyebrow">Fecha</p>
          <p className="mt-1 text-sm font-medium">{fecha(fabricacion.fecha)}</p>
        </div>
        {fabricacion.numero_erp && (
          <div className="card p-4">
            <p className="eyebrow">N° en Hiopos / ERP</p>
            <p className="mt-1 text-sm font-medium">{fabricacion.numero_erp}</p>
          </div>
        )}
      </div>

      {/* (11/12, a pedido de Mariluz) Resumen del desvío de mercancía de
          esta fabricación puntual, contra el margen de tolerancia (±10%,
          el mismo que usa Estadísticas). */}
      {resumenDesvio.ingredientes.length > 0 &&
        (resumenDesvio.cantidad_fuera_de_margen === 0 ? (
          <div className="rounded-lg bg-emerald-50 px-4 py-3 text-sm text-emerald-700">
            ✅ Esta fabricación quedó dentro del margen de tolerancia (±{MARGEN_TOLERANCIA_PCT}%):
            ningún insumo se desvió de lo que pedía la receta.
          </div>
        ) : (
          <div className="rounded-lg bg-amber-50 px-4 py-3 text-sm text-amber-800">
            ⚠️ {resumenDesvio.cantidad_fuera_de_margen}{" "}
            {resumenDesvio.cantidad_fuera_de_margen === 1 ? "insumo quedó" : "insumos quedaron"} fuera
            del margen de tolerancia (±{MARGEN_TOLERANCIA_PCT}%) — el mayor desvío fue de{" "}
            {conSigno(resumenDesvio.peor_desvio_pct)}. Mirá el detalle en la tabla de abajo.
          </div>
        ))}

      {fabricacion.observacion && (
        <div className="card p-4">
          <p className="eyebrow">Observación</p>
          <p className="mt-1 text-sm">{fabricacion.observacion}</p>
        </div>
      )}

      <section className="card overflow-hidden">
        <div
          className="flex items-center justify-between border-b px-4 py-3"
          style={{ borderColor: "var(--line)" }}
        >
          <p className="text-sm font-semibold">Ingredientes ({fabricacion.ingredientes.length})</p>
        </div>
        <div className="erp-scroll">
          <table className="erp-table fab-table">
            <thead>
              <tr>
                <th>Artículo</th>
                <th>Unidad</th>
                <th className="text-right">Cantidad teórica</th>
                <th className="text-right">Cantidad real usada</th>
                <th className="text-right">Desvío</th>
              </tr>
            </thead>
            <tbody>
              {fabricacion.ingredientes.map((i, idx) => {
                const desvio = resumenDesvio.ingredientes[idx];
                return (
                  <tr key={idx}>
                    <td className="font-medium">{i.nombre_item}</td>
                    <td style={{ color: "var(--muted)" }}>{i.unidad_codigo ?? "—"}</td>
                    <td className="whitespace-nowrap text-right font-mono text-xs text-slate-600">
                      {i.cantidad_teorica}
                    </td>
                    <td className="text-right fin-value">{i.cantidad_real}</td>
                    <td className="text-right">
                      {desvio && (
                        <span
                          className="whitespace-nowrap rounded-full px-2 py-0.5 text-xs font-semibold"
                          style={
                            desvio.fuera_de_margen
                              ? { backgroundColor: "#FEE2E2", color: "#B91C1C" }
                              : { backgroundColor: "#DCFCE7", color: "#15803D" }
                          }
                        >
                          {desvio.fuera_de_margen ? conSigno(desvio.desviacion_pct) : "Bien ✓"}
                        </span>
                      )}
                    </td>
                  </tr>
                );
              })}
              {fabricacion.ingredientes.length === 0 && (
                <tr>
                  <td colSpan={5} className="px-4 py-6 text-center text-slate-400">
                    Esta fabricación no tiene ingredientes registrados.
                  </td>
                </tr>
              )}
            </tbody>
          </table>
        </div>
      </section>
    </div>
  );
}
