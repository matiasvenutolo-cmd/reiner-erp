/**
 * Comentarios 28/12 — la ficha de la pieza completa: se lee y se guarda de una vez (antes eran tres formularios y un
 * guardado por cada paso, y guardar uno borraba lo cargado en los otros).
 */
import { and, asc, eq, inArray, isNull, ne } from "drizzle-orm";
import { db } from "@/lib/db/client";
import { barraTipo, centroTrabajo, conjunto, conjuntoModelo, dispositivo, grupoSeleccion, operacion, pieza, proceso, proveedor } from "@/lib/db/schema";
import { aleacion, nombreBarra } from "@/lib/barra-texto";
import { comoTexto, compararPasos, esNuevo, firmaFicha, leerNumero, NOMBRE_CLASE, UNIDADES, type Ficha } from "@/lib/ficha-pieza";
import { textoModelo } from "@/lib/modelo-pieza";
import { leerModelo, normalizarCodigo, normalizarRevision, piezaConCodigo, REVISION, requiereModelo } from "./ingenieria";
import { getUsoDeOperacion, registrarCambioPieza } from "./maestros";
import { prepararCambio, tieneOrdenesLanzadas } from "./versiones";

export async function getFicha(piezaId: string): Promise<Ficha | null> {
  const [[p], pasos] = await Promise.all([db.select().from(pieza).where(eq(pieza.id, piezaId)), db.select().from(operacion).where(eq(operacion.piezaId, piezaId)).orderBy(asc(operacion.secuencia), asc(operacion.id))]);
  if (!p) return null;
  return {
    nombre: p.nombre,
    codigo: p.codigo,
    revision: p.revision ?? "",
    numeroPlano: p.numeroPlano ?? "",
    conjuntoId: p.conjuntoId,
    tamano: p.tamano ?? "",
    instrumentacion: p.instrumentacion ?? "",
    clase: p.clase,
    material: p.material ?? "",
    materialCantidad: comoTexto(p.materialCantidad),
    materialUnidad: p.materialUnidad ?? "",
    materialDeStock: p.materialDeStock,
    barraTipoId: p.barraTipoId ?? "",
    proveedorHabitualId: p.proveedorHabitualId ?? "",
    plazoCompraDias: comoTexto(p.plazoCompraDias),
    pasos: pasos.map((o) => ({
      id: o.id,
      procesoId: o.procesoId,
      centroTrabajoId: o.centroTrabajoId ?? "",
      descripcion: o.descripcion ?? "",
      dispositivoId: o.dispositivoId ?? "",
      ops: comoTexto(o.ops),
      setupMin: comoTexto(o.setupMin),
      minPorUnidad: comoTexto(o.minPorUnidad),
      proveedorId: o.proveedorId ?? "",
      plazoDias: comoTexto(o.plazoTercerizadoDias),
    })),
  };
}

/** Los conjuntos a los que puede pasar la pieza: los de su mismo modelo de máquina (PS o RD). */
export async function getConjuntosPosibles(conjuntoId: string): Promise<{ id: string; codigo: string; nombre: string }[]> {
  const modelos = (await db.select({ id: conjuntoModelo.modeloId }).from(conjuntoModelo).where(eq(conjuntoModelo.conjuntoId, conjuntoId))).map((m) => m.id);
  const campos = { id: conjunto.id, codigo: conjunto.codigo, nombre: conjunto.nombre };
  const filas = modelos.length
    ? await db.selectDistinct(campos).from(conjunto).innerJoin(conjuntoModelo, eq(conjuntoModelo.conjuntoId, conjunto.id)).where(inArray(conjuntoModelo.modeloId, modelos))
    : await db.select(campos).from(conjunto).where(eq(conjunto.id, conjuntoId));
  return filas.sort((a, b) => a.codigo.localeCompare(b.codigo, "es", { numeric: true }));
}

/**
 * Guarda la ficha. `vista` es la firma de lo que se abrió: si alguien la cambió mientras tanto, no se pisa.
 *
 * Cambiar el código o la versión deja guardada la versión anterior; cambiar el plano, el material, el tipo o la hoja de
 * ruta la guarda si hay órdenes lanzadas (siguen como se lanzaron hasta que Gestión decida). Completar un dato que
 * faltaba, corregir el nombre o los tiempos no es un cambio para las órdenes.
 */
