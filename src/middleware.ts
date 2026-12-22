import { type NextRequest } from "next/server";
import { updateSession } from "@/lib/supabase/middleware";

export async function middleware(request: NextRequest) {
  return updateSession(request);
}

export const config = {
  matcher: [
    /*
     * Corre en todas las rutas excepto archivos estáticos y de Next.js
     * internos (para no interferir con imágenes, CSS, etc.) y excepto
     * /api/* (22/12/2026): las rutas de API (webhooks/cambio-externo,
     * webhooks/precio-compra, cron/resumen-fabricaciones) son llamadas
     * servidor-a-servidor (pg_net, Vercel Cron, el robot de Hiopos) que
     * nunca tienen cookie de sesión y ya validan su propio secreto — este
     * middleware las estaba redirigiendo a /login antes de que corrieran,
     * por lo que devolvían el HTML de la página de login en vez de
     * ejecutarse. Eso rompía en silencio los avisos de cambios por correo,
     * el resumen diario de Fabricaciones y la sincronización de precios.
     */
    "/((?!_next/static|_next/image|favicon.ico|api/|.*\\.(?:svg|png|jpg|jpeg|gif|webp)$).*)",
  ],
};
