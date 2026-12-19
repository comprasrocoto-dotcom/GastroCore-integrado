/**
 * Marco de evaluación de conocimiento para jefes de cocina (19/12, a pedido
 * de Mariluz: "que actúes como experta en evaluación"). Vive separado de
 * `lib/data/evaluaciones.ts` a propósito — ese archivo es `server-only` y
 * este lo importan también componentes de cliente (EvaluacionForm) para
 * pintar las 4 categorías de la rúbrica, igual que `lib/auth/modulos.ts`
 * con `usuario-actual.ts`.
 *
 * Diseño de la evaluación (dos partes que se complementan, nunca se pisan):
 *  1) Cuestionario — lo responde el propio cocinero y se autocalifica solo
 *     contra la base de datos: qué insumos lleva la receta y cuánto de cada
 *     uno (con margen de tolerancia). Mide memoria/conocimiento declarado.
 *  2) Rúbrica — la llena el jefe de cocina mientras observa/conversa con el
 *     cocinero, en 4 categorías de 1 a 5. Mide lo que el cuestionario no
 *     puede: técnica real, criterio, autonomía. El método de preparación
 *     queda acá (y no en el cuestionario) porque la ficha técnica es un
 *     texto libre de pasos — no se puede autocalificar de forma confiable
 *     comparando texto contra texto; el jefe sí puede juzgarlo viendo al
 *     cocinero trabajar, con la ficha técnica como referencia en pantalla.
 */

export const RUBRICA_CATEGORIAS = [
  {
    key: "insumos_proporciones",
    label: "Insumos y proporciones",
    ayuda: "En la práctica (no en el cuestionario): ¿usa los insumos y las cantidades correctas al armar el plato?",
  },
  {
    key: "metodo_preparacion",
    label: "Dominio del método de preparación",
    ayuda: "¿Sigue el orden, la técnica y los tiempos que indica la ficha técnica (preparación/emplatado)?",
  },
  {
    key: "consistencia_criterio",
    label: "Consistencia y criterio",
    ayuda: "¿El resultado sale igual cada vez? ¿Corrige sobre la marcha si algo no está saliendo bien?",
  },
  {
    key: "autonomia",
    label: "Autonomía",
    ayuda: "¿Puede hacer esta preparación solo, sin supervisión constante?",
  },
] as const;

export type RubricaCategoria = (typeof RUBRICA_CATEGORIAS)[number]["key"];

export type RubricaValor = { puntaje: number; observacion: string };
export type Rubrica = Record<RubricaCategoria, RubricaValor>;

export const ESCALA_RUBRICA = [
  { valor: 1, etiqueta: "Necesita refuerzo" },
  { valor: 2, etiqueta: "Por debajo" },
  { valor: 3, etiqueta: "Aceptable" },
  { valor: 4, etiqueta: "Bueno" },
  { valor: 5, etiqueta: "Domina" },
] as const;

/** Tolerancia aceptada en las cantidades del cuestionario (19/12, criterio
 * propio como marco de evaluación: nadie pesa al gramo exacto de memoria;
 * ±10% ya muestra que conoce la proporción real de la receta). */
export const TOLERANCIA_CANTIDAD_PCT = 0.10;

export type NivelConocimiento = "Dominado" | "En desarrollo" | "Necesita refuerzo";

export function calcularNivel(puntajeTotal: number): NivelConocimiento {
  if (puntajeTotal >= 85) return "Dominado";
  if (puntajeTotal >= 60) return "En desarrollo";
  return "Necesita refuerzo";
}

/** Las 6 "notas" que se comparan para encontrar el foco a reforzar: las 2
 * del cuestionario (autocalificadas) + las 4 de la rúbrica (en escala 1-5,
 * normalizadas a 0-100 multiplicando por 20). La más baja es el foco. */
export function calcularFoco(datos: {
  puntajeInsumosQuiz: number;
  puntajeCantidadesQuiz: number;
  rubrica: Rubrica;
}): { categoria: string; etiqueta: string; sugerencia: string } {
  const notas: { categoria: string; etiqueta: string; valor: number; sugerencia: string }[] = [
    {
      categoria: "insumos_quiz",
      etiqueta: "Qué insumos lleva la receta",
      valor: datos.puntajeInsumosQuiz,
      sugerencia:
        "Repasar con el cocinero la lista completa de insumos de esta receta/subreceta — marcó insumos que no son, o se olvidó de alguno real.",
    },
    {
      categoria: "cantidades_quiz",
      etiqueta: "Cantidades/gramajes",
      valor: datos.puntajeCantidadesQuiz,
      sugerencia:
        "Practicar el pesaje de cada insumo contra la ficha de la receta — las cantidades que recuerda se alejan más del 10% de lo real.",
    },
    {
      categoria: "insumos_proporciones",
      etiqueta: "Insumos y proporciones (práctica)",
      valor: datos.rubrica.insumos_proporciones.puntaje * 20,
      sugerencia: "Acompañar una preparación completa junto al jefe de cocina, insumo por insumo, antes de dejarlo solo.",
    },
    {
      categoria: "metodo_preparacion",
      etiqueta: "Método de preparación",
      valor: datos.rubrica.metodo_preparacion.puntaje * 20,
      sugerencia: "Repasar la ficha técnica paso a paso con el cocinero y hacerle una demostración del método correcto.",
    },
    {
      categoria: "consistencia_criterio",
      etiqueta: "Consistencia y criterio",
      valor: datos.rubrica.consistencia_criterio.puntaje * 20,
      sugerencia: "Observarlo en varias corridas seguidas de la misma receta para ver si el resultado varía y por qué.",
    },
    {
      categoria: "autonomia",
      etiqueta: "Autonomía",
      valor: datos.rubrica.autonomia.puntaje * 20,
      sugerencia: "Dejarlo hacer la receta con supervisión a distancia (no al lado) antes de dejarlo del todo solo.",
    },
  ];

  const masBaja = notas.reduce((min, n) => (n.valor < min.valor ? n : min), notas[0]);
  return { categoria: masBaja.categoria, etiqueta: masBaja.etiqueta, sugerencia: masBaja.sugerencia };
}
