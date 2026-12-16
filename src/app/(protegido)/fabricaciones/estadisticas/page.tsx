import Link from "next/link";
import { getUsuarioActual, tieneModulo } from "@/lib/auth/usuario-actual";
import {
  getSedesVisibles,
  getSedeIdsParaConsultar,
  getSedeIdsParaConsultarTodasLasMarcas,
  resolverSedeActiva,
} from "@/lib/data/sedes";
import {
  listarEstadisticaConsumo,
  listarEstadisticaPorResponsable,
  listarTendenciaSemanal,
  listarRendimientoPorReceta,
  listarRendimientoPorResponsable,
  MARGEN_TOLERANCIA_PCT,
  MARGEN_RENDIMIENTO_PCT,
  type EstadisticaIngrediente,
  type EstadisticaRendimiento,
} from "@/lib/data/fabricaciones";

const MARGEN_PCT = MARGEN_TOLERANCIA_PCT;
// Umbral para pintar en rojo ("fuerte") en vez de en ámbar ("moderada") — no
// venía definido por Mariluz, así que se usó 3 veces el margen normal como
// criterio simple; si lo quiere distinto, se ajusta acá nomás.
const MARGEN_FUERTE_PCT = MARGEN_PCT * 3;
// Cuántas filas entran en los gráficos de barras (igual que el "Diagnóstico
// de Recetas" viejo, que tampoco mostraba ahí TODAS las recetas, solo las
// que más se salen de lo normal).
const MAX_BARRAS = 15;

const numero = (n: number) =>
  n.toLocaleString("es-CO", { maximumFractionDigits: 2, minimumFractionDigits: 0 });

const conSigno = (n: number) => `${n > 0 ? "+" : ""}${numero(n)}%`;

// Mismo formato "$1.234" que usa el resto del sistema (Panel, Recetas,
// Subrecetas) para plata — ver lib/costeo.ts y las pantallas que lo usan.
const money = (n: number) => "$" + Math.round(Math.abs(n)).toLocaleString("es-CO");
const moneyConSigno = (n: number) => `${n >= 0 ? "+" : "-"}${money(n)}`;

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

/**
 * Forma común para pintar una fila de "Por receta" o "Por responsable" —
 * evita repetir el gráfico de barras, las tarjetas y la tabla de
 * ingredientes dos veces (09/12: se agregó la vista "Por responsable" a
 * pedido de Mariluz, con la misma pinta que "Por receta"). `metaLinea` ya
 * viene armada por cada vista porque el texto es distinto ("cocineros ·
 * veces" en una, "fabricaciones · recetas distintas" en la otra).
 */
type SujetoEstadistica = {
  id: string;
  nombre: string;
  metaLinea: string;
  desviacion_pct: number;
  impacto_monetario: number;
  ingredientes: EstadisticaIngrediente[];
  tieneAlerta: boolean;
};

