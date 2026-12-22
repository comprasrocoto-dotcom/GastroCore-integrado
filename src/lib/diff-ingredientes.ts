import "server-only";
import { numerosDistintos } from "@/lib/data/comparar-ingredientes";

/**
 * Compara la lista de ingredientes guardada en el historial "de antes"
 * contra la "de después" y arma una línea de texto por cada ingrediente
 * agregado, quitado, o con la cantidad/unidad cambiada -- la usa el
 * webhook de aviso instantáneo (api/webhooks/cambio-externo) para que el
 * correo diga explícitamente qué cambió (22/12/2026, a pedido de Mariluz:
 * antes el correo solo decía "cambió los ingredientes de X", sin aclarar
 * si se eliminó algo, se le aumentó el gramaje, o se cambió por otro
 * insumo). Los nombres de insumo/subreceta se resuelven aparte (ver
 * `idsReferenciados`), porque este archivo no consulta la base.
 */

export type LineaIngredienteSnapshot = {
  tipo_item: "insumo" | "subreceta";
  insumo_id: string | null;
  subreceta_id: string | null;
  cantidad: number;
  unidad_codigo: string | null;
};

function clave(l: LineaIngredienteSnapshot): string {
  return `${l.tipo_item}:${idDe(l) ?? ""}`;
}

function idDe(l: LineaIngredienteSnapshot): string | null {
  return l.tipo_item === "insumo" ? l.insumo_id : l.subreceta_id;
}

function textoCantidad(l: LineaIngredienteSnapshot): string {
  return `${l.cantidad} ${l.unidad_codigo ?? ""}`.trim();
}

export function diffIngredientes(
  antes: LineaIngredienteSnapshot[],
  despues: LineaIngredienteSnapshot[],
  nombres: Map<string, string>
): string[] {
  const lineas: string[] = [];
  const mapaAntes = new Map(antes.map((l) => [clave(l), l]));
  const mapaDespues = new Map(despues.map((l) => [clave(l), l]));
  const nombreDe = (l: LineaIngredienteSnapshot) => nombres.get(idDe(l) ?? "") ?? "—";

  for (const [key, l] of mapaAntes) {
    if (!mapaDespues.has(key)) lineas.push(`quitó ${nombreDe(l)} (${textoCantidad(l)})`);
  }
  for (const [key, l] of mapaDespues) {
    const anterior = mapaAntes.get(key);
    if (!anterior) {
      lineas.push(`agregó ${nombreDe(l)} (${textoCantidad(l)})`);
    } else if (
      numerosDistintos(anterior.cantidad, l.cantidad) ||
      (anterior.unidad_codigo ?? "") !== (l.unidad_codigo ?? "")
    ) {
      lineas.push(`cambió la cantidad de ${nombreDe(l)}: ${textoCantidad(anterior)} → ${textoCantidad(l)}`);
    }
  }
  return lineas;
}

/** Ids de insumo/subreceta que aparecen en cualquiera de las dos listas,
 * separados por tipo, para resolverlos a nombres con una sola consulta por
 * tabla en vez de una por línea. */
export function idsReferenciados(
  antes: LineaIngredienteSnapshot[],
  despues: LineaIngredienteSnapshot[]
): { insumoIds: string[]; subrecetaIds: string[] } {
  const insumoIds = new Set<string>();
  const subrecetaIds = new Set<string>();
  for (const l of [...antes, ...despues]) {
    if (l.tipo_item === "insumo" && l.insumo_id) insumoIds.add(l.insumo_id);
    if (l.tipo_item === "subreceta" && l.subreceta_id) subrecetaIds.add(l.subreceta_id);
  }
  return { insumoIds: [...insumoIds], subrecetaIds: [...subrecetaIds] };
}
