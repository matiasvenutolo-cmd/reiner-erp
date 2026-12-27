"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import type { OtPieza, Pieza, Procedimiento } from "@/lib/db/schema";
import type { EstadoCalculado, PasoOperacion } from "@/lib/data/ot";
import type { ControlArmadoConDetalle } from "@/lib/data/armado";
import { EstadoBadge } from "@/components/EstadoBadge";
import { ProgresoOperaciones } from "@/components/ProgresoOperaciones";
import { CantidadAFabricarForm } from "@/components/CantidadAFabricarForm";
import { agregarPiezaSueltaAction } from "@/app/actions/ot";

export type FilaPieza = {
  otPieza: OtPieza;
  estado: EstadoCalculado;
  sinRouting: boolean;
  pasos: PasoOperacion[];
  pieza?: Pieza;
  tieneRevisionPendiente: boolean;
};

export type ConjuntoData = {
  otConjuntoId: string;
  otConjuntoCodigo: string;
  conjuntoNombre: string;
  estadoConjunto: EstadoCalculado;
  filas: FilaPieza[];
  piezasParaAgregar: { id: string; codigo: string; nombre: string }[];
  controlesArmado: ControlArmadoConDetalle[];
  procedimientos: Procedimiento[];
};

/**
 * Sección de una OT de máquina, colapsable — pedido de Matías (docs/06-
 * backlog-release-3.md, comentarios sobre lo pusheado): una máquina cambia
 * poco (2-3/año), lo que se mira todos los días es CÓMO AVANZA cada
 * sección dentro de ella, no la OT en sí. Abierta por defecto sólo si está
 * en curso — terminada o sin empezar no necesita ocupar pantalla.
 *
 * Se sincroniza con el link de "Por sección" de /avance
 * (`/ot/[id]#seccion-[otConjuntoId]`): si el hash de la URL apunta acá, se
 * abre sola al montar, además del scroll nativo del navegador al ancla.
 */
