import Link from "next/link";
import { getUsuarioActual, tieneModulo } from "@/lib/auth/usuario-actual";
import { getSedesVisibles, resolverSedeActiva } from "@/lib/data/sedes";
import { listarItemsEvaluables } from "@/lib/data/evaluaciones";
import EvaluacionForm from "../EvaluacionForm";

export default async function NuevaEvaluacionPage({
  searchParams,
}: {
  searchParams: { sede?: string };
}) {
  const usuario = await getUsuarioActual();
  if (!usuario) return null;

  if (!tieneModulo(usuario, "evaluaciones")) {
    return <p style={{ color: "var(--muted)" }}>No tenés permiso para ver esta pantalla.</p>;
  }

  const sedesVisibles = await getSedesVisibles();
  const sedeActiva = resolverSedeActiva(usuario, sedesVisibles, searchParams.sede);
  if (!sedeActiva) return <p style={{ color: "var(--muted)" }}>No hay ninguna sede disponible.</p>;

  const items = await listarItemsEvaluables(sedeActiva.id);

  return (
    <div className="flex flex-col gap-4">
      <div className="flex items-start justify-between">
        <div>
          <p className="eyebrow">
            {sedeActiva.marca_nombre} / {sedeActiva.nombre}
          </p>
          <h1 className="text-xl font-semibold">Nueva evaluación de conocimiento</h1>
          <p className="mt-1 text-sm" style={{ color: "var(--muted)" }}>
            Elegí la receta o subreceta y quién la va a responder.
          </p>
        </div>
        <Link href={`/evaluaciones?sede=${sedeActiva.id}`} className="text-sm text-slate-500 hover:underline">
          Volver
        </Link>
      </div>

      {items.length === 0 ? (
        <p className="card p-4 text-sm" style={{ color: "var(--muted)" }}>
          Todavía no hay ninguna receta o subreceta con ficha técnica cargada en esta sede — cargá al
          menos una (preparación + emplatado) antes de poder evaluarla acá.
        </p>
      ) : (
        <EvaluacionForm sedeId={sedeActiva.id} items={items} />
      )}
    </div>
  );
}
