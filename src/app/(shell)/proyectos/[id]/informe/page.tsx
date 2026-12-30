import Link from "next/link";
import Image from "next/image";
import { notFound } from "next/navigation";
import { eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { otMaquina, configuracion, cliente } from "@/lib/db/schema";
import { getPlan } from "@/lib/planning/datos";
import { getInformeOrden, type CostoInforme, type PasoInforme } from "@/lib/data/informe-orden";
import { getUsuarioActual } from "@/lib/session";
import { rutaPermitida } from "@/lib/nav";
import { ImprimirButton } from "@/components/ImprimirButton";
import { EstadoPiezaChip } from "@/components/v2/EstadoPieza";
import { estadoDePieza } from "@/lib/estado-pieza";
import { capitalizar, fechaCorta, formatearDuracion, formatearFecha, formatearImporte, horas, numero, plural } from "@/lib/formato";
import { fechaISO } from "@/lib/fecha";
import { textoPedido } from "@/lib/asistente";
import type { Tarea } from "@/lib/planning/motor";

export const dynamic = "force-dynamic";

/**
 * Informe de la orden, para imprimir. Desde el 28/12 sale de lo registrado (horas de setup, fabricación y paradas de
 * cada paso, compras y servicios), así que sirve también para las terminadas y entregadas; antes salía del plan, que
 * sólo tiene las abiertas, y quedaba vacío. En una orden abierta se le suma lo del plan: estado, estimado y fin.
 */
export default async function InformeOrdenPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const [fila] = await db
    .select({ m: otMaquina, config: configuracion.nombre, cliente: cliente.razonSocial })
    .from(otMaquina)
    .leftJoin(configuracion, eq(configuracion.id, otMaquina.configuracionId))
    .leftJoin(cliente, eq(cliente.id, otMaquina.clienteId))
    .where(eq(otMaquina.id, id));
  if (!fila) notFound();
  const [plan, informe, yo] = await Promise.all([getPlan(), getInformeOrden(id), getUsuarioActual()]);
  const hoy = plan.entrada.hoy;
  const m = fila.m;
  const cerrada = m.estadoProyecto === "terminado" || m.estadoProyecto === "entregado";
  const p = plan.resultado.proyectos.find((x) => x.id === id);
  const tareas = plan.resultado.tareas.filter((t) => t.proyectoId === id);
  // Los costos los ven todos los que entran a las órdenes, también Horacio (respuesta de Julián, 29/12). El link, quien puede abrirlo.
  const conLink = (cs: CostoInforme[]) => cs.map((c) => ({ ...c, href: c.href && rutaPermitida(yo.rol, c.href) ? c.href : null }));

  const filas = informe.piezas
    .filter((x) => !x.comprada && x.pasos.some((s) => s.tipo !== "compras"))
    .map((x) => {
      const ts = tareas.filter((t) => t.otPiezaId === x.id);
      return {
        x,
        e: cerrada || !ts.length ? null : estadoDePieza(ts),
        estimadas: ts.filter((t) => t.tipo === "interno").reduce((n, t) => n + t.horas, 0),
        tareaDe: new Map<string, Tarea>(ts.map((t) => [t.operacionId, t])),
        fin: ts.map((t) => t.finPlan).filter((f): f is string => !!f).sort().at(-1) ?? null,
      };
    });
  const compradas = informe.piezas.filter((x) => x.comprada);
  const suma = (f: (x: (typeof filas)[number]["x"]) => number) => filas.reduce((n, r) => n + f(r.x), 0);
  const setup = suma((x) => x.setupSeg);
  const fabricacion = suma((x) => x.fabricacionSeg);
  const paradas = suma((x) => x.paradasSeg);
  const estimadas = filas.reduce((n, f) => n + f.estimadas, 0);
  const terminadas = cerrada ? filas.length : filas.filter((f) => f.e?.estado === "terminada" || f.x.terminada).length;
  const dur = (seg: number | null | undefined) => (seg ? formatearDuracion(seg) : "—");

  return (
    <div className="space-y-4 max-w-6xl">
      <div className="flex items-center justify-between gap-3 print:hidden">
        <Link href={`/proyectos/${id}`} className="btn-texto">
          ← Volver a la orden
        </Link>
        <ImprimirButton />
      </div>

      <div className="bg-surface border border-border rounded-lg p-6 print:border-0 print:p-0 space-y-5 text-sm">
        <div className="flex items-start justify-between gap-4 border-b-2 border-foreground pb-2">
          <div>
            <div className="text-lg font-bold">Informe de la orden {m.codigo}</div>
            <div className="text-foreground-muted">{[fila.config, textoPedido(m), fila.cliente ?? (m.destino === "stock" ? "Para stock" : null)].filter(Boolean).join(" · ")}</div>
            {cerrada && (
              <div className="text-foreground-muted">
                {[m.listaPartesAt && `Terminada el ${formatearFecha(fechaISO(m.listaPartesAt))}`, m.entregadaAt && `Entregada el ${formatearFecha(m.entregadaAt)}`].filter(Boolean).join(" · ")}
              </div>
            )}
          </div>
          <Image src="/reiner-logo.png" alt="REINER" width={120} height={26} />
        </div>

        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Dato titulo="Horas trabajadas" valor={dur(setup + fabricacion)} nota={`setup ${dur(setup)} · fabricación ${dur(fabricacion)}`} />
          <Dato titulo="Paradas" valor={dur(paradas)} nota="no suman a lo trabajado" />
          <Dato titulo="Piezas terminadas" valor={`${terminadas} de ${filas.length}`} nota={compradas.length ? `y ${plural(compradas.length, "comprada")}` : undefined} />
          {cerrada || !p ? null : <Dato titulo="Fin estimado" valor={fechaCorta(p.finEstimado, hoy)} nota={`avance ${p.avancePct}% · estimado ${horas(estimadas)}`} />}
        </div>

        <section className="space-y-2">
          <h2 className="font-semibold">Horas por pieza</h2>
          {filas.length === 0 && <p className="text-foreground-muted">La orden no tiene piezas para fabricar.</p>}
          {filas.length > 0 && (
            <div className="overflow-x-auto">
              <table className="w-full text-xs border-collapse">
                <thead className="text-foreground-muted">
                  <tr className="border-b border-border">
                    <th className="text-left py-1.5 pr-2 font-medium">Pieza y pasos</th>
                    <th className="text-left py-1.5 pr-2 font-medium">Quién</th>
                    <th className="text-left py-1.5 pr-2 font-medium">Fecha</th>
                    <th className="text-right py-1.5 pr-2 font-medium">Setup</th>
                    <th className="text-right py-1.5 pr-2 font-medium">Fabricación</th>
                    <th className="text-right py-1.5 pr-2 font-medium">Trabajado</th>
                    <th className="text-right py-1.5 font-medium">Paradas</th>
                  </tr>
                </thead>
                {filas.map(({ x, e, tareaDe, estimadas: est, fin }) => (
                  <tbody key={x.id} className="break-inside-avoid">
                    <tr className="border-t border-border bg-surface-muted font-semibold">
                      <td className="py-1.5 px-1" colSpan={3}>
                        {capitalizar(x.nombre)} × {numero(x.cantidad)} <span className="font-mono text-[10px] font-normal text-foreground-muted">{x.piezaCodigo} · {x.codigo}</span>
                        {e && (
                          <span className="ml-2 font-normal">
                            <EstadoPiezaChip estado={e.estado} />
                            <span className="text-foreground-muted">
                              {" "}
                              estimado {horas(est)}
                              {fin && e.estado !== "terminada" && ` · termina ${fechaCorta(fin, hoy)}`}
                            </span>
                          </span>
                        )}
                      </td>
                      <td className="py-1.5 pr-2 text-right tabular-nums whitespace-nowrap">{dur(x.setupSeg)}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums whitespace-nowrap">{dur(x.fabricacionSeg)}</td>
                      <td className="py-1.5 pr-2 text-right tabular-nums whitespace-nowrap">{dur(x.setupSeg + x.fabricacionSeg)}</td>
                      <td className="py-1.5 pr-1 text-right tabular-nums whitespace-nowrap">{dur(x.paradasSeg)}</td>
                    </tr>
                    {x.pasos.map((s) => (
                      <Paso key={s.operacionId} s={s} tarea={tareaDe.get(s.operacionId)} dur={dur} />
                    ))}
                  </tbody>
                ))}
                <tfoot>
                  <tr className="border-t-2 border-foreground font-semibold">
                    <td className="py-1.5" colSpan={3}>
                      Total de la orden
                    </td>
                    <td className="py-1.5 pr-2 text-right tabular-nums whitespace-nowrap">{dur(setup)}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums whitespace-nowrap">{dur(fabricacion)}</td>
                    <td className="py-1.5 pr-2 text-right tabular-nums whitespace-nowrap">{dur(setup + fabricacion)}</td>
                    <td className="py-1.5 pr-1 text-right tabular-nums whitespace-nowrap">{dur(paradas)}</td>
                  </tr>
                </tfoot>
              </table>
            </div>
          )}
        </section>

        <Costos compras={conLink(informe.compras)} servicios={conLink(informe.servicios)} />

        <p className="text-[11px] text-foreground-muted">
          Impreso el {formatearFecha(hoy)}. Las horas son las que registró el taller, sin paradas ni «Fin del día».
          {!cerrada && p && " El fin estimado es el del plan a ese día."}
        </p>
      </div>
    </div>
  );
}

