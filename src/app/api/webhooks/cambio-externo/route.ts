import { NextResponse } from "next/server";
import { enviarCorreoGmail } from "@/lib/correo-gmail";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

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
 * El correo se manda por Gmail (lib/correo-gmail.ts), con la cuenta de
 * Mariluz y una Contraseña de aplicacion que ella genera y carga ella
 * misma en Vercel (17/12/2026: mismo metodo que ya usa Banco de Facturas,
 * en vez de un servicio externo nuevo como Resend).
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

// Icono segun el tipo de cambio, a pedido de Mariluz (22/12/2026): un chef
// para los cambios de insumos (ingredientes) y un cuaderno para los cambios
// de ficha tecnica. Creacion y edicion general no llevan icono.
const ICONO_ACCION: Record<string, string> = {
  ingredientes: "👨‍🍳",
  ficha_tecnica: "📓",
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
  const icono = ICONO_ACCION[accion];

  const asunto = `${icono ? icono + " " : ""}${etiquetaTabla} ${accion === "creacion" ? "nueva" : "modificada"}: ${entidad}`;
  const html = `
    <p>${icono ? `<span style="font-size:22px;">${icono}</span> ` : ""}<b>${usuario}</b> ${verbo} <b>${etiquetaTabla.toLowerCase()}</b>: <b>${entidad}</b>.</p>
    <p>${fechaTexto} (hora Colombia)</p>
  `.trim();

  const resultado = await enviarCorreoGmail({
    para: process.env.RESEND_TO || "comprasrocoto@gmail.com",
    asunto,
    html,
  });

  if (!resultado.enviado) {
    return NextResponse.json({ enviado: false, error: resultado.error }, { status: 500 });
  }

  return NextResponse.json({ enviado: true, tabla, accion, entidad });
}
