import { NextResponse } from "next/server";
import { createAdminClient } from "@/lib/supabase/admin";
import { enviarCorreoGmail } from "@/lib/correo-gmail";
import {
  calcularCostoCompraParaInsumo,
  prorratearDomicilio,
  type FormatoHiopos,
} from "@/lib/costo-compras";

/**
 * Ruta que llama el Agente de Banco de Facturas cada vez que registra una
 * compra en Hiopos. Por cada línea de la compra:
 *  1. Busca el Formato de Hiopos (tabla formatos_hiopos) para convertir la
 *     cantidad comprada a la unidad base (g/uds/oz).
 *  2. Busca el insumo en GastroCore por su referencia Hiopos + sede.
 *  3. Calcula el costo por unidad de inventario del insumo, ya con IVA y el
 *     domicilio prorrateado incluidos (ver src/lib/costo-compras.ts).
 *  4. Si cambió, actualiza insumos.coste y deja registro en
 *     precios_historicos (igual que una edición manual).
 * Al final manda UN correo con el resumen de lo que corrigió — solo si hubo
 * algo que avisar (cambios o problemas), para no llenarle el correo a
 * Mariluz con compras que no cambiaron nada.
 *
 * No toca nada si no encuentra el insumo o no puede convertir la unidad con
 * seguridad — eso se reporta por correo para que ella lo revise a mano,
 * nunca se adivina (ver costo-compras.ts).
 */

export const dynamic = "force-dynamic";
export const maxDuration = 30;

type LineaCompraEntrada = {
  referenciaHiopos: string;
  nombreProducto?: string;
  codigoFormato: number;
  cantidadFormato: number;
  valorLinea: number;
  ivaPct: number;
  ivaIncluido: boolean;
};

type CuerpoPrecioCompra = {
  numeroPedido?: string;
  sedeId: string;
  domicilioTotal?: number;
  lineas: LineaCompraEntrada[];
};

type ResultadoActualizado = {
  referenciaHiopos: string;
  articulo: string;
  costeAnterior: number;
  costeNuevo: number;
};

type ResultadoProblema = {
  referenciaHiopos: string | null;
  codigoFormato: number | null;
  motivo: string;
};

function validarCuerpo(valor: unknown): valor is CuerpoPrecioCompra {
  if (!valor || typeof valor !== "object") return false;
  const v = valor as Record<string, unknown>;
  if (typeof v.sedeId !== "string" || v.sedeId.length === 0) return false;
  if (!Array.isArray(v.lineas) || v.lineas.length === 0) return false;
  return v.lineas.every((l) => {
    if (!l || typeof l !== "object") return false;
    const linea = l as Record<string, unknown>;
    return (
      typeof linea.referenciaHiopos === "string" &&
      linea.referenciaHiopos.length > 0 &&
      typeof linea.codigoFormato === "number" &&
      typeof linea.cantidadFormato === "number" &&
      typeof linea.valorLinea === "number" &&
      typeof linea.ivaPct === "number" &&
      typeof linea.ivaIncluido === "boolean"
    );
  });
}

