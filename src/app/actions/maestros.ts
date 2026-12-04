"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "@/lib/revalidar";
import { getUsuarioDePlanta } from "@/lib/session";
import {
  actualizarMaterialPieza,
  actualizarRevisionPieza,
  actualizarNumeroPlanoPieza,
  actualizarDescripcionOperacion,
  actualizarProcesoOperacion,
  actualizarCentroOperacion,
  agregarOperacion,
  eliminarOperacion,
  moverOperacion,
  actualizarTipoPieza,
  actualizarStockMinimoPieza,
  crearNotaPieza,
  crearAdjuntoPieza,
  getAdjuntoPieza,
  eliminarAdjuntoPieza,
  getPieza,
  crearPiezaEnConjunto,
  actualizarCantidadEnConfiguracion,
  quitarPiezaDeConfiguracion,
  archivarPiezaEnConfiguracion,
  liberarTareasPorCambioDeCentro,
  centroEfectivoDeOperacion,
  nombreCentro,
  marcarAvisoRutaVisto,
  crearConjunto,
  renombrarConjunto,
  crearMaquinaCopiando,
  renombrarMaquina,
  restaurarPiezaEnConfiguracion,
  registrarCambioPieza,
  describirOperacion,
} from "@/lib/data/maestros";
import { subirAdjunto, eliminarAdjunto } from "@/lib/blob";
import { puedeEditarMaestros } from "@/lib/permisos";
import { entrarAlPlanSolas } from "@/lib/data/entrada-plan";
import { siguienteRevision } from "@/lib/revision";

/** Un rechazo esperable (ej. borrar un paso ya trabajado) vuelve a la ficha con el motivo, no a una pantalla de error. */
async function conErrorEnPieza(piezaId: string, fn: () => Promise<void>) {
  let error: string | null = null;
  try {
    await fn();
  } catch (e) {
    error = e instanceof Error ? e.message : "No se pudo guardar.";
  }
  if (error) redirect(`/maestros/pieza/${piezaId}?error=${encodeURIComponent(error)}`);
  revalidatePath(`/maestros/pieza/${piezaId}`);
  redirect(`/maestros/pieza/${piezaId}`); // limpia el mensaje de un intento anterior
}

/** Chequeo del lado del servidor: una server action se puede invocar aunque
 * la pantalla no muestre el formulario, así que ocultarlo no alcanza. */
async function exigirEditorMaestros() {
  const usuario = await getUsuarioDePlanta();
  if (!puedeEditarMaestros(usuario.rol)) throw new Error("No tenés permiso para modificar maestros.");
  return usuario;
}

/** Versiones (diciembre 2026): "Campo: antes → después" en el historial de la pieza, si cambió algo. */
async function anotarCambio(piezaId: string, usuarioId: string, campo: string, antes: string | null | undefined, despues: string | null | undefined) {
  if ((antes ?? "") === (despues ?? "")) return;
  await registrarCambioPieza(piezaId, usuarioId, `${campo}: ${antes || "—"} → ${despues || "—"}`);
}

