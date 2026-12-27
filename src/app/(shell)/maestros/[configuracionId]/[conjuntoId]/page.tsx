import { PageHeader } from "@/components/ui/PageHeader";
import { capitalizar } from "@/lib/formato";
import { Fragment } from "react";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getConjunto, getConfiguracion, getPiezasPorConfiguracionYConjunto, getPiezasPorConfiguracion, getRoutingPieza } from "@/lib/data/maestros";
import { getUsuarioActual } from "@/lib/session";
import { puedeEditarMaestros } from "@/lib/permisos";
import { Aviso } from "@/components/ui/Aviso";
import { codigoConVariante } from "@/lib/variante";
import {
  crearPiezaEnConjuntoAction,
  actualizarCantidadEnConfiguracionAction,
  archivarPiezaEnConfiguracionAction,
  renombrarConjuntoAction,
  marcarOpcionalAction,
  quitarPiezaDeConfiguracionAction,
  marcarConjuntoOpcionalAction,
  crearGrupoAction,
  renombrarGrupoAction,
  eliminarGrupoAction,
  ponerEnGrupoAction,
} from "@/app/actions/maestros";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";
import { getGruposDeConjunto } from "@/lib/data/ingenieria";
import { modeloCompleto, textoModelo } from "@/lib/modelo-pieza";
import { opcionesDe } from "@/lib/eleccion";
import { CamposModelo } from "@/components/ingenieria/CamposModelo";
import { CompletarModelos } from "@/components/ingenieria/CompletarModelos";

/** Piezas de un conjunto, dentro de UNA máquina puntual (Release 3,
 * devolución del cliente): antes se mezclaban piezas de RD y PS en la misma
 * lista; ahora cada máquina ve sólo las suyas. Separadas en "A producir" y
 * "A comprar" — el otro pedido de la misma devolución: "que de cada
 * conjunto diferencie piezas a comprar y a producir". */
