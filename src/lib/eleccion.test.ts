import { test } from "node:test";
import assert from "node:assert/strict";
import { gruposDeEleccion, opcionesDe, piezasFijas, textoOpciones, type ItemElegible } from "./eleccion";

const p = (id: string, x: Partial<ItemElegible> = {}): ItemElegible => ({ id, codigo: id, conjuntoId: "c1", variante: null, grupoId: null, opcion: null, opcional: false, conjuntoOpcional: false, ...x });

test("un grupo con una sola opción no se pregunta", () => {
  const items = [p("fija"), p("a", { grupoId: "g" }), p("b", { grupoId: "g" }), p("sola", { grupoId: "h" }), p("opc", { opcional: true }), p("x", { conjuntoOpcional: true })];
  assert.deepEqual(gruposDeEleccion(items).map(([k]) => k), ["g_g"]);
  assert.deepEqual(piezasFijas(items).map((x) => x.id), ["fija", "sola"]);
});
test("las variantes viejas V1/V2 se siguen eligiendo por código", () => {
  const v = [p("L", { codigo: "L", variante: "V1" }), p("L-V2", { codigo: "L", variante: "V2" })];
  assert.deepEqual(gruposDeEleccion(v).map(([k]) => k), ["c1__L"]);
});
test("una opción puede traer varias piezas", () => {
  const varias = [p("a1", { grupoId: "g", opcion: "x" }), p("b", { grupoId: "g" }), p("a2", { grupoId: "g", opcion: "x" })];
  assert.deepEqual(opcionesDe(varias).map((o) => o.map((x) => x.id)), [["a1", "a2"], ["b"]]);
  assert.equal(textoOpciones(varias), "a1 + a2 o b");
  const juntas = varias.filter((x) => x.opcion);
  assert.deepEqual(gruposDeEleccion(juntas), []);
  assert.deepEqual(piezasFijas(juntas).map((x) => x.id), ["a1", "a2"]);
});
