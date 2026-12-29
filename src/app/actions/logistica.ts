"use server";

import { revalidatePath } from "@/lib/revalidar";
import { getUsuarioDeTercerizados } from "@/lib/session";
import { registrarIngreso } from "@/lib/data/logistica";

function revalidar() {
  revalidatePath("/tercerizados");
  revalidatePath("/stock", "layout");
  revalidatePath("/avance");
  revalidatePath("/centros-trabajo");
  revalidatePath("/gestion");
  revalidatePath("/taller");
}

export async function registrarIngresoAction(formData: FormData) {
  const usuario = await getUsuarioDeTercerizados();

  const piezaId = String(formData.get("piezaId") ?? "");
  const cantidad = Number(formData.get("cantidad"));
  const proveedorId = String(formData.get("proveedorId") ?? "") || undefined;
  const controlResultado = String(formData.get("controlResultado") ?? "");
  const observacion = String(formData.get("observacion") ?? "").trim();

  if (!piezaId || !Number.isFinite(cantidad) || cantidad <= 0) {
    throw new Error("Falta la pieza o la cantidad es inválida.");
  }
  if (controlResultado !== "ok" && controlResultado !== "no_ok") {
    throw new Error("Falta el resultado del control de calidad.");
  }

  await registrarIngreso({
    piezaId,
    cantidad,
    proveedorId,
    controlResultado,
    observacion: observacion || undefined,
    usuarioId: usuario.id,
  });
  revalidar();
}
