/**
 * Cálculo del costo por unidad de inventario a partir de una compra real
 * (factura ingresada por el Agente de Banco de Facturas en Hiopos).
 *
 * Objetivo: cuando el agente registra una compra, debe poder calcular cuánto
 * cuesta CADA unidad de inventario del insumo (gramo, kilo, onza, unidad...)
 * ya con todos los impuestos y el domicilio prorrateado incluidos — porque
 * así es como se usa `insumos.coste` en toda la app (ver src/lib/costeo.ts:
 * el IVA/INC del 8% ahí es el impuesto al consumo de la VENTA del plato, no
 * tiene nada que ver con el costo del insumo — el costo del insumo debe
 * venir ya "cargado" con todo lo que costó ponerlo en la cocina).
 *
 * Reglas de negocio confirmadas por Mariluz (no inventar otras):
 * - El precio que se guarda en GastroCore debe incluir IVA/impuestos y el
 *   domicilio, prorrateado proporcional al valor de cada línea de la
 *   factura cuando el domicilio es un solo cargo para varias líneas.
 * - 1 libra = 500 g (convención del negocio, NO 453.6 g). Aparece así en el
 *   catálogo de Formatos de Hiopos para los formatos en "lb".
 * - El catálogo de Formatos de Hiopos (tabla formatos_hiopos) es casi fijo;
 *   se carga una vez y no requiere sincronización automática.
 *
 * Lo que este módulo NO hace (a propósito, por la regla de no inventar
 * decisiones de negocio): convertir entre gramos/onzas/unidades y
 * mililitros. Esa conversión depende de la densidad de cada producto y
 * Mariluz no ha dado esa tabla todavía. Si un insumo usa ML y el formato de
 * Hiopos resuelve a g/oz/uds, `convertirCostoAUnidadInsumo` devuelve `null`
 * y el que llama debe reportarlo por correo en vez de adivinar.
 */

/** Las tres unidades base en las que Hiopos expresa sus Formatos. */
export type UnidadBaseHiopos = "g" | "uds" | "oz";

/** Fila mínima de `formatos_hiopos` que necesitan estas funciones. */
export type FormatoHiopos = {
  codigo_formato: number;
  formato: string | null;
  medida: number;
  /** Tal cual viene de Hiopos: "g", "uds", "oz" — y el caso especial "lb". */
  unidad_medida: string;
};

/** 1 libra = 500 g — convención del negocio confirmada por Mariluz, no el valor físico real (453.6 g). */
export const LIBRA_A_GRAMOS = 500;

/** 1 onza = 28.3495 g — constante física estándar (no es una decisión de negocio). */
export const OZ_A_GRAMOS = 28.3495;

export const G_POR_KG = 1000;

/**
 * Convierte la `medida` de un Formato de Hiopos a una de las tres unidades
 * base (g, uds, oz), resolviendo el caso especial "lb" con la regla
 * libra=500g. Cualquier otra unidad desconocida lanza error en vez de
 * adivinar — eso significaría que Mariluz cargó un Formato con una unidad
 * nueva que este módulo todavía no conoce.
 */
export function cantidadEnUnidadBaseHiopos(
  formato: Pick<FormatoHiopos, "medida" | "unidad_medida">
): { cantidad: number; unidad: UnidadBaseHiopos } {
  const unidad = formato.unidad_medida.trim().toLowerCase();
  if (unidad === "lb") {
    return { cantidad: formato.medida * LIBRA_A_GRAMOS, unidad: "g" };
  }
  if (unidad === "g" || unidad === "uds" || unidad === "oz") {
    return { cantidad: formato.medida, unidad };
  }
  throw new Error(
    `Unidad de Formato Hiopos desconocida: "${formato.unidad_medida}" (código ${
      "codigo_formato" in formato ? (formato as FormatoHiopos).codigo_formato : "?"
    }). No se adivina la conversión — hay que confirmarla con Mariluz.`
  );
}

/**
 * Reparte un valor de domicilio entre varias líneas de factura, proporcional
 * al valor de cada línea (no en partes iguales). La última línea recibe el
 * residuo exacto para que la suma de las partes cierre siempre con el total
 * del domicilio, sin importar el redondeo de las anteriores.
 */
export function prorratearDomicilio(valoresLinea: number[], domicilioTotal: number): number[] {
  const n = valoresLinea.length;
  if (n === 0) return [];
  const sumaValores = valoresLinea.reduce((a, b) => a + b, 0);
  if (sumaValores <= 0 || domicilioTotal <= 0) {
    return valoresLinea.map(() => 0);
  }
  const partes = valoresLinea.map((v) => Math.round((v / sumaValores) * domicilioTotal * 100) / 100);
  const sumaPartes = partes.slice(0, -1).reduce((a, b) => a + b, 0);
  partes[n - 1] = Math.round((domicilioTotal - sumaPartes) * 100) / 100;
  return partes;
}

/** Si el valor de la línea NO incluye IVA todavía, se lo suma; si ya lo incluye, se deja igual. */
export function valorLineaConImpuestos(
  valorLinea: number,
  ivaPct: number,
  ivaIncluido: boolean
): number {
  return ivaIncluido ? valorLinea : valorLinea * (1 + ivaPct);
}

