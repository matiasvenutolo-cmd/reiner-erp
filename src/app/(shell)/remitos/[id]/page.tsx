import Link from "next/link";
import { notFound } from "next/navigation";
import { getRemito } from "@/lib/data/remitos";
import { capitalizar } from "@/lib/formato";
import { itemsDeCosto, listarSolicitudes } from "@/lib/data/gestion-compras";
import { getProveedores } from "@/lib/data/logistica";
import { getUsuarioActual } from "@/lib/session";
import { rutaPermitida } from "@/lib/nav";
import { proveedorDe } from "@/lib/envios";
import { CostoServicio } from "@/components/logistica/CostoServicio";
import { ImprimirButton } from "@/components/ImprimirButton";
import { AutoImprimir } from "@/components/AutoImprimir";
import { HojaRemito } from "@/components/logistica/HojaRemito";

export default async function RemitoPage({
  params,
  searchParams,
}: {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ imprimir?: string }>;
}) {
  const { id } = await params;
  const { imprimir } = await searchParams;
  const [remito, solicitudes, proveedores, yo] = await Promise.all([getRemito(id), listarSolicitudes(), getProveedores(), getUsuarioActual()]);
  if (!remito) notFound();
  const servicio = solicitudes.find((s) => s.remitoId === id);

  return (
    <div className="max-w-2xl mx-auto space-y-4">
      {/* Recién confirmado desde la vista previa: se guardó y se abre la impresión. */}
      {imprimir === "1" && <AutoImprimir />}
      <div className="flex items-center justify-between print:hidden">
        <Link href="/remitos" className="text-sm text-accent hover:underline">
          ← Remitos
        </Link>
        <ImprimirButton />
      </div>

      {/* Comentarios 28/12: el costo del servicio, cuando se sabe. No sale impreso. */}
      <section className="tarjeta p-4 space-y-2 print:hidden">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 className="font-semibold">Costo del servicio</h2>
          {servicio && rutaPermitida(yo.rol, "/compras") && (
            <Link href={`/compras/${servicio.id}`} className="text-sm text-accent hover:underline">
              Servicio Nº {servicio.numero}: cotización y pago →
            </Link>
          )}
        </div>
        <CostoServicio
          key={`${servicio?.cotizacionElegidaId}|${servicio?.elegida?.importe.total}|${servicio?.servicio?.items.map((i) => i.costo).join()}`}
          remitoId={id}
          items={
            servicio?.servicio
              ? itemsDeCosto(servicio.servicio)
              : remito.items.map((i) => ({ id: i.id, nombre: `${capitalizar(i.piezaNombre)} (${i.piezaCodigo})`, cantidad: i.cantidad, costo: null }))
          }
          proveedores={proveedores.map((p) => ({ id: p.id, nombre: p.razonSocial }))}
          actual={servicio?.elegida ? { proveedorId: servicio.elegida.proveedorId, total: servicio.elegida.importe.total, moneda: servicio.elegida.moneda } : null}
          proveedorSugerido={proveedorDe(proveedores, remito.destino)}
        />
      </section>

      <HojaRemito
        numero={remito.numero}
        fecha={new Date(remito.fecha)}
        destino={remito.destino}
        usuarioNombre={remito.usuarioNombre}
        tecnico={remito.tecnico}
        observacion={remito.observacion}
        items={remito.items.map((it) => ({
          clave: it.id,
          codigo: it.piezaCodigo,
          nombre: it.piezaNombre,
          tratamiento: it.tratamiento,
          cantidad: it.cantidad,
        }))}
      />
    </div>
  );
}
