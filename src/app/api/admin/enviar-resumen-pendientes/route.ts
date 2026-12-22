import { NextResponse } from "next/server";
import { enviarCorreoGmail } from "@/lib/correo-gmail";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Endpoint de un solo uso (22/12/2026): le manda a Mariluz, por correo, el
 * resumen de los cambios de Recetas/Subrecetas/Fabricaciones hechos por
 * OTRAS personas desde el 17/12 que deberían haber disparado el aviso
 * instantáneo por correo, pero nunca llegaron porque ese aviso estuvo roto
 * en silencio por el bug del middleware (ver docs/arquitectura.md, 22/12).
 *
 * El contenido del correo ya viene armado (no consulta la base en vivo):
 * es el resumen agrupado por tabla/usuario/acción que se sacó con una
 * consulta puntual a Supabase al momento de diagnosticar el bug. Pensado
 * para usarse una sola vez y después borrarse — no es parte del flujo
 * normal del sistema.
 */

const FILAS: Array<{
  tabla: string;
  usuario: string;
  accion: string;
  cantidad: number;
  desde: string;
  hasta: string;
}> = [
  { tabla: "Recetas", usuario: "Patricia", accion: "creó", cantidad: 6, desde: "21/12", hasta: "22/12" },
  { tabla: "Recetas", usuario: "Patricia", accion: "editó", cantidad: 2, desde: "21/12", hasta: "22/12" },
  { tabla: "Recetas", usuario: "Patricia", accion: "cambió la ficha técnica de", cantidad: 14, desde: "21/12", hasta: "22/12" },
  { tabla: "Recetas", usuario: "Mauricio Jimenez", accion: "cambió la ficha técnica de", cantidad: 91, desde: "17/12", hasta: "22/12" },
  { tabla: "Recetas", usuario: "Nicolas Londoño", accion: "editó", cantidad: 10, desde: "18/12", hasta: "18/12" },
  { tabla: "Recetas", usuario: "Carlos Mario Salzar", accion: "editó", cantidad: 1, desde: "21/12", hasta: "21/12" },
  { tabla: "Subrecetas", usuario: "Patricia", accion: "editó", cantidad: 13, desde: "21/12", hasta: "21/12" },
  { tabla: "Subrecetas", usuario: "Patricia", accion: "cambió la ficha técnica de", cantidad: 2, desde: "21/12", hasta: "21/12" },
  { tabla: "Subrecetas", usuario: "Mauricio Jimenez", accion: "editó", cantidad: 2, desde: "17/12", hasta: "22/12" },
  { tabla: "Fabricaciones", usuario: "Rocoto Provenza", accion: "registró", cantidad: 27, desde: "17/12", hasta: "22/12" },
  { tabla: "Fabricaciones", usuario: "Malanga", accion: "registró", cantidad: 44, desde: "17/12", hasta: "21/12" },
  { tabla: "Fabricaciones", usuario: "Asmterdam Cocina", accion: "registró", cantidad: 21, desde: "16/12", hasta: "21/12" },
  { tabla: "Fabricaciones", usuario: "Patricia", accion: "registró", cantidad: 10, desde: "17/12", hasta: "21/12" },
];

function filasDeTabla(tabla: string) {
  return FILAS.filter((f) => f.tabla === tabla)
    .map(
      (f) =>
        `<li><b>${f.usuario}</b> ${f.accion} ${f.cantidad} ${
          f.cantidad === 1 ? "vez" : "veces"
        } (${f.desde}–${f.hasta})</li>`
    )
    .join("\n");
}

function totalDeTabla(tabla: string) {
  return FILAS.filter((f) => f.tabla === tabla).reduce((s, f) => s + f.cantidad, 0);
}

export async function POST(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.GC_WEBHOOK_SECRET || auth !== `Bearer ${process.env.GC_WEBHOOK_SECRET}`) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }

  const html = `
    <p>Mientras el aviso automático por correo estuvo roto en silencio (por
    el bug del middleware que bloqueaba las rutas de API — ver
    docs/arquitectura.md del 22/12), hubo estos cambios de otras personas
    que no te llegaron a avisar en su momento. Fechas en hora Colombia.</p>

    <p><b>Recetas</b> (${totalDeTabla("Recetas")} cambios en total):</p>
    <ul>${filasDeTabla("Recetas")}</ul>

    <p><b>Subrecetas</b> (${totalDeTabla("Subrecetas")} cambios en total):</p>
    <ul>${filasDeTabla("Subrecetas")}</ul>

    <p><b>Fabricaciones</b> (${totalDeTabla("Fabricaciones")} registradas en total):</p>
    <ul>${filasDeTabla("Fabricaciones")}</ul>

    <p>Esto es un resumen agrupado, no el detalle de cada cambio uno por
    uno. El aviso instantáneo ya está arreglado — desde ahora los próximos
    cambios de otras personas te van a volver a llegar al momento.</p>
  `.trim();

  const resultado = await enviarCorreoGmail({
    para: process.env.RESEND_TO || "comprasrocoto@gmail.com",
    asunto: "Resumen de cambios que no te avisaron (bug ya arreglado)",
    html,
  });

  if (!resultado.enviado) {
    return NextResponse.json({ enviado: false, error: resultado.error }, { status: 500 });
  }

  return NextResponse.json({ enviado: true });
}
