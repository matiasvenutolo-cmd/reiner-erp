import { Aviso } from "@/components/ui/Aviso";
import { PageHeader } from "@/components/ui/PageHeader";
import { notFound } from "next/navigation";
import {
  getPieza,
  getConjunto,
  getRoutingPieza,
  getProcesos,
  modeloDeCodigo,
  getNotasPieza,
  getCambiosPieza,
  getOrdenesEnCursoDePieza,
  getAdjuntosPieza,
} from "@/lib/data/maestros";
import {
  actualizarMaterialAction,
  actualizarRevisionAction,
  nuevaVersionPiezaAction,
  actualizarNumeroPlanoAction,
  actualizarStockMinimoAction,
  agregarOperacionAction,
  eliminarOperacionAction,
  moverOperacionAction,
  crearNotaPiezaAction,
  subirAdjuntoPiezaAction,
  eliminarAdjuntoPiezaAction,
} from "@/app/actions/maestros";
import { DescripcionOperacionInput } from "@/components/DescripcionOperacionInput";
import { ProcesoOperacionSelect } from "@/components/ProcesoOperacionSelect";
import { CentroOperacionSelect } from "@/components/CentroOperacionSelect";
import { getCentrosTrabajo } from "@/lib/data/produccion";
import { urlDeAdjunto } from "@/lib/blob";
import { getUsuarioActual } from "@/lib/session";
import { puedeEditarMaestros } from "@/lib/permisos";
import { siguienteRevision } from "@/lib/revision";
import { FichaPlanificacion } from "@/components/v2/FichaPlanificacion";

const TIPO_ADJUNTO_LABEL: Record<string, string> = {
  plano: "Plano",
  foto: "Foto",
};

const TIPO_NOTA_LABEL: Record<string, string> = {
  ingenieria: "Ingeniería",
  produccion: "Producción",
};

