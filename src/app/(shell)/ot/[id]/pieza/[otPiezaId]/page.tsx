import { Icono } from "@/components/ui/Icono";
import { PageHeader } from "@/components/ui/PageHeader";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getOtPieza, getEstadoYOperacionActual, getContextoOtPieza } from "@/lib/data/ot";
import { getPieza, getConjunto, nombreOperacion } from "@/lib/data/maestros";
import { getHistorialOtPieza, getTiempoEstandar, getTiposParada, type TiempoEstandar } from "@/lib/data/ejecucion";
import { duracionParada, resumirHistorialPorOperacion } from "@/lib/tiempos";
import { formatearDuracion, plural } from "@/lib/formato";
import { getUsuario } from "@/lib/data/usuarios";
import { getTareasRevisionDePieza, getItemsTareaRevision } from "@/lib/data/revision";
import { getAsignacionesVigentesBatch } from "@/lib/data/planificacion";
import {
  resolverTareaRevisionAction,
  agregarItemTareaRevisionAction,
  iniciarItemTareaRevisionAction,
  detenerItemTareaRevisionAction,
  eliminarItemTareaRevisionAction,
} from "@/app/actions/revision";
import { EstadoBadge } from "@/components/EstadoBadge";
import { AsignacionBadge } from "@/components/AsignacionBadge";


