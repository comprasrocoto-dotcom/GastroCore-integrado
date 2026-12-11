"use client";

import { useMemo, useState } from "react";
import Link from "next/link";
import SubrecetaAutocomplete from "@/components/SubrecetaAutocomplete";
import FabricacionForm from "./FabricacionForm";
import type {
  OpcionSubrecetaFabricar,
  IngredienteTeorico,
  EstadisticaSubreceta,
  EstadisticaResponsable,
} from "@/lib/data/fabricaciones";
import type { SedeFisica } from "@/lib/data/sedes";

const money = (n: number) => "$" + (n || 0).toLocaleString("es-CO", { maximumFractionDigits: 0 });
const moneyConSigno = (n: number) => (n > 0 ? "+" : n < 0 ? "−" : "") + money(Math.abs(n));
const pct = (n: number) => (n > 0 ? "+" : "") + n.toFixed(1) + "%";

type Opcion = "menu" | "consultar-receta" | "top-desvio" | "alertas" | "crear";

const ETIQUETA_OPCION: Record<Exclude<Opcion, "menu">, string> = {
  "consultar-receta": "Consultar una receta",
  "top-desvio": "Ver quién tiene más desvío",
  alertas: "Ver recetas en alerta",
  crear: "Cargar una fabricación nueva",
};

function BurbujaBot({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start gap-3">
      <div
        className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm"
        style={{ backgroundColor: "var(--brand)" }}
      >
        🤖
      </div>
      <div className="card min-w-0 flex-1 p-4 text-sm">{children}</div>
    </div>
  );
}

function BurbujaUsuario({ children }: { children: React.ReactNode }) {
  return (
    <div className="flex items-start justify-end gap-3">
      <div
        className="rounded-xl bg-[#F8FAFC] px-4 py-2 text-sm font-semibold text-ink"
      >
        {children}
      </div>
    </div>
  );
}

/**
 * Asistente de Fabricaciones (09/12, a pedido de Mariluz: "que el bot o el
 * agente de fabricaciones pueda pasar a manejar las fabricaciones desde esta
 * web"). A diferencia de lo que se planteó al principio (un asistente con
 * IA real, con costo por uso — ver la guía de cuentas), Mariluz pidió
 * después, explícitamente, una versión SIN IA y GRATIS que además pueda
 * CREAR fabricaciones (no solo consultar). Por eso esto NO es un chat con
 * texto libre: es un menú guiado, con botones, que responde al instante
 * usando los mismos datos ya calculados en Estadísticas — cero costo,
 * cero llamadas a ningún servicio externo. Si más adelante Mariluz quiere
 * la versión con IA real (entender preguntas en texto libre), la guía de
 * cuentas (Resend/Anthropic) sigue disponible para eso.
 */
