import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/ui/PageHeader";
import { Aviso } from "@/components/ui/Aviso";
import { ConfirmarBoton } from "@/components/ui/ConfirmarBoton";
import { CargaInforme } from "@/components/servicio/CargaInforme";
import { HojaInforme } from "@/components/servicio/HojaInforme";
import { CompartirInforme } from "@/components/servicio/Compartir";
import { getInforme, getNombresUsuarios, getValoresAnteriores } from "@/lib/data/servicio";
import { getUsuarioActual } from "@/lib/session";
import { rutaCompartida } from "@/lib/servicio/enlace";
import { contarRespuestas, type Parte } from "@/lib/servicio/reglas";
import semilla from "@/lib/servicio/semilla.json";
import { eliminarBorradorAction, reabrirInformeAction } from "@/app/actions/servicio";

export default async function InformePage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ ok?: string; error?: string }> }) {
  const { id } = await params;
  const { ok, error } = await searchParams;
  const [inf, u] = await Promise.all([getInforme(id), getUsuarioActual()]);
  if (!inf) notFound();
  const baseFotos = process.env.BLOB_PUBLIC_BASE_URL ?? "";
  const conjuntos = Object.fromEntries(semilla.conjuntos.map((c) => [c.codigo, c.nombre]));
  const migas = [
    { href: "/servicio-tecnico/maquinas", label: "Parque instalado" },
    { href: `/servicio-tecnico/maquinas/${inf.maquinaId}`, label: inf.maquina.nombre },
    { label: `Informe ${inf.numero}` },
  ];

  if (inf.estado === "borrador") {
    const anteriores = await getValoresAnteriores(inf.maquinaId, inf.id);
    return (
      <div>
        <PageHeader
          titulo={`Informe ${inf.numero}`}
          migas={migas}
          acciones={
            <form action={eliminarBorradorAction}>
              <input type="hidden" name="id" value={inf.id} />
              <ConfirmarBoton className="btn-peligro btn-sm" mensaje={`¿Borrar el borrador ${inf.numero}? Se pierde todo lo cargado, fotos incluidas.`}>
                Borrar borrador
              </ConfirmarBoton>
            </form>
          }
        />
        {ok && <Aviso tipo="ok">{ok}</Aviso>}
        {error && <Aviso tipo="error">{error}</Aviso>}
        {inf.reaperturas.length > 0 && (
          <Aviso tipo="atencion">
            Reabierto: {inf.reaperturas.at(-1)!.motivo}. Corregilo y volvé a cerrarlo.
          </Aviso>
        )}
        <CargaInforme
          id={inf.id}
          numero={inf.numero}
          tipo={inf.tipo}
          tipoNombre={inf.tipoNombre}
          maquina={{ nombre: inf.maquina.nombre, clienteNombre: inf.maquina.clienteNombre, planta: inf.maquina.planta }}
          partes={inf.partes as Parte[]}
          items={inf.itemsDoc}
          ocultos={inf.ocultos as { id: string; texto: string; motivo: string }[]}
          inicial={{ datos: inf.datosDoc, estadoMaquina: inf.estadoMaquina, fecha: inf.fecha ?? "", tecnicoNombre: inf.tecnicoNombre, version: inf.version }}
          anteriores={anteriores}
          cuestionario={semilla.cuestionario}
          conjuntos={semilla.conjuntos}
          baseFotos={baseFotos}
        />
      </div>
    );
  }

  const c = contarRespuestas(inf.itemsDoc, inf.datosDoc.respuestas);
  const nombres = await getNombresUsuarios(inf.reaperturas.map((r) => r.usuarioId));
  return (
    <div>
      <PageHeader
        titulo={`Informe ${inf.numero} · ${inf.tipoNombre}`}
        migas={migas}
        acciones={
          <>
            <Link href={`/servicio-tecnico/informes/${inf.id}/imprimir`} className="btn">
              Descargar PDF
            </Link>
            <CompartirInforme ruta={rutaCompartida(inf.id)} numero={inf.numero} laboratorio={inf.maquina.clienteNombre} />
          </>
        }
      >
        <p className="text-sm text-foreground-muted -mt-1">
          {inf.historico ? "Cargado del informe en papel" : `Cerrado${inf.cerradoAt ? ` el ${inf.cerradoAt.toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })}` : ""}${inf.cerradoPorNombre ? ` por ${inf.cerradoPorNombre}` : ""}`}
          {c.total > 0 && ` · ${c.hechos} de ${c.total} ítems relevados`}
        </p>
      </PageHeader>
      {ok && <Aviso tipo="ok">{ok}</Aviso>}
      {error && <Aviso tipo="error">{error}</Aviso>}
      <Aviso tipo="info">
        «Descargar PDF» abre la hoja lista para imprimir: elegí «Guardar como PDF» o compartila desde el menú de impresión de la tablet. «Compartir link» manda un link que el laboratorio abre sin usuario.
      </Aviso>
      {inf.reaperturas.length > 0 && (
        <p className="text-xs text-foreground-muted mb-3">
          Reaperturas:{" "}
          {inf.reaperturas.map((r) => `${new Date(r.fecha).toLocaleDateString("es-AR", { timeZone: "America/Argentina/Buenos_Aires" })} · ${nombres[r.usuarioId] ?? r.usuarioId}: ${r.motivo}`).join(" — ")}
        </p>
      )}

      <div className="overflow-x-auto bg-surface-muted rounded-lg py-6">
        <HojaInforme inf={inf} baseFotos={baseFotos} cuestionario={semilla.cuestionario} conjuntos={conjuntos} />
      </div>

      {u.rol === "direccion" && !inf.historico && (
        <details className="mt-4">
          <summary className="text-sm text-accent cursor-pointer">Reabrir para corregir (dirección)</summary>
          <form action={reabrirInformeAction} className="tarjeta p-4 mt-2 flex flex-wrap items-end gap-2">
            <input type="hidden" name="id" value={inf.id} />
            <div className="flex-1 min-w-[16rem]">
              <label className="etiqueta" htmlFor="motivo">Por qué se reabre (queda registrado)</label>
              <input id="motivo" name="motivo" required className="input w-full" />
            </div>
            <ConfirmarBoton className="btn-secundario" mensaje="¿Reabrir el informe? Vuelve a borrador y sus pendientes abiertos se rearman al cerrarlo de nuevo.">
              Reabrir
            </ConfirmarBoton>
          </form>
        </details>
      )}
    </div>
  );
}
