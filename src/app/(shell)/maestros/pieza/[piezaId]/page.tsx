import { Aviso } from "@/components/ui/Aviso";
import { PageHeader } from "@/components/ui/PageHeader";
import { notFound } from "next/navigation";
import { getPieza, getConjunto, getProcesos, getNotasPieza, getCambiosPieza, getOrdenesEnCursoDePieza, getVariantes, getAdjuntosPieza } from "@/lib/data/maestros";
import { crearEnOtroMaterialAction, crearNotaPiezaAction, subirAdjuntoPiezaAction, eliminarAdjuntoPiezaAction } from "@/app/actions/maestros";
import { asc, eq } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { barraTipo, dispositivo, proveedor } from "@/lib/db/schema";
import { getTiposBarra } from "@/lib/data/barras";
import { getConjuntosPosibles, getFicha } from "@/lib/data/ficha";
import { nombreBarra } from "@/lib/barra-texto";
import { firmaFicha } from "@/lib/ficha-pieza";
import { FichaPieza } from "@/components/ingenieria/FichaPieza";
import { getCentrosTrabajo } from "@/lib/data/produccion";
import { urlDeAdjunto } from "@/lib/blob";
import { getUsuarioActual } from "@/lib/session";
import { puedeEditarMaestros } from "@/lib/permisos";
import { opcionesDe } from "@/lib/eleccion";
import { getGrupo, getOpcionesDeGrupo, requiereModelo } from "@/lib/data/ingenieria";
import { getVersionesGuardadas } from "@/lib/data/versiones";
import Link from "next/link";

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

  const [conjunto, ficha, notas, adjuntos, procesos, centros, cambios, enCurso, conjuntos, tipos, dispositivos, proveedores] = await Promise.all([
    getConjunto(pieza.conjuntoId),
    getFicha(pieza.id),
    getNotasPieza(pieza.id),
    getAdjuntosPieza(pieza.id),
    getProcesos(),
    getCentrosTrabajo(),
    getCambiosPieza(pieza.id),
    getOrdenesEnCursoDePieza(pieza.id).then((os) => os.filter((o) => o.estadoProyecto !== "borrador")),
    getConjuntosPosibles(pieza.conjuntoId),
    getTiposBarra(),
    db.select({ id: dispositivo.id, nombre: dispositivo.nombre }).from(dispositivo).orderBy(asc(dispositivo.nombre)),
    db.select({ id: proveedor.id, nombre: proveedor.razonSocial, estado: proveedor.estadoProveedor }).from(proveedor).orderBy(asc(proveedor.razonSocial)),
  ]);
  if (!ficha) notFound();
  // Un proveedor archivado o una barra quitada de la lista se siguen viendo en las piezas que los tienen.
  const usados = new Set([ficha.proveedorHabitualId, ...ficha.pasos.map((p) => p.proveedorId)]);
  const barras = tipos.map((t) => ({ id: t.id, nombre: nombreBarra(t), largosMm: t.barras.map((b) => b.largoMm) }));
  if (ficha.barraTipoId && !barras.some((b) => b.id === ficha.barraTipoId)) {
    const [quitada] = await db.select().from(barraTipo).where(eq(barraTipo.id, ficha.barraTipoId));
    if (quitada) barras.push({ id: quitada.id, nombre: nombreBarra(quitada), largosMm: [] });
  }

  return (
    <div className="space-y-6 max-w-5xl">
      <PageHeader
        migas={[{ href: "/maestros", label: "Piezas y hojas de ruta" }, { label: pieza.codigo }]}
        titulo={pieza.nombre}
        descripcion={`${pieza.codigo}${pieza.revision ? ` · versión ${pieza.revision}` : ""} · ${conjunto?.nombre ?? pieza.conjuntoId}`}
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

      <FichaPieza
        key={firmaFicha(ficha)}
        piezaId={pieza.id}
        inicial={ficha}
        editable={editable}
        conModelo={conModelo}
        enGrupo={!!pieza.grupoId || !!pieza.variante}
        ordenes={enCurso.map((o) => o.codigo)}
        procesos={procesos.map((p) => ({ id: p.id, nombre: p.nombre, tipo: p.tipo, centroId: p.centroTrabajoId, setupMin: p.setupMin, minPorUnidad: p.minPorUnidad, plazoDias: p.plazoDias }))}
        centros={centros.map((c) => ({ id: c.id, nombre: c.nombre }))}
        dispositivos={dispositivos}
        proveedores={proveedores.filter((p) => p.estado !== "archivado" || usados.has(p.id)).map((p) => ({ id: p.id, nombre: p.nombre }))}
        conjuntos={conjuntos}
        barras={barras}
        ok={ok}
        error={error}
      >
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
                    {v.material || "Sin material"}
                  </span>
                ) : (
                  <Link key={v.id} href={`/maestros/pieza/${encodeURIComponent(v.id)}`} className="badge-estado bg-surface-muted text-foreground hover:bg-accent-soft">
                    {v.material || "Sin material"}
                  </Link>
                ),
              )}
              {editable && <span className="text-xs text-foreground-muted basis-full">Cada material lleva su propio código: cambiá abajo el código de una de las dos.</span>}
            </div>
          )}
          {editable && (
            <details>
              <summary className="cursor-pointer text-accent font-medium">+ La misma pieza en otro material</summary>
              <form action={crearEnOtroMaterialAction} data-sale="1" className="mt-2 flex flex-wrap items-end gap-2">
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

      </FichaPieza>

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
