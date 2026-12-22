import { NextResponse } from "next/server";
import { enviarCorreoGmail } from "@/lib/correo-gmail";
import { createAdminClient } from "@/lib/supabase/admin";
import {
  diffIngredientes,
  idsReferenciados,
  type LineaIngredienteSnapshot,
} from "@/lib/diff-ingredientes";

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
 *
 * (22/12/2026, a pedido de Mariluz) Para Receta/Subreceta, el correo
 * ademas trae el detalle linea por linea de que cambio en los
 * ingredientes (se agrego/quito un insumo, o le cambio la cantidad) --
 * comparando la version de historial que dispara este webhook contra la
 * version anterior guardada (ver `diff-ingredientes.ts`). Se consulta con
 * el cliente admin (bypasea RLS) porque esta ruta no tiene sesion de
 * usuario -- es un llamado servidor-a-servidor, igual que el resto de
 * este archivo.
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

const TABLA_HISTORIAL: Record<string, { tabla: string; columnaEntidad: string }> = {
  recetas: { tabla: "historial_recetas", columnaEntidad: "receta_id" },
  subrecetas: { tabla: "historial_subrecetas", columnaEntidad: "subreceta_id" },
};

function escaparHtml(texto: string): string {
  return texto.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

/** Busca la version de historial que disparo este webhook y la anterior,
 * y arma la lista de diferencias en los ingredientes entre las dos. Para
 * Fabricaciones (que no tiene historial propio) o si todavia no hay una
 * version anterior con la que comparar (la entidad recien se creo),
 * devuelve un array vacio -- no es un error, simplemente no hay nada que
 * mostrar. */
async function calcularDetalleIngredientes(tabla: string, entidadId: string | undefined): Promise<string[]> {
  const config = TABLA_HISTORIAL[tabla];
  if (!config || !entidadId) return [];

  const supabase = createAdminClient();
  const { data: versiones } = await supabase
    .from(config.tabla)
    .select("version, snapshot")
    .eq(config.columnaEntidad, entidadId)
    .order("version", { ascending: false })
    .limit(2);

  if (!versiones || versiones.length < 2) return [];

  const snapshotActual = versiones[0].snapshot as { ingredientes?: LineaIngredienteSnapshot[] } | null;
  const snapshotAnterior = versiones[1].snapshot as { ingredientes?: LineaIngredienteSnapshot[] } | null;
  const ingredientesActual = snapshotActual?.ingredientes ?? [];
  const ingredientesAnterior = snapshotAnterior?.ingredientes ?? [];

  const { insumoIds, subrecetaIds } = idsReferenciados(ingredientesAnterior, ingredientesActual);
  const [{ data: insumos }, { data: subrecetasNombres }] = await Promise.all([
    insumoIds.length
      ? supabase.from("insumos").select("id, articulo").in("id", insumoIds)
      : Promise.resolve({ data: [] as { id: string; articulo: string }[] }),
    subrecetaIds.length
      ? supabase.from("subrecetas").select("id, nombre").in("id", subrecetaIds)
      : Promise.resolve({ data: [] as { id: string; nombre: string }[] }),
  ]);

  const nombres = new Map<string, string>();
  for (const fila of insumos ?? []) nombres.set(fila.id, fila.articulo);
  for (const fila of subrecetasNombres ?? []) nombres.set(fila.id, fila.nombre);

  return diffIngredientes(ingredientesAnterior, ingredientesActual, nombres);
}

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

  // Detalle linea por linea de que cambio en los ingredientes (22/12/2026):
  // si falla la consulta, no se corta el envio del correo -- se manda sin
  // el detalle, igual que antes.
  let detalleIngredientes: string[] = [];
  try {
    detalleIngredientes = await calcularDetalleIngredientes(tabla, body.entidad_id);
  } catch {
    detalleIngredientes = [];
  }

  const asunto = `${icono ? icono + " " : ""}${etiquetaTabla} ${accion === "creacion" ? "nueva" : "modificada"}: ${entidad}`;
  const html = `
    <p>${icono ? `<span style="font-size:22px;">${icono}</span> ` : ""}<b>${usuario}</b> ${verbo} <b>${etiquetaTabla.toLowerCase()}</b>: <b>${entidad}</b>.</p>
    <p>${fechaTexto} (hora Colombia)</p>
    ${
      detalleIngredientes.length > 0
        ? `<ul>${detalleIngredientes.map((linea) => `<li>${escaparHtml(linea)}</li>`).join("")}</ul>`
        : ""
    }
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
