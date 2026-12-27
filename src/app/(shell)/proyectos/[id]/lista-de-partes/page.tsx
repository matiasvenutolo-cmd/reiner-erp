import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { otMaquina, configuracion, cliente } from "@/lib/db/schema";
import { textoPedido } from "@/lib/asistente";
import { armarListaPartes, getCierreOrden } from "@/lib/data/armado";
import { urlDeAdjunto } from "@/lib/blob";
import { ImprimirButton } from "@/components/ImprimirButton";
import { capitalizar, numero } from "@/lib/formato";

export const dynamic = "force-dynamic";

const fecha = (d: Date) => d.toLocaleDateString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "America/Argentina/Buenos_Aires" });

/**
 * Comentarios 03/12 — lista de partes de la orden, para imprimir al cerrarla (checkout): cada pieza con su n.º de
 * plano, revisión y material, agrupada por conjunto. Es el registro interno de con qué versión salió la máquina.
 * Si la orden ya está cerrada se muestra la lista guardada en el cierre; si no, una vista previa con los datos de hoy.
 */
export default async function ListaDePartesPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [fila] = await db
    .select({ m: otMaquina, config: configuracion.nombre, cliente: cliente.razonSocial })
    .from(otMaquina)
    .leftJoin(configuracion, eq(configuracion.id, otMaquina.configuracionId))
    .leftJoin(cliente, eq(cliente.id, otMaquina.clienteId))
    .where(eq(otMaquina.id, id));
  if (!fila) notFound();
  const cerrada = fila.m.listaPartes && fila.m.listaPartesAt ? { partes: fila.m.listaPartes, at: fila.m.listaPartesAt } : null;
  const [partes, cierre] = await Promise.all([cerrada?.partes ?? armarListaPartes(id), getCierreOrden(id)]);
  // Comentarios 20/12: el resultado del cierre y las observaciones salen impresos con la lista.
  const controles = cierre.conjuntos.flatMap((c) => c.controles.map((k) => ({ ...k, conjunto: cierre.esPieza ? "" : `${c.codigo} ${capitalizar(c.nombre)}` })));
  const fechaHora = (d: Date) => d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });
  const grupos = new Map<string, typeof partes>();
  for (const p of partes) {
    const k = `${p.conjuntoCodigo}|${p.conjuntoNombre}`;
    grupos.set(k, [...(grupos.get(k) ?? []), p]);
  }
  const foto = (pathname: string | null) => {
    if (!pathname) return null;
    try {
      return urlDeAdjunto(pathname);
    } catch {
      return null;
    }
  };

  return (
    <div className="space-y-4 max-w-5xl">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link href={`/proyectos/${id}`} className="btn-texto">
          ← Volver a la orden
        </Link>
        <ImprimirButton />
      </div>

      <div className="bg-surface border border-border rounded-lg p-6 print:border-0 print:p-0 space-y-4 text-sm">
        <div className="flex items-start justify-between gap-4 border-b-2 border-foreground pb-2">
          <div>
            <div className="text-lg font-bold">Lista de partes · {fila.m.codigo}</div>
            <div className="text-foreground-muted">
              {[fila.config, textoPedido(fila.m), fila.m.tipo === "suelta" ? fila.m.numeroSerie : `Serie ${fila.m.numeroSerie}`, fila.cliente ?? (fila.m.destino === "stock" ? "Para stock" : null)].filter(Boolean).join(" · ")}
            </div>
            <div className="text-foreground-muted">
              {cerrada ? `Guardada al cerrar la orden, el ${fecha(cerrada.at)}.` : "Vista previa con los datos de hoy: queda guardada cuando se cierra la orden."}
            </div>
          </div>
          <Image src="/reiner-logo.png" alt="REINER" width={120} height={26} />
        </div>

        {partes.length === 0 && <p className="text-foreground-muted">La orden no tiene piezas.</p>}

        {[...grupos.entries()].map(([k, ps]) => {
          const [codigo, nombre] = k.split("|");
          return (
            <section key={k} className="space-y-1 break-inside-avoid-page">
              <h2 className="font-semibold">
                {codigo} {capitalizar(nombre)}
              </h2>
              <table className="w-full text-xs border-collapse">
                <thead className="text-foreground-muted">
                  <tr className="border-b border-border">
                    <th className="w-12 py-1 pr-2"></th>
                    <th className="text-left py-1 pr-2 font-medium">Código</th>
                    <th className="text-left py-1 pr-2 font-medium">Pieza</th>
                    <th className="text-right py-1 pr-2 font-medium">Cant.</th>
                    <th className="text-left py-1 pl-4 pr-2 font-medium">N.º de plano</th>
                    <th className="text-left py-1 pr-2 font-medium">Rev.</th>
                    <th className="text-left py-1 pr-2 font-medium">Material</th>
                    <th className="text-left py-1 font-medium">Tipo</th>
                  </tr>
                </thead>
                <tbody>
                  {ps.map((p, i) => {
                    const url = foto(p.foto);
                    return (
                      <tr key={`${p.codigo}-${i}`} className="border-b border-border align-middle break-inside-avoid">
                        <td className="py-1 pr-2">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          {url && <img src={url} alt="" className="w-10 h-10 rounded object-cover" />}
                        </td>
                        <td className="py-1 pr-2 font-mono whitespace-nowrap">{p.codigo}</td>
                        <td className="py-1 pr-2">{capitalizar(p.nombre)}</td>
                        <td className="py-1 pr-2 text-right tabular-nums">{numero(p.cantidad)}</td>
                        <td className="py-1 pl-4 pr-2 font-mono">{p.numeroPlano ?? "—"}</td>
                        <td className="py-1 pr-2">{p.revision ?? "—"}</td>
                        <td className="py-1 pr-2">{p.material ?? "—"}</td>
                        <td className="py-1 whitespace-nowrap">{p.tipo}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </section>
          );
        })}

        {(controles.length > 0 || fila.m.observacionesCierre || fila.m.entregadaAt) && (
          <section className="space-y-2 break-inside-avoid-page border-t border-border pt-3">
            <h2 className="font-semibold">Cierre de la orden</h2>
            {controles.length > 0 && (
              <ul className="space-y-0.5">
                {controles.map((k) => (
                  <li key={k.id}>
                    <b>{k.resultado === "ok" ? "OK" : "NO OK"}</b>
                    {k.conjunto && ` · ${k.conjunto}`} · {k.revisadoPorNombre} · {fechaHora(k.fecha)}
                    {k.observacion ? ` — ${k.observacion}` : ""}
                  </li>
                ))}
              </ul>
            )}
            {fila.m.observacionesCierre && (
              <div>
                <div className="font-medium">Observaciones</div>
                <p className="whitespace-pre-line">{fila.m.observacionesCierre}</p>
              </div>
            )}
            {fila.m.entregadaAt && <p>Entregada el {fila.m.entregadaAt.split("-").reverse().join("/")}.</p>}
          </section>
        )}

        <div className="grid grid-cols-2 gap-8 pt-8 text-xs text-foreground-muted">
          <div className="border-t border-foreground pt-1">Controló</div>
          <div className="border-t border-foreground pt-1">Fecha</div>
        </div>
      </div>
    </div>
  );
}