export default async function OtPiezaPage({ params }: { params: Promise<{ id: string; otPiezaId: string }> }) {
  const { id, otPiezaId } = await params;
  const otPieza = await getOtPieza(otPiezaId);
  if (!otPieza) notFound();

  const [pieza, historial, { estado, sinRouting, routing, operacionActual }, tareasRevision, asignaciones, contexto, tiposParada] = await Promise.all([
    getPieza(otPieza.piezaId),
    getHistorialOtPieza(otPieza.id),
    getEstadoYOperacionActual(otPieza),
    getTareasRevisionDePieza(otPieza.id),
    getAsignacionesVigentesBatch([otPieza.id]),
    getContextoOtPieza(otPieza.id),
    getTiposParada(),
  ]);
  const asignacion = asignaciones.get(otPieza.id);
  const conjunto = pieza ? await getConjunto(pieza.conjuntoId) : null;
  const revisionPendiente = tareasRevision.filter((t) => t.estado === "pendiente");
  const revisionResuelta = tareasRevision.filter((t) => t.estado === "resuelta");
  const itemsPorTarea = new Map(
    await Promise.all(revisionPendiente.map(async (t) => [t.id, await getItemsTareaRevision(t.id)] as const)),
  );

  const resumenPorOperacion = resumirHistorialPorOperacion(historial);
  const tiempos = await Promise.all(
    routing.map(async (op) => ({
      operacionId: op.id,
      setup: await getTiempoEstandar(op.id, "setup"),
      ejecucion: await getTiempoEstandar(op.id, "ejecucion"),
    })),
  );
  const tiempoPorOp = new Map(tiempos.map((t) => [t.operacionId, t]));
  const nombreTipoParada = new Map(tiposParada.map((t) => [t.id, t.nombre]));
  const paradas = routing.flatMap((op, i) => (resumenPorOperacion.get(op.id)?.paradas ?? []).map((p) => ({ p, paso: `${i + 1}. ${nombreOperacion(op)}` })));
  const cuando = (d: Date) => d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });

  return (
    <div className="max-w-4xl space-y-6">
      <PageHeader
        migas={[
          { href: "/proyectos", label: "Órdenes" },
          { href: `/ot/${id}`, label: contexto?.otMaquina.codigo ?? "Orden" },
          { label: otPieza.codigo },
        ]}
        titulo={
          <span className="flex flex-wrap items-center gap-2">
            {pieza?.nombre ?? otPieza.codigo}
            <EstadoBadge estado={estado} sinRouting={sinRouting} />
            {!otPieza.enviadaProduccionAt && <span className="badge-estado badge-pendiente">{pieza?.tipo === "comprada" ? "Se compra" : "Esperando envío a producción"}</span>}
            {asignacion && <AsignacionBadge asignacion={asignacion} />}
          </span>
        }
        descripcion={[otPieza.codigo, pieza?.codigo, conjunto?.nombre].filter(Boolean).join(" · ")}
        acciones={
          <>
            <Link href={`/ot/${id}/pieza/${otPieza.id}/imprimir`} className="btn-secundario">
              Imprimir OT
            </Link>
            {/* Se manda a producción y se asigna desde Gestión (prueba 1, 05/11). */}
            <Link href="/gestion" className="btn">
              Ir a Gestión →
            </Link>
          </>
        }
      />

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Operación actual" value={operacionActual ? nombreOperacion(operacionActual) : estado === "terminada" ? "Terminada" : "—"} />
        <Metric label="Material" value={otPieza.material ?? pieza?.material ?? "—"} />
        <Metric label="A fabricar" value={String(otPieza.cantidadAFabricar)} />
        <Metric label="Piezas OK" value={String(otPieza.piezasOk)} />
        <Metric label="Piezas no OK" value={String(otPieza.piezasNoOk)} />
      </div>

      {(revisionPendiente.length > 0 || revisionResuelta.length > 0) && (
        <div className="tarjeta p-4 space-y-3">
          <h2 className="text-sm font-semibold">Revisión / retrabajo</h2>
          {revisionPendiente.map((t) => {
            const items = itemsPorTarea.get(t.id) ?? [];
            const itemAbierto = items.find((it) => it.inicio && !it.fin);
            const segundosTotales = items.reduce((sum, it) => sum + (it.duracionSeg ?? 0), 0);
            return (
              <div key={t.id} className="space-y-2 border border-border rounded-md p-3">
                <div className="flex flex-wrap gap-1.5 items-center">
                  {t.piezasDefectuosas > 0 && (
                    <span className="badge-estado badge-alerta">{t.piezasDefectuosas} defectuosas</span>
                  )}
                  {t.piezasRetrabajadas > 0 && (
                    <span className="badge-estado badge-en_curso">{t.piezasRetrabajadas} a retrabajar</span>
                  )}
                  <span className="text-xs text-foreground-muted">desde {new Date(t.createdAt).toLocaleString("es-AR")}</span>
                  {segundosTotales > 0 && (
                    <span className="text-xs text-foreground-muted ml-auto">
                      Total registrado: {formatearDuracion(segundosTotales)}
                    </span>
                  )}
                </div>

                {items.length > 0 && (
                  <ul className="space-y-1">
                    {items.map((it) => (
                      <li key={it.id} className="flex items-center gap-2 text-sm bg-surface-muted rounded-md px-2.5 py-1.5">
                        <span className="flex-1 truncate">{it.descripcion}</span>
                        {it.fin ? (
                          <span className="text-xs text-foreground-muted shrink-0">{formatearDuracion(it.duracionSeg)}</span>
                        ) : it.inicio ? (
                          <>
                            <span className="badge-estado badge-en_curso shrink-0">corriendo…</span>
                            <form action={detenerItemTareaRevisionAction}>
                              <input type="hidden" name="id" value={it.id} />
                              <input type="hidden" name="otMaquinaId" value={id} />
                              <input type="hidden" name="otPiezaId" value={otPieza.id} />
                              <button type="submit" className="text-xs text-accent hover:underline shrink-0">
                                <Icono nombre="pausa" className="w-3.5 h-3.5" /> Detener
                              </button>
                            </form>
                          </>
                        ) : (
                          <>
                            <form action={iniciarItemTareaRevisionAction}>
                              <input type="hidden" name="id" value={it.id} />
                              <input type="hidden" name="tareaRevisionId" value={t.id} />
                              <input type="hidden" name="otMaquinaId" value={id} />
                              <input type="hidden" name="otPiezaId" value={otPieza.id} />
                              <button
                                type="submit"
                                disabled={!!itemAbierto}
                                className="text-xs text-accent hover:underline disabled:opacity-40 disabled:no-underline shrink-0"
                              >
                                <Icono nombre="empezar" className="w-3.5 h-3.5" /> Iniciar
                              </button>
                            </form>
                            <form action={eliminarItemTareaRevisionAction}>
                              <input type="hidden" name="id" value={it.id} />
                              <input type="hidden" name="otMaquinaId" value={id} />
                              <input type="hidden" name="otPiezaId" value={otPieza.id} />
                              <button type="submit" className="text-xs text-rojo-fg hover:underline shrink-0">
                                Eliminar
                              </button>
                            </form>
                          </>
                        )}
                      </li>
                    ))}
                  </ul>
                )}

                <form action={agregarItemTareaRevisionAction} className="flex gap-2">
                  <input type="hidden" name="tareaRevisionId" value={t.id} />
                  <input type="hidden" name="otMaquinaId" value={id} />
                  <input type="hidden" name="otPiezaId" value={otPieza.id} />
                  <input name="descripcion" placeholder="Agregar tarea (ej. reperforar eje)…" className="input flex-1 text-sm" />
                  <button type="submit" className="text-xs text-accent hover:underline whitespace-nowrap px-1">
                    + Agregar
                  </button>
                </form>

                <form action={resolverTareaRevisionAction} className="flex gap-2 pt-2 border-t border-border">
                  <input type="hidden" name="id" value={t.id} />
                  <input type="hidden" name="otMaquinaId" value={id} />
                  <input type="hidden" name="otPiezaId" value={otPieza.id} />
                  <input
                    name="resolucion"
                    required
                    placeholder="¿Qué se hizo? (ej. se refabricaron 2, se reprocesó 1)"
                    className="input flex-1 text-sm"
                  />
                  <button
                    type="submit"
                    className="bg-accent text-accent-foreground text-sm font-medium px-3 rounded-md hover:opacity-90"
                  >
                    Resolver
                  </button>
                </form>
              </div>
            );
          })}
          {revisionResuelta.length > 0 && (
            <details className="text-sm">
              <summary className="cursor-pointer text-foreground-muted hover:text-foreground">
                {revisionResuelta.length} resuelta{revisionResuelta.length === 1 ? "" : "s"}
              </summary>
              <ul className="mt-2 space-y-1.5">
                {revisionResuelta.map((t) => (
                  <li key={t.id} className="text-foreground-muted">
                    {t.resolucion}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      <div>
        <h2 className="text-sm font-semibold mb-2">Hoja de ruta</h2>
        {sinRouting ? (
          <div className="badge-estado badge-alerta">Sin operaciones definidas para esta pieza</div>
        ) : (
          <div className="tarjeta overflow-hidden overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-foreground-muted text-xs">
                <tr>
                  <th className="text-left px-4 py-2 font-medium w-10">#</th>
                  <th className="text-left px-4 py-2 font-medium">Proceso</th>
                  <th className="text-left px-4 py-2 font-medium">Operario</th>
                  <th className="text-right px-4 py-2 font-medium">Setup</th>
                  <th className="text-right px-4 py-2 font-medium">Fabricación</th>
                  <th className="text-right px-4 py-2 font-medium">Paradas</th>
                  <th className="text-right px-4 py-2 font-medium">Total con paradas</th>
                </tr>
              </thead>
              <tbody>
                {await Promise.all(
                  routing.map(async (op, i) => {
                    const resumen = resumenPorOperacion.get(op.id);
                    const estandar = tiempoPorOp.get(op.id);
                    const operarios = resumen ? await Promise.all(resumen.usuarioIds.map((u) => getUsuario(u))) : [];
                    const esActual = operacionActual?.id === op.id;
                    return (
                      <tr key={op.id} className={`border-t border-border ${esActual ? "bg-accent/5" : ""}`}>
                        <td className="px-4 py-2.5 text-foreground-muted">{i + 1}</td>
                        <td className="px-4 py-2.5">
                          {nombreOperacion(op)}
                          {esActual && <span className="badge-estado badge-en_curso ml-2">{resumen?.enCurso ? "en curso" : "actual"}</span>}
                        </td>
                        <td className="px-4 py-2.5 text-foreground-muted">
                          {operarios.map((o) => o?.nombre).filter(Boolean).join(", ") || "—"}
                        </td>
                        <TiempoPaso seg={resumen?.setupSeg ?? null} estandar={estandar?.setup ?? null} />
                        <TiempoPaso seg={resumen?.fabricacionSeg ?? null} estandar={estandar?.ejecucion ?? null} />
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
                          {resumen?.paradas.length ? (
                            <>
                              {formatearDuracion(resumen.paradasSeg)}
                              <div className="text-xs text-foreground-muted">{plural(resumen.paradas.length, "parada")}</div>
                            </>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap text-foreground-muted">{formatearDuracion(resumen?.totalSeg ?? null)}</td>
                      </tr>
                    );
                  }),
                )}
              </tbody>
            </table>
          </div>
        )}
        <p className="mt-2 text-xs text-foreground-muted">Setup y fabricación son tiempo trabajado, sin las paradas.</p>
      </div>

      {paradas.length > 0 && (
        <div>
          <h2 className="text-sm font-semibold mb-2">Paradas</h2>
          <div className="tarjeta overflow-hidden overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-foreground-muted text-xs">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">Paso</th>
                  <th className="text-left px-4 py-2 font-medium">Motivo</th>
                  <th className="text-left px-4 py-2 font-medium">Paró</th>
                  <th className="text-left px-4 py-2 font-medium">Siguió</th>
                  <th className="text-right px-4 py-2 font-medium">Duración</th>
                </tr>
              </thead>
              <tbody>
                {paradas.map(({ p, paso }) => (
                  <tr key={p.id} className="border-t border-border">
                    <td className="px-4 py-2.5">{paso}</td>
                    <td className="px-4 py-2.5">{nombreTipoParada.get(p.tipoParadaId) ?? "—"}</td>
                    <td className="px-4 py-2.5 tabular-nums">{cuando(p.inicio)}</td>
                    <td className="px-4 py-2.5 tabular-nums">{p.fin ? cuando(p.fin) : "Sigue parada"}</td>
                    <td className="px-4 py-2.5 text-right tabular-nums">{formatearDuracion(duracionParada(p))}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </div>
  );
}

/** Tiempo trabajado de un paso y, debajo, el estándar (promedio de lo medido). */
function TiempoPaso({ seg, estandar }: { seg: number | null; estandar: TiempoEstandar | null }) {
  return (
    <td className="px-4 py-2.5 text-right tabular-nums whitespace-nowrap">
      {formatearDuracion(seg)}
      {estandar && (
        <div className="text-xs text-foreground-muted">
          estándar {formatearDuracion(estandar.promedio)} (n={estandar.observaciones})
        </div>
      )}
    </td>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-surface border border-border rounded-lg px-3 py-2">
      <div className="text-xs text-foreground-muted">{label}</div>
      <div className="font-semibold truncate">{value}</div>
    </div>
  );
}