export function ConjuntoAccordion({
  otMaquinaId,
  conjunto,
  ocultarTerminadas,
  lanzada,
  cerrada,
}: {
  otMaquinaId: string;
  conjunto: ConjuntoData;
  ocultarTerminadas: boolean;
  lanzada: boolean;
  /** Orden terminada o entregada (reunión 23/12): sólo consulta. */
  cerrada: boolean;
}) {
  const { otConjuntoId, otConjuntoCodigo, conjuntoNombre, estadoConjunto, filas, piezasParaAgregar, controlesArmado } =
    conjunto;
  // Reunión 20/11: terminado y sin armado OK, se abre solo para que se vea "Control de armado".
  const [abierto, setAbierto] = useState(cerrada || estadoConjunto === "en_curso" || (estadoConjunto === "terminada" && !controlesArmado.some((c) => c.resultado === "ok")));

  useEffect(() => {
    if (window.location.hash === `#seccion-${otConjuntoId}`) setAbierto(true);
  }, [otConjuntoId]);

  const terminadas = filas.filter((f) => f.estado === "terminada").length;
  const seCompra = (f: FilaPieza) => f.pieza?.tipo === "comprada" || (f.pasos.length > 0 && f.pasos.every((p) => p.tipo === "compras"));
  const sinEnviar = filas.filter((f) => !f.otPieza.enviadaProduccionAt && !seCompra(f)).length;
  const filasVisibles = ocultarTerminadas ? filas.filter((f) => f.estado !== "terminada") : filas;

  return (
    <div id={`seccion-${otConjuntoId}`} className="bg-surface border border-border rounded-lg overflow-hidden scroll-mt-4">
      <button
        type="button"
        onClick={() => setAbierto((v) => !v)}
        className="w-full flex items-center justify-between gap-3 px-4 py-2.5 bg-surface-muted text-left hover:bg-surface-muted/70"
      >
        <div className="flex items-center gap-2 min-w-0">
          <span className={`text-foreground-muted transition-transform inline-block ${abierto ? "rotate-90" : ""}`}>›</span>
          <span className="font-mono text-xs text-foreground-muted shrink-0">{otConjuntoCodigo}</span>
          <span className="font-medium text-sm truncate">{conjuntoNombre}</span>
        </div>
        {!cerrada && (
        <div className="flex items-center gap-3 shrink-0">
          {sinEnviar > 0 && <span className="badge-estado badge-pendiente">{sinEnviar} por enviar a producción</span>}
          <div className="hidden sm:flex items-center gap-2 w-28">
            <div className="h-1.5 flex-1 rounded-full bg-border overflow-hidden">
              <div
                className={`h-full rounded-full ${estadoConjunto === "terminada" ? "bg-brand-teal" : "bg-accent"}`}
                style={{ width: `${filas.length > 0 ? Math.round((terminadas / filas.length) * 100) : 0}%` }}
              />
            </div>
            <span className="text-xs text-foreground-muted tabular-nums">
              {terminadas}/{filas.length}
            </span>
          </div>
          <EstadoBadge estado={estadoConjunto} />
        </div>
        )}
      </button>

      {abierto && (
        <>
          <table className="w-full text-sm">
            <thead className="text-foreground-muted text-xs">
              <tr>
                <th className="text-left px-4 py-2 font-medium">OT pieza</th>
                <th className="text-left px-4 py-2 font-medium">Pieza</th>
                <th className="text-right px-4 py-2 font-medium">{cerrada ? "Cantidad" : "Necesaria"}</th>
                {!cerrada && (
                  <>
                    <th className="text-right px-4 py-2 font-medium">Stock al generar</th>
                    <th className="text-right px-4 py-2 font-medium">A fabricar</th>
                    <th className="text-left px-4 py-2 font-medium">Progreso</th>
                    <th className="text-left px-4 py-2 font-medium">Producción</th>
                  </>
                )}
              </tr>
            </thead>
            <tbody>
              {filasVisibles.map(({ otPieza, sinRouting, pasos, pieza, tieneRevisionPendiente }) => (
                <tr key={otPieza.id} className="border-t border-border">
                  <td className="px-4 py-2.5">
                    <Link href={`/ot/${otMaquinaId}/pieza/${otPieza.id}`} className="font-mono text-xs text-accent hover:underline">
                      {otPieza.codigo}
                    </Link>
                  </td>
                  <td className="px-4 py-2.5">{pieza?.nombre ?? otPieza.piezaId}</td>
                  <td className="px-4 py-2.5 text-right tabular-nums">{otPieza.cantidadNecesaria}</td>
                  {!cerrada && (
                  <>
                  <td className="px-4 py-2.5 text-right tabular-nums text-foreground-muted">{otPieza.stockAlGenerar}</td>
                  <td className="px-4 py-2.5 text-right">
                    {lanzada ? (
                      <span className="tabular-nums" title="La orden ya está lanzada: para sumar piezas, usá + Pieza suelta al pie.">{otPieza.cantidadAFabricar}</span>
                    ) : (
                      <CantidadAFabricarForm otPiezaId={otPieza.id} otMaquinaId={otMaquinaId} cantidadInicial={otPieza.cantidadAFabricar} />
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    <div className="flex items-center gap-1.5">
                      <ProgresoOperaciones pasos={pasos} sinRouting={sinRouting} />
                      {tieneRevisionPendiente && (
                        <Link href={`/ot/${otMaquinaId}/pieza/${otPieza.id}`} className="badge-estado badge-alerta hover:opacity-80">
                          revisión
                        </Link>
                      )}
                    </div>
                  </td>
                  <td className="px-4 py-2.5">
                    {/* Sólo el estado: se manda a producción desde Gestión. */}
                    <span className="text-xs text-foreground-muted whitespace-nowrap">
                      {otPieza.enviadaProduccionAt ? "Enviada" : pieza?.tipo === "comprada" || (pasos.length > 0 && pasos.every((p) => p.tipo === "compras")) ? "Se compra" : "Esperando envío"}
                    </span>
                  </td>
                  </>
                  )}
                </tr>
              ))}
              {filasVisibles.length === 0 && (
                <tr>
                  <td colSpan={7} className="px-4 py-4 text-center text-foreground-muted text-xs">
                    Todas las piezas de esta sección están terminadas.
                  </td>
                </tr>
              )}
            </tbody>
          </table>

          {!cerrada && (
          <form
            action={agregarPiezaSueltaAction}
            className="flex flex-wrap items-center gap-1.5 px-4 py-2.5 border-t border-border bg-surface-muted/50"
          >
            <input type="hidden" name="otMaquinaId" value={otMaquinaId} />
            <input type="hidden" name="otConjuntoId" value={otConjuntoId} />
            <span className="text-xs text-foreground-muted">+ Pieza suelta</span>
            <select name="piezaId" required defaultValue="" className="input text-xs py-1 flex-1 min-w-[10rem]">
              <option value="" disabled>
                Elegir pieza…
              </option>
              {piezasParaAgregar.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.codigo} — {p.nombre}
                </option>
              ))}
            </select>
            <input name="cantidad" type="number" min={1} placeholder="Cant." required className="input text-xs py-1 w-16" />
            <button type="submit" className="text-xs text-accent hover:underline whitespace-nowrap">
              Agregar
            </button>
          </form>
          )}

          {/* Con la orden cerrada, el control se ve en Cierre y entrega. */}
          {!cerrada && estadoConjunto === "terminada" && (
            <div className="px-4 py-3 border-t border-border bg-surface-muted/30 space-y-3">
              <h3 className="text-xs font-semibold text-foreground-muted uppercase">Control de armado</h3>
              {controlesArmado.length > 0 && (
                <ul className="space-y-1.5">
                  {controlesArmado.map((c) => (
                    <li key={c.id} className="flex items-center gap-2 text-sm">
                      <span className={`badge-estado ${c.resultado === "ok" ? "badge-terminada" : "badge-alerta"}`}>
                        {c.resultado === "ok" ? "Funciona OK" : "NO OK"}
                      </span>
                      <span className="text-foreground-muted">
                        {c.revisadoPorNombre} · {new Date(c.fecha).toLocaleDateString("es-AR")}
                        {c.procedimientoCodigo ? ` · ${c.procedimientoCodigo}` : ""}
                      </span>
                      {c.observacion && <span>— {c.observacion}</span>}
                    </li>
                  ))}
                </ul>
              )}
              {/* Fallas 26/11: el control final se registra en la orden → Cierre de la orden (sólo el jefe de planta). */}
              {!controlesArmado.some((c) => c.resultado === "ok") && (
                <Link href={`/proyectos/${otMaquinaId}`} className="text-sm text-accent hover:underline">
                  Registrar el control final en Cierre de la orden →
                </Link>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
}
