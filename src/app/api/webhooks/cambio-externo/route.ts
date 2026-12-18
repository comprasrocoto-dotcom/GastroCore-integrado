import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/**
 * Webhook interno para avisar a Mariluz por correo, al instante, cuando
 * alguien MAS QUE ELLA crea o edita una Receta, crea o edita una Subreceta,
 * o registra una Fabricacion nueva (17/12/2026, a pedido de Mariluz).
 *
 * Quien llama esta ruta: un trigger de Postgres (via la extension pg_net),
 * disparado justo despues de cada insert en historial_recetas,
 * historial_subrecetas o fabricaciones -- nunca Vercel Cron, nunca un
 * humano directamente. Por eso la proteccion es un secreto propio
 * (GC_WEBHOOK_SECRET), generado por Claude y guardado tambien en el Vault
 * de Supabase -- Mariluz nunca lo ve ni lo escribe en ningun lado.
 *
 * El correo se manda con el mismo Resend que ya usa el resumen diario del
 * robot de Fabricaciones (variables RESEND_API_KEY / RESEND_TO / RESEND_FROM
 * ya configuradas en Vercel) -- no se duplica ni se expone esa clave en
 * ningun otro lado.
 */

type CuerpoWebhook = {
  tabla?: string;
  accion?: string;
  usuario_nombre?: string;
  entidad_nombre?: string;
  entidad_id?: string;
  fecha?: string;
};

const ETIQUETA_TABLA: Record<string, string> = {
  recetas: "Receta",
  subrecetas: "Subreceta",
  fabricaciones: "Fabricación",
};

const ETIQUETA_ACCION: Record<string, string> = {
  creacion: "creó",
  edicion: "editó",
  ingredientes: "cambió los ingredientes de",
  ficha_tecnica: "cambió la ficha técnica de",
};

export async function POST(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.GC_WEBHOOK_SECRET || auth !== `Bearer ${process.env.GC_WEBHOOK_SECRET}`) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }

  let body: CuerpoWebhook;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "cuerpo invalido" }, { status: 400 });
  }

  const tabla = body.tabla ?? "desconocida";
  const accion = body.accion ?? "cambio";
  const usuario = body.usuario_nombre ?? "alguien";
  const entidad = body.entidad_nombre ?? "sin nombre";
  const fecha = body.fecha ? new Date(body.fecha) : new Date();
  const fechaTexto = fecha.toLocaleString("es-CO", { timeZone: "America/Bogota" });

  const etiquetaTabla = ETIQUETA_TABLA[tabla] ?? tabla;
  const verbo = ETIQUETA_ACCION[accion] ?? "cambió";

  const asunto = `${etiquetaTabla} ${accion === "creacion" ? "nueva" : "modificada"}: ${entidad}`;
  const html = `
    <p><b>${usuario}</b> ${verbo} <b>${etiquetaTabla.toLowerCase()}</b>: <b>${entidad}</b>.</p>
    <p>${fechaTexto} (hora Colombia)</p>
  `.trim();

  if (!process.env.RESEND_API_KEY) {
    return NextResponse.json({ enviado: false, error: "Falta configurar RESEND_API_KEY en Vercel." }, { status: 500 });
  }

  const resp = await fetch("https://api.resend.com/emails", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
    },
    body: JSON.stringify({
      from: process.env.RESEND_FROM || "Gastro Central <onboarding@resend.dev>",
      to: [process.env.RESEND_TO || "comprasrocoto@gmail.com"],
      subject: asunto,
      html,
    }),
  });

  if (!resp.ok) {
    const texto = await resp.text();
    return NextResponse.json({ enviado: false, error: texto }, { status: 502 });
  }

  return NextResponse.json({ enviado: true, tabla, accion, entidad });
}
