import { test } from "node:test";
import assert from "node:assert/strict";
import { costosPorItem, leerCampos, leerImporte, type CamposCosto } from "./costo-servicio";

const items = [
  { id: "a", nombre: "Leva", cantidad: 4, costo: null },
  { id: "b", nombre: "Riel", cantidad: 1, costo: null },
];
const campos = (c: Partial<CamposCosto>): CamposCosto => ({ porPieza: false, total: "", piezas: {}, moneda: "ARS", ...c });

test("importes escritos a mano", () => {
  assert.equal(leerImporte("1.250.000,50"), 1250000.5);
  assert.equal(leerImporte("1.250.000"), 1250000);
  assert.equal(leerImporte("$ 8000.5"), 8000.5);
  assert.equal(leerImporte("mil"), null);
  assert.equal(leerImporte("-3"), null);
});
test("sólo el total: queda en el remito, sin precio por pieza", () => {
  assert.deepEqual(leerCampos(campos({ total: "8.000" }), items), { total: 8000, porItem: null });
  assert.equal(leerCampos(campos({}), items), null);
  assert.ok("error" in leerCampos(campos({ total: "mil" }), items)!);
});
test("por pieza: el total es la suma y tienen que estar todas", () => {
  assert.deepEqual(leerCampos(campos({ porPieza: true, piezas: { a: "0,10", b: "0,20" } }), items), { total: 0.3, porItem: [{ id: "a", costo: 0.1 }, { id: "b", costo: 0.2 }] });
  assert.match((leerCampos(campos({ porPieza: true, piezas: { a: "100" } }), items) as { error: string }).error, /Falta el costo de Riel/);
  assert.equal(leerCampos(campos({ porPieza: true, piezas: { a: " " } }), items), null);
});
test("el costo de cada pieza nunca sale de dividir el total", () => {
  assert.equal(costosPorItem(items, 8000), null);
  assert.equal(costosPorItem([{ id: "a", costo: 5000 }, { id: "b", costo: null }], 8000), null);
  assert.deepEqual(costosPorItem([{ id: "a", costo: 5000 }, { id: "b", costo: 3000 }], 8000), new Map([["a", 5000], ["b", 3000]]));
  assert.equal(costosPorItem([{ id: "a", costo: 5000 }, { id: "b", costo: 3000 }], 9000), null);
  assert.deepEqual(costosPorItem([{ id: "a", costo: null }], 8000), new Map([["a", 8000]]));
  assert.equal(costosPorItem([{ id: "a", costo: null }], null), null);
  assert.deepEqual(costosPorItem(items, 0), new Map([["a", 0], ["b", 0]]));
});
