import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { Aviso, Vacio } from "@/components/ui/Aviso";
import { BadgeNivel, COLOR_NIVEL } from "@/components/servicio/Semaforo";
import { getParque } from "@/lib/data/servicio";
import { formatearFecha, plural } from "@/lib/formato";
import { ESTADO_MAQUINA_LABEL, type EstadoMaquina } from "@/lib/servicio/reglas";

const TIPO_CORTO: Record<string, string> = { diagnostico: "Diagnóstico", correctivo_urgente: "Correctivo urgente", mensual: "Mensual", trimestral: "Express / Trimestral", anual: "Completo / Anual" };

export default async function ParquePage({ searchParams }: { searchParams: Promise<{ cliente?: string; ok?: string; error?: string }> }) {
  const { cliente, ok, error } = await searchParams;
  const parque = await getParque();
  const clientes = [...new Map(parque.map((m) => [m.clienteId, m.clienteNombre])).entries()].sort((a, b) => a[1].localeCompare(b[1]));
  const lista = cliente ? parque.filter((m) => m.clienteId === cliente) : parque;

  return (
    <div>
      <PageHeader
        titulo="Parque instalado"
        descripcion="Máquinas de clientes que atiende servicio técnico, con su ficha, su historial y qué tan comprometidas están."
        acciones={
          <>
            <Link href="/servicio-tecnico/plantilla" className="btn-secundario">
              Plantilla de checklist
            </Link>
            <Link href="/servicio-tecnico/maquinas/nueva" className="btn">
              + Nueva máquina
            </Link>
          </>
        }
      />
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}

      {clientes.length > 1 && (
        <div className="flex flex-wrap gap-2 mb-4">
          <Link href="/servicio-tecnico/maquinas" className={`rounded-full px-3 py-1.5 text-sm font-medium border ${!cliente ? "bg-accent text-accent-foreground border-accent" : "bg-surface border-border hover:border-foreground-muted"}`}>
            Todos
          </Link>
          {clientes.map(([id, nombre]) => (
            <Link key={id} href={`/servicio-tecnico/maquinas?cliente=${id}`} className={`rounded-full px-3 py-1.5 text-sm font-medium border ${cliente === id ? "bg-accent text-accent-foreground border-accent" : "bg-surface border-border hover:border-foreground-muted"}`}>
              {nombre}
            </Link>
          ))}
        </div>
      )}

      {lista.length === 0 ? (
        <Vacio neutro accion={<Link href="/servicio-tecnico/maquinas/nueva" className="btn-texto">Dar de alta una máquina</Link>}>No hay máquinas cargadas.</Vacio>
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
          {lista.map((m) => (
            <div key={m.id} className={`tarjeta franja ${COLOR_NIVEL[m.semaforo.nivel].borde} p-4 flex flex-col`}>
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <Link href={`/servicio-tecnico/maquinas/${m.id}`} className="text-lg font-semibold hover:underline">
                    {m.nombre}
                  </Link>
                  <p className="text-xs text-foreground-muted">
                    <Link href={`/servicio-tecnico/clientes/${m.clienteId}`} className="hover:text-accent hover:underline">
                      {m.clienteNombre}
                    </Link>
                  </p>
                </div>
                <BadgeNivel nivel={m.semaforo.nivel} />
              </div>
              <p className="text-sm mt-2">
                {[m.modeloTexto || "Modelo a confirmar", m.numeroSerie ? `Serie ${m.numeroSerie}` : "Serie a confirmar"].join(" · ")}
              </p>
              <p className="text-xs text-foreground-muted mt-1">
                {ESTADO_MAQUINA_LABEL[m.estado as EstadoMaquina] ?? m.estado} · Último servicio:{" "}
                {m.ultimoInforme ? `${m.ultimoInforme.numero} · ${TIPO_CORTO[m.ultimoInforme.tipo] ?? m.ultimoInforme.tipo} · ${formatearFecha(m.ultimoInforme.fecha, "sin fecha")}` : "ninguno"}
              </p>
              <div className="flex flex-wrap gap-1.5 mt-2">
                {!m.tieneDiagnostico && <span className="badge-estado bg-estimado-bg text-estimado-fg">Sin diagnóstico previo</span>}
                {m.semaforo.motivos[0] && m.semaforo.nivel !== "atencion" && <span className={`badge-estado ${COLOR_NIVEL[m.semaforo.nivel].badge}`}>{m.semaforo.motivos[0].texto}</span>}
                {m.pendientesAbiertos > 0 && <span className="badge-estado bg-surface-muted text-foreground-muted">{plural(m.pendientesAbiertos, "pendiente")}</span>}
                {m.borradores.length > 0 && <span className="badge-estado bg-accent-soft text-accent-hover">Informe {m.borradores[0].numero} sin cerrar</span>}
              </div>
              <div className="flex flex-wrap gap-4 mt-auto pt-3 border-t border-border text-sm mt-3">
                <Link href={`/servicio-tecnico/maquinas/${m.id}`} className="text-accent hover:underline">
                  Ver hoja de vida →
                </Link>
                <Link href={`/servicio-tecnico/informes/nuevo?maquina=${m.id}`} className="text-accent hover:underline">
                  Nuevo informe →
                </Link>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
