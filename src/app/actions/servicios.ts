"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "@/lib/revalidar";
import { getUsuarioDeTercerizados } from "@/lib/session";
import { getMovimientoTercerizado, registrarVueltaTercerizado } from "@/lib/data/compras";
import { crearServicio, guardarCostoServicio, servicioDeRemito, validarCosto, type DatosCosto } from "@/lib/data/servicios";
import type { CostoPorItem, Moneda } from "@/lib/costo-servicio";

function revalidar() {
  for (const r of ["/tercerizados", "/remitos", "/compras", "/proveedores", "/stock", "/gestion", "/taller", "/proyectos"]) revalidatePath(r, "layout");
}
const motivo = (e: unknown) => (e instanceof Error ? e.message : "No se pudo guardar.");
type Resultado = { ok: true; texto: string } | { ok: false; error: string };

export type VueltaInput = {
  remitoId: string;
  piezas: { otPiezaId: string; operacionId: string; cantidad: number; control: "ok" | "no_ok" }[];
  proveedorId: string;
  observacion: string;
  /** null = todavía no se sabe: se carga después. */
  costo: { total: number; moneda: Moneda; porItem: CostoPorItem | null } | null;
};

/** Vuelta de un remito: qué piezas volvieron, con su control, y el costo del servicio si ya se sabe. */
export async function registrarVueltaAction(input: VueltaInput): Promise<Resultado> {
  try {
    const usuario = await getUsuarioDeTercerizados();
    if (!input.piezas.length) throw new Error("Marcá el control de al menos una pieza que volvió.");
    // Todo lo que se pueda rechazar se revisa antes de registrar la primera pieza.
    for (const p of input.piezas) {
      if (!Number.isInteger(p.cantidad) || p.cantidad <= 0) throw new Error("La cantidad que volvió tiene que ser un número entero mayor a cero.");
      if (p.control !== "ok" && p.control !== "no_ok") throw new Error("Falta el control de calidad.");
      const mov = await getMovimientoTercerizado(p.otPiezaId);
      if (!mov || mov.operacionId !== p.operacionId) throw new Error("Una de las piezas ya no está en este paso: actualizá la pantalla.");
      if (p.cantidad > mov.afuera) throw new Error(`Se enviaron ${mov.enviadas} y ya volvieron ${mov.recibidas}: como mucho pueden volver ${mov.afuera}.`);
    }
    if (input.costo) {
      validarCosto(input.costo);
      if (!input.proveedorId) throw new Error("Para cargar el costo, elegí el proveedor.");
      // El costo primero: si hay algo para corregir, la vuelta todavía no se registró.
      await guardarCostoServicio(await servicioDeRemito(input.remitoId, usuario.id), { ...input.costo, proveedorId: input.proveedorId }, usuario.id);
    }
    for (const p of input.piezas)
      await registrarVueltaTercerizado({
        otPiezaId: p.otPiezaId,
        operacionId: p.operacionId,
        cantidad: p.cantidad,
        proveedorId: input.proveedorId || undefined,
        controlResultado: p.control,
        observacion: input.observacion.trim() || undefined,
        usuarioId: usuario.id,
      });
    revalidar();
    return { ok: true, texto: input.costo ? "Vuelta registrada, con su costo." : "Vuelta registrada." };
  } catch (e) {
    return { ok: false, error: motivo(e) };
  }
}

/** El costo de un servicio, cargado después (o corregido). De un remito viejo se crea el servicio en el momento. */
export async function guardarCostoAction(input: { remitoId: string } & DatosCosto): Promise<Resultado> {
  try {
    const usuario = await getUsuarioDeTercerizados();
    validarCosto(input);
    if (!input.proveedorId) throw new Error("Elegí el proveedor.");
    await guardarCostoServicio(await servicioDeRemito(input.remitoId, usuario.id), input, usuario.id);
    revalidar();
    return { ok: true, texto: "Costo guardado." };
  } catch (e) {
    return { ok: false, error: motivo(e) };
  }
}

/** Pedir cotización antes de mandar: crea el servicio con esas piezas. A quien ve Compras le abre su ficha. */
export async function cotizarServicioAction(otPiezaIds: string[]): Promise<{ ok: false; error: string }> {
  let destino: string;
  try {
    const usuario = await getUsuarioDeTercerizados();
    const id = await crearServicio(otPiezaIds, usuario.id);
    destino = usuario.rol === "taller" ? `/tercerizados?ok=${encodeURIComponent("Servicio creado: Compras le carga las cotizaciones.")}` : `/compras/${id}?ok=${encodeURIComponent("Servicio creado. Cargá las cotizaciones que vayas recibiendo.")}`;
  } catch (e) {
    return { ok: false, error: motivo(e) };
  }
  revalidar();
  redirect(destino);
}
