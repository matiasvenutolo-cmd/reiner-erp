import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { HojaInforme } from "@/components/servicio/HojaInforme";
import { ImprimirButton } from "@/components/ImprimirButton";
import { getInforme } from "@/lib/data/servicio";
import { firmaValida } from "@/lib/servicio/enlace";
import semilla from "@/lib/servicio/semilla.json";

export const metadata: Metadata = { title: "Informe de servicio técnico · REINER", robots: { index: false, follow: false } };

/**
 * Informe de servicio para el laboratorio, sin usuario (18/12): sólo con el link firmado que se comparte desde
 * el sistema, y sólo de informes cerrados.
 */
export default async function InformeCompartidoPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ t?: string }> }) {
  const { id } = await params;
  const { t } = await searchParams;
  if (!firmaValida(id, t)) notFound();
  const inf = await getInforme(id);
  if (!inf || inf.estado !== "cerrado") notFound();
  return (
    <main className="min-h-screen bg-surface-muted py-6 print:bg-white print:py-0">
      <div className="max-w-[200mm] mx-auto px-3 mb-4 flex items-center justify-between print:hidden">
        <p className="text-sm text-foreground-muted">
          Informe {inf.numero} · {inf.maquina.clienteNombre}
        </p>
        <ImprimirButton />
      </div>
      <HojaInforme inf={inf} baseFotos={process.env.BLOB_PUBLIC_BASE_URL ?? ""} cuestionario={semilla.cuestionario} conjuntos={Object.fromEntries(semilla.conjuntos.map((c) => [c.codigo, c.nombre]))} />
    </main>
  );
}