export async function guardarFicha(piezaId: string, vista: string, f: Ficha, usuarioId: string): Promise<string[]> {
  const [[p], antes] = await Promise.all([db.select().from(pieza).where(eq(pieza.id, piezaId)), getFicha(piezaId)]);
  if (!p || !antes || p.versionDe) throw new Error("Elegí la versión vigente de la pieza.");
  if (firmaFicha(antes) !== vista) throw new Error("Otra persona cambió esta pieza mientras la editabas. Copiá lo que cargaste, recargá la página y volvé a guardarlo.");

  // ── Validar ──
  const nombre = f.nombre.trim().replace(/\s+/g, " ");
  if (!nombre) throw new Error("El nombre no puede quedar vacío.");
  const codigo = normalizarCodigo(f.codigo);
  if (!codigo) throw new Error("El código no puede quedar vacío.");
  const revision = normalizarRevision(f.revision) || null;
  if (revision && revision !== p.revision && !REVISION.test(revision)) throw new Error("La versión va con una letra y un número, por ejemplo A1, A2 o B1.");
  if (codigo !== p.codigo) {
    const otra = await piezaConCodigo(codigo, piezaId);
    if (otra) throw new Error(`El código ${otra.codigo} ya es de otra pieza (${otra.nombre}).`);
  }
  // Las piezas que ya venían sin Modelo se pueden corregir igual (el asistente lo pide al armar la orden); lo que no se puede es sacarlo o cargarlo a medias.
  const tocoModelo = f.tamano !== antes.tamano || f.instrumentacion !== antes.instrumentacion;
  const modelo = leerModelo(f, tocoModelo && (await requiereModelo(piezaId)));
  if (!(f.clase in NOMBRE_CLASE)) throw new Error("Elegí el tipo de pieza.");
  const [procesos, centros, dispositivos, conjuntos, proveedores, [barra]] = await Promise.all([
    db.select({ id: proceso.id, nombre: proceso.nombre, tipo: proceso.tipo }).from(proceso),
    db.select({ id: centroTrabajo.id, nombre: centroTrabajo.nombre }).from(centroTrabajo),
    db.select({ id: dispositivo.id, nombre: dispositivo.nombre }).from(dispositivo),
    getConjuntosPosibles(p.conjuntoId),
    db.select({ id: proveedor.id, nombre: proveedor.razonSocial }).from(proveedor),
    f.materialDeStock && f.barraTipoId ? db.select().from(barraTipo).where(eq(barraTipo.id, f.barraTipoId)) : Promise.resolve([undefined]),
  ]);
  if (f.materialDeStock && f.barraTipoId && !barra) throw new Error("Esa barra ya no está en la lista: elegí otra.");
  if (f.conjuntoId !== p.conjuntoId) {
    if (p.grupoId || p.variante) throw new Error("La pieza está en un grupo de selección: sacala del grupo antes de cambiarla de conjunto.");
    if (!conjuntos.some((c) => c.id === f.conjuntoId)) throw new Error("Elegí el conjunto.");
  }
  const materialCantidad = leerNumero(f.materialCantidad, barra ? "Largo por pieza" : "Cantidad por pieza");
  const materialUnidad = barra ? "mm" : f.materialUnidad || null;
  if (materialUnidad && materialUnidad !== p.materialUnidad && !UNIDADES.includes(materialUnidad)) throw new Error("Elegí la unidad de la materia prima.");
  if (materialCantidad != null && !materialUnidad) throw new Error("Elegí la unidad de la cantidad por pieza.");
  const existe = (lista: { id: string }[], id: string) => !id || lista.some((x) => x.id === id);
  if (!existe(proveedores, f.proveedorHabitualId)) throw new Error("Ese proveedor ya no existe.");
  const tipoProceso = new Map(procesos.map((x) => [x.id, x.tipo]));
  const idsAntes = new Set(antes.pasos.map((x) => x.id));
  if (new Set(f.pasos.map((x) => x.id)).size !== f.pasos.length || f.pasos.some((x) => !esNuevo(x) && !idsAntes.has(x.id))) throw new Error("La hoja de ruta cambió: recargá la página.");
  const pasos = f.pasos.map((x, i) => {
    const que = (campo: string) => `Paso ${i + 1}, ${campo}`;
    if (!tipoProceso.has(x.procesoId)) throw new Error(`${que("proceso")}: elegí uno de la lista.`);
    if (!existe(centros, x.centroTrabajoId) || !existe(dispositivos, x.dispositivoId) || !existe(proveedores, x.proveedorId)) throw new Error(`Paso ${i + 1}: uno de los datos elegidos ya no existe.`);
    return {
      id: x.id,
      procesoId: x.procesoId,
      centroTrabajoId: x.centroTrabajoId || null,
      descripcion: x.descripcion.trim() || null,
      dispositivoId: x.dispositivoId || null,
      ops: leerNumero(x.ops, que("OPS"), { entero: true }),
      setupMin: leerNumero(x.setupMin, que("setup"), { entero: true }),
      minPorUnidad: leerNumero(x.minPorUnidad, que("minutos por unidad")),
      proveedorId: x.proveedorId || null,
      plazoTercerizadoDias: leerNumero(x.plazoDias, que("plazo"), { entero: true, max: 9999 }),
      secuencia: i + 1,
    };
  });

  const nuevo = {
    nombre,
    codigo,
    revision,
    numeroPlano: f.numeroPlano.trim() || null,
    conjuntoId: f.conjuntoId,
    ...modelo,
    clase: f.clase,
    tipo: f.clase === "fabricada" ? ("fabricada" as const) : ("comprada" as const),
    material: barra ? nombreBarra(barra) : f.material.trim() || null,
    materialCantidad,
    materialUnidad,
    materialDeStock: f.materialDeStock,
    barraTipoId: barra?.id ?? null,
    proveedorHabitualId: f.proveedorHabitualId || null,
    plazoCompraDias: leerNumero(f.plazoCompraDias, "Plazo de compra", { entero: true, max: 9999 }),
  };

  // ── Comparar ──
  const nom = (lista: { id: string; nombre: string }[]) => (id: string) => lista.find((x) => x.id === id)?.nombre ?? id;
  const cantidad = (n: number | null, u: string | null) => (n == null ? null : `${comoTexto(n)} ${u ?? ""}`.trim());
  const siNo = (b: boolean) => (b ? "sí" : "no");
  // Elegir de qué barra sale es completar un dato, si es del mismo material que ya tenía cargado.
  const eligeBarra = !!barra && !p.barraTipoId && !!aleacion(p.material) && aleacion(p.material) === aleacion(nuevo.material);
  const campos: [campo: string, antes: string | null, ahora: string | null, cambiaOrdenes: boolean][] = [
    ["Nombre", p.nombre, nuevo.nombre, false],
    ["Código", p.codigo, nuevo.codigo, true],
    ["Versión", p.revision, nuevo.revision, true],
    ["Plano", p.numeroPlano, nuevo.numeroPlano, true],
    ["Conjunto", nom(conjuntos)(p.conjuntoId), nom(conjuntos)(nuevo.conjuntoId), false],
    ["Modelo", textoModelo(p), textoModelo(nuevo), false],
    ["Tipo", NOMBRE_CLASE[p.clase] ?? p.clase, NOMBRE_CLASE[nuevo.clase], true],
    ["Material", p.material, nuevo.material, !eligeBarra],
    ["Cantidad por pieza", cantidad(p.materialCantidad, p.materialUnidad), cantidad(nuevo.materialCantidad, nuevo.materialUnidad), !eligeBarra],
    ["Material de stock", siNo(p.materialDeStock), siNo(nuevo.materialDeStock), false],
    ["Proveedor habitual", p.proveedorHabitualId && nom(proveedores)(p.proveedorHabitualId), nuevo.proveedorHabitualId && nom(proveedores)(nuevo.proveedorHabitualId), false],
    ["Plazo de compra", comoTexto(p.plazoCompraDias), comoTexto(nuevo.plazoCompraDias), false],
  ];
  const cambiados = campos.filter(([, a, b]) => (a || "") !== (b || ""));
  const dePieza = cambiados.filter(([, a, , ordenes]) => ordenes && !!a);
  const delDato = cambiados.filter((c) => !dePieza.includes(c));
  const ruta = compararPasos(antes.pasos, f.pasos, { proceso: nom(procesos), centro: nom(centros), dispositivo: nom(dispositivos) });
  const otros = p.barraTipoId !== nuevo.barraTipoId || p.materialUnidad !== nuevo.materialUnidad || p.tamano !== nuevo.tamano || p.instrumentacion !== nuevo.instrumentacion;
  if (!cambiados.length && !otros && !ruta.hoja.length && !ruta.datos.length) return [];

  // ── Versión anterior ──
  const cambiaRuta = ruta.hoja.length > 0 && antes.pasos.length > 0;
  let op = (id: string) => id;
  if (dePieza.length || cambiaRuta) {
    const motivo = [...dePieza.map(([c, a, b]) => `${c.toLowerCase()} ${a} → ${b || "—"}`), ...(cambiaRuta ? ["hoja de ruta"] : [])].join(", ");
    // Sin órdenes lanzadas ni versión nueva no se copia nada: ahí un paso con trabajo registrado no se puede perder.
    const siempre = dePieza.some(([c]) => c === "Código" || c === "Versión");
    if (!siempre) await exigirPasosLibres([...ruta.quitados, ...ruta.otroProceso], piezaId);
    op = (await prepararCambio(piezaId, `Antes del cambio de ${motivo}`, { siempre })).op;
  }

  // ── Guardar ──
  const previos = new Map(antes.pasos.map((x) => [x.id, x]));
  await db.transaction(async (tx) => {
    // Dos piezas que compartían código (las viejas V1 y V2): la que recibe su propio código queda como opción de un grupo,
    // para que se siga eligiendo una sola. Cambia de código y pierde la marca juntos: (código, variante) es único.
    const separa = codigo !== p.codigo;
    await tx.update(pieza).set({ ...nuevo, claseSugerida: null, ...(separa ? { variante: null } : {}) }).where(eq(pieza.id, piezaId));
    // El nombre identifica a la pieza: corregirlo vale también para las órdenes que siguen con una versión anterior.
    if (nombre !== p.nombre) await tx.update(pieza).set({ nombre }).where(eq(pieza.versionDe, piezaId));
    if (separa) {
      const hermanas = await tx.select({ id: pieza.id, grupoId: pieza.grupoId }).from(pieza).where(and(eq(pieza.codigo, p.codigo), isNull(pieza.versionDe), ne(pieza.id, piezaId)));
      if (hermanas.length) {
        const grupoId = p.grupoId ?? hermanas.find((h) => h.grupoId)?.grupoId ?? (await tx.insert(grupoSeleccion).values({ conjuntoId: p.conjuntoId, nombre }).returning({ id: grupoSeleccion.id }))[0].id;
        await tx.update(pieza).set({ grupoId, opcion: null }).where(inArray(pieza.id, [piezaId, ...hermanas.map((h) => h.id)]));
        if (hermanas.length === 1) await tx.update(pieza).set({ variante: null }).where(eq(pieza.id, hermanas[0].id));
      }
    }
    if (ruta.quitados.length) await tx.delete(operacion).where(inArray(operacion.id, ruta.quitados.map(op)));
    for (const { id, ...datos } of pasos) {
      const x = previos.get(id);
      const tiempo = datos.setupMin != null || datos.minPorUnidad != null ? "definido" : null;
      if (!x) await tx.insert(operacion).values({ ...datos, id: `${piezaId}-op-${crypto.randomUUID().slice(0, 8)}`, piezaId, tiempoOrigen: tiempo });
      else {
        const cambioTiempo = leerNumero(x.setupMin, "") !== datos.setupMin || leerNumero(x.minPorUnidad, "") !== datos.minPorUnidad;
        await tx.update(operacion).set({ ...datos, ...(cambioTiempo ? { tiempoOrigen: tiempo } : {}) }).where(eq(operacion.id, op(id)));
      }
    }
  });

  // ── Historial y avisos a las órdenes ──
  const linea = (cs: typeof cambiados) => cs.map(([c, a, b]) => `${c}: ${a || "—"} → ${b || "—"}`).join(" · ");
  if (dePieza.length) await registrarCambioPieza(piezaId, usuarioId, linea(dePieza), { avisarOrdenes: true });
  if (delDato.length) await registrarCambioPieza(piezaId, usuarioId, linea(delDato));
  if (ruta.hoja.length) await registrarCambioPieza(piezaId, usuarioId, `Hoja de ruta: ${ruta.hoja.join(", ")}`, { avisarOrdenes: true });
  if (ruta.datos.length) await registrarCambioPieza(piezaId, usuarioId, `Tiempos y datos de los pasos: ${ruta.datos.join(", ")}`);
  return [...cambiados.map(([c]) => c.toLowerCase()), ...(!cambiados.length && otros ? ["datos de la pieza"] : []), ...(ruta.hoja.length ? ["hoja de ruta"] : []), ...(ruta.datos.length ? ["tiempos y datos de los pasos"] : [])];
}

/** Si no hay órdenes lanzadas (no se guarda una versión), un paso con trabajo, planificación o controles no se borra ni cambia de proceso. */
async function exigirPasosLibres(ids: string[], piezaId: string): Promise<void> {
  if (!ids.length || (await tieneOrdenesLanzadas(piezaId))) return;
  for (const id of ids) {
    const uso = await getUsoDeOperacion(id);
    if (uso.registros + uso.asignaciones + uso.controles > 0) throw new Error("Uno de los pasos que cambiaste ya tiene trabajo registrado: no se puede borrar ni cambiar de proceso. Agregá el paso correcto aparte.");
  }
}