function Paso({ s, tarea, dur }: { s: PasoInforme; tarea?: Tarea; dur: (seg: number | null | undefined) => string }) {
  const r = s.resumen;
  const estado = r?.enCurso ? "en curso" : r ? null : tarea?.estado === "trabada" ? "trabado" : "sin registro";
  return (
    <tr className="border-t border-border/60">
      <td className="py-1 pr-2 pl-4">
        {s.posicion}. {s.tipo === "compras" ? "Material" : s.nombre}
        {s.tipo === "tercerizado" && <span className="text-foreground-muted"> (tercerizado)</span>}
        {estado && <span className="text-foreground-muted"> · {estado}</span>}
      </td>
      <td className="py-1 pr-2">{s.quien.join(", ")}</td>
      <td className="py-1 pr-2 whitespace-nowrap">{s.fecha ? formatearFecha(fechaISO(s.fecha)) : ""}</td>
      {s.tipo === "interno" ? (
        <>
          <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">{dur(r?.setupSeg)}</td>
          <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">{dur(r?.fabricacionSeg)}</td>
          <td className="py-1 pr-2 text-right tabular-nums whitespace-nowrap">{dur((r?.setupSeg ?? 0) + (r?.fabricacionSeg ?? 0))}</td>
          <td className="py-1 pr-1 text-right tabular-nums whitespace-nowrap">{dur(r?.paradasSeg)}</td>
        </>
      ) : (
        <td colSpan={4} />
      )}
    </tr>
  );
}

