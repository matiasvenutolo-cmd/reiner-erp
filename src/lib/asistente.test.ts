import { test } from "node:test";
import assert from "node:assert/strict";
import { hayPreguntas, resolverAsistente, textoPedido, type Eleccion, type ItemAsistente } from "./asistente";

const p = (id: string, x: Partial<ItemAsistente> = {}): ItemAsistente => ({
  id, codigo: id, conjuntoId: "c1", variante: null, grupoId: null, opcion: null, opcional: false, conjuntoOpcional: false, tamano: "ambos", instrumentacion: "ambas", ...x,
});
const maquina = (items: ItemAsistente[], e: Eleccion) => resolverAsistente(items, e, { conModelo: true, esMaquina: true });
const conjunto = (items: ItemAsistente[], e: Eleccion) => resolverAsistente(items, e, { conModelo: true, esMaquina: false });
const ids = (ps: ItemAsistente[]) => ps.map((x) => x.id);
const M = { tamano: "120", instrumentacion: "I" };

const BD = [p("fija"), p("B", { tamano: "124" }), p("D", { tamano: "120" }), p("celda", { instrumentacion: "I" }), p("reemplazo", { instrumentacion: "S" })];

test("con 120/124 e I/S elige solo lo que corresponde, sin preguntar nada más", () => {
  for (const [t, i, van] of [["120", "I", ["fija", "D", "celda"]], ["120", "S", ["fija", "D", "reemplazo"]], ["124", "I", ["fija", "B", "celda"]], ["124", "S", ["fija", "B", "reemplazo"]]] as const) {
    const r = maquina(BD, { tamano: t, instrumentacion: i });
    assert.deepEqual([ids(r.lleva), r.faltan], [van, 0]);
  }
});
test("en la máquina las dos preguntas generales van siempre", () => {
  const r = maquina([p("fija")], {});
  assert.deepEqual([r.preguntaTamano, r.preguntaInstrumentacion, r.faltan], [true, true, 2]);
});
test("un conjunto suelto pregunta sólo lo que cambia algo en él", () => {
  assert.equal(hayPreguntas(conjunto([p("fija")], {})), false);
  const r = conjunto([p("fija"), p("B", { tamano: "124" }), p("D", { tamano: "120" })], {});
  assert.deepEqual([r.preguntaTamano, r.preguntaInstrumentacion, r.faltan], [true, false, 1]);
  assert.deepEqual(ids(conjunto([p("B", { tamano: "124" }), p("D", { tamano: "120" })], { tamano: "124" }).lleva), ["B"]);
});
test("un grupo B/D se resuelve por Modelo y no se pregunta", () => {
  const items = [p("B", { tamano: "124", grupoId: "g" }), p("D", { tamano: "120", grupoId: "g" })];
  const r = maquina(items, M);
  assert.deepEqual([r.grupos.length, r.faltan, ids(r.lleva)], [0, 0, ["D"]]);
});
test("si después del Modelo queda más de una opción, se pregunta sólo por ésas", () => {
  const items = [p("B", { tamano: "124", grupoId: "g" }), p("D1", { tamano: "120", grupoId: "g" }), p("D2", { tamano: "120", grupoId: "g" })];
  const r = maquina(items, M);
  assert.deepEqual([r.grupos[0].opciones.map(ids), r.faltan], [[["D1"], ["D2"]], 1]);
  assert.deepEqual(ids(maquina(items, { ...M, grupos: { g_g: "D2" } }).lleva), ["D2"]);
  // Se había elegido para 120 y después se cambió a 124: queda la única que hay.
  assert.deepEqual(ids(maquina(items, { ...M, tamano: "124", grupos: { g_g: "D2" } }).lleva), ["B"]);
});
test("una opción de varias piezas sale entera si es de la otra versión", () => {
  const items = [p("D", { tamano: "120", grupoId: "g", opcion: "x" }), p("tornD", { grupoId: "g", opcion: "x" }), p("B", { tamano: "124", grupoId: "g", opcion: "y" }), p("tornB", { grupoId: "g", opcion: "y" })];
  assert.deepEqual(ids(maquina(items, M).lleva), ["D", "tornD"]);
  assert.deepEqual(ids(maquina(items, { ...M, tamano: "124" }).lleva), ["B", "tornB"]);
});
test("una opción que trae la pieza de 120 y la de 124 sirve para las dos", () => {
  const items = [p("D", { tamano: "120", grupoId: "g", opcion: "x" }), p("B", { tamano: "124", grupoId: "g", opcion: "x" }), p("torn", { grupoId: "g", opcion: "x" }), p("otra", { grupoId: "g" })];
  assert.deepEqual(maquina(items, M).grupos[0].opciones.map(ids), [["D", "torn"], ["otra"]]);
});
test("conjunto opcional: se pregunta si va; si no va, tampoco se pregunta lo de adentro", () => {
  const items = [p("fija"), p("x", { conjuntoId: "c2", conjuntoOpcional: true }), p("y1", { conjuntoId: "c2", conjuntoOpcional: true, grupoId: "k" }), p("y2", { conjuntoId: "c2", conjuntoOpcional: true, grupoId: "k" })];
  assert.deepEqual([maquina(items, M).conjuntosOpcionales, maquina(items, M).faltan], [["c2"], 1]);
  const no = maquina(items, { ...M, conjuntos: { c2: false } });
  assert.deepEqual([ids(no.lleva), no.faltan, no.grupos.length], [["fija"], 0, 0]);
  assert.equal(maquina(items, { ...M, conjuntos: { c2: true } }).faltan, 1);
  assert.deepEqual(ids(maquina(items, { ...M, conjuntos: { c2: true }, grupos: { g_k: "y2" } }).lleva), ["fija", "x", "y2"]);
  // Pedido suelto, el mismo conjunto no pregunta si va.
  assert.deepEqual(conjunto(items.slice(1), { grupos: { g_k: "y1" } }).conjuntosOpcionales, []);
});
test("un conjunto opcional que es todo de la otra versión no se pregunta", () => {
  assert.deepEqual(maquina([p("x", { conjuntoId: "c2", conjuntoOpcional: true, tamano: "124" })], M).conjuntosOpcionales, []);
});
test("piezas opcionales: sí o no", () => {
  const items = [p("fija"), p("opc", { opcional: true })];
  assert.equal(maquina(items, M).faltan, 1);
  assert.deepEqual(ids(maquina(items, { ...M, piezas: { opc: false } }).lleva), ["fija"]);
  assert.deepEqual(ids(maquina(items, { ...M, piezas: { opc: true } }).lleva), ["fija", "opc"]);
});
test("sin Modelo no se puede confirmar, salvo que la pieza no vaya", () => {
  const items = [p("fija"), p("sin", { tamano: null, instrumentacion: null }), p("opc", { opcional: true, tamano: null, instrumentacion: null })];
  assert.deepEqual(ids(maquina(items, { ...M, piezas: { opc: false } }).sinModelo), ["sin"]);
  assert.deepEqual(resolverAsistente(items, {}, { conModelo: false, esMaquina: true }).sinModelo, []);
});
test("avisa si se pide 124 y la máquina no tiene ninguna pieza de 124", () => {
  assert.deepEqual(maquina([p("fija"), p("D", { tamano: "120" })], { ...M, tamano: "124" }).sinPiezasPropias, ["124"]);
  assert.deepEqual(maquina(BD, { tamano: "124", instrumentacion: "S" }).sinPiezasPropias, []);
  assert.deepEqual(maquina([p("fija")], { tamano: "124", instrumentacion: "S" }).sinPiezasPropias, []);
});
test("nada se pierde: cada pieza va o queda afuera con su motivo", () => {
  const items = [...BD, p("opc", { opcional: true }), p("g1", { grupoId: "g" }), p("g2", { grupoId: "g" }), p("x", { conjuntoId: "c2", conjuntoOpcional: true })];
  const r = maquina(items, { ...M, piezas: { opc: false }, conjuntos: { c2: false }, grupos: { g_g: "g1" } });
  assert.equal(r.lleva.length + r.fuera.length, items.length);
  assert.deepEqual(r.fuera.map((f) => [f.pieza.id, f.motivo]), [["B", "modelo"], ["reemplazo", "modelo"], ["x", "conjunto"], ["g2", "opcion"], ["opc", "opcional"]]);
});
test("texto de lo pedido", () => {
  assert.equal(textoPedido({ tamano: "120", instrumentacion: "S" }), "120 · Sin instrumentar");
  assert.equal(textoPedido({ tamano: null, instrumentacion: null }), null);
});