export default function AsistenteFabricaciones({
  sedeId,
  usuarioNombre,
  subrecetas,
  ingredientesPorSubreceta,
  sedesFisicas,
  porReceta,
  porResponsable,
  margenPct,
}: {
  sedeId: string;
  usuarioNombre: string;
  subrecetas: OpcionSubrecetaFabricar[];
  ingredientesPorSubreceta: Record<string, IngredienteTeorico[]>;
  sedesFisicas: SedeFisica[];
  porReceta: EstadisticaSubreceta[];
  porResponsable: EstadisticaResponsable[];
  margenPct: number;
}) {
  const [opcion, setOpcion] = useState<Opcion>("menu");
  const [subrecetaConsultaId, setSubrecetaConsultaId] = useState("");

  const recetaConsultada = useMemo(
    () => porReceta.find((r) => r.subreceta_id === subrecetaConsultaId) ?? null,
    [porReceta, subrecetaConsultaId]
  );

  const topDesvio = useMemo(() => porResponsable.filter((r) => r.tieneAlerta).slice(0, 10), [porResponsable]);

  const recetasEnAlerta = useMemo(() => porReceta.filter((r) => r.tieneAlerta), [porReceta]);

  function elegirOpcion(nueva: Opcion) {
    setOpcion(nueva);
    setSubrecetaConsultaId("");
  }

  function volverAlMenu() {
    setOpcion("menu");
    setSubrecetaConsultaId("");
  }

  return (
    <div className="flex flex-col gap-4">
      <BurbujaBot>
        <p className="font-semibold">Hola, {usuarioNombre.split(" ")[0]} 👋</p>
        <p className="mt-1" style={{ color: "var(--muted)" }}>
          Soy el asistente de Fabricaciones. No uso inteligencia artificial — soy un menú guiado,
          100% gratis, que lee los mismos datos que ya ves en Historial y Estadísticas. Elegí qué
          necesitás:
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <button type="button" onClick={() => elegirOpcion("consultar-receta")} className="fab-btn-ver">
            🔍 Consultar una receta
          </button>
          <button type="button" onClick={() => elegirOpcion("top-desvio")} className="fab-btn-ver">
            📊 Quién tiene más desvío
          </button>
          <button type="button" onClick={() => elegirOpcion("alertas")} className="fab-btn-ver">
            ⚠️ Recetas en alerta
          </button>
          <button type="button" onClick={() => elegirOpcion("crear")} className="fab-btn-nueva">
            ➕ Cargar una fabricación nueva
          </button>
        </div>
      </BurbujaBot>

      {opcion !== "menu" && (
        <>
          <BurbujaUsuario>{ETIQUETA_OPCION[opcion]}</BurbujaUsuario>

          {opcion === "consultar-receta" && (
            <BurbujaBot>
              <p className="mb-2 font-medium">¿Qué receta querés revisar?</p>
              <div className="max-w-sm">
                <SubrecetaAutocomplete
                  value={subrecetaConsultaId}
                  items={subrecetas}
                  onSelect={(item) => setSubrecetaConsultaId(item.id)}
                />
              </div>

              {subrecetaConsultaId && !recetaConsultada && (
                <p className="mt-3" style={{ color: "var(--muted)" }}>
                  Todavía no hay ninguna fabricación registrada de esta receta, así que no tengo
                  estadística para mostrar.
                </p>
              )}

              {recetaConsultada && (
                <div className="mt-3 flex flex-col gap-2">
                  <p>
                    <strong>{recetaConsultada.subreceta_nombre}</strong> se fabricó{" "}
                    {recetaConsultada.veces_fabricada}{" "}
                    {recetaConsultada.veces_fabricada === 1 ? "vez" : "veces"}, por{" "}
                    {recetaConsultada.responsables_distintos}{" "}
                    {recetaConsultada.responsables_distintos === 1 ? "persona distinta" : "personas distintas"}.
                  </p>
                  <p>
                    Desvío promedio: <strong>{pct(recetaConsultada.desviacion_pct)}</strong>
                    {" · "}
                    {recetaConsultada.tieneAlerta ? (
                      <span className="fab-chip-alerta-fuerte">fuera de margen (±{margenPct}%)</span>
                    ) : (
                      <span style={{ color: "var(--muted)" }}>dentro de margen</span>
                    )}
                    {" · Impacto en plata: "}
                    <strong>{moneyConSigno(recetaConsultada.impacto_monetario)}</strong>
                  </p>
                  {recetaConsultada.ingredientes.length > 0 && (
                    <div className="mt-1 overflow-hidden rounded-lg border" style={{ borderColor: "var(--line)" }}>
                      <table className="erp-table fab-table w-full text-xs">
                        <thead>
                          <tr>
                            <th>Ingrediente</th>
                            <th className="text-right">Desvío</th>
                            <th className="text-right">Impacto</th>
                          </tr>
                        </thead>
                        <tbody>
                          {recetaConsultada.ingredientes.slice(0, 5).map((ing) => (
                            <tr key={ing.nombre_item}>
                              <td>{ing.nombre_item}</td>
                              <td className="text-right">{pct(ing.desviacion_pct)}</td>
                              <td className="text-right">{moneyConSigno(ing.impacto_monetario)}</td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                  <Link
                    href={`/fabricaciones/estadisticas?sede=${sedeId}`}
                    className="mt-1 text-xs font-semibold"
                    style={{ color: "var(--accent)" }}
                  >
                    Ver el detalle completo en Estadísticas →
                  </Link>
                </div>
              )}
            </BurbujaBot>
          )}

          {opcion === "top-desvio" && (
            <BurbujaBot>
              {topDesvio.length === 0 ? (
                <p>
                  Buenas noticias: nadie tiene, en promedio, un desvío fuera del margen de ±
                  {margenPct}% en este momento.
                </p>
              ) : (
                <>
                  <p className="mb-2">
                    Estas son las personas con mayor desvío promedio (de más o de menos) respecto a
                    la receta teórica, fuera del margen de ±{margenPct}%:
                  </p>
                  <div className="overflow-hidden rounded-lg border" style={{ borderColor: "var(--line)" }}>
                    <table className="erp-table fab-table w-full text-xs">
                      <thead>
                        <tr>
                          <th>Responsable</th>
                          <th className="text-right">Desvío promedio</th>
                          <th className="text-right">Impacto</th>
                          <th className="text-right">Fabricaciones</th>
                        </tr>
                      </thead>
                      <tbody>
                        {topDesvio.map((r) => (
                          <tr key={r.usuario_id}>
                            <td className="font-medium">{r.usuario_nombre}</td>
                            <td className="text-right">
                              <span className="fab-chip-alerta-fuerte">{pct(r.desviacion_pct)}</span>
                            </td>
                            <td className="text-right">{moneyConSigno(r.impacto_monetario)}</td>
                            <td className="text-right">{r.veces_fabricada}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Link
                    href={`/fabricaciones/estadisticas?sede=${sedeId}&vista=responsable`}
                    className="mt-2 inline-block text-xs font-semibold"
                    style={{ color: "var(--accent)" }}
                  >
                    Ver el detalle completo por responsable →
                  </Link>
                </>
              )}
            </BurbujaBot>
          )}

          {opcion === "alertas" && (
            <BurbujaBot>
              {recetasEnAlerta.length === 0 ? (
                <p>
                  Buenas noticias: ninguna receta tiene, en promedio, un desvío fuera del margen de
                  ±{margenPct}% en este momento.
                </p>
              ) : (
                <>
                  <p className="mb-2">
                    Estas recetas tienen un desvío promedio fuera del margen de ±{margenPct}%:
                  </p>
                  <div className="overflow-hidden rounded-lg border" style={{ borderColor: "var(--line)" }}>
                    <table className="erp-table fab-table w-full text-xs">
                      <thead>
                        <tr>
                          <th>Receta</th>
                          <th className="text-right">Desvío promedio</th>
                          <th className="text-right">Impacto</th>
                          <th className="text-right">Veces fabricada</th>
                        </tr>
                      </thead>
                      <tbody>
                        {recetasEnAlerta.map((r) => (
                          <tr key={r.subreceta_id}>
                            <td className="font-medium">{r.subreceta_nombre}</td>
                            <td className="text-right">
                              <span className="fab-chip-alerta-fuerte">{pct(r.desviacion_pct)}</span>
                            </td>
                            <td className="text-right">{moneyConSigno(r.impacto_monetario)}</td>
                            <td className="text-right">{r.veces_fabricada}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <Link
                    href={`/fabricaciones/estadisticas?sede=${sedeId}`}
                    className="mt-2 inline-block text-xs font-semibold"
                    style={{ color: "var(--accent)" }}
                  >
                    Ver el detalle completo en Estadísticas →
                  </Link>
                </>
              )}
            </BurbujaBot>
          )}

          {opcion === "crear" && (
            <BurbujaBot>
              <p className="mb-3" style={{ color: "var(--muted)" }}>
                Mismo formulario que &quot;Nueva fabricación&quot;: elegí la subreceta, cargá lo que
                se usó realmente de cada ingrediente y guardá.
              </p>
              <FabricacionForm
                sedeId={sedeId}
                usuarioNombre={usuarioNombre}
                subrecetas={subrecetas}
                ingredientesPorSubreceta={ingredientesPorSubreceta}
                sedesFisicas={sedesFisicas}
              />
            </BurbujaBot>
          )}

          <div>
            <button type="button" onClick={volverAlMenu} className="text-sm text-slate-500 hover:underline">
              ← Volver al menú
            </button>
          </div>
        </>
      )}
    </div>
  );
}