export async function actualizarMaterialAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const material = String(formData.get("material") ?? "").trim();
  if (!piezaId) throw new Error("Falta la pieza.");

  const antes = await getPieza(piezaId);
  await actualizarMaterialPieza(piezaId, material);
  await anotarCambio(piezaId, u.id, "Material", antes?.material, material);
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function actualizarRevisionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const revision = String(formData.get("revision") ?? "").replace(/\s+/g, "").toUpperCase();
  if (!piezaId) throw new Error("Falta la pieza.");
  // Comentarios 03/12: la revisión es letra + número (A1, A2, B1…).
  if (revision && !/^[A-Z]\d+$/.test(revision)) redirect(`/maestros/pieza/${piezaId}?error=${encodeURIComponent("La revisión va con una letra y un número, por ejemplo A1, A2 o B1.")}`);

  const antes = await getPieza(piezaId);
  await actualizarRevisionPieza(piezaId, revision);
  await anotarCambio(piezaId, u.id, "Revisión", antes?.revision, revision);
  // Con plano y revisión, las piezas de órdenes activas que sólo esperaban eso entran solas al plan.
  await entrarAlPlanSolas({ piezaId }, (await exigirEditorMaestros()).id);
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function actualizarNumeroPlanoAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const numeroPlano = String(formData.get("numeroPlano") ?? "").trim();
  if (!piezaId) throw new Error("Falta la pieza.");

  const antes = await getPieza(piezaId);
  await actualizarNumeroPlanoPieza(piezaId, numeroPlano);
  await anotarCambio(piezaId, u.id, "Plano", antes?.numeroPlano, numeroPlano);
  // Con plano y revisión, las piezas de órdenes activas que sólo esperaban eso entran solas al plan.
  await entrarAlPlanSolas({ piezaId }, (await exigirEditorMaestros()).id);
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function actualizarTipoPiezaAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const tipo = String(formData.get("tipo") ?? "");
  if (!piezaId || (tipo !== "fabricada" && tipo !== "comprada")) throw new Error("Datos inválidos.");

  const antes = await getPieza(piezaId);
  await actualizarTipoPieza(piezaId, tipo);
  const nombre = (t?: string | null) => (t === "comprada" ? "se compra" : t ? "se fabrica" : null);
  await anotarCambio(piezaId, u.id, "Tipo", nombre(antes?.tipo), nombre(tipo));
  revalidatePath(`/maestros/pieza/${piezaId}`);
  // Se revalida todo el árbol de Maestros: una pieza puede aparecer en más
  // de una máquina/conjunto (compra/fabricación es un atributo de la pieza,
  // no de dónde se la ve — ver `getResumenConjuntosDeConfiguracion`).
  revalidatePath("/maestros", "layout");
}

export async function actualizarStockMinimoAction(formData: FormData) {
  await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const stockMinimo = Number(formData.get("stockMinimo"));
  if (!piezaId || !Number.isFinite(stockMinimo) || stockMinimo < 0) throw new Error("Datos inválidos.");

  await actualizarStockMinimoPieza(piezaId, stockMinimo);
  revalidatePath(`/maestros/pieza/${piezaId}`);
  revalidatePath("/stock");
}

