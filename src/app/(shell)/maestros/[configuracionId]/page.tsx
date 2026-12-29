import { PageHeader } from "@/components/ui/PageHeader";
import Link from "next/link";
import { notFound } from "next/navigation";
import { getConfiguracion, getResumenConjuntosDeConfiguracion, getConjuntosSinPiezas, siguienteCodigoConjunto } from "@/lib/data/maestros";
import { getUsuarioActual } from "@/lib/session";
import { puedeEditarMaestros } from "@/lib/permisos";
import { Aviso } from "@/components/ui/Aviso";
import { crearConjuntoAction, renombrarMaquinaAction, quitarConjuntoAction } from "@/app/actions/maestros";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";

export default async function ConfiguracionPage({
  params,
  searchParams,
}: {
  params: Promise<{ configuracionId: string }>;
  searchParams: Promise<{ ok?: string; error?: string }>;
}) {
  const [{ configuracionId }, { ok, error }] = await Promise.all([params, searchParams]);
  const [configuracion, conjuntos, sinPiezas, usuario, codigoSugerido] = await Promise.all([
    getConfiguracion(configuracionId),
    getResumenConjuntosDeConfiguracion(configuracionId),
    getConjuntosSinPiezas(configuracionId),
    getUsuarioActual(),
    siguienteCodigoConjunto(),
  ]);
  if (!configuracion) notFound();
  const editable = puedeEditarMaestros(usuario.rol);

  return (
    <div className="space-y-6">
      <PageHeader
        migas={[{ href: "/maestros", label: "Piezas y hojas de ruta" }, { label: configuracion.nombre }]}
        titulo={configuracion.nombre}
        descripcion={`${configuracion.codigo} · elegí un conjunto para ver sus piezas.`}
      />

      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}

      {/* Comentarios 28/12: ingeniería edita el nombre y el código de la máquina. */}
      {editable && (
        <form key={`${configuracion.nombre}|${configuracion.codigo}`} action={renombrarMaquinaAction} className="flex flex-wrap items-end gap-2 text-sm">
          <input type="hidden" name="configuracionId" value={configuracionId} />
          <label>
            <span className="block text-xs font-medium text-foreground-muted mb-1">Nombre de la máquina</span>
            <input name="nombre" defaultValue={configuracion.nombre} required className="input w-64 max-w-full" />
          </label>
          <label>
            <span className="block text-xs font-medium text-foreground-muted mb-1">Código</span>
            <input name="codigo" defaultValue={configuracion.codigo} required className="input w-40 font-mono" />
          </label>
          <button type="submit" className="btn-secundario">
            Guardar
          </button>
        </form>
      )}

      <div className="tarjeta overflow-hidden">
        <table className="w-full text-sm">
          <thead className="bg-surface-muted text-foreground-muted text-xs">
            <tr>
              <th className="text-left px-4 py-2 font-medium">Conjunto</th>
              <th className="text-left px-4 py-2 font-medium">Código</th>
              <th className="text-right px-4 py-2 font-medium">A producir</th>
              <th className="text-right px-4 py-2 font-medium">A comprar</th>
              <th className="px-4 py-2"></th>
            </tr>
          </thead>
          <tbody>
            {conjuntos.map(({ conjunto, aProducir, aComprar, sinModelo }) => (
              <tr key={conjunto.id} className="border-t border-border hover:bg-surface-muted/50">
                <td className="px-4 py-2.5 font-medium">
                  {conjunto.nombre}
                  {conjunto.opcional && <span className="badge-estado bg-naranja-bg text-naranja-fg ml-2">Opcional</span>}
                  {sinModelo > 0 && configuracion.modeloId === "PS" && <span className="block text-xs font-normal text-foreground-muted">Falta el Modelo en {sinModelo === 1 ? "1 pieza" : `${sinModelo} piezas`}</span>}
                </td>
                <td className="px-4 py-2.5 text-foreground-muted font-mono text-xs">{conjunto.codigo}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">{aProducir}</td>
                <td className="px-4 py-2.5 text-right tabular-nums">
                  {/* Reunión 04/12: un número común; el círculo parecía tareas pendientes. */}
                  {aComprar > 0 ? aComprar : "—"}
                </td>
                <td className="px-4 py-2.5 text-right">
                  <div className="inline-flex items-center gap-4">
                    {editable && (
                      <form action={quitarConjuntoAction}>
                        <input type="hidden" name="configuracionId" value={configuracionId} />
                        <input type="hidden" name="conjuntoId" value={conjunto.id} />
                        <ConfirmarBoton
                          mensaje={`¿Quitar el conjunto ${conjunto.nombre} de esta máquina? Sus piezas dejan de ir en ella (no se borran) y las órdenes ya lanzadas no cambian. Se puede volver a armar.`}
                          className="text-xs text-rojo-fg hover:underline"
                        >
                          Quitar
                        </ConfirmarBoton>
                      </form>
                    )}
                    <Link href={`/maestros/${configuracionId}/${conjunto.id}`} className="text-accent hover:underline text-sm font-medium">
                      Ver piezas →
                    </Link>
                  </div>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {sinPiezas.length > 0 && (
        <p className="text-sm text-foreground-muted">
          Conjuntos sin piezas en esta máquina:{" "}
          {sinPiezas.map((c, i) => (
            <span key={c.id}>
              {i > 0 && " · "}
              <Link href={`/maestros/${configuracionId}/${c.id}`} className="text-accent hover:underline">
                {c.codigo} {c.nombre}
              </Link>
            </span>
          ))}
        </p>
      )}

      {/* Comentarios 03/12: conjunto nuevo; después se le agregan las piezas desde su página. */}
      {editable && (
        <details className="tarjeta p-4" open={!!error}>
          <summary className="cursor-pointer font-semibold text-accent">+ Nuevo conjunto</summary>
          <form action={crearConjuntoAction} className="mt-3 flex flex-wrap items-end gap-3 text-sm">
            <input type="hidden" name="configuracionId" value={configuracionId} />
            <label>
              Código *
              <input name="codigo" required defaultValue={codigoSugerido} className="input block mt-0.5 w-24 font-mono" />
            </label>
            <label>
              Nombre *
              <input name="nombre" required className="input block mt-0.5 w-64 max-w-full" />
            </label>
            <label className="flex items-center gap-2 py-2">
              <input type="checkbox" name="opcional" value="1" /> Es opcional en la máquina
            </label>
            <button type="submit" className="btn">
              Crear conjunto
            </button>
          </form>
        </details>
      )}
    </div>
  );
}
