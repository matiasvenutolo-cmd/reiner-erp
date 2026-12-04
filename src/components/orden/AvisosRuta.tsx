import Link from "next/link";
import { getAvisosRuta } from "@/lib/data/maestros";
import { marcarAvisoRutaVistoAction, decidirCambioAction } from "@/app/actions/maestros";
import { codigoConVariante } from "@/lib/variante";

const hora = (d: Date) => d.toLocaleString("es-AR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit", hour12: false, timeZone: "America/Argentina/Buenos_Aires" });
const capitalizar = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

/**
 * Comentarios 03/12 — cambios de hoja de ruta que hizo ingeniería en piezas de órdenes en curso. El cambio ya se
 * aplicó: el aviso es para que producción se entere. En Gestión salen los sin ver de todas las órdenes; en la
 * orden, los de esa orden (los vistos quedan con quién y cuándo).
 */
export async function AvisosRuta({ otMaquinaId, volver }: { otMaquinaId?: string; volver: string }) {
  const avisos = await getAvisosRuta(otMaquinaId ? { otMaquinaId } : { soloSinVer: true });
  if (!avisos.length) return null;
  const sinVer = avisos.filter((a) => !a.vistoAt).length;
  return (
    <section className={`rounded-lg border px-4 py-3 space-y-2 ${sinVer ? "border-accent bg-accent-soft/40" : "border-border bg-surface"}`}>
      <h2 className="font-semibold">
        Cambios de ingeniería en órdenes en curso{sinVer ? ` · ${sinVer} sin resolver` : ""}
      </h2>
      <p className="text-xs text-foreground-muted">
        La orden sigue con la versión de la pieza con que se lanzó hasta que decidas. Si la pieza todavía no arrancó, elegí si aplicás el cambio; si ya arrancó, sigue como se lanzó.
      </p>
      <ul className="space-y-2">
        {avisos.map((a) => (
          <li key={a.id} className="flex flex-wrap items-start gap-x-3 gap-y-1 text-sm border-t border-border pt-2 first:border-0 first:pt-0">
            <div className="flex-1 min-w-60">
              <div>
                {!otMaquinaId && (
                  <Link href={`/proyectos/${a.otMaquinaId}`} className="font-semibold hover:underline">
                    {a.orden}
                  </Link>
                )}
                {!otMaquinaId && " · "}
                <Link href={`/maestros/pieza/${encodeURIComponent(a.piezaId)}`} className="font-medium hover:underline">
                  {capitalizar(a.pieza)}
                </Link>{" "}
                <span className="font-mono text-xs text-foreground-muted">{codigoConVariante(a.codigo, a.variante)}</span>
                {a.revision && <span className="text-foreground-muted"> · vigente: rev. {a.revision}</span>}
              </div>
              <ul className="list-disc pl-5 text-foreground-muted">
                {a.cambios.map((c, i) => (
                  <li key={i}>{capitalizar(c)}</li>
                ))}
              </ul>
              <div className="text-xs text-foreground-muted">
                {a.quien} · {hora(a.cuando)}
                {a.vistoAt &&
                  ` · ${a.decision === "aplicar" ? "cambio aplicado" : a.decision === "mantener" ? "sigue con la versión con que se lanzó" : "visto"} · ${a.vistoPor ?? "—"} el ${hora(a.vistoAt)}`}
              </div>
              {!a.vistoAt && !a.pregunta && <div className="text-xs mt-0.5">La pieza ya arrancó en esta orden: sigue con la versión con que se lanzó.</div>}
            </div>
            {!a.vistoAt &&
              (a.pregunta ? (
                <div className="flex flex-wrap gap-1.5 items-center">
                  <span className="text-xs font-semibold basis-full sm:basis-auto">¿Aplicar el cambio en {a.orden}?</span>
                  <form action={decidirCambioAction}>
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="volver" value={volver} />
                    <input type="hidden" name="decision" value="aplicar" />
                    <button className="btn btn-sm">Aplicar</button>
                  </form>
                  <form action={decidirCambioAction}>
                    <input type="hidden" name="id" value={a.id} />
                    <input type="hidden" name="volver" value={volver} />
                    <input type="hidden" name="decision" value="mantener" />
                    <button className="btn-secundario btn-sm">Seguir como se lanzó</button>
                  </form>
                </div>
              ) : (
                <form action={marcarAvisoRutaVistoAction}>
                  <input type="hidden" name="id" value={a.id} />
                  <input type="hidden" name="volver" value={volver} />
                  <button className="btn-secundario btn-sm">Entendido</button>
                </form>
              ))}
          </li>
        ))}
      </ul>
    </section>
  );
}