export async function actualizarDescripcionOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const operacionId = String(formData.get("operacionId") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  const descripcion = String(formData.get("descripcion") ?? "").trim();
  if (!operacionId || !piezaId) throw new Error("Falta la operación.");

  await actualizarDescripcionOperacion(operacionId, descripcion);
  await registrarCambioPieza(piezaId, u.id, `Hoja de ruta: descripción del ${await describirOperacion(operacionId)}${descripcion ? ` → «${descripcion}»` : " borrada"}`, { avisarOrdenes: true });
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function actualizarProcesoOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const operacionId = String(formData.get("operacionId") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  const procesoId = String(formData.get("procesoId") ?? "");
  if (!operacionId || !piezaId || !procesoId) throw new Error("Falta la operación o el proceso.");

  const antes = await describirOperacion(operacionId);
  const centroAntes = await centroEfectivoDeOperacion(operacionId);
  await conErrorEnPieza(piezaId, async () => {
    await actualizarProcesoOperacion(operacionId, procesoId);
    // Comentarios 03/12: si con el proceso nuevo el paso cambia de centro, lo asignado que no empezó queda libre.
    const liberadas = (await centroEfectivoDeOperacion(operacionId)) !== centroAntes ? await liberarTareasPorCambioDeCentro(operacionId) : 0;
    await registrarCambioPieza(
      piezaId,
      u.id,
      `Hoja de ruta: ${antes} → ${(await describirOperacion(operacionId)).replace(/^paso \d+ · /, "")}${liberadas ? ` (${liberadas === 1 ? "la tarea asignada quedó" : `${liberadas} tareas asignadas quedaron`} sin asignar en el centro nuevo)` : ""}`,
      { avisarOrdenes: true },
    );
  });
}

export async function actualizarCentroOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const operacionId = String(formData.get("operacionId") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  const centroTrabajoId = String(formData.get("centroTrabajoId") ?? "") || null;
  if (!operacionId || !piezaId) throw new Error("Falta la operación.");

  const centroAntes = await centroEfectivoDeOperacion(operacionId);
  await actualizarCentroOperacion(operacionId, centroTrabajoId);
  // Comentarios 03/12: lo asignado que no empezó queda sin asignar, para que lo tome el centro nuevo.
  const liberadas = (await centroEfectivoDeOperacion(operacionId)) !== centroAntes ? await liberarTareasPorCambioDeCentro(operacionId) : 0;
  await registrarCambioPieza(
    piezaId,
    u.id,
    `Hoja de ruta: centro del ${await describirOperacion(operacionId)} → ${(await nombreCentro(centroTrabajoId)) ?? "el del proceso"}${liberadas ? ` (${liberadas === 1 ? "la tarea asignada quedó" : `${liberadas} tareas asignadas quedaron`} sin asignar en el centro nuevo)` : ""}`,
    { avisarOrdenes: true },
  );
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function agregarOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const procesoId = String(formData.get("procesoId") ?? "");
  if (!piezaId || !procesoId) throw new Error("Elegí un proceso.");

  const nueva = await agregarOperacion({ piezaId, procesoId });
  await registrarCambioPieza(piezaId, u.id, `Hoja de ruta: paso agregado (${await describirOperacion(nueva)})`, { avisarOrdenes: true });
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function eliminarOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const operacionId = String(formData.get("operacionId") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  if (!operacionId || !piezaId) throw new Error("Falta la operación.");

  const antes = await describirOperacion(operacionId);
  await conErrorEnPieza(piezaId, async () => {
    await eliminarOperacion(operacionId);
    await registrarCambioPieza(piezaId, u.id, `Hoja de ruta: paso eliminado (${antes})`, { avisarOrdenes: true });
  });
}

export async function moverOperacionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const operacionId = String(formData.get("operacionId") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  const direccion = String(formData.get("direccion") ?? "");
  if (!operacionId || !piezaId || (direccion !== "arriba" && direccion !== "abajo")) throw new Error("Datos inválidos.");

  const antes = await describirOperacion(operacionId);
  await moverOperacion(operacionId, direccion);
  await registrarCambioPieza(piezaId, u.id, `Hoja de ruta: ${antes} movido ${direccion === "arriba" ? "antes" : "después"} (ahora ${(await describirOperacion(operacionId)).split(" · ")[0]})`, { avisarOrdenes: true });
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function crearNotaPiezaAction(formData: FormData) {
  const usuario = await getUsuarioDePlanta();
  const piezaId = String(formData.get("piezaId") ?? "");
  const tipo = String(formData.get("tipo") ?? "");
  const texto = String(formData.get("texto") ?? "").trim();

  if (!piezaId || (tipo !== "ingenieria" && tipo !== "produccion") || !texto) {
    throw new Error("Faltan datos: tipo de nota y texto.");
  }

  await crearNotaPieza({ piezaId, tipo, texto, usuarioId: usuario.id });
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

const TAMANO_MAXIMO_ADJUNTO = 15 * 1024 * 1024; // 15 MB — de sobra para un plano o una foto de celular

export async function subirAdjuntoPiezaAction(formData: FormData) {
  const usuario = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const tipo = String(formData.get("tipo") ?? "");
  const archivo = formData.get("archivo");

  if (!piezaId || (tipo !== "plano" && tipo !== "foto")) throw new Error("Datos inválidos.");
  if (!(archivo instanceof File) || archivo.size === 0) throw new Error("Elegí un archivo.");
  if (archivo.size > TAMANO_MAXIMO_ADJUNTO) throw new Error("El archivo no puede superar los 15 MB.");

  const { pathname } = await subirAdjunto(`piezas/${piezaId}`, archivo.name, archivo);
  await crearAdjuntoPieza({ piezaId, tipo, nombreArchivo: archivo.name, pathname, usuarioId: usuario.id });
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

export async function eliminarAdjuntoPiezaAction(formData: FormData) {
  await exigirEditorMaestros();
  const id = String(formData.get("id") ?? "");
  const piezaId = String(formData.get("piezaId") ?? "");
  if (!id || !piezaId) throw new Error("Falta el adjunto.");

  const adjunto = await getAdjuntoPieza(id);
  if (!adjunto) return;

  await eliminarAdjunto(adjunto.pathname);
  await eliminarAdjuntoPieza(id);
  revalidatePath(`/maestros/pieza/${piezaId}`);
}

// ── Alta de piezas en un conjunto (diciembre 2026) ──────────────────────────

/** "+ Agregar pieza" desde Ingeniería → máquina → conjunto. Deja la pieza lista para cargarle la hoja de ruta. */
export async function crearPiezaEnConjuntoAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const configuracionId = String(formData.get("configuracionId") ?? "");
  const conjuntoId = String(formData.get("conjuntoId") ?? "");
  const volver = `/maestros/${configuracionId}/${conjuntoId}`;
  const t = (k: string) => String(formData.get(k) ?? "").trim();
  const revision = t("revision").replace(/\s+/g, "").toUpperCase();
  if (revision && !/^[A-Z]\d+$/.test(revision)) redirect(`${volver}?error=${encodeURIComponent("La revisión va con una letra y un número, por ejemplo A1.")}`);
  let piezaId: string;
  try {
    const r = await crearPiezaEnConjunto(
      {
        codigo: t("codigo"),
        nombre: t("nombre"),
        tipo: t("tipo") === "comprada" ? "comprada" : "fabricada",
        cantidad: Number(t("cantidad") || "1"),
        material: t("material") || null,
        numeroPlano: t("numeroPlano") || null,
        revision: revision || null,
        conjuntoId,
        configuracionId,
      },
      u.id,
    );
    piezaId = r.piezaId;
  } catch (e) {
    redirect(`${volver}?error=${encodeURIComponent(e instanceof Error ? e.message : "No se pudo agregar la pieza.")}`);
  }
  revalidatePath("/maestros", "layout");
  redirect(`/maestros/pieza/${encodeURIComponent(piezaId)}?ok=${encodeURIComponent("Pieza agregada. Cargale la hoja de ruta: los pasos, con sus centros y tiempos.")}`);
}

export async function actualizarCantidadEnConfiguracionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const configuracionId = String(formData.get("configuracionId") ?? "");
  const conjuntoId = String(formData.get("conjuntoId") ?? "");
  const volver = `/maestros/${configuracionId}/${conjuntoId}`;
  let error: string | null = null;
  try {
    await actualizarCantidadEnConfiguracion(piezaId, configuracionId, Number(formData.get("cantidad")), u.id);
  } catch (e) {
    error = e instanceof Error ? e.message : "No se pudo guardar.";
  }
  revalidatePath("/maestros", "layout");
  redirect(error ? `${volver}?error=${encodeURIComponent(error)}` : volver);
}

export async function quitarPiezaDeConfiguracionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const configuracionId = String(formData.get("configuracionId") ?? "");
  const conjuntoId = String(formData.get("conjuntoId") ?? "");
  const volver = `/maestros/${configuracionId}/${conjuntoId}`;
  let error: string | null = null;
  try {
    await quitarPiezaDeConfiguracion(piezaId, configuracionId, u.id);
  } catch (e) {
    error = e instanceof Error ? e.message : "No se pudo quitar.";
  }
  revalidatePath("/maestros", "layout");
  redirect(error ? `${volver}?error=${encodeURIComponent(error)}` : `${volver}?ok=${encodeURIComponent("Pieza quitada de esta máquina. La pieza no se borra: queda con su historia.")}`);
}

/** Comentarios 03/12: archivar como versión anterior (reemplaza a "Quitar") y volverla a hacer vigente. */
export async function archivarPiezaEnConfiguracionAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const configuracionId = String(formData.get("configuracionId") ?? "");
  const conjuntoId = String(formData.get("conjuntoId") ?? "");
  const restaurar = formData.get("restaurar") === "1";
  if (restaurar) await restaurarPiezaEnConfiguracion(piezaId, configuracionId, u.id);
  else await archivarPiezaEnConfiguracion(piezaId, configuracionId, u.id);
  revalidatePath("/maestros", "layout");
  redirect(`/maestros/${configuracionId}/${conjuntoId}?ok=${encodeURIComponent(restaurar ? "La pieza vuelve a ser vigente en esta máquina." : "Pieza archivada como versión anterior: no entra en órdenes nuevas, se puede pedir como repuesto.")}`);
}

/**
 * Comentarios 03/12 — nueva versión de la pieza. Cambio de número (A1 → A2): no afecta a otras piezas del conjunto
 * (por ejemplo, un material distinto por proveedor). Cambio de letra (A2 → B1): afecta a otras piezas del conjunto.
 */
export async function nuevaVersionPiezaAction(formData: FormData) {
  const u = await exigirEditorMaestros();
  const piezaId = String(formData.get("piezaId") ?? "");
  const tipo = formData.get("tipo") === "letra" ? "letra" : "numero";
  const motivo = String(formData.get("motivo") ?? "").trim();
  const antes = await getPieza(piezaId);
  if (!antes) throw new Error("Pieza inexistente.");
  const volver = `/maestros/pieza/${piezaId}`;

  const actual = antes.revision ?? "";
  const nueva = siguienteRevision(actual, tipo);
  if (!nueva) redirect(`${volver}?error=${encodeURIComponent("La revisión ya está en la letra Z.")}`);

  await actualizarRevisionPieza(piezaId, nueva);
  const que = tipo === "letra" ? "cambio de letra: afecta a otras piezas del conjunto" : "cambio de número: no afecta a otras piezas del conjunto";
  await registrarCambioPieza(piezaId, u.id, `Nueva versión ${actual || "—"} → ${nueva} (${que})${motivo ? `: ${motivo}` : ""}`);
  revalidatePath("/maestros", "layout");
  redirect(
    `${volver}?ok=${encodeURIComponent(
      tipo === "letra"
        ? `Revisión ${nueva}. Como el cambio afecta a otras piezas del conjunto, revisá y subí también la versión de esas piezas.`
        : `Revisión ${nueva}.`,
    )}`,
  );
}

// Comentarios 03/12: ingeniería crea y renombra conjuntos y máquinas.
const msj = (e: unknown, def: string) => encodeURIComponent(e instanceof Error ? e.message : def);

export async function crearConjuntoAction(formData: FormData) {
  await exigirEditorMaestros();
  const configuracionId = String(formData.get("configuracionId") ?? "");
  let id: string;
  try {
    id = await crearConjunto({ codigo: String(formData.get("codigo") ?? ""), nombre: String(formData.get("nombre") ?? ""), configuracionId });
  } catch (e) {
    redirect(`/maestros/${configuracionId}?error=${msj(e, "No se pudo crear el conjunto.")}`);
  }
  revalidatePath("/maestros", "layout");
  redirect(`/maestros/${configuracionId}/${id}?ok=${encodeURIComponent("Conjunto creado. Agregale sus piezas.")}`);
}

export async function renombrarConjuntoAction(formData: FormData) {
  await exigirEditorMaestros();
  const volver = String(formData.get("volver") ?? "/maestros");
  try {
    await renombrarConjunto(String(formData.get("conjuntoId") ?? ""), String(formData.get("nombre") ?? ""));
  } catch (e) {
    redirect(`${volver}?error=${msj(e, "No se pudo renombrar.")}`);
  }
  revalidatePath("/maestros", "layout");
  redirect(volver);
}

export async function crearMaquinaAction(formData: FormData) {
  await exigirEditorMaestros();
  let id: string;
  try {
    id = await crearMaquinaCopiando({ desdeId: String(formData.get("desdeId") ?? ""), codigo: String(formData.get("codigo") ?? ""), nombre: String(formData.get("nombre") ?? "") });
  } catch (e) {
    redirect(`/maestros?error=${msj(e, "No se pudo crear la máquina.")}`);
  }
  revalidatePath("/", "layout");
  redirect(`/maestros/${id}?ok=${encodeURIComponent("Máquina creada con las piezas de la que copiaste. Ajustá lo que cambia.")}`);
}

export async function renombrarMaquinaAction(formData: FormData) {
  await exigirEditorMaestros();
  const id = String(formData.get("configuracionId") ?? "");
  try {
    await renombrarMaquina(id, String(formData.get("nombre") ?? ""));
  } catch (e) {
    redirect(`/maestros/${id}?error=${msj(e, "No se pudo renombrar.")}`);
  }
  revalidatePath("/", "layout");
  redirect(`/maestros/${id}`);
}

/** Comentarios 03/12: «Entendido» en el aviso de cambio de hoja de ruta (Gestión o la pantalla de la orden). */
export async function marcarAvisoRutaVistoAction(formData: FormData) {
  const u = await getUsuarioDePlanta();
  await marcarAvisoRutaVisto(String(formData.get("id") ?? ""), u.id);
  const volver = String(formData.get("volver") ?? "/gestion");
  revalidatePath(volver);
  redirect(volver.startsWith("/") ? volver : "/gestion");
}
