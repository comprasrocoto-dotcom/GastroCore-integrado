import { NextResponse } from "next/server";
import { obtenerFabricacion } from "@/lib/data/fabricaciones";
import { generarPdfFabricacion } from "@/lib/pdf/fabricacion";

/**
 * Genera el PDF de una fabricación con los mismos datos que ya se ven en
 * `/fabricaciones/[id]`. Usa el cliente de Supabase con la sesión del
 * usuario, así que respeta la misma RLS por sede de siempre.
 */
export async function GET(_req: Request, { params }: { params: { id: string } }) {
  const fabricacion = await obtenerFabricacion(params.id);
  if (!fabricacion) {
    return NextResponse.json({ error: "Fabricación no encontrada." }, { status: 404 });
  }

  const pdfBytes = await generarPdfFabricacion({ fabricacion, ingredientes: fabricacion.ingredientes });

  const nombreArchivo = `fabricacion-${fabricacion.subreceta_nombre
    .replace(/[^a-z0-9]+/gi, "-")
    .toLowerCase()}-${fabricacion.id.slice(0, 8)}.pdf`;

  return new NextResponse(Buffer.from(pdfBytes), {
    headers: {
      "Content-Type": "application/pdf",
      "Content-Disposition": `attachment; filename="${nombreArchivo}"`,
    },
  });
}
