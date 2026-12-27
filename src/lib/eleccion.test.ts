import { test } from "node:test";
import assert from "node:assert/strict";
import { gruposDeEleccion, piezasFijas, resolverEleccion, type ItemElegible } from "./eleccion";

const p = (id: string, x: Partial<ItemElegible> = {}): ItemElegible => ({ id, codigo: id, conjuntoId: "c1", variante: null, grupoId: null, opcional: false, conjuntoOpcional: false, ...x });
const items = [
  p("fija"),
  p("a", { grupoId: "g" }),
  p("b", { grupoId: "g" }),
  p("sola", { grupoId: "h" }),
  p("opc", { opcional: true }),
  p("x", { conjuntoId: "c2", conjuntoOpcional: true }),
  p("y1", { conjuntoId: "c2", conjuntoOpcional: true, grupoId: "k" }),
  p("y2", { conjuntoId: "c2", conjuntoOpcional: true, grupoId: "k" }),
];
const elegir = (deGrupo: Record<string, string>, conj: string[] | null = [], opc: string[] = []) =>
  resolverEleccion(items, { deGrupo: (c) => deGrupo[c] ?? "", piezasOpcionales: new Set(opc), conjuntosOpcionales: conj && new Set(conj) });

test("un grupo con una sola opción no se pregunta", () => {
  assert.deepEqual(gruposDeEleccion(items).map(([k]) => k), ["g_g", "g_k"]);
  assert.deepEqual(piezasFijas(items).map((x) => x.id), ["fija", "sola"]);
});
test("sin elegir la opción de un grupo, avisa cuál falta", () => {
  assert.deepEqual(elegir({}).faltaElegir?.map((x) => x.id), ["a", "b"]);
});
test("deja una sola opción y saca el conjunto opcional entero, sin preguntar sus grupos", () => {
  assert.deepEqual(elegir({ g_g: "b" }), { fuera: ["x", "y1", "y2", "a", "opc"], faltaElegir: null });
});
test("si lleva el conjunto opcional, también se eligen sus grupos", () => {
  assert.deepEqual(elegir({ g_g: "a" }, ["c2"]).faltaElegir?.map((x) => x.id), ["y1", "y2"]);
  assert.deepEqual(elegir({ g_g: "a", g_k: "y2" }, ["c2"], ["opc"]).fuera, ["b", "y1"]);
});
test("pedir el conjunto suelto no lo deja afuera por ser opcional", () => {
  assert.deepEqual(elegir({ g_g: "a", g_k: "y1" }, null).fuera, ["b", "y2", "opc"]);
});
test("las variantes viejas V1/V2 se siguen eligiendo por código", () => {
  const v = [p("L", { codigo: "L", variante: "V1" }), p("L-V2", { codigo: "L", variante: "V2" })];
  assert.deepEqual(gruposDeEleccion(v).map(([k]) => k), ["c1__L"]);
});
