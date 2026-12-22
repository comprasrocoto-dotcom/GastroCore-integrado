import { NextResponse } from "next/server";
import { enviarCorreoGmail } from "@/lib/correo-gmail";

export const dynamic = "force-dynamic";
export const maxDuration = 30;

/**
 * Endpoint de un solo uso (22/12/2026, segunda version): Mariluz pidio ver
 * el detalle completo (que cambio exactamente en cada receta/subreceta,
 * no solo conteos) del resumen de cambios que no le avisaron por el bug
 * del middleware (ver docs/arquitectura.md, 22/12). El HTML ya viene
 * armado -- se calculo comparando snapshot contra snapshot anterior de
 * cada historial_recetas/historial_subrecetas (que insumo se agrego/quito,
 * que campo de ficha tecnica cambio, etc). Para usarse una sola vez y
 * despues borrarse -- no es parte del flujo normal del sistema.
 */

const HTML = `<p>Versión con detalle completo (no solo conteos) de los cambios de otras
personas, desde el 17/12, que deberían haberte avisado al instante y no
llegaron por el bug del middleware (ya arreglado — ver docs/arquitectura.md
del 22/12). Fechas y horas en hora Colombia, de más reciente a más
antiguo.</p>

<p><b>Recetas</b> (84 cambios con contenido, 40 guardados duplicados sin diferencias no listados):</p>
<ul>
<li>22/12 11:30 — <b>Mauricio Jimenez</b> en <b>PARIHUELA</b>: tiempo_min: None -> 12</li>
<li>22/12 10:19 — <b>Patricia</b> en <b>MOSCOW MULE</b>: cambio en preparacion; cambio en emplatado; cambio en notas</li>
<li>22/12 10:18 — <b>Patricia</b> en <b>MOSCOW MULE</b>: receta nueva</li>
<li>22/12 10:11 — <b>Patricia</b> en <b>PALOMA CLASICA</b>: cambio en preparacion; cambio en emplatado; cambio en notas</li>
<li>22/12 10:10 — <b>Patricia</b> en <b>PALOMA CLASICA</b>: agregó SAL REFISAL X 1000G (2 GR)</li>
<li>22/12 10:10 — <b>Patricia</b> en <b>PALOMA CLASICA</b>: receta nueva</li>
<li>21/12 19:55 — <b>Patricia</b> en <b>TOMMYS MARGARITA</b>: cambio en preparacion; cambio en emplatado</li>
<li>21/12 19:54 — <b>Patricia</b> en <b>TOMMYS MARGARITA</b>: receta nueva</li>
<li>21/12 19:48 — <b>Patricia</b> en <b>MARGARITA PATRON</b>: cambio en preparacion; cambio en emplatado; cambio en notas</li>
<li>21/12 19:43 — <b>Patricia</b> en <b>MARGARITA PATRON</b>: agregó SUB. LIMON DESHIDRATADO (2 )</li>
<li>21/12 19:43 — <b>Patricia</b> en <b>MARGARITA PATRON</b>: receta nueva</li>
<li>21/12 19:39 — <b>Patricia</b> en <b>MARGARITA DON JULIO</b>: cambio en preparacion; cambio en emplatado; cambio en notas</li>
<li>21/12 19:37 — <b>Patricia</b> en <b>MARGARITA DON JULIO</b>: receta nueva</li>
<li>21/12 19:31 — <b>Patricia</b> en <b>MARGARITA CLASICA</b>: cambio en preparacion; cambio en emplatado; cambio en notas</li>
<li>21/12 19:29 — <b>Patricia</b> en <b>MARGARITA CLASICA</b>: receta nueva</li>
<li>21/12 17:18 — <b>Mauricio Jimenez</b> en <b>CEVICHE DE CAMARONES</b>: cambio en emplatado</li>
<li>21/12 13:35 — <b>Carlos Mario Salzar</b> en <b>AGUA PANNA</b>: precio_real: 22000 -> 23000</li>
<li>18/12 18:27 — <b>Mauricio Jimenez</b> en <b>SPRING ROLLS DE NUTELLA</b>: cambio en emplatado</li>
<li>18/12 18:15 — <b>Mauricio Jimenez</b> en <b>CHAUFA VEGETARIANA</b>: cambio en preparacion</li>
<li>18/12 18:11 — <b>Mauricio Jimenez</b> en <b>CHAUFA VEGETARIANA</b>: cambio en preparacion; cambio en emplatado</li>
<li>18/12 18:00 — <b>Mauricio Jimenez</b> en <b>ARROZ CHAUFA POLLO</b>: cambio en preparacion; cambio en emplatado</li>
<li>18/12 17:57 — <b>Mauricio Jimenez</b> en <b>ARROZ CHAUFA POLLO Y SOLOMO</b>: cambio en preparacion; cambio en emplatado</li>
<li>18/12 17:51 — <b>Mauricio Jimenez</b> en <b>ARROZ CHAUFA SOLOMITO</b>: cambio en preparacion; cambio en emplatado</li>
<li>18/12 17:49 — <b>Mauricio Jimenez</b> en <b>ARROZ CHAUFA DE MARISCOS</b>: cambio en preparacion; cambio en emplatado</li>
<li>18/12 17:41 — <b>Mauricio Jimenez</b> en <b>CHAUFA SOLOMITO Y MARISCOS</b>: cambio en preparacion; cambio en emplatado</li>
<li>18/12 17:36 — <b>Mauricio Jimenez</b> en <b>ARRISOTADO A LA HUANCAINA</b>: cambio en preparacion; cambio en emplatado</li>
<li>18/12 17:12 — <b>Mauricio Jimenez</b> en <b>ALFAJOR ROCOTO</b>: cambio en emplatado</li>
<li>18/12 13:53 — <b>Nicolas Londoño</b> en <b>ENSALADA CESAR</b>: precio_real: 42000 -> 39000</li>
<li>18/12 13:32 — <b>Nicolas Londoño</b> en <b>STRACCIATELLA CASA DE NADIE</b>: precio_real: 58000 -> 62000</li>
<li>18/12 13:29 — <b>Nicolas Londoño</b> en <b>ENSALADA GRIEGA</b>: precio_real: 27000 -> 29000</li>
<li>18/12 13:28 — <b>Nicolas Londoño</b> en <b>ENSALADA GRIEGA</b>: precio_real: 35000 -> 27000</li>
<li>18/12 13:21 — <b>Nicolas Londoño</b> en <b>MEJILLONES AND FRIES</b>: precio_real: 124000 -> 74000</li>
<li>18/12 12:26 — <b>Nicolas Londoño</b> en <b>TARTA VASCA DE PISTACHO</b>: precio_real: 45000 -> 35000; quitó GELATO VAINILLA FIOR DI LATE FERRARA (800 GR) (60 GR)</li>
<li>18/12 09:56 — <b>Nicolas Londoño</b> en <b>MILANESA A LA PARMIGGIANA</b>: precio_real: 45000 -> 55000</li>
<li>17/12 17:42 — <b>Mauricio Jimenez</b> en <b>TRILOGIA DE CEVICHES</b>: cambio en emplatado</li>
<li>17/12 17:40 — <b>Mauricio Jimenez</b> en <b>CAUSA DE SALMON ACEVICHADA</b>: cambio en emplatado</li>
<li>17/12 17:39 — <b>Mauricio Jimenez</b> en <b>CAUSA DE CAMARONES</b>: cambio en emplatado</li>
<li>17/12 17:38 — <b>Mauricio Jimenez</b> en <b>TARTAR DE ATUN</b>: cambio en emplatado</li>
<li>17/12 17:36 — <b>Mauricio Jimenez</b> en <b>CAUSA DE ATUN</b>: cambio en emplatado</li>
<li>17/12 17:24 — <b>Mauricio Jimenez</b> en <b>CAUSA LIMEÑA</b>: cambio en emplatado</li>
<li>17/12 17:23 — <b>Mauricio Jimenez</b> en <b>CEVICHE PERUANO</b>: cambio en emplatado</li>
<li>17/12 17:17 — <b>Mauricio Jimenez</b> en <b>MIXTO TRADICIONAL</b>: cambio en emplatado</li>
<li>17/12 17:08 — <b>Mauricio Jimenez</b> en <b>CEVICHE ROCOTO</b>: cambio en emplatado</li>
<li>17/12 17:06 — <b>Mauricio Jimenez</b> en <b>TORNADO TRUFADO</b>: cambio en emplatado</li>
<li>17/12 17:05 — <b>Mauricio Jimenez</b> en <b>TORNADO DE SALMÓN</b>: cambio en emplatado</li>
<li>17/12 17:02 — <b>Mauricio Jimenez</b> en <b>CHICHARRONCITOS ACEVICHADOS</b>: cambio en emplatado</li>
<li>17/12 17:00 — <b>Mauricio Jimenez</b> en <b>SPRING ROLLS AJÍ DE GALLINA</b>: cambio en emplatado</li>
<li>17/12 16:58 — <b>Mauricio Jimenez</b> en <b>JALEA MIXTA</b>: cambio en emplatado</li>
<li>17/12 16:57 — <b>Mauricio Jimenez</b> en <b>LANGOSTINOS CROCANTES</b>: cambio en emplatado</li>
<li>17/12 16:55 — <b>Mauricio Jimenez</b> en <b>LECHE DE TIGRE 2.0</b>: cambio en emplatado</li>
<li>17/12 16:53 — <b>Mauricio Jimenez</b> en <b>PIQUEO DE MAR</b>: cambio en emplatado</li>
<li>17/12 16:52 — <b>Mauricio Jimenez</b> en <b>TIRADITO TRES SABORES</b>: cambio en emplatado</li>
<li>17/12 16:47 — <b>Mauricio Jimenez</b> en <b>TRILOGIA DE CAUSAS</b>: cambio en emplatado</li>
<li>17/12 16:45 — <b>Mauricio Jimenez</b> en <b>PIQUEO CRIOLLO</b>: cambio en emplatado</li>
<li>17/12 16:37 — <b>Mauricio Jimenez</b> en <b>CEVICHE DE CHAMPIÑONES</b>: cambio en emplatado</li>
<li>17/12 16:27 — <b>Mauricio Jimenez</b> en <b>CAUSA ACEVICHADA</b>: cambio en emplatado</li>
<li>17/12 16:24 — <b>Mauricio Jimenez</b> en <b>PAPA RELLENA</b>: cambio en emplatado</li>
<li>17/12 16:22 — <b>Mauricio Jimenez</b> en <b>PAPA RELLENA</b>: cambio en emplatado</li>
<li>17/12 16:19 — <b>Mauricio Jimenez</b> en <b>ARROZ PERUANO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 16:16 — <b>Mauricio Jimenez</b> en <b>LOMITO SALSA DE QUESO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 16:11 — <b>Mauricio Jimenez</b> en <b>SECO DE RES CON FRIJOLES</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 15:49 — <b>Mauricio Jimenez</b> en <b>AEROPUERTO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 15:40 — <b>Mauricio Jimenez</b> en <b>COSTILLA ROCOTO</b>: cambio en preparacion</li>
<li>17/12 15:34 — <b>Mauricio Jimenez</b> en <b>COSTILLA ROCOTO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 15:30 — <b>Mauricio Jimenez</b> en <b>AJÍ DE GALLINA</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 15:10 — <b>Mauricio Jimenez</b> en <b>ARROZ NORTEÑO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 14:59 — <b>Mauricio Jimenez</b> en <b>TRILOGÍA PERÚ</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 14:36 — <b>Mauricio Jimenez</b> en <b>PULPO SALTADO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 14:29 — <b>Mauricio Jimenez</b> en <b>PARIHUELA</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 14:22 — <b>Mauricio Jimenez</b> en <b>AGUADITO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 14:13 — <b>Mauricio Jimenez</b> en <b>ARROZ CHAUFA CAMARON</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 13:19 — <b>Mauricio Jimenez</b> en <b>ARROZ CREMOSO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 13:11 — <b>Mauricio Jimenez</b> en <b>ARROZ ROCOTO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 13:01 — <b>Mauricio Jimenez</b> en <b>ATUN DE LA CASA</b>: cambio en preparacion</li>
<li>17/12 12:58 — <b>Mauricio Jimenez</b> en <b>ATUN DE LA CASA</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 12:55 — <b>Mauricio Jimenez</b> en <b>CHEVICHE PARRILLADO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 12:41 — <b>Mauricio Jimenez</b> en <b>PESCADO MACHO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 12:37 — <b>Mauricio Jimenez</b> en <b>PESCADO CHORRILLANA</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 12:31 — <b>Mauricio Jimenez</b> en <b>FETUCCINI HUANCAINA</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 12:27 — <b>Mauricio Jimenez</b> en <b>SALMON MALIBU</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 12:22 — <b>Mauricio Jimenez</b> en <b>TACU TACU DE LOMO SALTADO CLASICO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 12:10 — <b>Mauricio Jimenez</b> en <b>ARROZ DE CHANCHO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 12:02 — <b>Mauricio Jimenez</b> en <b>LOMO ANTICUCHERO</b>: cambio en preparacion; cambio en emplatado</li>
<li>17/12 11:29 — <b>Mauricio Jimenez</b> en <b>LOMO SALTADO</b>: cambio en preparacion; cambio en emplatado</li>
</ul>

<p><b>Subrecetas</b> (15 cambios con contenido, 2 guardados duplicados sin diferencias no listados):</p>
<ul>
<li>22/12 11:44 — <b>Mauricio Jimenez</b> en <b>SUB. PASTA DE AJO</b>: quitó AGUA epm (800 GR)</li>
<li>21/12 15:55 — <b>Patricia</b> en <b>SUB. SOUR DE CHILES BAR</b>: nombre: SUB. SOUR DE CHILES -> SUB. SOUR DE CHILES BAR</li>
<li>21/12 15:53 — <b>Patricia</b> en <b>SUB. SALMUERA DE FEIJOA BAR</b>: nombre: SUB. SALMUERA DE FEIJOA -> SUB. SALMUERA DE FEIJOA BAR</li>
<li>21/12 15:51 — <b>Patricia</b> en <b>SUB. FIERO Y FRAMBUESA BAR</b>: nombre: SUB. FIERO Y FRAMBUESA -> SUB. FIERO Y FRAMBUESA BAR</li>
<li>21/12 15:47 — <b>Patricia</b> en <b>SUB. ALMIBAR DE PIÑA Y NARANJA BAR</b>: nombre: SUB. ALMIBAR DE PIÑA Y NARANJA -> SUB. ALMIBAR DE PIÑA Y NARANJA BAR</li>
<li>21/12 15:46 — <b>Patricia</b> en <b>SUB. ALMIBAR DE MANGO BICHE Y SAUCO BAR</b>: nombre: SUB. ALMIBAR DE MANGO BICHE Y SAUCO -> SUB. ALMIBAR DE MANGO BICHE Y SAUCO BAR</li>
<li>21/12 15:45 — <b>Patricia</b> en <b>SUB. ALMIBAR DE LULO Y COCO BAR</b>: nombre: SUB. ALMIBAR DE LULO Y COCO -> SUB. ALMIBAR DE LULO Y COCO BAR</li>
<li>21/12 15:43 — <b>Patricia</b> en <b>SUB. ALMIBAR DE JENGIBRE BAR</b>: nombre: SUB. ALMIBAR DE JENGIBRE -> SUB. ALMIBAR DE JENGIBRE BAR</li>
<li>21/12 15:40 — <b>Patricia</b> en <b>SUB. ALMIBAR DE HIERBABUENA BAR</b>: nombre: SUB. ALMIBAR DE HIERBABUENA -> SUB. ALMIBAR DE HIERBABUENA BAR</li>
<li>21/12 15:39 — <b>Patricia</b> en <b>SUB. ALMIBAR DE GULUPA BAR</b>: nombre: SUB. ALMIBAR DE GULUPA -> SUB. ALMIBAR DE GULUPA BAR</li>
<li>21/12 15:38 — <b>Patricia</b> en <b>SUB. ALMIBAR BAR</b>: nombre: SUB. ALMIBAR -> SUB. ALMIBAR BAR</li>
<li>21/12 15:37 — <b>Patricia</b> en <b>SUB. ALMIBAR DE GUAYABA JAMAICA BAR</b>: nombre: SUB. ALMIBAR DE GUAYABA JAMAICA -> SUB. ALMIBAR DE GUAYABA JAMAICA BAR</li>
<li>21/12 13:09 — <b>Patricia</b> en <b>SUB. ALMIBAR DE GULUPA Y MARACUYA</b>: agregó AGUA EPM (150 GR)</li>
<li>21/12 13:08 — <b>Patricia</b> en <b>SUB. FRUTOS ROJOS BAR</b>: agregó AGUA EPM (600 GR)</li>
<li>17/12 11:26 — <b>Mauricio Jimenez</b> en <b>SUB.  TIERRA DE MANI Y PECANAS</b>: SAL REFISAL X 1000G: 5 -> 2 GR</li>
</ul>

<p><b>Fabricaciones</b> (registradas por día y sede/persona, no el detalle de cada una):</p>
<ul>
<li>22/12 — Rocoto Provenza (1)</li>
<li>21/12 — Asmterdam Cocina (4), Malanga (7), Patricia (3), Rocoto Provenza (9)</li>
<li>20/12 — Asmterdam Cocina (2), Malanga (17), Rocoto Provenza (4)</li>
<li>19/12 — Asmterdam Cocina (7), Malanga (10), Patricia (5), Rocoto Provenza (5)</li>
<li>18/12 — Asmterdam Cocina (5), Rocoto Provenza (7)</li>
<li>17/12 — Asmterdam Cocina (2), Malanga (10), Patricia (2), Rocoto Provenza (1)</li>
<li>16/12 — Asmterdam Cocina (1)</li>
</ul>

<p>Esto reemplaza al resumen agrupado que te mandé antes — este sí tiene,
receta por receta, qué le cambiaron. Los próximos cambios de otras personas
ya te deberían llegar al instante, uno por uno, como el "pasta de ajo" de
ejemplo.</p>`;

export async function POST(req: Request) {
  const auth = req.headers.get("authorization");
  if (!process.env.GC_WEBHOOK_SECRET || auth !== `Bearer ${process.env.GC_WEBHOOK_SECRET}`) {
    return NextResponse.json({ error: "no autorizado" }, { status: 401 });
  }

  const resultado = await enviarCorreoGmail({
    para: process.env.RESEND_TO || "comprasrocoto@gmail.com",
    asunto: "Resumen detallado de cambios que no te avisaron",
    html: HTML,
  });

  if (!resultado.enviado) {
    return NextResponse.json({ enviado: false, error: resultado.error }, { status: 500 });
  }

  return NextResponse.json({ enviado: true });
}