export async function POST(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.GC_COMPRAS_WEBHOOK_SECRET || auth !== `Bearer ${process.env.GC_COMPRAS_WEBHOOK_SECRET}`) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }

  let cuerpo: unknown;
  try {
    cuerpo = await req.json();
  } catch {
    return NextResponse.json({ error: "cuerpo invalido" }, { status: 400 });
  }

  if (!validarCuerpo(cuerpo)) {
    return NextResponse.json({ error: "cuerpo invalido: faltan campos o tienen el tipo incorrecto" }, { status: 400 });
  }

  const { numeroPedido, sedeId, domicilioTotal = 0, lineas } = cuerpo;
  const admin = createAdminClient();

  // 1) Traer todos los Formatos de Hiopos que necesitamos, en una sola consulta.
  const codigosFormato = Array.from(new Set(lineas.map((l) => l.codigoFormato)));
  const { data: formatosData, error: errorFormatos } = await admin
    .from("formatos_hiopos")
    .select("codigo_formato, formato, medida, unidad_medida")
    .in("codigo_formato", codigosFormato);

  if (errorFormatos) {
    return NextResponse.json({ error: `error leyendo formatos_hiopos: ${errorFormatos.message}` }, { status: 500 });
  }
  const formatosPorCodigo = new Map<number, FormatoHiopos>(
    (formatosData ?? []).map((f) => [f.codigo_formato, f as FormatoHiopos])
  );

  // 2) Traer todos los insumos de la sede que puedan matchear por referencia, en una sola consulta.
  const referencias = Array.from(new Set(lineas.map((l) => l.referenciaHiopos)));
  const { data: insumosData, error: errorInsumos } = await admin
    .from("insumos")
    .select("id, referencia, articulo, coste, unidad_codigo, activo")
    .eq("sede_id", sedeId)
    .in("referencia", referencias);

  if (errorInsumos) {
    return NextResponse.json({ error: `error leyendo insumos: ${errorInsumos.message}` }, { status: 500 });
  }
  const insumosPorReferencia = new Map(
    (insumosData ?? []).filter((i) => i.referencia).map((i) => [i.referencia as string, i])
  );

  // 3) Domicilio prorrateado por línea, proporcional al valor de cada línea.
  const domicilioPorLinea =
    domicilioTotal > 0
      ? prorratearDomicilio(lineas.map((l) => l.valorLinea), domicilioTotal)
      : lineas.map(() => 0);

  const actualizados: ResultadoActualizado[] = [];
  const sinCambio: string[] = [];
  const problemas: ResultadoProblema[] = [];

  for (let i = 0; i < lineas.length; i++) {
    const linea = lineas[i];
    const formato = formatosPorCodigo.get(linea.codigoFormato);
    if (!formato) {
      problemas.push({
        referenciaHiopos: linea.referenciaHiopos,
        codigoFormato: linea.codigoFormato,
        motivo: `No se encontró el Formato de Hiopos con código ${linea.codigoFormato} en formatos_hiopos.`,
      });
      continue;
    }

    const insumo = insumosPorReferencia.get(linea.referenciaHiopos);
    if (!insumo) {
      problemas.push({
        referenciaHiopos: linea.referenciaHiopos,
        codigoFormato: linea.codigoFormato,
        motivo: `No se encontró ningún insumo activo con referencia "${linea.referenciaHiopos}" en esta sede.`,
      });
      continue;
    }
    if (!insumo.activo) {
      problemas.push({
        referenciaHiopos: linea.referenciaHiopos,
        codigoFormato: linea.codigoFormato,
        motivo: `El insumo "${insumo.articulo}" (referencia ${linea.referenciaHiopos}) está inactivo, no se actualizó el costo.`,
      });
      continue;
    }

    let resultado: ReturnType<typeof calcularCostoCompraParaInsumo>;
    try {
      resultado = calcularCostoCompraParaInsumo(
        {
          cantidadFormato: linea.cantidadFormato,
          valorLinea: linea.valorLinea,
          ivaPct: linea.ivaPct,
          ivaIncluido: linea.ivaIncluido,
          domicilioProrrateado: domicilioPorLinea[i] ?? 0,
          formato,
        },
        insumo.unidad_codigo
      );
    } catch (e) {
      problemas.push({
        referenciaHiopos: linea.referenciaHiopos,
        codigoFormato: linea.codigoFormato,
        motivo: e instanceof Error ? e.message : "error desconocido calculando el costo",
      });
      continue;
    }

    if (!resultado.convertible) {
      problemas.push({
        referenciaHiopos: linea.referenciaHiopos,
        codigoFormato: linea.codigoFormato,
        motivo: `${insumo.articulo}: ${resultado.motivo}`,
      });
      continue;
    }

    const costeNuevo = Math.round(resultado.costoPorUnidadInsumo * 100) / 100;
    const costeAnterior = Number(insumo.coste);

    if (costeNuevo === costeAnterior) {
      sinCambio.push(linea.referenciaHiopos);
      continue;
    }

    const { error: errorUpdate } = await admin
      .from("insumos")
      .update({ coste: costeNuevo, actualizado_en: new Date().toISOString() })
      .eq("id", insumo.id);

    if (errorUpdate) {
      problemas.push({
        referenciaHiopos: linea.referenciaHiopos,
        codigoFormato: linea.codigoFormato,
        motivo: `No se pudo actualizar el costo de "${insumo.articulo}": ${errorUpdate.message}`,
      });
      continue;
    }

    await admin.from("precios_historicos").insert({
      sede_id: sedeId,
      insumo_id: insumo.id,
      coste: costeNuevo,
      coste_anterior: costeAnterior,
      diferencia: Math.round((costeNuevo - costeAnterior) * 100) / 100,
      motivo: `Compra ingresada en Hiopos${numeroPedido ? ` (pedido ${numeroPedido})` : ""}`,
    });

    actualizados.push({
      referenciaHiopos: linea.referenciaHiopos,
      articulo: insumo.articulo,
      costeAnterior,
      costeNuevo,
    });
  }

  let correoEnviado = false;
  let correoError: string | undefined;

  if (actualizados.length > 0 || problemas.length > 0) {
    const filasActualizadas = actualizados
      .map(
        (a) =>
          `<tr><td>${a.articulo}</td><td>${a.referenciaHiopos}</td><td>$${a.costeAnterior.toLocaleString("es-CO")}</td><td>$${a.costeNuevo.toLocaleString("es-CO")}</td></tr>`
      )
      .join("");
    const filasProblemas = problemas
      .map((p) => `<tr><td>${p.referenciaHiopos ?? "-"}</td><td>${p.codigoFormato ?? "-"}</td><td>${p.motivo}</td></tr>`)
      .join("");

    const html = `
      <h2>Precios actualizados por una compra en Hiopos${numeroPedido ? ` (pedido ${numeroPedido})` : ""}</h2>
      ${
        actualizados.length > 0
          ? `<h3>Costos corregidos (${actualizados.length})</h3>
             <table border="1" cellpadding="6" cellspacing="0">
               <tr><th>Insumo</th><th>Referencia</th><th>Costo anterior</th><th>Costo nuevo</th></tr>
               ${filasActualizadas}
             </table>`
          : "<p>No hubo cambios de costo en esta compra.</p>"
      }
      ${
        problemas.length > 0
          ? `<h3>No se pudieron revisar (${problemas.length})</h3>
             <table border="1" cellpadding="6" cellspacing="0">
               <tr><th>Referencia</th><th>Código Formato</th><th>Motivo</th></tr>
               ${filasProblemas}
             </table>`
          : ""
      }
    `;

    const resultadoCorreo = await enviarCorreoGmail({
      para: process.env.RESEND_TO || "comprasrocoto@gmail.com",
      asunto:
        actualizados.length > 0
          ? `Gastro Central: ${actualizados.length} precio(s) corregido(s) por compra${numeroPedido ? ` (${numeroPedido})` : ""}`
          : `Gastro Central: compra con ${problemas.length} producto(s) sin revisar${numeroPedido ? ` (${numeroPedido})` : ""}`,
      html,
    });
    correoEnviado = resultadoCorreo.enviado;
    correoError = resultadoCorreo.error;
  }

  return NextResponse.json({
    procesadas: lineas.length,
    actualizadas: actualizados,
    sinCambio,
    problemas,
    correoEnviado,
    ...(correoError ? { correoError } : {}),
  });
}
