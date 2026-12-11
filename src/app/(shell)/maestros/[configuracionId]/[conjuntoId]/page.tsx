import { PageHeader } from "@/components/ui/PageHeader";
import { capitalizar } from "@/lib/formato";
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
} from "@/app/actions/maestros";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";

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

  const [piezas, conArchivadas] = await Promise.all([getPiezasPorConfiguracionYConjunto(configuracionId, conjuntoId), getPiezasPorConfiguracion(configuracionId, { incluirArchivadas: true })]);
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
              Revisión
              <input name="revision" placeholder="Ej. A1" className="input block mt-0.5 w-full" />
            </label>
            <div className="flex items-end">
              <button className="btn">Agregar pieza</button>
            </div>
            <p className="sm:col-span-3 text-xs text-foreground-muted">
              Si el código ya existe en este conjunto (lo lleva otra máquina), se suma a esta máquina con su hoja de ruta. Después de agregarla se abre su ficha para cargar los pasos.
            </p>
          </form>
        </details>
      )}

      <TablaPiezas titulo="A producir" filas={aProducir} editable={editable} configuracionId={configuracionId} conjuntoId={conjuntoId} />
      <TablaPiezas titulo="A comprar" filas={aComprar} editable={editable} configuracionId={configuracionId} conjuntoId={conjuntoId} />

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
  pieza: { id: string; codigo: string; nombre: string; tipo: "fabricada" | "comprada"; cantidadNecesaria: number; variante: string | null; material: string | null; opcional: boolean };
  routing: { id: string }[];
};

function TablaPiezas({ titulo, filas, editable, configuracionId, conjuntoId }: { titulo: string; filas: Fila[]; editable: boolean; configuracionId: string; conjuntoId: string }) {
  return (
    <div>
      <h2 className="text-sm font-semibold mb-2">
        {titulo} ({filas.length})
      </h2>
      {filas.length === 0 ? (
        <p className="text-sm text-foreground-muted">Ninguna pieza de este conjunto es &ldquo;{titulo.toLowerCase()}&rdquo;.</p>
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
              {filas.map(({ pieza, routing }) => (
                <tr key={pieza.id} className="border-t border-border hover:bg-surface-muted/50">
                  <td className="px-4 py-2.5" colSpan={2}>
                    <Link href={`/maestros/pieza/${encodeURIComponent(pieza.id)}`} className="font-medium hover:text-accent hover:underline">
                      {capitalizar(pieza.nombre)}
                    </Link>
                    {pieza.opcional && <span className="badge-estado bg-naranja-bg text-naranja-fg ml-2">Opcional</span>}
                    <div className="font-mono text-[13px] text-foreground-muted">
                      {codigoConVariante(pieza.codigo, pieza.variante)}
                      {pieza.variante && pieza.material ? <span className="font-sans"> · {pieza.material}</span> : null}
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
                        <form action={marcarOpcionalAction}>
                          <input type="hidden" name="piezaId" value={pieza.id} />
                          <input type="hidden" name="configuracionId" value={configuracionId} />
                          <input type="hidden" name="conjuntoId" value={conjuntoId} />
                          <input type="hidden" name="opcional" value={pieza.opcional ? "0" : "1"} />
                          <button className="text-xs text-accent hover:underline" title="Una pieza opcional no entra en la orden salvo que se la elija al pedirla">
                            {pieza.opcional ? "Hacer fija" : "Hacer opcional"}
                          </button>
                        </form>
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
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
