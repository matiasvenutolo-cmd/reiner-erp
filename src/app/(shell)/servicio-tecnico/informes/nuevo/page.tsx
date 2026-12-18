import Link from "next/link";
import { PageHeader } from "@/components/ui/PageHeader";
import { Aviso, Vacio } from "@/components/ui/Aviso";
import { FormNuevoInforme } from "@/components/servicio/FormNuevoInforme";
import { getMaquinasParaElegir, getPlantilla, getTiposServicio } from "@/lib/data/servicio";
import { getUsuarioActual } from "@/lib/session";
import { hoyISO } from "@/lib/fecha";
import { crearInformeAction } from "@/app/actions/servicio";

export default async function NuevoInformePage({ searchParams }: { searchParams: Promise<{ maquina?: string; tipo?: string; error?: string }> }) {
  const { maquina, tipo, error } = await searchParams;
  const [maquinas, tipos, plantilla, u] = await Promise.all([getMaquinasParaElegir(), getTiposServicio(), getPlantilla(), getUsuarioActual()]);
  const m = maquinas.find((x) => x.id === maquina);
  const tipoInicial = tipos.find((t) => t.codigo === tipo)?.codigo ?? (m && (!m.tieneDiagnostico || !m.identificada) ? "diagnostico" : "mensual");

  return (
    <div className="max-w-3xl">
      <PageHeader titulo="Nuevo informe de servicio" descripcion="Elegí la máquina y el tipo de servicio: el sistema arma el informe con las partes y los ítems que corresponden." />
      {error && <Aviso tipo="error">{error}</Aviso>}
      {maquinas.length === 0 ? (
        <Vacio neutro accion={<Link href="/servicio-tecnico/maquinas/nueva" className="btn-texto">Dar de alta una máquina</Link>}>Primero hay que cargar la máquina.</Vacio>
      ) : (
        <FormNuevoInforme maquinas={maquinas} tipos={tipos} plantilla={plantilla} inicial={{ maquinaId: m?.id ?? "", tipo: tipoInicial, fecha: hoyISO(), tecnico: u.nombre }} accion={crearInformeAction} />
      )}
    </div>
  );
}
