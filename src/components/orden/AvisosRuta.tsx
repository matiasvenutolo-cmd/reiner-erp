import Link from "next/link";
import { getAvisosRuta } from "@/lib/data/maestros";
import { marcarAvisoRutaVistoAction } from "@/app/actions/maestros";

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
        Hoja de ruta actualizada por ingeniería{sinVer ? ` · ${sinVer} sin ver` : ""}
      </h2>
      <p className="text-xs text-foreground-muted">El cambio ya se aplicó a la orden: los pasos pendientes siguen la hoja de ruta nueva y lo ya hecho queda como está.</p>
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
                <Link href={`/maestros/pieza/${a.piezaId}`} className="font-medium hover:underline">
                  {capitalizar(a.pieza)}
                </Link>{" "}
                <span className="font-mono text-xs text-foreground-muted">{a.codigo}</span>
                {a.revision && <span className="text-foreground-muted"> · rev. {a.revision}</span>}
              </div>
              <ul className="list-disc pl-5 text-foreground-muted">
                {a.cambios.map((c, i) => (
                  <li key={i}>{capitalizar(c)}</li>
                ))}
              </ul>
              <div className="text-xs text-foreground-muted">
                {a.quien} · {hora(a.cuando)}
                {a.vistoAt && ` · visto por ${a.vistoPor ?? "—"} el ${hora(a.vistoAt)}`}
              </div>
            </div>
            {!a.vistoAt && (
              <form action={marcarAvisoRutaVistoAction}>
                <input type="hidden" name="id" value={a.id} />
                <input type="hidden" name="volver" value={volver} />
                <button className="btn-secundario btn-sm">Entendido</button>
              </form>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}
