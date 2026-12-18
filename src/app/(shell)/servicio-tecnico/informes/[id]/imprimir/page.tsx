import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { HojaInforme } from "@/components/servicio/HojaInforme";
import { AutoImprimir } from "@/components/AutoImprimir";
import { ImprimirButton } from "@/components/ImprimirButton";
import { getInforme } from "@/lib/data/servicio";
import semilla from "@/lib/servicio/semilla.json";

/** Hoja para imprimir o guardar como PDF: abre el diálogo de impresión al llegar. */
export default async function ImprimirInformePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const inf = await getInforme(id);
  if (!inf) notFound();
  // Un borrador no se imprime: el PDF es del informe cerrado.
  if (inf.estado !== "cerrado") redirect(`/servicio-tecnico/informes/${id}?error=${encodeURIComponent("El PDF se genera al cerrar el informe.")}`);
  return (
    <div>
      <div className="flex items-center justify-between mb-4 print:hidden">
        <Link href={`/servicio-tecnico/informes/${id}`} className="btn-texto">
          ← Volver al informe
        </Link>
        <ImprimirButton />
      </div>
      <AutoImprimir />
      <HojaInforme inf={inf} baseFotos={process.env.BLOB_PUBLIC_BASE_URL ?? ""} cuestionario={semilla.cuestionario} conjuntos={Object.fromEntries(semilla.conjuntos.map((c) => [c.codigo, c.nombre]))} />
    </div>
  );
}
