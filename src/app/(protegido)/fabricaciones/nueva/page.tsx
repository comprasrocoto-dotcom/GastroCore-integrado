import Link from "next/link";
import { getUsuarioActual, tieneModulo } from "@/lib/auth/usuario-actual";
import { getSedesVisibles, getSedesFisicasOcultas, resolverSedeActiva } from "@/lib/data/sedes";
import { listarSubrecetasParaFabricar, listarIngredientesTeoricosPorSubreceta } from "@/lib/data/fabricaciones";
import FabricacionForm from "../FabricacionForm";

export default async function NuevaFabricacionPage({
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

  const [subrecetas, ingredientesPorSubreceta, sedesFisicas] = await Promise.all([
    listarSubrecetasParaFabricar(sedeActiva.id),
    listarIngredientesTeoricosPorSubreceta(sedeActiva.id),
    getSedesFisicasOcultas(sedeActiva.marca_id),
  ]);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="eyebrow">{sedeActiva.marca_nombre} / {sedeActiva.nombre}</p>
          <h1 className="text-xl font-semibold">Nueva fabricación</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Registrá la preparación de una subreceta: elegí cuál se preparó y cuánto se usó
            realmente de cada ingrediente.
          </p>
        </div>
        <Link href={`/fabricaciones?sede=${sedeActiva.id}`} className="text-sm text-slate-500 hover:underline">
          Volver
        </Link>
      </div>
      <FabricacionForm
        sedeId={sedeActiva.id}
        usuarioNombre={usuario.nombre}
        subrecetas={subrecetas}
        ingredientesPorSubreceta={ingredientesPorSubreceta}
        sedesFisicas={sedesFisicas}
      />
    </div>
  );
}
