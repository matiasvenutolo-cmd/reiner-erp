import { PageHeader } from "@/components/ui/PageHeader";
import { Aviso } from "@/components/ui/Aviso";
import { BotonEnviar } from "@/components/ui/BotonEnviar";
import { CamposMaquina } from "@/components/servicio/FormMaquina";
import { getClientes } from "@/lib/data/clientes";
import { db } from "@/lib/db/client";
import { modelo } from "@/lib/db/schema";
import { crearMaquinaAction } from "@/app/actions/servicio";

export default async function NuevaMaquinaPage({ searchParams }: { searchParams: Promise<{ error?: string; cliente?: string }> }) {
  const { error, cliente } = await searchParams;
  const [clientes, modelos] = await Promise.all([getClientes(), db.select({ id: modelo.id, nombre: modelo.nombre }).from(modelo)]);
  return (
    <div className="max-w-3xl">
      <PageHeader titulo="Nueva máquina" migas={[{ href: "/servicio-tecnico/maquinas", label: "Parque instalado" }, { label: "Nueva máquina" }]} />
      {error && <Aviso tipo="error">{error}</Aviso>}
      <form action={crearMaquinaAction} className="tarjeta p-5 space-y-5">
        <CamposMaquina clientes={clientes} modelos={modelos} clienteId={clientes.find((c) => c.id === cliente)?.id} />
        <div className="flex justify-end">
          <BotonEnviar enviando="Guardando…">Dar de alta</BotonEnviar>
        </div>
      </form>
    </div>
  );
}