export type DatosLineaCompra = {
  /** Cuántas unidades del Formato se compraron en esta línea (ej. 3 bultos). */
  cantidadFormato: number;
  /** Valor de la línea según la factura, antes o después de IVA según `ivaIncluido`. */
  valorLinea: number;
  /** Porcentaje de IVA de esa línea como fracción (0.19, 0.05, 0...). */
  ivaPct: number;
  /** true si `valorLinea` ya incluye el IVA. */
  ivaIncluido: boolean;
  /** Parte del domicilio ya prorrateada que le corresponde a esta línea (0 si no aplica). */
  domicilioProrrateado: number;
  /** Formato de Hiopos resuelto para esta línea (de formatos_hiopos). */
  formato: Pick<FormatoHiopos, "medida" | "unidad_medida" | "codigo_formato">;
};

export type CostoPorUnidadBaseHiopos = {
  /** Costo total de la línea ya con impuestos y domicilio incluidos. */
  costoTotalConTodo: number;
  /** Cantidad total comprada en la unidad base de Hiopos (ej. 3000 g si compró 3 bultos de 1kg). */
  cantidadBase: number;
  unidadBase: UnidadBaseHiopos;
  /** costoTotalConTodo ÷ cantidadBase. */
  costoPorUnidadBase: number;
};

/** Calcula el costo por unidad base de Hiopos (g, uds u oz) para una línea de compra. */
export function calcularCostoPorUnidadBaseHiopos(datos: DatosLineaCompra): CostoPorUnidadBaseHiopos {
  const costoTotalConTodo =
    valorLineaConImpuestos(datos.valorLinea, datos.ivaPct, datos.ivaIncluido) +
    datos.domicilioProrrateado;
  const { cantidad: cantidadUnaVez, unidad: unidadBase } = cantidadEnUnidadBaseHiopos(datos.formato);
  const cantidadBase = cantidadUnaVez * datos.cantidadFormato;
  const costoPorUnidadBase = cantidadBase > 0 ? costoTotalConTodo / cantidadBase : 0;
  return { costoTotalConTodo, cantidadBase, unidadBase, costoPorUnidadBase };
}

/**
 * Convierte un costo por unidad base de Hiopos al costo por unidad de
 * inventario del insumo en GastroCore (`insumos.unidad_codigo`: GR, KG, OZ,
 * ML, UND o COPA).
 *
 * Devuelve `null` cuando la conversión no es segura de hacer sola (hoy en
 * día, cualquier combinación que necesite una densidad producto por
 * producto — ej. de g/oz/uds a ML). En ese caso el insumo NO se actualiza y
 * se reporta por correo para que Mariluz decida a mano.
 */
export function convertirCostoAUnidadInsumo(
  costoPorUnidadBase: number,
  unidadBase: UnidadBaseHiopos,
  unidadCodigoInsumo: string
): number | null {
  const destino = unidadCodigoInsumo.trim().toUpperCase();

  if (unidadBase === "uds") {
    // "uds" de Hiopos y UND/COPA de GastroCore son ambas unidades de conteo:
    // se usan 1:1, sin inventar un factor de conversión.
    if (destino === "UND" || destino === "COPA") return costoPorUnidadBase;
    return null;
  }

  if (unidadBase === "g") {
    if (destino === "GR") return costoPorUnidadBase;
    if (destino === "KG") return costoPorUnidadBase * G_POR_KG;
    return null;
  }

  if (unidadBase === "oz") {
    if (destino === "OZ") return costoPorUnidadBase;
    if (destino === "GR") return costoPorUnidadBase / OZ_A_GRAMOS;
    if (destino === "KG") return (costoPorUnidadBase / OZ_A_GRAMOS) * G_POR_KG;
    return null;
  }

  return null;
}

export type ResultadoCostoCompra =
  | {
      convertible: true;
      costoTotalConTodo: number;
      cantidadBase: number;
      unidadBase: UnidadBaseHiopos;
      costoPorUnidadBase: number;
      costoPorUnidadInsumo: number;
    }
  | {
      convertible: false;
      motivo: string;
      costoTotalConTodo: number;
      cantidadBase: number;
      unidadBase: UnidadBaseHiopos;
      costoPorUnidadBase: number;
    };

/**
 * Función de punto de entrada: dado los datos de una línea de compra y la
 * unidad de inventario del insumo en GastroCore, calcula el costo por
 * unidad de inventario (ya con impuestos y domicilio), o explica por qué no
 * se pudo convertir sin inventar nada.
 */
export function calcularCostoCompraParaInsumo(
  datos: DatosLineaCompra,
  unidadCodigoInsumo: string
): ResultadoCostoCompra {
  const base = calcularCostoPorUnidadBaseHiopos(datos);
  const costoPorUnidadInsumo = convertirCostoAUnidadInsumo(
    base.costoPorUnidadBase,
    base.unidadBase,
    unidadCodigoInsumo
  );
  if (costoPorUnidadInsumo === null) {
    return {
      convertible: false,
      motivo: `No hay conversión segura de "${base.unidadBase}" (Hiopos) a "${unidadCodigoInsumo}" (insumo). Falta la equivalencia de Mariluz.`,
      costoTotalConTodo: base.costoTotalConTodo,
      cantidadBase: base.cantidadBase,
      unidadBase: base.unidadBase,
      costoPorUnidadBase: base.costoPorUnidadBase,
    };
  }
  return {
    convertible: true,
    costoTotalConTodo: base.costoTotalConTodo,
    cantidadBase: base.cantidadBase,
    unidadBase: base.unidadBase,
    costoPorUnidadBase: base.costoPorUnidadBase,
    costoPorUnidadInsumo,
  };
}
