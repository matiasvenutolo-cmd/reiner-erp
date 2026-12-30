import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { Aviso, Vacio } from "@/components/ui/Aviso";
import { getFichero } from "@/lib/data/clientes";
import { plural } from "@/lib/formato";

const sinTildes = (s: string) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();

/** Fichero de clientes (30/12): los mismos que se eligen al dar de alta una máquina o al generar una orden. */
export default async function ClientesPage({ searchParams }: { searchParams: Promise<{ q?: string; ok?: string; error?: string }> }) {
  const { q, ok, error } = await searchParams;
  const todos = await getFichero();
  const busca = sinTildes((q ?? "").trim());
  const lista = busca ? todos.filter((c) => [c.razonSocial, c.contacto, c.telefono, c.email, c.cuit, c.direccion].some((v) => v && sinTildes(v).includes(busca))) : todos;

  return (
    <div>
      <PageHeader
        titulo="Clientes"
        descripcion="Los datos de cada cliente y sus máquinas. Son los mismos que se eligen al dar de alta una máquina o al generar una orden de trabajo."
        acciones={
          <Link href="/servicio-tecnico/clientes/nuevo" className="btn">
            + Nuevo cliente
          </Link>
        }
      />
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}

      <form className="mb-4 max-w-xl">
        <input type="search" name="q" defaultValue={q ?? ""} aria-label="Buscar cliente" placeholder="Buscar por nombre, contacto, teléfono, email o CUIT…" className="input" />
      </form>

      {lista.length === 0 ? (
        <Vacio neutro>{busca ? `Ningún cliente coincide con «${q}».` : "Todavía no hay clientes cargados."}</Vacio>
      ) : (
        <ul className="tarjeta divide-y divide-border">
          {lista.map((c) => (
            <li key={c.id}>
              <Link href={`/servicio-tecnico/clientes/${c.id}`} className="flex flex-wrap items-center gap-x-4 gap-y-1 px-4 py-3 hover:bg-surface-muted">
                <span className="flex-1 min-w-48">
                  <span className="block font-medium">{c.razonSocial}</span>
                  <span className="block text-xs text-foreground-muted break-words">{[c.contacto, c.telefono, c.email].filter(Boolean).join(" · ") || "Sin datos de contacto"}</span>
                </span>
                <span className="text-sm text-foreground-muted">{c.maquinas ? plural(c.maquinas, "máquina") : "Sin máquinas"}</span>
                <span className="text-sm text-accent">Ver ficha →</span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
