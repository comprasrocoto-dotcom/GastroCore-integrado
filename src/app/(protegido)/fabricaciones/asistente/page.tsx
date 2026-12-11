import Link from "next/link";
import { getUsuarioActual, tieneModulo } from "@/lib/auth/usuario-actual";
import { getSedesVisibles, getSedesFisicasOcultas, getSedeIdsParaConsultar, resolverSedeActiva } from "@/lib/data/sedes";
import {
  listarSubrecetasParaFabricar,
  listarIngredientesTeoricosPorSubreceta,
  listarEstadisticaConsumo,
  listarEstadisticaPorResponsable,
  MARGEN_TOLERANCIA_PCT,
} from "@/lib/data/fabricaciones";
import AsistenteFabricaciones from "../AsistenteFabricaciones";

/**
 * "Asistente de Fabricaciones" (09/12) — ver el comentario arriba de
 * `AsistenteFabricaciones` para el porqué de este diseño (menú guiado, sin
 * IA, gratis). Esta pantalla solo junta en paralelo los mismos datos que ya
 * usan "Nueva fabricación" y "Estadísticas" y se los pasa al componente de
 * cliente — no hay ninguna lógica nueva de servidor ni ninguna ruta nueva
 * de guardado: "Cargar una fabricación nueva" reusa el mismo
 * `FabricacionForm`/`crearFabricacion` ya probado.
 */
export default async function AsistenteFabricacionesPage({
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

  const sedeIds = await getSedeIdsParaConsultar(sedeActiva);

  const [subrecetas, ingredientesPorSubreceta, sedesFisicas, porReceta, porResponsable] = await Promise.all([
    listarSubrecetasParaFabricar(sedeActiva.id),
    listarIngredientesTeoricosPorSubreceta(sedeActiva.id),
    getSedesFisicasOcultas(sedeActiva.marca_id),
    listarEstadisticaConsumo(sedeIds),
    listarEstadisticaPorResponsable(sedeIds),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="eyebrow">{sedeActiva.marca_nombre} / {sedeActiva.nombre}</p>
          <h1 className="text-xl font-semibold">Fabricaciones · Asistente</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Un menú guiado (sin inteligencia artificial, gratis) para consultar estadísticas y
            cargar fabricaciones sin salir de esta pantalla.
          </p>
        </div>
      </div>

      <div className="flex gap-1">
        <Link href={`/fabricaciones?sede=${sedeActiva.id}`} className="fab-tab">
          Historial
        </Link>
        <Link href={`/fabricaciones/estadisticas?sede=${sedeActiva.id}`} className="fab-tab">
          Estadísticas
        </Link>
        <span className="fab-tab activo">Asistente</span>
      </div>

      <AsistenteFabricaciones
        sedeId={sedeActiva.id}
        usuarioNombre={usuario.nombre}
        subrecetas={subrecetas}
        ingredientesPorSubreceta={ingredientesPorSubreceta}
        sedesFisicas={sedesFisicas}
        porReceta={porReceta}
        porResponsable={porResponsable}
        margenPct={MARGEN_TOLERANCIA_PCT}
      />
    </div>
  );
}