/** Lo comprado y los servicios de terceros de la orden, en pesos. Lo que no tiene precio se dice, no se estima. */
function Costos({ compras, servicios }: { compras: CostoInforme[]; servicios: CostoInforme[] }) {
  const total = (cs: CostoInforme[]) => cs.reduce((n, c) => n + (c.pesos ?? 0), 0);
  const faltan = [...compras, ...servicios].filter((c) => c.pesos === null).length;
  const grupos = [
    { titulo: "Material, piezas compradas e insumos", lista: compras, vacio: "La orden no tiene compras registradas." },
    { titulo: "Servicios de terceros", lista: servicios, vacio: "La orden no tuvo servicios de terceros." },
  ];
  return (
    <section className="space-y-3 break-inside-avoid">
      <h2 className="font-semibold">Costos</h2>
      {grupos.map((g) => (
        <div key={g.titulo}>
          <h3 className="text-xs font-semibold text-foreground-muted">{g.titulo}</h3>
          {g.lista.length === 0 ? (
            <p className="text-xs text-foreground-muted py-1">{g.vacio}</p>
          ) : (
            <table className="w-full text-xs border-collapse">
              <tbody>
                {g.lista.map((c) => (
                  <tr key={c.id} className="border-b border-border/60 align-top">
                    <td className="py-1 pr-2">
                      {c.href ? (
                        <Link href={c.href} className="hover:underline">
                          {c.descripcion}
                        </Link>
                      ) : (
                        c.descripcion
                      )}
                      {c.nota && <span className={c.pesos === null ? "text-naranja-fg" : "text-foreground-muted"}> · {c.nota}</span>}
                    </td>
                    <td className="py-1 pr-2 text-foreground-muted">{c.proveedor}</td>
                    <td className="py-1 text-right tabular-nums whitespace-nowrap">
                      {c.pesos === null ? "—" : formatearImporte(c.pesos, "ARS")}
                      {c.original && <span className="block text-[10px] text-foreground-muted">{c.original}</span>}
                    </td>
                  </tr>
                ))}
                <tr className="font-semibold">
                  <td className="py-1" colSpan={2}>
                    Subtotal
                  </td>
                  <td className="py-1 text-right tabular-nums whitespace-nowrap">{formatearImporte(total(g.lista), "ARS")}</td>
                </tr>
              </tbody>
            </table>
          )}
        </div>
      ))}
      <div className="flex justify-between border-t-2 border-foreground pt-1.5 font-semibold">
        <span>Total de compras y servicios</span>
        <span className="tabular-nums">{formatearImporte(total(compras) + total(servicios), "ARS")}</span>
      </div>
      <p className="text-[11px] text-foreground-muted">
        {faltan > 0 && <strong>{faltan === 1 ? "Falta 1 costo: el total está incompleto. " : `Faltan ${faltan} costos: el total está incompleto. `}</strong>}
        En moneda extranjera, al tipo de cambio de la fecha de la cotización. No incluye la mano de obra ni el material que salió del stock.
      </p>
    </section>
  );
}

function Dato({ titulo, valor, nota }: { titulo: string; valor: string; nota?: string }) {
  return (
    <div className="rounded-md border border-border px-3 py-2">
      <div className="text-[11px] text-foreground-muted">{titulo}</div>
      <div className="font-semibold">{valor}</div>
      {nota && <div className="text-[11px] text-foreground-muted">{nota}</div>}
    </div>
  );
}
