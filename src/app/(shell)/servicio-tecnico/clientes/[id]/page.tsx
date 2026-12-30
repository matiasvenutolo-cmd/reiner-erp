import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { Aviso, Vacio } from "@/components/ui/Aviso";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";
import { FormCliente } from "@/components/servicio/FormCliente";
import { BadgeNivel } from "@/components/servicio/Semaforo";
import { eliminarClienteAction } from "@/app/actions/clientes";
import { getFichaCliente } from "@/lib/data/clientes";
import { getParque } from "@/lib/data/servicio";
import { formatearFecha, plural } from "@/lib/formato";

/** Ficha del cliente (30/12): sus datos, editables, y sus máquinas. */
export default async function FichaClientePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string; editar?: string }> }) {
  const { id } = await params;
  const { ok, error, editar } = await searchParams;
  const [ficha, parque] = await Promise.all([getFichaCliente(id), getParque()]);
  if (!ficha) notFound();
  const { cliente: c, ordenes } = ficha;
  const maquinas = parque.filter((m) => m.clienteId === id);
  const aca = `/servicio-tecnico/clientes/${id}`;
  const enUso = ficha.maquinas + ordenes > 0;

  return (
    <div className="space-y-6 max-w-4xl">
      <PageHeader titulo={c.razonSocial} migas={[{ href: "/servicio-tecnico/clientes", label: "Clientes" }, { label: c.razonSocial }]} />
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}

      <section className="tarjeta p-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold">Datos del cliente</h2>
          {!editar && (
            <Link href={`${aca}?editar=1`} className="btn-secundario btn-sm">
              Editar
            </Link>
          )}
        </div>
        {editar ? (
          <>
            <FormCliente c={c} cancelar={aca} />
            {enUso ? (
              <p className="mt-4 pt-4 border-t border-border text-xs text-foreground-muted">
                Si cambiás el nombre, cambia en todo el sistema, también en los informes ya cerrados. No se puede eliminar porque tiene{" "}
                {[ficha.maquinas && plural(ficha.maquinas, "máquina"), ordenes && plural(ordenes, "orden", "órdenes")].filter(Boolean).join(" y ")}.
              </p>
            ) : (
              <form action={eliminarClienteAction} className="mt-4 pt-4 border-t border-border flex flex-wrap items-center justify-between gap-2">
                <input type="hidden" name="id" value={c.id} />
                <p className="text-xs text-foreground-muted">Mientras no tenga máquinas ni órdenes se puede eliminar.</p>
                <ConfirmarBoton className="btn-peligro btn-sm" mensaje={`¿Eliminar a ${c.razonSocial}? No se puede deshacer.`}>
                  Eliminar cliente
                </ConfirmarBoton>
              </form>
            )}
          </>
        ) : (
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2 text-sm">
            <Dato label="Persona de contacto" valor={c.contacto} />
            <Dato label="Teléfono" valor={c.telefono} href={c.telefono && `tel:${c.telefono.replace(/[^\d+]/g, "")}`} />
            <Dato label="Email" valor={c.email} href={c.email && `mailto:${c.email}`} />
            <Dato label="CUIT" valor={c.cuit} />
            <Dato label="Dirección" valor={c.direccion} ancho />
            <Dato label="Observaciones" valor={c.observaciones} ancho />
          </dl>
        )}
      </section>

      <section>
        <div className="flex flex-wrap items-center justify-between gap-2 mb-2">
          <h2 className="text-sm font-semibold">Sus máquinas</h2>
          <Link href={`/servicio-tecnico/maquinas/nueva?cliente=${id}`} className="btn-secundario btn-sm">
            + Nueva máquina
          </Link>
        </div>
        {maquinas.length === 0 ? (
          <Vacio neutro>Todavía no tiene máquinas cargadas.</Vacio>
        ) : (
          <ul className="tarjeta divide-y divide-border">
            {maquinas.map((m) => (
              <li key={m.id}>
                <Link href={`/servicio-tecnico/maquinas/${m.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-surface-muted">
                  <span className="flex-1 min-w-48">
                    <span className="block font-medium">{m.nombre}</span>
                    <span className="block text-xs text-foreground-muted">
                      {[m.identificacion && m.modeloTexto, m.planta, m.ultimoInforme ? `último informe ${m.ultimoInforme.numero} · ${formatearFecha(m.ultimoInforme.fecha, "sin fecha")}` : "sin informes"].filter(Boolean).join(" · ")}
                    </span>
                  </span>
                  <BadgeNivel nivel={m.semaforo.nivel} />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function Dato({ label, valor, href, ancho }: { label: string; valor: string | null; href?: string | null; ancho?: boolean }) {
  return (
    <div className={`min-w-0 ${ancho ? "sm:col-span-2" : ""}`}>
      <dt className="text-xs text-foreground-muted">{label}</dt>
      <dd className="break-words whitespace-pre-line">
        {valor && href ? (
          <a href={href} className="text-accent hover:underline">
            {valor}
          </a>
        ) : (
          valor || <span className="text-foreground-muted">Sin cargar</span>
        )}
      </dd>
    </div>
  );
}
