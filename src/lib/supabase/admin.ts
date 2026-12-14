import "server-only";
import { createClient as createSupabaseClient } from "@supabase/supabase-js";

/**
 * Cliente de Supabase con la service_role key. Bypasea RLS por completo,
 * así que se usa con cuidado, para dos cosas puntuales:
 *
 * 1. Crear/editar la cuenta de Auth de otra persona (pantalla Usuarios:
 *    Mariluz le pone el correo y la contraseña a cada empleado) — acá
 *    siempre adentro de server actions que ya verificaron que quien
 *    llama es el Admin multi-marca (ver usuarios/actions.ts).
 * 2. Leer el Recetario "de catálogo" de la marca (solo nombres,
 *    ingredientes y preparación — nunca costos) cuando la sede física del
 *    usuario todavía no tiene sus propias recetas cargadas (12/12, ver
 *    `obtenerSedeCatalogo` en lib/data/recetario.ts) — la RLS normal no
 *    deja ver recetas de otra sede aunque sea de la misma marca, así que
 *    acá se lee puntualmente con este cliente, nunca con los campos de
 *    costo (que no están ni en las vistas `recetario_publico*`).
 *
 * Jamás se expone al navegador.
 *
 * La clave nunca se asume ni se comitea (ver el comentario de
 * lib/supabase/server.ts): Mariluz la carga ella misma como variable de
 * entorno de servidor en Vercel (Project Settings → Environment
 * Variables → SUPABASE_SERVICE_ROLE_KEY, con el valor de Supabase →
 * Project Settings → API → service_role). Mientras no esté cargada, cada
 * uso de arriba muestra o absorbe un error claro en vez de romperse.
 */
export function createAdminClient() {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

  if (!url || !serviceKey) {
    throw new Error(
      "Falta la variable de entorno SUPABASE_SERVICE_ROLE_KEY en Vercel."
    );
  }

  return createSupabaseClient(url, serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });
}