export default async function PiezaPage({
  params,
  searchParams,
}: {
  params: Promise<{ piezaId: string }>;
  searchParams: Promise<{ error?: string; ok?: string }>;
}) {
  const { piezaId } = await params;
  const { error, ok } = await searchParams;
  const pieza = await getPieza(piezaId);
  if (!pieza) notFound();
  // Taller ve la ficha (llega desde Stock y OT) pero no la modifica — ver src/lib/permisos.ts.
  const editable = puedeEditarMaestros((await getUsuarioActual()).rol);

  const [conjunto, routing, notas, adjuntos, procesos, centros, cambios, enCurso] = await Promise.all([
    getConjunto(pieza.conjuntoId),
    getRoutingPieza(pieza.id),
    getNotasPieza(pieza.id),
    getAdjuntosPieza(pieza.id),
    getProcesos(),
    getCentrosTrabajo(),
    getCambiosPieza(pieza.id),
    getOrdenesEnCursoDePieza(pieza.id),
  ]);

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        migas={[{ href: "/maestros", label: "Piezas y hojas de ruta" }, { label: pieza.codigo }]}
        titulo={pieza.nombre}
        descripcion={`${pieza.codigo} · ${conjunto?.nombre ?? pieza.conjuntoId}`}
      />
      {!editable && <Aviso tipo="info">Sólo lectura: los datos de la pieza y su hoja de ruta los modifica ingeniería.</Aviso>}

      {error && <Aviso tipo="error">{error}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}

      {/* Comentarios 03/12: Ingeniería no muestra lo que pasa en producción (stock, en proceso, tiempos medidos). */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Modelo" value={modeloDeCodigo(pieza.codigo)} />
        <Metric label="Conjunto" value={conjunto?.nombre ?? pieza.conjuntoId} />
      </div>

      {editable ? (
        <div className="tarjeta p-3 flex flex-wrap items-end gap-3">
          <form action={actualizarMaterialAction} className="flex items-end gap-2">
            <input type="hidden" name="piezaId" value={pieza.id} />
            <label className="block">
              <span className="block text-xs font-medium text-foreground-muted mb-1">Material</span>
              <input name="material" defaultValue={pieza.material ?? ""} placeholder="ej. Acero SAE 1045" className="input" />
            </label>
            <button type="submit" className="text-sm text-accent hover:underline px-1 py-2">
              Guardar
            </button>
          </form>
          <form action={actualizarRevisionAction} className="flex items-end gap-2">
            <input type="hidden" name="piezaId" value={pieza.id} />
            <label className="block">
              <span className="block text-xs font-medium text-foreground-muted mb-1">Revisión</span>
              <input name="revision" defaultValue={pieza.revision ?? ""} placeholder="ej. A1" className="input w-20" />
            </label>
            <button type="submit" className="text-sm text-accent hover:underline px-1 py-2">
              Guardar
            </button>
          </form>
          <form action={actualizarNumeroPlanoAction} className="flex items-end gap-2">
            <input type="hidden" name="piezaId" value={pieza.id} />
            <label className="block">
              <span className="block text-xs font-medium text-foreground-muted mb-1">Nº de plano</span>
              <input name="numeroPlano" defaultValue={pieza.numeroPlano ?? ""} placeholder="ej. PL-0234" className="input w-32" />
            </label>
            <button type="submit" className="text-sm text-accent hover:underline px-1 py-2">
              Guardar
            </button>
          </form>
          <form action={actualizarStockMinimoAction} className="flex items-end gap-2">
            <input type="hidden" name="piezaId" value={pieza.id} />
            <label className="block">
              <span className="block text-xs font-medium text-foreground-muted mb-1">Stock mínimo</span>
              <input name="stockMinimo" type="number" min={0} defaultValue={pieza.stockMinimo} className="input w-20" />
            </label>
            <button type="submit" className="text-sm text-accent hover:underline px-1 py-2">
              Guardar
            </button>
          </form>
          {/* Comentarios 03/12: número = no afecta a otras piezas del conjunto; letra = sí las afecta. */}
          <form action={nuevaVersionPiezaAction} className="flex flex-wrap items-end gap-2 basis-full border-t border-border pt-3">
            <input type="hidden" name="piezaId" value={pieza.id} />
            <label className="block">
              <span className="block text-xs font-medium text-foreground-muted mb-1">Nueva versión · qué cambió (opcional)</span>
              <input name="motivo" placeholder="ej. material por proveedor" className="input w-72 max-w-full" />
            </label>
            <button type="submit" name="tipo" value="numero" className="btn-secundario btn-sm">
              Subir número ({pieza.revision || "—"} → {siguienteRevision(pieza.revision, "numero")})
            </button>
            {siguienteRevision(pieza.revision, "letra") && (
              <button type="submit" name="tipo" value="letra" className="btn-secundario btn-sm">
                Subir letra ({pieza.revision || "—"} → {siguienteRevision(pieza.revision, "letra")})
              </button>
            )}
            <span className="text-xs text-foreground-muted basis-full">
              Número: el cambio no afecta a otras piezas del conjunto (por ejemplo, el material según el proveedor). Letra: afecta a otras piezas del conjunto.
            </span>
          </form>
        </div>
      ) : (
        <div className="tarjeta p-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Dato label="Material" value={pieza.material} />
          <Dato label="Revisión" value={pieza.revision} />
          <Dato label="Nº de plano" value={pieza.numeroPlano} />
          <Dato label="Stock mínimo" value={String(pieza.stockMinimo)} />
        </div>
      )}

      <FichaPlanificacion piezaId={pieza.id} editable={editable} />

      <div>
        <h2 className="text-sm font-semibold mb-2">
          Hoja de ruta{pieza.revision ? <span className="font-normal text-foreground-muted"> · revisión {pieza.revision}</span> : null}
        </h2>
        {/* Versiones (diciembre 2026): la hoja de ruta es una sola; un cambio también aplica a las órdenes en curso. */}
        {editable && enCurso.length > 0 && (
          <Aviso tipo="atencion">
            Esta pieza está en {enCurso.length === 1 ? "una orden en curso" : `${enCurso.length} órdenes en curso`} ({enCurso.map((o) => o.codigo).join(", ")}): un cambio en la hoja de ruta se les aplica
            directo y Gestión recibe un aviso. Si es un cambio de diseño, subí también la versión (arriba).
          </Aviso>
        )}
        {routing.length === 0 && (
          <div className="badge-estado badge-alerta mb-3">Sin operaciones definidas{editable ? " — agregá la primera abajo." : "."}</div>
        )}
        {routing.length > 0 && (
          <div className="bg-surface border border-border rounded-lg overflow-x-auto mb-3">
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-foreground-muted text-xs">
                <tr>
                  <th className="text-left px-2.5 py-2 font-medium w-8">#</th>
                  <th className="text-left px-2.5 py-2 font-medium">Proceso</th>
                  <th className="text-left px-2.5 py-2 font-medium">Centro de trabajo</th>
                  <th className="text-left px-2.5 py-2 font-medium">Detalle</th>
                  <th className="text-left px-2.5 py-2 font-medium whitespace-nowrap">Dispositivo</th>
                  <th className="text-right px-2.5 py-2 font-medium">OPS</th>
                  <th className="px-2.5 py-2"></th>
                </tr>
              </thead>
              <tbody>
                {routing.map((op, idx) => (
                  <tr key={op.id} className="border-t border-border">
                    <td className="px-2.5 py-2.5 text-foreground-muted">{op.secuencia}</td>
                    <td className="px-2.5 py-2.5 min-w-[8.5rem]">
                      {editable ? (
                        <ProcesoOperacionSelect
                          operacionId={op.id}
                          piezaId={pieza.id}
                          procesoIdActual={op.proceso.id}
                          procesos={procesos.map((p) => ({ id: p.id, nombre: p.nombre }))}
                        />
                      ) : (
                        op.proceso.nombre
                      )}
                      {op.proceso.tipo === "tercerizado" && (
                        <span className="ml-1 text-xs text-foreground-muted">(tercerizado)</span>
                      )}
                      {op.proceso.tipo === "compras" && <span className="ml-1 text-xs text-foreground-muted">(compra)</span>}
                    </td>
                    <td className="px-2.5 py-2.5 min-w-[11rem]">
                      {op.proceso.tipo === "interno" && !editable ? (
                        centros.find((c) => c.id === (op.centroTrabajoId ?? op.proceso.centroTrabajoId))?.nombre ?? (
                          <span className="text-foreground-muted">Sin centro asignado</span>
                        )
                      ) : op.proceso.tipo === "interno" ? (
                        <CentroOperacionSelect
                          operacionId={op.id}
                          piezaId={pieza.id}
                          centroElegido={op.centroTrabajoId}
                          centroPorDefecto={centros.find((c) => c.id === op.proceso.centroTrabajoId) ?? null}
                          centros={centros.map((c) => ({ id: c.id, nombre: c.nombre }))}
                        />
                      ) : (
                        <span className="text-xs text-foreground-muted">{op.proceso.tipo === "tercerizado" ? "Tercerizado" : "Compra"}</span>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5 min-w-[10rem] w-full">
                      {editable ? (
                        <DescripcionOperacionInput
                          operacionId={op.id}
                          piezaId={pieza.id}
                          procesoNombre={op.proceso.nombre}
                          descripcionInicial={op.descripcion}
                        />
                      ) : (
                        <span className="text-foreground-muted">{op.descripcion?.trim() || "—"}</span>
                      )}
                    </td>
                    <td className="px-2.5 py-2.5 text-foreground-muted">{op.dispositivoNombre ?? "—"}</td>
                    <td className="px-2.5 py-2.5 text-right tabular-nums text-foreground-muted">
                      {op.ops ?? <span title="Falta cargar este dato">falta cargar</span>}
                    </td>
                    <td className="px-2.5 py-2.5">
                      {editable && (
                        <div className="flex items-center justify-end gap-1 whitespace-nowrap">
                          <form action={moverOperacionAction}>
                            <input type="hidden" name="operacionId" value={op.id} />
                            <input type="hidden" name="piezaId" value={pieza.id} />
                            <input type="hidden" name="direccion" value="arriba" />
                            <button
                              type="submit"
                              disabled={idx === 0}
                              className="text-foreground-muted hover:text-foreground disabled:opacity-30 px-1"
                              title="Subir"
                            >
                              ↑
                            </button>
                          </form>
                          <form action={moverOperacionAction}>
                            <input type="hidden" name="operacionId" value={op.id} />
                            <input type="hidden" name="piezaId" value={pieza.id} />
                            <input type="hidden" name="direccion" value="abajo" />
                            <button
                              type="submit"
                              disabled={idx === routing.length - 1}
                              className="text-foreground-muted hover:text-foreground disabled:opacity-30 px-1"
                              title="Bajar"
                            >
                              ↓
                            </button>
                          </form>
                          <form action={eliminarOperacionAction}>
                            <input type="hidden" name="operacionId" value={op.id} />
                            <input type="hidden" name="piezaId" value={pieza.id} />
                            <button type="submit" className="text-xs text-rojo-fg hover:underline px-1" title="Eliminar">
                              Eliminar
                            </button>
                          </form>
                        </div>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}

        {editable && (
          <form action={agregarOperacionAction} className="flex items-end gap-2">
            <input type="hidden" name="piezaId" value={pieza.id} />
            <label className="block">
              <span className="block text-xs font-medium text-foreground-muted mb-1">Agregar operación</span>
              <select name="procesoId" required defaultValue="" className="input text-sm">
                <option value="" disabled>
                  Elegir proceso…
                </option>
                {procesos.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.nombre}
                  </option>
                ))}
              </select>
            </label>
            <button type="submit" className="text-sm text-accent hover:underline px-1 py-2">
              Agregar al final
            </button>
          </form>
        )}
      </div>

      <div>
        <h2 className="text-sm font-semibold mb-2">Adjuntos de ingeniería — planos y fotos</h2>
        <div className="tarjeta p-4 space-y-4">
          {editable && (
            <form action={subirAdjuntoPiezaAction} className="flex flex-wrap items-center gap-2">
              <input type="hidden" name="piezaId" value={pieza.id} />
              <select name="tipo" required defaultValue="plano" className="input text-sm w-28">
                <option value="plano">Plano</option>
                <option value="foto">Foto</option>
              </select>
              <input
                type="file"
                name="archivo"
                required
                accept=".pdf,.png,.jpg,.jpeg,.webp,.dwg,.dxf"
                className="text-sm flex-1 min-w-[12rem]"
              />
              <button
                type="submit"
                className="bg-accent text-accent-foreground font-medium text-sm px-3 py-1.5 rounded-md hover:opacity-90"
              >
                Subir
              </button>
            </form>
          )}

          {adjuntos.length === 0 ? (
            <p className="text-sm text-foreground-muted">Todavía no hay planos ni fotos cargadas.</p>
          ) : (
            <ul className="space-y-2">
              {adjuntos.map((a) => (
                <li key={a.id} className="flex items-center gap-3 border-t border-border pt-2 first:border-t-0 first:pt-0">
                  {a.tipo === "foto" ? (
                    // eslint-disable-next-line @next/next/no-img-element -- adjunto en Vercel Blob, no un asset local optimizable
                    <img src={urlDeAdjunto(a.pathname)} alt={a.nombreArchivo} className="w-10 h-10 rounded object-cover shrink-0" />
                  ) : (
                    <span className="badge-estado bg-surface-muted text-foreground-muted shrink-0">{TIPO_ADJUNTO_LABEL[a.tipo]}</span>
                  )}
                  <a
                    href={urlDeAdjunto(a.pathname)}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="text-sm text-accent hover:underline truncate flex-1"
                  >
                    {a.nombreArchivo}
                  </a>
                  <span className="text-xs text-foreground-muted shrink-0">
                    {a.autorNombre} · {new Date(a.createdAt).toLocaleDateString("es-AR")}
                  </span>
                  {editable && (
                    <form action={eliminarAdjuntoPiezaAction}>
                      <input type="hidden" name="id" value={a.id} />
                      <input type="hidden" name="piezaId" value={pieza.id} />
                      <button type="submit" className="text-xs text-rojo-fg hover:underline shrink-0">
                        Eliminar
                      </button>
                    </form>
                  )}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      {/* Versiones (diciembre 2026): cada cambio de ingeniería queda con quién, cuándo y la revisión vigente. */}
      <div>
        <h2 className="text-sm font-semibold mb-2">Historial de cambios</h2>
        <div className="tarjeta p-4">
          {cambios.length === 0 ? (
            <p className="text-sm text-foreground-muted">Todavía no hay cambios registrados. Desde ahora, cada cambio de revisión, plano, material, tipo, hoja de ruta o tiempos queda acá.</p>
          ) : (
            <ul className="divide-y divide-border text-sm">
              {cambios.map((c) => (
                <li key={c.id} className="py-2 flex flex-wrap gap-x-3 gap-y-0.5">
                  <span className="text-foreground-muted tabular-nums">
                    {c.fecha.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" })}
                  </span>
                  <span className="font-medium">{c.quien}</span>
                  {c.revision && <span className="badge-estado bg-surface-muted text-foreground">rev. {c.revision}</span>}
                  <span className="flex-1 min-w-48">{c.texto}</span>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>

      <div>
        <h2 className="text-sm font-semibold mb-2">
          Bitácora — versiones, cambios de diseño y observaciones de producción
        </h2>
        <div className="tarjeta p-4 space-y-4">
          <form action={crearNotaPiezaAction} className="space-y-2">
            <input type="hidden" name="piezaId" value={pieza.id} />
            <div className="flex gap-3">
              <textarea
                name="texto"
                required
                rows={2}
                placeholder="Nueva observación…"
                className="input flex-1 resize-none"
              />
              <div className="flex flex-col gap-2">
                <select name="tipo" defaultValue={editable ? "ingenieria" : "produccion"} className="input">
                  <option value="ingenieria">Ingeniería</option>
                  <option value="produccion">Producción</option>
                </select>
                <button
                  type="submit"
                  className="bg-accent text-accent-foreground font-medium text-sm py-1.5 rounded-md hover:opacity-90"
                >
                  Agregar
                </button>
              </div>
            </div>
          </form>

          {notas.length === 0 ? (
            <p className="text-sm text-foreground-muted">Todavía no hay observaciones cargadas.</p>
          ) : (
            <ul className="space-y-3">
              {notas.map((nota) => (
                <li key={nota.id} className="border-t border-border pt-3 first:border-t-0 first:pt-0">
                  <div className="flex items-center gap-2 mb-1">
                    <span
                      className={`badge-estado ${nota.tipo === "ingenieria" ? "bg-accent-soft text-accent" : "badge-terminada"}`}
                    >
                      {TIPO_NOTA_LABEL[nota.tipo]}
                    </span>
                    <span className="text-xs text-foreground-muted">
                      {nota.autorNombre} · {new Date(nota.createdAt).toLocaleDateString("es-AR")}
                    </span>
                  </div>
                  <p className="text-sm whitespace-pre-wrap">{nota.texto}</p>
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}

function Dato({ label, value }: { label: string; value: string | null }) {
  return (
    <div>
      <div className="text-xs font-medium text-foreground-muted mb-1">{label}</div>
      <div className="text-sm">{value?.trim() || "—"}</div>
    </div>
  );
}

function Metric({ label, value }: { label: string; value: string }) {
  return (
    <div className="bg-surface border border-border rounded-lg px-3 py-2">
      <div className="text-xs text-foreground-muted">{label}</div>
      <div className="font-semibold">{value}</div>
    </div>
  );
}
