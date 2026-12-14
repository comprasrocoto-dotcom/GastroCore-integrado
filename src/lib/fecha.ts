/**
 * Toda fecha/hora que se le muestra a alguien en pantalla (o en un Excel o
 * PDF descargado) tiene que verse en hora de Colombia, no en la hora del
 * servidor: Vercel corre las funciones en UTC, así que cualquier
 * `toLocaleString`/`toLocaleDateString` sin `timeZone` explícito queda 5
 * horas adelantada (14/12, reporte de Mariluz: "Esta mal la Hora" en
 * Fabricaciones — una fabricación cargada a la 1:36 p.m. real se mostraba
 * como 6:36 p.m.). Se usa como `{ timeZone: ZONA_HORARIA_COLOMBIA, ...otrasOpciones }`
 * en cada lugar que formatea una fecha.
 */
export const ZONA_HORARIA_COLOMBIA = "America/Bogota";