function TablaIngredientes({ ingredientes }: { ingredientes: EstadisticaIngrediente[] }) {
  return (
    <details className="border-t" style={{ borderColor: "var(--line)" }}>
      <summary
        className="cursor-pointer select-none px-4 py-2 text-xs font-semibold"
        style={{ color: "var(--muted)" }}
      >
        Ver detalle por ingrediente ({ingredientes.length})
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
              <th className="text-right">Veces</th>
              <th className="text-right">Impacto</th>
            </tr>
          </thead>
          <tbody>
            {ingredientes.map((i) => (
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
                <td
                  className="whitespace-nowrap text-right text-xs"
                  style={{ color: i.impacto_monetario >= 0 ? "#B91C1C" : "#047857" }}
                >
                  {moneyConSigno(i.impacto_monetario)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function GraficoBarras({ titulo, subtitulo, items }: { titulo: string; subtitulo: string; items: SujetoEstadistica[] }) {
  const paraGrafico = items.slice(0, MAX_BARRAS);
  const maxAbs = Math.max(1, ...paraGrafico.map((s) => Math.abs(s.desviacion_pct)));
  if (paraGrafico.length === 0) return null;
  return (
    <section className="card p-4">
      <p className="text-sm font-semibold">{titulo}</p>
      <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
        {subtitulo}
      </p>
      <div className="mt-4 flex flex-col gap-2">
        {paraGrafico.map((s) => {
          const pct = s.desviacion_pct;
          const ancho = (Math.abs(pct) / maxAbs) * 50;
          const color = colorBarra(pct);
          return (
            <div key={s.id} className="grid items-center gap-3" style={{ gridTemplateColumns: "180px 1fr 72px" }}>
              <p className="truncate text-xs font-medium" title={s.nombre}>
                {s.nombre}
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
  );
}

function ListaTarjetas({ items, q }: { items: SujetoEstadistica[]; q: string }) {
  return (
    <div className="flex flex-col gap-3">
      {items.map((s) => (
        <section key={s.id} className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div>
              <p className="text-sm font-semibold">{s.nombre}</p>
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                {s.metaLinea} · {direccion(s.desviacion_pct)}
              </p>
              {pista(s.desviacion_pct) && (
                <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
                  💡 {pista(s.desviacion_pct)}
                </p>
              )}
              <p
                className="mt-1 text-xs font-medium"
                style={{ color: s.impacto_monetario >= 0 ? "#B91C1C" : "#047857" }}
              >
                Impacto estimado (con costos de hoy): {moneyConSigno(s.impacto_monetario)}
              </p>
            </div>
            <span className={`${claseChip(s.desviacion_pct)} text-base`}>{conSigno(s.desviacion_pct)}</span>
          </div>
          <TablaIngredientes ingredientes={s.ingredientes} />
        </section>
      ))}
      {items.length === 0 && (
        <p className="card p-6 text-center text-sm" style={{ color: "var(--muted)" }}>
          Ninguna coincide con &quot;{q}&quot;.
        </p>
      )}
    </div>
  );
}

function SeccionSinAlerta({ titulo, items }: { titulo: string; items: SujetoEstadistica[] }) {
  if (items.length === 0) return null;
  return (
    <details className="card overflow-hidden">
      <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold" style={{ color: "var(--muted)" }}>
        {titulo} ({items.length})
      </summary>
      <div className="flex flex-col" style={{ borderTop: "1px solid var(--line)" }}>
        {items.map((s) => (
          <section key={s.id} className="border-b" style={{ borderColor: "var(--line)" }}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-sm font-semibold">{s.nombre}</p>
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  {s.metaLinea}
                </p>
              </div>
              <span className="text-sm font-semibold" style={{ color: "var(--muted)" }}>
                {conSigno(s.desviacion_pct)}
              </span>
            </div>
            <TablaIngredientes ingredientes={s.ingredientes} />
          </section>
        ))}
      </div>
    </details>
  );
}

function TendenciaSemanal({ puntos }: { puntos: Awaited<ReturnType<typeof listarTendenciaSemanal>> }) {
  if (puntos.length === 0) return null;
  const max = Math.max(1, ...puntos.map((p) => p.desviacion_abs_promedio));
  const formatoFecha = (iso: string) => {
    const [, mes, dia] = iso.split("-");
    return `${dia}/${mes}`;
  };
  return (
    <section className="card p-4">
      <p className="text-sm font-semibold">Tendencia: ¿esto mejora o empeora semana a semana?</p>
      <p className="mt-1 text-xs" style={{ color: "var(--muted)" }}>
        Promedio del desvío (en valor absoluto, de toda la sede) por semana — con pocas
        fabricaciones cargadas todavía, esto se va a ir llenando de a poco.
      </p>
      <div className="mt-4 flex flex-col gap-2">
        {puntos.map((p) => (
          <div key={p.semana_inicio} className="grid items-center gap-3" style={{ gridTemplateColumns: "90px 1fr 110px" }}>
            <p className="text-xs" style={{ color: "var(--muted)" }}>
              Sem. {formatoFecha(p.semana_inicio)}
            </p>
            <div className="relative h-4 overflow-hidden rounded" style={{ backgroundColor: "var(--line)" }}>
              <div
                className="absolute inset-y-0 left-0 rounded"
                style={{
                  width: `${(p.desviacion_abs_promedio / max) * 100}%`,
                  backgroundColor: p.desviacion_abs_promedio >= MARGEN_FUERTE_PCT ? "#DC2626" : "#F59E0B",
                }}
              />
            </div>
            <p className="text-right text-xs" style={{ color: "var(--muted)" }}>
              {numero(p.desviacion_abs_promedio)}% · {p.fabricaciones} {p.fabricaciones === 1 ? "fab." : "fabs."}
            </p>
          </div>
        ))}
      </div>
    </section>
  );
}

type FilaRendimientoVista = {
  id: string;
  nombre: string;
  metaLinea: string;
  desviacion_pct: number;
  enAlerta: boolean;
  fabricaciones: EstadisticaRendimiento["fabricaciones"];
};

function chipRendimiento(enAlerta: boolean, pct: number) {
  return <span className={enAlerta ? "fab-chip-alerta-fuerte" : "fab-chip-bien"}>{conSigno(pct)}</span>;
}

const formatoFechaCorta = (iso: string) => {
  const d = new Date(iso);
  return d.toLocaleDateString("es-CO", { day: "2-digit", month: "2-digit", year: "numeric" });
};

function TablaFabricacionesRendimiento({
  fabricaciones,
}: {
  fabricaciones: EstadisticaRendimiento["fabricaciones"];
}) {
  return (
    <details className="border-t" style={{ borderColor: "var(--line)" }}>
      <summary
        className="cursor-pointer select-none px-4 py-2 text-xs font-semibold"
        style={{ color: "var(--muted)" }}
      >
        Ver detalle por fabricación ({fabricaciones.length})
      </summary>
      <div className="erp-scroll">
        <table className="erp-table fab-table">
          <thead>
            <tr>
              <th>Fecha</th>
              <th className="text-right">Cantidad preparada</th>
              <th className="text-right">Rendimiento teórico</th>
              <th className="text-right">Rendimiento</th>
            </tr>
          </thead>
          <tbody>
            {fabricaciones.map((f) => (
              <tr key={f.fabricacion_id}>
                <td style={{ color: "var(--muted)" }}>{formatoFechaCorta(f.fecha)}</td>
                <td className="whitespace-nowrap text-right fin-value">
                  {numero(f.cantidad_preparada)} {f.unidad_codigo ?? ""}
                </td>
                <td className="whitespace-nowrap text-right font-mono text-xs text-slate-600">
                  {numero(f.rendimiento_teorico)} {f.unidad_codigo ?? ""}
                </td>
                <td className="text-right">{chipRendimiento(f.en_alerta, f.desviacion_pct)}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </details>
  );
}

function SeccionRendimientoSinAlerta({ titulo, items }: { titulo: string; items: FilaRendimientoVista[] }) {
  if (items.length === 0) return null;
  return (
    <details className="card overflow-hidden">
      <summary className="cursor-pointer select-none px-4 py-3 text-sm font-semibold" style={{ color: "var(--muted)" }}>
        {titulo} ({items.length})
      </summary>
      <div className="flex flex-col" style={{ borderTop: "1px solid var(--line)" }}>
        {items.map((s) => (
          <section key={s.id} className="border-b" style={{ borderColor: "var(--line)" }}>
            <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
              <div>
                <p className="text-sm font-semibold">{s.nombre}</p>
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  {s.metaLinea}
                </p>
              </div>
              {chipRendimiento(s.enAlerta, s.desviacion_pct)}
            </div>
            <TablaFabricacionesRendimiento fabricaciones={s.fabricaciones} />
          </section>
        ))}
      </div>
    </details>
  );
}

function ListaRendimiento({ items }: { items: FilaRendimientoVista[] }) {
  return (
    <div className="flex flex-col gap-3">
      {items.map((s) => (
        <section key={s.id} className="card overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3">
            <div>
              <p className="text-sm font-semibold">{s.nombre}</p>
              <p className="text-xs" style={{ color: "var(--muted)" }}>
                {s.metaLinea}
              </p>
            </div>
            {chipRendimiento(s.enAlerta, s.desviacion_pct)}
          </div>
          <TablaFabricacionesRendimiento fabricaciones={s.fabricaciones} />
        </section>
      ))}
      {items.length === 0 && (
        <p className="card p-6 text-center text-sm" style={{ color: "var(--muted)" }}>
          No hay fabricaciones con rendimiento teórico registrado en este rango.
        </p>
      )}
    </div>
  );
}

/**
 * "Estadísticas" de Fabricaciones (07/12, a pedido de Mariluz; rediseñada
 * el 08/12 para parecerse al "Diagnóstico de Recetas" del sistema viejo de
 * Apps Script, y el 09/12 para sumar tres cosas más que Mariluz pidió
 * después de ver la primera versión: una vista "Por responsable" (qué
 * persona tiene, en promedio, el desvío más grande — para que el punto de
 * venta pueda revisar rendimiento por cocinero), el impacto estimado en
 * plata de cada desvío (con los costos de HOY de insumos/subrecetas, no
 * con el costo que tenían el día que se fabricó — eso no quedó guardado),
 * y una tendencia semanal (¿el desvío general de la sede está mejorando o
 * empeorando?). La vista por receta queda igual que antes; `vista=
 * responsable` en la URL cambia a la nueva. Se marca "con alerta" cuando
 * el valor absoluto del desvío promedio supera el margen de tolerancia —
 * tanto de más como de menos — y, entre las alertadas, se pinta en rojo
 * ("fuerte") a las que superan 3 veces ese margen y en ámbar ("moderada")
 * al resto (umbral propio, no venía definido por Mariluz).
 */
export default async function EstadisticasFabricacionesPage({
  searchParams,
}: {
  searchParams: {
    sede?: string;
    q?: string;
    vista?: string;
    todas?: string;
    vistaRend?: string;
    desdeRend?: string;
    hastaRend?: string;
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

  const vista = searchParams.vista === "responsable" ? "responsable" : "receta";
  const q = (searchParams.q ?? "").trim().toLowerCase();

  // (11/12, a pedido de Mariluz) "Ver todas las marcas juntas" — mismo
  // interruptor que en Historial, ver el comentario en fabricaciones/page.tsx.
  const puedeVerTodas = sedesVisibles.length > 1;
  const verTodas = puedeVerTodas && searchParams.todas === "1";

  const sedeIds = verTodas
    ? await getSedeIdsParaConsultarTodasLasMarcas(sedesVisibles)
    : await getSedeIdsParaConsultar(sedeActiva);

  // (16/12, a pedido de Mariluz) Rango de fechas para la estadística de
  // Rendimiento — se manda tal cual viene en la URL; `hastaRend` se le
  // suma el final del día para no dejar afuera las fabricaciones de esa
  // misma fecha (la columna es timestamptz).
  const desdeRendConsulta = searchParams.desdeRend ? `${searchParams.desdeRend}T00:00:00` : undefined;
  const hastaRendConsulta = searchParams.hastaRend ? `${searchParams.hastaRend}T23:59:59` : undefined;
  const vistaRend = searchParams.vistaRend === "responsable" ? "responsable" : "receta";

  const [porReceta, porResponsable, tendencia, rendimientoPorReceta, rendimientoPorResponsable] = await Promise.all([
    listarEstadisticaConsumo(sedeIds, MARGEN_PCT),
    listarEstadisticaPorResponsable(sedeIds, MARGEN_PCT),
    listarTendenciaSemanal(sedeIds),
    listarRendimientoPorReceta(sedeIds, MARGEN_RENDIMIENTO_PCT, desdeRendConsulta, hastaRendConsulta),
    listarRendimientoPorResponsable(sedeIds, MARGEN_RENDIMIENTO_PCT, desdeRendConsulta, hastaRendConsulta),
  ]);

  const sujetosReceta: SujetoEstadistica[] = porReceta.map((s) => ({
    id: s.subreceta_id,
    nombre: s.subreceta_nombre,
    metaLinea: `${s.responsables_distintos} ${s.responsables_distintos === 1 ? "cocinero" : "cocineros"} · ${s.veces_fabricada} ${s.veces_fabricada === 1 ? "vez" : "veces"}`,
    desviacion_pct: s.desviacion_pct,
    impacto_monetario: s.impacto_monetario,
    ingredientes: s.ingredientes,
    tieneAlerta: s.tieneAlerta,
  }));
  const sujetosResponsable: SujetoEstadistica[] = porResponsable.map((s) => ({
    id: s.usuario_id,
    nombre: s.usuario_nombre,
    metaLinea: `${s.veces_fabricada} ${s.veces_fabricada === 1 ? "fabricación" : "fabricaciones"} · ${s.recetas_distintas} ${s.recetas_distintas === 1 ? "receta distinta" : "recetas distintas"}`,
    desviacion_pct: s.desviacion_pct,
    impacto_monetario: s.impacto_monetario,
    ingredientes: s.ingredientes,
    tieneAlerta: s.tieneAlerta,
  }));

  // (16/12, a pedido de Mariluz) Estadística de Rendimiento: cantidad
  // preparada vs. rendimiento teórico, por receta o por responsable.
  const itemsRendReceta: FilaRendimientoVista[] = rendimientoPorReceta.map((s) => ({
    id: s.id,
    nombre: s.nombre,
    metaLinea: `${s.otrosDistintos} ${s.otrosDistintos === 1 ? "cocinero" : "cocineros"} · ${s.veces} ${s.veces === 1 ? "fabricación" : "fabricaciones"}`,
    desviacion_pct: s.desviacion_pct,
    enAlerta: s.enAlerta,
    fabricaciones: s.fabricaciones,
  }));
  const itemsRendResponsable: FilaRendimientoVista[] = rendimientoPorResponsable.map((s) => ({
    id: s.id,
    nombre: s.nombre,
    metaLinea: `${s.veces} ${s.veces === 1 ? "fabricación" : "fabricaciones"} · ${s.otrosDistintos} ${s.otrosDistintos === 1 ? "receta distinta" : "recetas distintas"}`,
    desviacion_pct: s.desviacion_pct,
    enAlerta: s.enAlerta,
    fabricaciones: s.fabricaciones,
  }));
  const itemsRend = vistaRend === "responsable" ? itemsRendResponsable : itemsRendReceta;
  const rendBien = itemsRend.filter((s) => !s.enAlerta);
  const rendAlerta = itemsRend.filter((s) => s.enAlerta);
  const totalFabsRend = itemsRend.reduce((acc, s) => acc + s.fabricaciones.length, 0);
  const promedioRendGeneral =
    itemsRend.length === 0 ? 0 : itemsRend.reduce((acc, s) => acc + s.desviacion_pct, 0) / itemsRend.length;

  const hrefVistaRend = (v: "receta" | "responsable") => {
    const params = new URLSearchParams({ sede: sedeActiva.id, vista, vistaRend: v });
    if (verTodas) params.set("todas", "1");
    if (searchParams.q) params.set("q", searchParams.q);
    if (searchParams.desdeRend) params.set("desdeRend", searchParams.desdeRend);
    if (searchParams.hastaRend) params.set("hastaRend", searchParams.hastaRend);
    return `/fabricaciones/estadisticas?${params.toString()}`;
  };

  const hrefVistaRendSinFechas = (() => {
    const params = new URLSearchParams({ sede: sedeActiva.id, vista, vistaRend });
    if (verTodas) params.set("todas", "1");
    if (searchParams.q) params.set("q", searchParams.q);
    return `/fabricaciones/estadisticas?${params.toString()}`;
  })();

  const todos = vista === "responsable" ? sujetosResponsable : sujetosReceta;
  const alertadas = todos.filter((s) => s.tieneAlerta);
  const sinAlerta = todos.filter((s) => !s.tieneAlerta);
  const alertadasFiltradas = q ? alertadas.filter((s) => s.nombre.toLowerCase().includes(q)) : alertadas;

  const impactoTotalSede = sujetosReceta.reduce((acc, s) => acc + s.impacto_monetario, 0);

  const hrefVista = (v: "receta" | "responsable") => {
    const params = new URLSearchParams({ sede: sedeActiva.id, vista: v });
    if (verTodas) params.set("todas", "1");
    return `/fabricaciones/estadisticas?${params.toString()}`;
  };

  const paramsHistorial = new URLSearchParams({ sede: sedeActiva.id });
  if (verTodas) paramsHistorial.set("todas", "1");
  const paramsConTodas = new URLSearchParams({ sede: sedeActiva.id, todas: "1" });
  if (vista === "responsable") paramsConTodas.set("vista", "responsable");
  const paramsSinTodas = new URLSearchParams({ sede: sedeActiva.id });
  if (vista === "responsable") paramsSinTodas.set("vista", "responsable");

  return (
    <div className="flex flex-col gap-4">
      <div>
        <p className="eyebrow">{verTodas ? "Todas las marcas" : `${sedeActiva.marca_nombre} / ${sedeActiva.nombre}`}</p>
        <h1 className="text-xl font-semibold">Fabricaciones · Estadísticas de consumo</h1>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Compara el promedio de lo realmente usado contra lo que dice el recetario, a través de
          todas las fabricaciones registradas; marca tanto cuando se usa de más como de menos, y
          estima el impacto en plata de cada desvío.
        </p>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          <Link href={`/fabricaciones?${paramsHistorial.toString()}`} className="fab-tab">
            Historial
          </Link>
          <span className="fab-tab activo">Estadísticas</span>
          <Link href={`/fabricaciones/asistente?sede=${sedeActiva.id}`} className="fab-tab">
            Asistente
          </Link>
        </div>

        {puedeVerTodas && (
          <Link
            href={`/fabricaciones/estadisticas?${(verTodas ? paramsSinTodas : paramsConTodas).toString()}`}
            className="text-xs underline"
            style={{ color: "var(--muted)" }}
          >
            {verTodas ? "Ver solo esta marca" : "Ver todas las marcas juntas"}
          </Link>
        )}
      </div>

      <div className="grid gap-4 sm:grid-cols-4">
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            Recetas con fabricaciones
          </p>
          <p className="mt-2 text-3xl font-bold">{porReceta.length}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            Con desvío fuera de margen (±{MARGEN_PCT}%)
          </p>
          <p className="mt-2 text-3xl font-bold" style={{ color: sujetosReceta.filter((s) => s.tieneAlerta).length > 0 ? "#B45309" : "var(--ink)" }}>
            {sujetosReceta.filter((s) => s.tieneAlerta).length}
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            Personas distintas
          </p>
          <p className="mt-2 text-3xl font-bold">{porResponsable.length}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            Impacto total estimado
          </p>
          <p className="mt-2 text-3xl font-bold" style={{ color: impactoTotalSede >= 0 ? "#B91C1C" : "#047857" }}>
            {moneyConSigno(impactoTotalSede)}
          </p>
        </div>
      </div>

      {porReceta.length === 0 && (
        <p className="card p-6 text-center text-sm" style={{ color: "var(--muted)" }}>
          Todavía no hay suficientes fabricaciones registradas para calcular esta estadística.
        </p>
      )}

      <TendenciaSemanal puntos={tendencia} />

      {porReceta.length > 0 && (
        <>
          <div className="flex gap-1">
            <Link href={hrefVista("receta")} className={vista === "receta" ? "fab-tab activo" : "fab-tab"}>
              Por receta
            </Link>
            <Link href={hrefVista("responsable")} className={vista === "responsable" ? "fab-tab activo" : "fab-tab"}>
              Por responsable
            </Link>
          </div>

          {alertadas.length === 0 && (
            <p className="card p-6 text-center text-sm" style={{ color: "var(--muted)" }}>
              {vista === "receta"
                ? "Todas las recetas están dentro del margen de tolerancia."
                : "Todas las personas están dentro del margen de tolerancia."}{" "}
              (±{MARGEN_PCT}%). Ninguna necesita revisión por ahora.
            </p>
          )}

          <GraficoBarras
            titulo={vista === "receta" ? "¿Qué recetas se salen de lo normal?" : "¿Quién se sale de lo normal?"}
            subtitulo={`Desvío % (− de menos | + de más), ${alertadas.length <= MAX_BARRAS ? "todas las que tienen alerta" : `las ${MAX_BARRAS} que más se salen`}.`}
            items={alertadas}
          />

          {alertadas.length > 0 && (
            <section className="flex flex-col gap-3">
              <div>
                <p className="text-sm font-semibold">
                  {vista === "receta" ? "Recetas que conviene revisar" : "Personas que conviene revisar"}
                </p>
                <p className="text-xs" style={{ color: "var(--muted)" }}>
                  Ordenadas de mayor a menor desvío.
                </p>
              </div>

              <form method="get" className="flex items-end gap-3">
                <input type="hidden" name="sede" value={sedeActiva.id} />
                <input type="hidden" name="vista" value={vista} />
                {verTodas && <input type="hidden" name="todas" value="1" />}
                <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--muted)" }}>
                  {vista === "receta" ? "Filtrar receta" : "Filtrar persona"}
                  <input
                    name="q"
                    defaultValue={searchParams.q ?? ""}
                    placeholder="Buscar por nombre..."
                    className="w-64 rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
                  />
                </label>
                <button type="submit" className="btn-secondary">Filtrar</button>
                {q && (
                  <Link href={hrefVista(vista)} className="text-xs underline" style={{ color: "var(--muted)" }}>
                    Limpiar
                  </Link>
                )}
              </form>

              <ListaTarjetas items={alertadasFiltradas} q={searchParams.q ?? ""} />
            </section>
          )}

          <SeccionSinAlerta
            titulo={vista === "receta" ? "Ver el resto de las recetas, dentro del margen" : "Ver el resto de las personas, dentro del margen"}
            items={sinAlerta}
          />
        </>
      )}

      <hr style={{ borderColor: "var(--line)" }} />

      <div>
        <h2 className="text-lg font-semibold">Rendimiento: cantidad preparada vs. teórico</h2>
        <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
          Compara, por cada fabricación, cuánto se preparó de verdad contra lo que la receta dice
          que debería rendir. En <span className="fab-chip-bien">verde</span> cuando rindió igual o
          más de lo esperado; en <span className="fab-chip-alerta-fuerte">rojo</span> cuando rindió
          más de {MARGEN_RENDIMIENTO_PCT}% por debajo de lo esperado.
        </p>
      </div>

      <div className="grid gap-4 sm:grid-cols-3">
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            Fabricaciones evaluadas
          </p>
          <p className="mt-2 text-3xl font-bold">{totalFabsRend}</p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            {vistaRend === "receta" ? "Recetas en alerta (rojo)" : "Personas en alerta (rojo)"}
          </p>
          <p className="mt-2 text-3xl font-bold" style={{ color: rendAlerta.length > 0 ? "#B91C1C" : "var(--ink)" }}>
            {rendAlerta.length} <span className="text-base font-normal" style={{ color: "var(--muted)" }}>de {itemsRend.length}</span>
          </p>
        </div>
        <div className="card p-4">
          <p className="text-xs font-semibold uppercase tracking-wide" style={{ color: "var(--muted)" }}>
            Rendimiento promedio
          </p>
          <p className="mt-2 text-3xl font-bold" style={{ color: promedioRendGeneral < -MARGEN_RENDIMIENTO_PCT ? "#B91C1C" : "#047857" }}>
            {conSigno(promedioRendGeneral)}
          </p>
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex gap-1">
          <Link href={hrefVistaRend("receta")} className={vistaRend === "receta" ? "fab-tab activo" : "fab-tab"}>
            Por receta
          </Link>
          <Link href={hrefVistaRend("responsable")} className={vistaRend === "responsable" ? "fab-tab activo" : "fab-tab"}>
            Por responsable
          </Link>
        </div>

        <form method="get" className="flex flex-wrap items-end gap-3">
          <input type="hidden" name="sede" value={sedeActiva.id} />
          <input type="hidden" name="vista" value={vista} />
          <input type="hidden" name="vistaRend" value={vistaRend} />
          {verTodas && <input type="hidden" name="todas" value="1" />}
          {searchParams.q && <input type="hidden" name="q" value={searchParams.q} />}
          <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--muted)" }}>
            Desde
            <input
              type="date"
              name="desdeRend"
              defaultValue={searchParams.desdeRend ?? ""}
              className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
            />
          </label>
          <label className="flex flex-col gap-1 text-xs" style={{ color: "var(--muted)" }}>
            Hasta
            <input
              type="date"
              name="hastaRend"
              defaultValue={searchParams.hastaRend ?? ""}
              className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm outline-none focus:border-[#1E3A5F]"
            />
          </label>
          <button type="submit" className="btn-secondary">Filtrar</button>
          {(searchParams.desdeRend || searchParams.hastaRend) && (
            <Link href={hrefVistaRendSinFechas} className="text-xs underline" style={{ color: "var(--muted)" }}>
              Limpiar fechas
            </Link>
          )}
        </form>
      </div>

      {itemsRend.length === 0 ? (
        <p className="card p-6 text-center text-sm" style={{ color: "var(--muted)" }}>
          Todavía no hay fabricaciones con rendimiento teórico registrado
          {searchParams.desdeRend || searchParams.hastaRend ? " en ese rango de fechas" : ""}.
        </p>
      ) : (
        <>
          {rendAlerta.length > 0 && (
            <section className="flex flex-col gap-3">
              <p className="text-sm font-semibold">
                {vistaRend === "receta" ? "Recetas que rindieron de menos" : "Personas que rindieron de menos"}
              </p>
              <ListaRendimiento items={rendAlerta} />
            </section>
          )}

          <SeccionRendimientoSinAlerta
            titulo={vistaRend === "receta" ? "Ver el resto de las recetas, rindiendo bien" : "Ver el resto de las personas, rindiendo bien"}
            items={rendBien}
          />
        </>
      )}
    </div>
  );
}