export default async function ConjuntoDeMaquinaPage({
  params,
  searchParams,
}: {
  params: Promise<{ configuracionId: string; conjuntoId: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const [{ configuracionId, conjuntoId }, { ok, error }] = await Promise.all([params, searchParams]);
  const [configuracion, conjunto, usuario] = await Promise.all([getConfiguracion(configuracionId), getConjunto(conjuntoId), getUsuarioActual()]);
  const editable = puedeEditarMaestros(usuario.rol);
  if (!configuracion || !conjunto) notFound();

  const [piezas, conArchivadas, grupos] = await Promise.all([
    getPiezasPorConfiguracionYConjunto(configuracionId, conjuntoId),
    getPiezasPorConfiguracion(configuracionId, { incluirArchivadas: true }),
    getGruposDeConjunto(conjuntoId),
  ]);
  const conModelo = configuracion.modeloId === "PS";
  const sinModelo = conModelo ? piezas.filter((p) => !modeloCompleto(p)).sort((a, b) => a.codigo.localeCompare(b.codigo)) : [];
  const anteriores = conArchivadas.filter((p) => p.conjuntoId === conjuntoId && p.archivadaAt);
  const filas = await Promise.all(
    piezas.map(async (p) => ({
      pieza: p,
      routing: await getRoutingPieza(p.id),
    })),
  );
  filas.sort((a, b) => a.pieza.codigo.localeCompare(b.pieza.codigo));

  const aProducir = filas.filter((f) => f.pieza.tipo !== "comprada");
  const aComprar = filas.filter((f) => f.pieza.tipo === "comprada");
  // Las opciones de un grupo de selección se ven en su grupo, no mezcladas con las piezas que van siempre.
  const idsGrupos = new Set(grupos.map((g) => g.id));
  const sueltas = (fs: typeof filas) => fs.filter((f) => !f.pieza.grupoId || !idsGrupos.has(f.pieza.grupoId));
  const libres = sueltas(filas);

  return (
    <div className="space-y-6">
      <PageHeader
        migas={[
          { href: "/maestros", label: "Piezas y hojas de ruta" },
          { href: `/maestros/${configuracionId}`, label: configuracion.nombre },
          { label: conjunto.nombre },
        ]}
        titulo={conjunto.nombre}
        descripcion={`${conjunto.codigo} · ${piezas.length} pieza${piezas.length === 1 ? "" : "s"}: ${aProducir.length} a producir y ${aComprar.length} a comprar. Tocá una pieza para ver o editar su hoja de ruta.`}
      />

      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}

      {/* Comentarios 03/12: ingeniería renombra el conjunto (el código queda fijo: lo usan las órdenes). */}
      {editable && (
        <form action={renombrarConjuntoAction} className="flex flex-wrap items-end gap-2 text-sm">
          <input type="hidden" name="conjuntoId" value={conjuntoId} />
          <input type="hidden" name="volver" value={`/maestros/${configuracionId}/${conjuntoId}`} />
          <label>
            <span className="block text-xs font-medium text-foreground-muted mb-1">Nombre del conjunto</span>
            <input name="nombre" defaultValue={conjunto.nombre} required className="input w-64 max-w-full" />
          </label>
          <button type="submit" className="text-sm text-accent hover:underline px-1 py-2">
            Guardar
          </button>
        </form>
      )}

      {/* Reunión 23/12: conjunto fijo u opcional en la máquina. */}
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <span className={`badge-estado ${conjunto.opcional ? "bg-naranja-bg text-naranja-fg" : "bg-surface-muted text-foreground"}`}>{conjunto.opcional ? "Conjunto opcional" : "Conjunto fijo"}</span>
        <span className="text-foreground-muted">{conjunto.opcional ? "Al pedir la máquina se pregunta si lo lleva." : "Va siempre en la máquina."}</span>
        {editable && (
          <form action={marcarConjuntoOpcionalAction}>
            <input type="hidden" name="configuracionId" value={configuracionId} />
            <input type="hidden" name="conjuntoId" value={conjuntoId} />
            <input type="hidden" name="opcional" value={conjunto.opcional ? "0" : "1"} />
            <button className="text-accent hover:underline py-1">{conjunto.opcional ? "Hacer fijo" : "Hacer opcional"}</button>
          </form>
        )}
      </div>

      {editable && sinModelo.length > 0 && (
        <CompletarModelos key={sinModelo.map((p) => p.id).join()} piezas={sinModelo.map((p) => ({ id: p.id, codigo: codigoConVariante(p.codigo, p.variante), nombre: capitalizar(p.nombre) }))} configuracionId={configuracionId} conjuntoId={conjuntoId} />
      )}

      {/* Diciembre 2026: alta de una pieza que le falta al conjunto, sin pasar por el Excel. */}
      {editable && (
        <details className="tarjeta p-4" open={!!error}>
          <summary className="cursor-pointer font-semibold text-accent">+ Agregar pieza a este conjunto</summary>
          <form action={crearPiezaEnConjuntoAction} className="mt-3 grid sm:grid-cols-3 gap-3 text-sm">
            <input type="hidden" name="configuracionId" value={configuracionId} />
            <input type="hidden" name="conjuntoId" value={conjuntoId} />
            <label>
              Código *
              <input name="codigo" required placeholder="Ej. PS01PL120s015" className="input block mt-0.5 w-full font-mono" />
            </label>
            <label className="sm:col-span-2">
              Nombre *
              <input name="nombre" required className="input block mt-0.5 w-full" />
            </label>
            <label>
              ¿Se fabrica o se compra?
              <select name="tipo" defaultValue="fabricada" className="input block mt-0.5 w-full">
                <option value="fabricada">Se fabrica</option>
                <option value="comprada">Se compra hecha</option>
              </select>
            </label>
            <label>
              Cantidad por máquina *
              <input name="cantidad" type="number" min={1} defaultValue={1} required className="input block mt-0.5 w-full" />
            </label>
            <label>
              Material
              <input name="material" className="input block mt-0.5 w-full" />
            </label>
            <label>
              N.º de plano
              <input name="numeroPlano" className="input block mt-0.5 w-full" />
            </label>
            <label>
              Versión
              <input name="revision" placeholder="Ej. A1" className="input block mt-0.5 w-full" />
            </label>
            <CamposModelo obligatorio={conModelo} />
            {grupos.length > 0 && (
              <label>
                Grupo de selección
                <select name="grupoId" defaultValue="" className="input block mt-0.5 w-full">
                  <option value="">Ninguno: va siempre</option>
                  {grupos.map((g) => (
                    <option key={g.id} value={g.id}>
                      Es una opción de «{g.nombre}»
                    </option>
                  ))}
                </select>
              </label>
            )}
            <div className="flex items-end">
              <button className="btn">Agregar pieza</button>
            </div>
            <p className="sm:col-span-3 text-xs text-foreground-muted">
              Si el código ya existe en este conjunto (lo lleva otra máquina), se suma a esta máquina con su hoja de ruta. Después de agregarla se abre su ficha para cargar los pasos.
            </p>
          </form>
        </details>
      )}

      {/* Reunión 23/12: grupo de selección — alternativas de las que la máquina lleva una sola. */}
      {editable && (
        <details className="tarjeta p-4">
          <summary className="cursor-pointer font-semibold text-accent">+ Agregar grupo de selección</summary>
          <form action={crearGrupoAction} className="mt-3 space-y-3 text-sm">
            <input type="hidden" name="configuracionId" value={configuracionId} />
            <input type="hidden" name="conjuntoId" value={conjuntoId} />
            <p className="text-foreground-muted">Para piezas que son alternativas entre sí (por ejemplo, la misma leva en dos materiales): al pedir la máquina se elige una. Si una opción lleva varias piezas, creá el grupo y después juntalas.</p>
            <label className="block max-w-sm">
              <span className="etiqueta">Nombre del grupo *</span>
              <input name="nombre" required placeholder="Ej. Material de la leva de carga" className="input" />
            </label>
            {libres.length > 0 && (
              <fieldset>
                <legend className="etiqueta">Sus opciones</legend>
                <div className="grid sm:grid-cols-2 gap-x-6 gap-y-1 max-h-72 overflow-y-auto">
                  {libres.map(({ pieza: p }) => (
                    <label key={p.id} className="flex items-start gap-2 py-0.5">
                      <input type="checkbox" name="opcion" value={p.id} className="mt-1" />
                      <span>
                        {capitalizar(p.nombre)} <span className="font-mono text-[13px] text-foreground-muted">{codigoConVariante(p.codigo, p.variante)}</span>
                      </span>
                    </label>
                  ))}
                </div>
              </fieldset>
            )}
            <button className="btn">Crear grupo</button>
          </form>
        </details>
      )}

      {grupos.map((g) => {
        const delGrupo = filas.filter((f) => f.pieza.grupoId === g.id);
        const opciones = opcionesDe(delGrupo.map((f) => f.pieza));
        return (
          <section key={g.id} className="space-y-2">
            <TablaPiezas titulo={`Se elige una: ${g.nombre}`} filas={delGrupo} editable={editable} configuracionId={configuracionId} conjuntoId={conjuntoId} grupo />
            {opciones.length < 2 && <p className="text-sm text-naranja-fg">{opciones.length === 0 ? "Todavía no tiene opciones." : "Tiene una sola opción, así que va siempre."} Con dos o más, el sistema pregunta cuál lleva.</p>}
            {editable && (
              <div className="flex flex-wrap items-end gap-x-6 gap-y-2 text-sm">
                {(libres.length > 0 || delGrupo.length > 1) && (
                  <form action={ponerEnGrupoAction} className="flex flex-wrap items-end gap-2">
                    <input type="hidden" name="configuracionId" value={configuracionId} />
                    <input type="hidden" name="conjuntoId" value={conjuntoId} />
                    <input type="hidden" name="grupoId" value={g.id} />
                    <label>
                      <span className="etiqueta">Agregar o juntar piezas</span>
                      <select name="piezaId" required defaultValue="" className="input w-72 max-w-full">
                        <option value="">Elegí una pieza del conjunto…</option>
                        {(
                          [
                            ["Fuera del grupo", libres],
                            ["Ya en el grupo", delGrupo],
                          ] as const
                        ).map(([titulo, fs]) =>
                          fs.length ? (
                            <optgroup key={titulo} label={titulo}>
                              {fs.map(({ pieza: p }) => (
                                <option key={p.id} value={p.id}>
                                  {capitalizar(p.nombre)} · {codigoConVariante(p.codigo, p.variante)}
                                </option>
                              ))}
                            </optgroup>
                          ) : null,
                        )}
                      </select>
                    </label>
                    {delGrupo.length > 0 && (
                      <label>
                        <span className="etiqueta">Cómo va</span>
                        <select name="junto" defaultValue="" className="input w-72 max-w-full">
                          <option value="">Es una opción aparte</option>
                          {opciones.map((o) => (
                            <option key={o[0].id} value={o[0].id}>
                              Junto con {o.map((p) => codigoConVariante(p.codigo, p.variante)).join(" + ")}
                            </option>
                          ))}
                        </select>
                      </label>
                    )}
                    <button className="btn-secundario">Guardar</button>
                  </form>
                )}
                <details>
                  <summary className="cursor-pointer text-accent py-2">Cambiar el nombre</summary>
                  <form action={renombrarGrupoAction} className="flex items-end gap-2">
                    <input type="hidden" name="configuracionId" value={configuracionId} />
                    <input type="hidden" name="conjuntoId" value={conjuntoId} />
                    <input type="hidden" name="grupoId" value={g.id} />
                    <input name="nombre" defaultValue={g.nombre} required aria-label="Nombre del grupo" className="input w-64" />
                    <button className="btn-secundario">Guardar</button>
                  </form>
                </details>
                <form action={eliminarGrupoAction}>
                  <input type="hidden" name="configuracionId" value={configuracionId} />
                  <input type="hidden" name="conjuntoId" value={conjuntoId} />
                  <input type="hidden" name="grupoId" value={g.id} />
                  <ConfirmarBoton
                    className="text-rojo-fg hover:underline py-2"
                    mensaje={`¿Deshacer el grupo «${g.nombre}»? ${delGrupo.length ? `Sus ${delGrupo.length} piezas no se borran, pero pasan a ir todas en la máquina.` : "No tiene piezas."}`}
                  >
                    Deshacer el grupo
                  </ConfirmarBoton>
                </form>
              </div>
            )}
          </section>
        );
      })}

      <TablaPiezas titulo="A producir" filas={sueltas(aProducir)} editable={editable} configuracionId={configuracionId} conjuntoId={conjuntoId} />
      <TablaPiezas titulo="A comprar" filas={sueltas(aComprar)} editable={editable} configuracionId={configuracionId} conjuntoId={conjuntoId} />

      {/* Comentarios 03/12: las piezas que dejaron de usarse quedan como versiones anteriores (para repuestos). */}
      {anteriores.length > 0 && (
        <details className="tarjeta p-4">
          <summary className="cursor-pointer text-sm font-semibold">Versiones anteriores ({anteriores.length})</summary>
          <p className="text-xs text-foreground-muted mt-1">Ya no entran en órdenes nuevas de esta máquina. Se pueden pedir como repuesto (orden de una pieza) y conservan su plano, revisión e historial.</p>
          <ul className="mt-2 divide-y divide-border text-sm">
            {anteriores.map((p) => (
              <li key={p.id} className="py-2 flex flex-wrap items-center gap-x-3 gap-y-1">
                <Link href={`/maestros/pieza/${p.id}`} className="font-medium hover:text-accent hover:underline">
                  {capitalizar(p.nombre)}
                </Link>
                <span className="font-mono text-[13px] text-foreground-muted">{p.codigo}</span>
                {p.revision && <span className="badge-estado bg-surface-muted text-foreground">rev. {p.revision}</span>}
                <span className="text-xs text-foreground-muted">archivada el {p.archivadaAt?.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}</span>
                {editable && (
                  <form action={archivarPiezaEnConfiguracionAction} className="ml-auto">
                    <input type="hidden" name="piezaId" value={p.id} />
                    <input type="hidden" name="configuracionId" value={configuracionId} />
                    <input type="hidden" name="conjuntoId" value={conjuntoId} />
                    <input type="hidden" name="restaurar" value="1" />
                    <button className="text-xs text-accent hover:underline">Volver a usar</button>
                  </form>
                )}
              </li>
            ))}
          </ul>
        </details>
      )}
    </div>
  );
}

type Fila = {
  pieza: { id: string; codigo: string; nombre: string; tipo: "fabricada" | "comprada"; cantidadNecesaria: number; variante: string | null; material: string | null; opcional: boolean; grupoId: string | null; opcion: string | null; tamano: string | null; instrumentacion: string | null };
  routing: { id: string }[];
};

function TablaPiezas({ titulo, filas, editable, configuracionId, conjuntoId, grupo }: { titulo: string; filas: Fila[]; editable: boolean; configuracionId: string; conjuntoId: string; grupo?: boolean }) {
  // En un grupo, las piezas que van juntas se ven como una sola opción.
  const opciones = grupo ? opcionesDe(filas.map((f) => f.pieza)) : [];
  const variasPiezas = opciones.some((o) => o.length > 1);
  const orden = opciones.flat().map((p) => p.id);
  const visibles = grupo ? [...filas].sort((a, b) => orden.indexOf(a.pieza.id) - orden.indexOf(b.pieza.id)) : filas;
  const titulosDeOpcion = new Map(variasPiezas ? opciones.map((o, i) => [o[0].id, `Opción ${i + 1}${o.length > 1 ? ` · ${o.length} piezas, van juntas` : ""}`]) : []);
  return (
    <div>
      <h2 className="text-sm font-semibold mb-2">
        {titulo} ({grupo ? `${opciones.length} ${opciones.length === 1 ? "opción" : "opciones"}` : filas.length})
      </h2>
      {filas.length === 0 ? (
        grupo ? null : <p className="text-sm text-foreground-muted">Ninguna pieza de este conjunto es &ldquo;{titulo.toLowerCase()}&rdquo;.</p>
      ) : (
        <div className="tarjeta overflow-hidden overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="bg-surface-muted text-foreground-muted text-xs">
              <tr>
                <th className="text-left px-4 py-2 font-medium" colSpan={2}>Pieza</th>
                <th className="text-right px-4 py-2 font-medium">Cant. necesaria</th>
                <th className="text-right px-4 py-2 font-medium">Operaciones</th>
                {editable && <th className="px-4 py-2" />}
              </tr>
            </thead>
            <tbody>
              {visibles.map(({ pieza, routing }) => (
                <Fragment key={pieza.id}>
                  {titulosDeOpcion.has(pieza.id) && (
                    <tr className="border-t border-border bg-surface-muted/50">
                      <td colSpan={5} className="px-4 py-1.5 text-xs font-semibold text-foreground-muted">
                        {titulosDeOpcion.get(pieza.id)}
                      </td>
                    </tr>
                  )}
                  <tr className="border-t border-border hover:bg-surface-muted/50">
                    <td className="px-4 py-2.5" colSpan={2}>
                      <Link href={`/maestros/pieza/${encodeURIComponent(pieza.id)}`} className="font-medium hover:text-accent hover:underline">
                        {capitalizar(pieza.nombre)}
                      </Link>
                      {pieza.opcional && <span className="badge-estado bg-naranja-bg text-naranja-fg ml-2">Opcional</span>}
                      <div className="font-mono text-[13px] text-foreground-muted">
                        {codigoConVariante(pieza.codigo, pieza.variante)}
                        {(grupo || pieza.variante) && pieza.material ? <span className="font-sans"> · {pieza.material}</span> : null}
                        {textoModelo(pieza) && <span className="font-sans"> · Modelo {textoModelo(pieza)}</span>}
                      </div>
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-foreground-muted">
                      {editable ? (
                        <form action={actualizarCantidadEnConfiguracionAction} className="inline-flex items-center gap-1 justify-end">
                          <input type="hidden" name="piezaId" value={pieza.id} />
                          <input type="hidden" name="configuracionId" value={configuracionId} />
                          <input type="hidden" name="conjuntoId" value={conjuntoId} />
                          <input name="cantidad" type="number" min={1} defaultValue={pieza.cantidadNecesaria} className="input py-0.5 w-16 text-right" aria-label="Cantidad por máquina" />
                          <button className="text-xs text-accent hover:underline">Guardar</button>
                        </form>
                      ) : (
                        pieza.cantidadNecesaria
                      )}
                    </td>
                    <td className="px-4 py-2.5 text-right tabular-nums text-foreground-muted">
                      {routing.length || <span className="text-rojo-fg">sin datos</span>}
                    </td>
                    {/* Comentarios 11/12: opcional (no entra en la orden salvo que se la elija) y quitar de la máquina. */}
                    {editable && (
                      <td className="px-4 py-2.5 text-right whitespace-nowrap">
                        <div className="inline-flex items-center gap-3">
                          {grupo ? (
                            <form action={ponerEnGrupoAction}>
                              <input type="hidden" name="piezaId" value={pieza.id} />
                              <input type="hidden" name="configuracionId" value={configuracionId} />
                              <input type="hidden" name="conjuntoId" value={conjuntoId} />
                              <input type="hidden" name="grupoId" value="" />
                              <ConfirmarBoton className="text-xs text-accent hover:underline" mensaje={`¿Sacar ${pieza.nombre} del grupo? Sigue en el conjunto y pasa a ir siempre en la máquina.`}>
                                Sacar del grupo
                              </ConfirmarBoton>
                            </form>
                          ) : (
                            <form action={marcarOpcionalAction}>
                              <input type="hidden" name="piezaId" value={pieza.id} />
                              <input type="hidden" name="configuracionId" value={configuracionId} />
                              <input type="hidden" name="conjuntoId" value={conjuntoId} />
                              <input type="hidden" name="opcional" value={pieza.opcional ? "0" : "1"} />
                              <button className="text-xs text-accent hover:underline" title="Una pieza opcional no entra en la orden salvo que se la elija al pedirla">
                                {pieza.opcional ? "Hacer fija" : "Hacer opcional"}
                              </button>
                            </form>
                          )}
                          <form action={quitarPiezaDeConfiguracionAction}>
                            <input type="hidden" name="piezaId" value={pieza.id} />
                            <input type="hidden" name="configuracionId" value={configuracionId} />
                            <input type="hidden" name="conjuntoId" value={conjuntoId} />
                            <ConfirmarBoton
                              mensaje={`¿Quitar ${pieza.nombre} de esta máquina? La pieza no se borra: queda con su historial y se puede volver a agregar. Las órdenes ya lanzadas no cambian.`}
                              className="text-xs text-rojo-fg hover:underline"
                            >
                              Quitar
                            </ConfirmarBoton>
                          </form>
                        </div>
                      </td>
                    )}
                  </tr>
                </Fragment>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
