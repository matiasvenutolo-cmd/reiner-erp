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
  getVariantes,
  getAdjuntosPieza,
} from "@/lib/data/maestros";
import {
  guardarDatosPiezaAction,
  crearEnOtroMaterialAction,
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
import { textoModelo } from "@/lib/modelo-pieza";
import { opcionesDe } from "@/lib/eleccion";
import { getGrupo, getOpcionesDeGrupo, requiereModelo } from "@/lib/data/ingenieria";
import { CamposModelo } from "@/components/ingenieria/CamposModelo";
import { codigoConVariante } from "@/lib/variante";
import { getVersionesGuardadas } from "@/lib/data/versiones";
import Link from "next/link";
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
  const pieza = await getPieza(decodeURIComponent(piezaId));
  if (!pieza) notFound();
  // Comentarios 04/12: una versión guardada se mira, no se edita (se edita la vigente).
  const guardada = !!pieza.versionDe;
  // Taller ve la ficha (llega desde Stock y OT) pero no la modifica — ver src/lib/permisos.ts.
  const editable = !guardada && puedeEditarMaestros((await getUsuarioActual()).rol);
  const [variantes, versiones, grupo, opciones, conModelo] = await Promise.all([
    guardada ? Promise.resolve([]) : getVariantes(pieza.codigo),
    getVersionesGuardadas(pieza.id),
    pieza.grupoId && !guardada ? getGrupo(pieza.grupoId) : undefined,
    pieza.grupoId && !guardada ? getOpcionesDeGrupo(pieza.grupoId) : [],
    requiereModelo(pieza.id),
  ]);

  const [conjunto, routing, notas, adjuntos, procesos, centros, cambios, enCurso] = await Promise.all([
    getConjunto(pieza.conjuntoId),
    getRoutingPieza(pieza.id),
    getNotasPieza(pieza.id),
    getAdjuntosPieza(pieza.id),
    getProcesos(),
    getCentrosTrabajo(),
    getCambiosPieza(pieza.id),
    getOrdenesEnCursoDePieza(pieza.id).then((os) => os.filter((o) => o.estadoProyecto !== "borrador")),
  ]);

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        migas={[{ href: "/maestros", label: "Piezas y hojas de ruta" }, { label: codigoConVariante(pieza.codigo, pieza.variante) }]}
        titulo={pieza.nombre}
        descripcion={`${codigoConVariante(pieza.codigo, pieza.variante)}${pieza.revision ? ` · rev. ${pieza.revision}` : ""} · ${conjunto?.nombre ?? pieza.conjuntoId}`}
      />
      {guardada ? (
        <Aviso tipo="atencion">
          Versión guardada{pieza.revision ? ` (rev. ${pieza.revision})` : ""} el {pieza.versionAt?.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}
          {pieza.versionMotivo ? ` · ${pieza.versionMotivo}` : ""}. Es sólo para consultar: las órdenes que la usan siguen con esta hoja de ruta.{" "}
          <Link href={`/maestros/pieza/${encodeURIComponent(pieza.versionDe!)}`} className="font-semibold underline">
            Ver la versión vigente
          </Link>
        </Aviso>
      ) : (
        !editable && <Aviso tipo="info">Sólo lectura: los datos de la pieza y su hoja de ruta los modifica ingeniería.</Aviso>
      )}

      {/* Reunión 23/12: alternativas (un código por material) y versiones anteriores. */}
      {!guardada && (variantes.length > 1 || !!grupo || versiones.length > 0 || editable) && (
        <div className="tarjeta p-3 space-y-2 text-sm">
          {grupo && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">Grupo de selección «{grupo.nombre}»:</span>
              {opcionesDe(opciones).map((juntas, i) => (
                <span key={juntas[0].id} className="inline-flex flex-wrap items-center gap-1">
                  {i > 0 && <span className="text-foreground-muted mr-1">o</span>}
                  {juntas.map((o, j) => (
                    <span key={o.id} className="inline-flex items-center gap-1">
                      {j > 0 && <span className="text-foreground-muted">+</span>}
                      {o.id === pieza.id ? (
                        <span className="badge-estado bg-accent text-accent-foreground">
                          {o.codigo}
                          {o.material ? ` · ${o.material}` : ""}
                        </span>
                      ) : (
                        <Link href={`/maestros/pieza/${encodeURIComponent(o.id)}`} className="badge-estado bg-surface-muted text-foreground hover:bg-accent-soft">
                          {o.codigo}
                          {o.material ? ` · ${o.material}` : ""}
                        </Link>
                      )}
                    </span>
                  ))}
                </span>
              ))}
              <span className="text-xs text-foreground-muted">Al pedir la máquina se elige una opción.</span>
            </div>
          )}
          {variantes.length > 1 && (
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-semibold">Comparten este código:</span>
              {variantes.map((v) =>
                v.id === pieza.id ? (
                  <span key={v.id} className="badge-estado bg-accent text-accent-foreground">
                    {v.variante}
                    {v.material ? ` · ${v.material}` : ""}
                  </span>
                ) : (
                  <Link key={v.id} href={`/maestros/pieza/${encodeURIComponent(v.id)}`} className="badge-estado bg-surface-muted text-foreground hover:bg-accent-soft">
                    {v.variante}
                    {v.material ? ` · ${v.material}` : ""}
                  </Link>
                ),
              )}
              {editable && <span className="text-xs text-foreground-muted basis-full">Ahora cada material lleva su propio código: cambiá abajo el código de una de las dos y quedan como opciones de un grupo de selección.</span>}
            </div>
          )}
          {editable && (
            <details>
              <summary className="cursor-pointer text-accent font-medium">+ La misma pieza en otro material</summary>
              <form action={crearEnOtroMaterialAction} className="mt-2 flex flex-wrap items-end gap-2">
                <input type="hidden" name="piezaId" value={pieza.id} />
                <label>
                  <span className="etiqueta">Código *</span>
                  <input name="codigo" required className="input w-56 font-mono" />
                </label>
                <label>
                  <span className="etiqueta">Material *</span>
                  <input name="material" required placeholder="ej. APM" className="input w-56" />
                </label>
                <button className="btn">Crear pieza</button>
                <span className="text-xs text-foreground-muted basis-full">Se copia con su hoja de ruta, tiempos y archivos. Las dos quedan en un grupo de selección: al pedir la máquina se elige una.</span>
              </form>
            </details>
          )}
          {versiones.length > 0 && (
            <details>
              <summary className="cursor-pointer font-semibold">Versiones anteriores ({versiones.length})</summary>
              <ul className="mt-2 divide-y divide-border">
                {versiones.map((v) => (
                  <li key={v.id} className="py-1.5 flex flex-wrap items-center gap-x-3">
                    <Link href={`/maestros/pieza/${encodeURIComponent(v.id)}`} className="font-medium text-accent hover:underline">
                      {v.revision ? `Versión ${v.revision}` : "Sin versión"}
                    </Link>
                    {v.codigo !== pieza.codigo && <span className="font-mono text-xs">{v.codigo}</span>}
                    <span className="text-xs text-foreground-muted">guardada el {v.cuando?.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}</span>
                    {v.motivo && <span className="text-xs text-foreground-muted">{v.motivo}</span>}
                    {v.ordenes.length > 0 && <span className="text-xs">la usa{v.ordenes.length === 1 ? "" : "n"} {v.ordenes.join(", ")}</span>}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {error && <Aviso tipo="error">{error}</Aviso>}
      {ok && <Aviso tipo="ok">{ok}</Aviso>}

      {/* Comentarios 03/12: Ingeniería no muestra lo que pasa en producción (stock, en proceso, tiempos medidos). */}
      <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
        <Metric label="Modelo" value={textoModelo(pieza) ? `${modeloDeCodigo(pieza.codigo)} · ${textoModelo(pieza)}` : conModelo ? "Falta cargar" : modeloDeCodigo(pieza.codigo)} />
        <Metric label="Conjunto" value={conjunto?.nombre ?? pieza.conjuntoId} />
      </div>

      {editable ? (
        /* Reunión 23/12: un solo Guardar; el código se edita directo y no se guarda una pieza PS sin su Modelo. */
        <form action={guardarDatosPiezaAction} className="tarjeta p-4">
          <h2 className="text-sm font-semibold mb-3">Datos de la pieza</h2>
          <input type="hidden" name="piezaId" value={pieza.id} />
          <div key={`${pieza.codigo}|${pieza.revision}|${pieza.numeroPlano}|${pieza.material}|${pieza.tamano}|${pieza.instrumentacion}`} className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
            <label className="block text-sm">
              <span className="etiqueta">Código *</span>
              <input name="codigo" defaultValue={pieza.codigo} required className="input font-mono" />
            </label>
            <label className="block text-sm">
              <span className="etiqueta">Versión (letra y número)</span>
              <input name="revision" defaultValue={pieza.revision ?? ""} placeholder="ej. A1" className="input" />
            </label>
            <label className="block text-sm">
              <span className="etiqueta">Nº de plano</span>
              <input name="numeroPlano" defaultValue={pieza.numeroPlano ?? ""} placeholder="ej. PL-0234" className="input" />
            </label>
            <label className="block text-sm">
              <span className="etiqueta">Material</span>
              <input name="material" defaultValue={pieza.material ?? ""} placeholder="ej. Acero SAE 1045" className="input" />
            </label>
            <CamposModelo tamano={pieza.tamano} instrumentacion={pieza.instrumentacion} obligatorio={conModelo} />
          </div>
          <div className="mt-3 flex flex-wrap items-center gap-3">
            <button className="btn">Guardar datos</button>
            <span className="text-xs text-foreground-muted">Si cambiás el código o la versión, lo anterior queda guardado en «Versiones anteriores».</span>
          </div>
        </form>
      ) : (
        <div className="tarjeta p-3 grid grid-cols-2 sm:grid-cols-4 gap-3">
          <Dato label="Material" value={pieza.material} />
          <Dato label="Versión" value={pieza.revision} />
          <Dato label="Nº de plano" value={pieza.numeroPlano} />
          <Dato label="Modelo" value={textoModelo(pieza)} />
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
            Esta pieza está en {enCurso.length === 1 ? "una orden lanzada" : `${enCurso.length} órdenes lanzadas`} ({enCurso.map((o) => o.codigo).join(", ")}). Si cambiás la hoja de ruta, el
            material o la versión, esas órdenes siguen con la versión con que se lanzaron y Gestión pregunta si aplica el cambio donde la pieza todavía no arrancó.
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
