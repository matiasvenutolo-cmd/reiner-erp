import { PageHeader } from "@/components/ui/PageHeader";
import { FormCliente } from "@/components/servicio/FormCliente";

export default function NuevoClientePage() {
  return (
    <div className="max-w-3xl">
      <PageHeader titulo="Nuevo cliente" migas={[{ href: "/servicio-tecnico/clientes", label: "Clientes" }, { label: "Nuevo cliente" }]} />
      <div className="tarjeta p-5">
        <FormCliente cancelar="/servicio-tecnico/clientes" />
      </div>
    </div>
  );
}
