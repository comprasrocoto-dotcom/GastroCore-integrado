import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";

export const dynamic = "force-dynamic";

/**
 * Resumen diario por correo del robot de Fabricaciones (16/12/2026, a
 * pedido de Mariluz). Lo dispara Vercel Cron una vez al dia (ver
 * vercel.json) y manda, por correo, lo que paso el dia de AYER completo
 * (hora Colombia): cuantas fabricaciones quedaron registradas solas en
 * Hiopos, y el detalle de las que fallaron o quedaron para revisar
 * (`fabricacion_bot_eventos`, que los bots de robot-hiopos escriben desde
 * hoy en cada error/revision). No cambia nada del flujo de reintentos de
 * `fabricaciones.estado_hiopos` -- es solo lectura, para avisar.
 *
 * El correo se manda con Resend (https://resend.com). Mariluz crea su
 * propia cuenta y carga la API key directamente en Vercel (variable
 * RESEND_API_KEY) -- este codigo nunca la ve ni la pide.
 */

function rangoDeAyerColombia(): { desde: string; hasta: string; etiqueta: string } {
  // Colombia es UTC-5 todo el año (sin horario de verano), asi que el
  // calculo es un offset fijo en vez de usar Intl con zona horaria.
  const OFFSET_HORAS = 5;
  const ahoraColombia = new Date(Date.now() - OFFSET_HORAS * 3600 * 1000);
  const ayer = new Date(ahoraColombia);
  ayer.setUTCDate(ayer.getUTCDate() - 1);
  const y = ayer.getUTCFullYear();
  const m = String(ayer.getUTCMonth() + 1).padStart(2, "0");
  const d = String(ayer.getUTCDate()).padStart(2, "0");
  return {
    desde: `${y}-${m}-${d}T00:00:00-05:00`,
    hasta: `${y}-${m}-${d}T23:59:59-05:00`,
    etiqueta: `${d}/${m}/${y}`,
  };
}

type EventoFila = {
  tipo: string;
  mensaje: string | null;
  documento: string | null;
  fabricaciones: { subrecetas: { nombre: string } | null; sedes: { nombre: string } | null } | null;
};

function listaHtml(titulo: string, emoji: string, eventos: EventoFila[]): string {
  if (eventos.length === 0) return "";
  const items = eventos
    .map((e) => {
      const receta = e.fabricaciones?.subrecetas?.nombre ?? "—";
      const sede = e.fabricaciones?.sedes?.nombre ?? "—";
      const detalle = (e.mensaje ?? "sin detalle").replace(/</g, "&lt;");
      return `<li><b>${receta}</b> (${sede}): ${detalle}</li>`;
    })
    .join("");
  return `<h3>${emoji} ${titulo} (${eventos.length})</h3><ul>${items}</ul>`;
}

export async function GET(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.CRON_SECRET || auth !== `Bearer ${process.env.CRON_SECRET}`) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }

  const { desde, hasta, etiqueta } = rangoDeAyerColombia();
  const supabase = createAdminClient();

  const [{ data: exitosas, error: errorExitosas }, { data: eventos, error: errorEventos }] = await Promise.all([
    supabase
      .from("fabricaciones")
      .select("id")
      .eq("estado_hiopos", "enviado")
      .gte("hiopos_actualizado_en", desde)
      .lte("hiopos_actualizado_en", hasta),
    supabase
      .from("fabricacion_bot_eventos")
      .select("tipo, mensaje, documento, fabricaciones(subrecetas(nombre), sedes(nombre))")
      .gte("creado_en", desde)
      .lte("creado_en", hasta)
      .order("creado_en", { ascending: true }),
  ]);

  if (errorExitosas || errorEventos) {
    return NextResponse.json(
      { error: (errorExitosas ?? errorEventos)?.message ?? "error consultando Supabase" },
      { status: 500 }
    );
  }

  const nExitosas = exitosas?.length ?? 0;
  const listaEventos = (eventos ?? []) as unknown as EventoFila[];
  const errores = listaEventos.filter((e) => e.tipo === "error");
  const revisiones = listaEventos.filter((e) => e.tipo === "revision");

  // Sin ninguna actividad ese dia (el robot no corrio o no tenia nada
  // pendiente en todo el dia): no vale la pena mandar un correo vacio.
  if (nExitosas === 0 && errores.length === 0 && revisiones.length === 0) {
    return NextResponse.json({ enviado: false, motivo: "sin actividad", etiqueta });
  }

  const html = `
    <h2>Robot de Fabricaciones — resumen del ${etiqueta}</h2>
    <p><b>${nExitosas}</b> fabricaci${nExitosas === 1 ? "ón" : "ones"} registrada${nExitosas === 1 ? "" : "s"} sola${
    nExitosas === 1 ? "" : "s"
  } en Hiopos.</p>
    ${listaHtml("Fallaron", "⚠️", errores)}
    ${listaHtml("Quedaron para revisar", "🔎", revisiones)}
    ${errores.length === 0 && revisiones.length === 0 ? "<p>Sin fallas ni pendientes de revisión. 🎉</p>" : ""}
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
      subject: `Robot de Fabricaciones — resumen del ${etiqueta}`,
      html,
    }),
  });

  if (!resp.ok) {
    const texto = await resp.text();
    return NextResponse.json({ enviado: false, error: texto }, { status: 502 });
  }

  return NextResponse.json({
    enviado: true,
    etiqueta,
    exitosas: nExitosas,
    errores: errores.length,
    revisiones: revisiones.length,
  });
}
