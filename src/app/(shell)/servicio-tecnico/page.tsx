import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { Aviso, Vacio } from "@/components/ui/Aviso";
import { BadgeNivel, COLOR_NIVEL, Motivos } from "@/components/servicio/Semaforo";
import { FilaPendiente } from "@/components/servicio/Pendientes";
import { getTablero } from "@/lib/data/servicio";
import { fechaRelativa, formatearFecha, plural } from "@/lib/formato";
import { FRECUENCIA_LABEL, NIVEL_LABEL, type Frecuencia, type Nivel } from "@/lib/servicio/reglas";

/**
 * Tablero de servicio técnico (18/12, pedido del cliente: "alertas, niveles de qué tan comprometida está la
 * máquina, recordatorios, cosas de las que hay que hacer seguimiento"). Todo sale de los informes y pendientes.
 */
export default async function TableroServicioPage({ searchParams }: { searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { ok, error } = await searchParams;
  const t = await getTablero();
  const porNivel = (n: Nivel) => t.parque.filter((m) => m.semaforo.nivel === n);
  const enRiesgo = t.parque.filter((m) => m.semaforo.nivel !== "normal");
  const vencidos = t.visitas.filter((m) => m.semaforo.diasParaServicio! < 0);
  const recordatoriosHoy = t.recordatorios.filter((p) => p.fechaAviso && p.fechaAviso <= t.hoy);
  const urgentes = t.pendientes.filter((p) => p.prioridad === "urgente");

  return (
    <div className="space-y-8">
      <PageHeader
        titulo="Servicio técnico"
        descripcion="Qué máquina está comprometida y por qué, qué servicio vence y qué quedó para seguir. Se arma solo con los informes y los pendientes."
        acciones={
          <>
            <Link href="/servicio-tecnico/maquinas" className="btn-secundario">
              Parque instalado
            </Link>
            <Link href="/servicio-tecnico/informes/nuevo" className="btn">
              + Nuevo informe
            </Link>
          </>
        }
      />
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}

      <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
        <Tarjeta valor={porNivel("critica").length + porNivel("comprometida").length} label="Máquinas críticas o comprometidas" href="#maquinas" color="rojo" />
        <Tarjeta valor={vencidos.length} label="Servicios vencidos" href="#visitas" color="naranja" />
        <Tarjeta valor={recordatoriosHoy.length + urgentes.length} label="Recordatorios y urgentes para hoy" href="#seguimiento" color="naranja" />
        <Tarjeta valor={t.borradores.length} label="Informes sin cerrar" href="#borradores" color="amarillo" />
      </div>

      {/* Semáforo del parque: cuántas máquinas en cada nivel, en una barra. */}
      <section id="maquinas" className="scroll-mt-20">
        <div className="flex flex-wrap items-end justify-between gap-2 mb-2">
          <h2 className="text-sm font-semibold">Estado de las máquinas</h2>
          <div className="flex flex-wrap gap-3 text-xs text-foreground-muted">
            {(["critica", "comprometida", "atencion", "normal"] as Nivel[]).map((n) => (
              <span key={n} className="inline-flex items-center gap-1.5">
                <span className={`w-2.5 h-2.5 rounded-full ${COLOR_NIVEL[n].punto}`} aria-hidden />
                {NIVEL_LABEL[n]} · {porNivel(n).length}
              </span>
            ))}
          </div>
        </div>
        {t.parque.length > 0 && (
          <div className="flex h-2.5 rounded-full overflow-hidden mb-3 bg-surface-muted" aria-hidden>
            {(["critica", "comprometida", "atencion", "normal"] as Nivel[]).map((n) =>
              porNivel(n).length ? <div key={n} className={COLOR_NIVEL[n].barra} style={{ width: `${(porNivel(n).length / t.parque.length) * 100}%` }} /> : null,
            )}
          </div>
        )}
        {t.parque.length === 0 ? (
          <Vacio neutro accion={<Link href="/servicio-tecnico/maquinas/nueva" className="btn-texto">Dar de alta una máquina</Link>}>Todavía no hay máquinas cargadas.</Vacio>
        ) : enRiesgo.length === 0 ? (
          <Vacio>Todas las máquinas están en Normal.</Vacio>
        ) : (
          <div className="grid gap-3 md:grid-cols-2">
            {enRiesgo.map((m) => (
              <div key={m.id} className={`tarjeta franja ${COLOR_NIVEL[m.semaforo.nivel].borde} p-4`}>
                <div className="flex items-start justify-between gap-2 mb-2">
                  <div className="min-w-0">
                    <Link href={`/servicio-tecnico/maquinas/${m.id}`} className="font-semibold hover:underline">
                      {m.nombre}
                    </Link>
                    <p className="text-xs text-foreground-muted">{m.clienteNombre}</p>
                  </div>
                  <BadgeNivel nivel={m.semaforo.nivel} />
                </div>
                <Motivos motivos={m.semaforo.motivos} max={4} />
                <div className="flex flex-wrap gap-3 mt-3 text-sm">
                  <Link href={`/servicio-tecnico/maquinas/${m.id}`} className="text-accent hover:underline">
                    Hoja de vida →
                  </Link>
                  {m.borradores[0] ? (
                    <Link href={`/servicio-tecnico/informes/${m.borradores[0].id}`} className="text-accent hover:underline">
                      Seguir el informe {m.borradores[0].numero} →
                    </Link>
                  ) : (
                    <Link href={`/servicio-tecnico/informes/nuevo?maquina=${m.id}`} className="text-accent hover:underline">
                      Nuevo informe →
                    </Link>
                  )}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      <section id="visitas" className="scroll-mt-20">
        <h2 className="text-sm font-semibold mb-1">Próximas visitas</h2>
        <p className="text-xs text-foreground-muted mb-2">Servicios vencidos y los que vencen en los próximos 30 días, según la frecuencia contratada de cada máquina.</p>
        {t.visitas.length === 0 ? (
          <Vacio>No vence ningún servicio en los próximos 30 días.</Vacio>
        ) : (
          <div className="tarjeta overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="bg-surface-muted text-foreground-muted text-xs">
                <tr>
                  <th className="text-left px-4 py-2 font-medium">Máquina</th>
                  <th className="text-left px-4 py-2 font-medium">Frecuencia</th>
                  <th className="text-left px-4 py-2 font-medium">Último servicio</th>
                  <th className="text-left px-4 py-2 font-medium">Vence</th>
                  <th className="px-4 py-2" />
                </tr>
              </thead>
              <tbody>
                {t.visitas.map((m) => {
                  const d = m.semaforo.diasParaServicio!;
                  return (
                    <tr key={m.id} className="border-t border-border">
                      <td className="px-4 py-2.5">
                        <Link href={`/servicio-tecnico/maquinas/${m.id}`} className="font-medium hover:underline">
                          {m.nombre}
                        </Link>
                        <span className="text-foreground-muted"> · {m.clienteNombre}</span>
                      </td>
                      <td className="px-4 py-2.5">{FRECUENCIA_LABEL[m.frecuencia as Frecuencia]}</td>
                      <td className="px-4 py-2.5 tabular-nums">{formatearFecha(m.semaforo.ultimoServicio, "Ninguno")}</td>
                      <td className="px-4 py-2.5">
                        <span className={`badge-estado ${d < 0 ? "bg-rojo-bg text-rojo-fg" : d <= 7 ? "bg-naranja-bg text-naranja-fg" : "bg-surface-muted text-foreground-muted"}`}>
                          {d < 0 ? `Vencido hace ${plural(-d, "día")}` : d < 7 ? `${formatearFecha(m.semaforo.proximoServicio)} · ${fechaRelativa(m.semaforo.proximoServicio, t.hoy)}` : formatearFecha(m.semaforo.proximoServicio)}
                        </span>
                      </td>
                      <td className="px-4 py-2.5 text-right">
                        <Link href={`/servicio-tecnico/informes/nuevo?maquina=${m.id}&tipo=${m.frecuencia}`} className="btn-secundario btn-sm">
                          Nuevo informe
                        </Link>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section id="seguimiento" className="scroll-mt-20">
        <h2 className="text-sm font-semibold mb-1">Para hacer seguimiento</h2>
        <p className="text-xs text-foreground-muted mb-2">
          Hallazgos urgentes y recordatorios vencidos o de los próximos 15 días. Para que algo aparezca acá en una fecha, tocá «Avisarme» en el pendiente o agregá un recordatorio desde la hoja de vida.
        </p>
        {t.recordatorios.length === 0 ? (
          <Vacio>Nada urgente ni recordatorios para estos días.</Vacio>
        ) : (
          <ul className="tarjeta">
            {t.recordatorios.map((p) => (
              <FilaPendiente key={p.id} p={p} hoy={t.hoy} volverA="/servicio-tecnico" maquina={{ id: p.maquinaId, nombre: p.maquinaNombre, clienteNombre: p.clienteNombre }} informeNumero={p.informeNumero} puedeEditar />
            ))}
          </ul>
        )}
        {t.pendientes.length > t.recordatorios.length && (
          <details className="mt-3">
            <summary className="text-sm text-accent cursor-pointer">Ver todos los pendientes abiertos ({t.pendientes.length})</summary>
            <ul className="tarjeta mt-2">
              {t.pendientes.map((p) => (
                <FilaPendiente key={p.id} p={p} hoy={t.hoy} volverA="/servicio-tecnico" maquina={{ id: p.maquinaId, nombre: p.maquinaNombre, clienteNombre: p.clienteNombre }} informeNumero={p.informeNumero} puedeEditar />
              ))}
            </ul>
          </details>
        )}
      </section>

      <section id="borradores" className="scroll-mt-20">
        <h2 className="text-sm font-semibold mb-2">Informes sin cerrar</h2>
        {t.borradores.length === 0 ? (
          <Vacio>No hay informes a medio cargar.</Vacio>
        ) : (
          <ul className="tarjeta">
            {t.borradores.map((b) => (
              <li key={b.id} className="px-4 py-3 border-t border-border first:border-t-0 flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="font-semibold">{b.numero}</span> · {b.tipo} · {b.maquina?.nombre} <span className="text-foreground-muted">· {b.maquina?.clienteNombre}</span>
                  <p className="text-xs text-foreground-muted">
                    {formatearFecha(b.fecha)}
                    {b.tecnico && ` · ${b.tecnico}`} · sin firmar ni cerrar
                  </p>
                </div>
                <Link href={`/servicio-tecnico/informes/${b.id}`} className="btn-secundario btn-sm">
                  Seguir cargando
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Tarjeta({ valor, label, href, color }: { valor: number; label: string; href: string; color: "rojo" | "naranja" | "amarillo" }) {
  const activo = valor > 0;
  const estilo = !activo
    ? "border-border"
    : color === "rojo"
      ? "border-rojo-borde bg-rojo-tenue"
      : color === "naranja"
        ? "border-naranja-borde bg-naranja-tenue"
        : "border-estimado-borde bg-estimado-bg";
  const texto = !activo ? "text-verde-fg" : color === "rojo" ? "text-rojo-fg" : color === "naranja" ? "text-naranja-fg" : "text-estimado-fg";
  return (
    <a href={href} className={`tarjeta ${estilo} p-4 hover:border-accent transition-colors`}>
      <div className={`text-3xl font-semibold tabular-nums ${texto}`}>{valor}</div>
      <div className="text-xs text-foreground-muted mt-0.5">{label}</div>
    </a>
  );
}
