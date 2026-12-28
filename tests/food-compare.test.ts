import assert from 'node:assert/strict';
import test from 'node:test';
import { Alimento } from '../src/app/models/nutrition.model';
import {
  calcularComparacionAlimentos,
  filtrarFilasComparacion,
  formatearDiferencia,
  formatearNumeroComparacion,
  formatearTextoComparacion,
  normalizarPesoComparacion,
} from '../src/app/utils/food-compare.utils';

const NORI: Alimento = {
  id: 'alga_nori_deshidratada',
  nombre: 'Alga marina nori deshidratada',
  composicion: {
    Agua: 2.3,
    Energía: 297,
    Proteínas: 41.4,
    Carbohidratos: 44.3,
    'Grasas totales': 3.7,
    'Grasas saturadas': 0.55,
    'Fibra total': 36,
    'Sodio (Na)': 530,
    'Yodo (I)': 2100,
    'Vitamina B12 (cobalamina)': 56.7,
    'Vitamina D': 0,
    'EPA + DHA': 1200,
  },
  desgloseEpaDha: { epa: 1200, dha: 0 },
};

const WAKAME: Alimento = {
  id: 'alga_wakame_deshidratada',
  nombre: 'Alga marina wakame deshidratada',
  composicion: {
    Agua: 12.6,
    Energía: 138,
    Proteínas: 18,
    Carbohidratos: 41.8,
    'Grasas totales': 4,
    'Grasas saturadas': 0.4,
    'Sodio (Na)': 8600,
    'Yodo (I)': 10000,
    'Vitamina B12 (cobalamina)': 0,
    'EPA + DHA': 150,
  },
  desgloseEpaDha: { epa: 150, dha: 0 },
};

const LECHE_SIN_AGUA: Alimento = {
  id: 'leche_en_polvo_test',
  nombre: 'Leche en polvo test',
  composicion: {
    Energía: 508,
    Proteínas: 26,
    Carbohidratos: 40,
    'Grasas totales': 27,
    'Grasas saturadas': 12,
    'Sodio (Na)': 376,
    'Vitamina C': 100,
  },
};

test('normalizarPesoComparacion acepta comas, rechaza negativos y aplica límite máximo', () => {
  assert.equal(normalizarPesoComparacion('15,5'), 15.5);
  assert.equal(normalizarPesoComparacion(''), 0);
  assert.equal(normalizarPesoComparacion('-10', 50), 50);
  assert.equal(normalizarPesoComparacion('abc', 25), 25);
  assert.equal(normalizarPesoComparacion(2_000_000), 1_000_000);
});

test('calcularComparacionAlimentos escala por gramos, calcula Sólidos totales y desglose EPA+DHA', () => {
  const res = calcularComparacionAlimentos(
    { alimento: NORI, peso: 15 },
    { alimento: WAKAME, peso: 15 },
    {
      Energía: 2000,
      Proteínas: 50,
      'Yodo (I)': 150,
      'Vitamina B12 (cobalamina)': 2.4,
      'Fibra total': 38,
      'Sodio (Na)': 2300,
    },
  );

  assert.equal(res.pesoA, 15);
  assert.equal(res.pesoB, 15);

  const energia = res.filas.find((f) => f.id === 'energia')!;
  assert.equal(energia.valorA, 44.55);
  assert.equal(energia.valorB, 20.7);
  assert.equal(energia.diferencia, 23.85);
  assert.equal(energia.estado, 'mayor_a');

  const solidos = res.filas.find((f) => f.id === 'solidos_totales')!;
  assert.equal(solidos.valorA, 14.655);
  assert.equal(solidos.valorB, 13.11);

  const b12 = res.filas.find((f) => f.id === 'vitamina_b12')!;
  assert.equal(b12.estado, 'solo_a');
  assert.equal(b12.valorA, 8.505);
  assert.equal(b12.valorB, 0);

  const fibra = res.filas.find((f) => f.id === 'fibra_total')!;
  assert.equal(fibra.sinDatoB, true);
  assert.equal(fibra.valorB, null);
  assert.equal(fibra.diferencia, null);
  assert.equal(fibra.estado, 'solo_a');

  assert.deepEqual(res.epaDhaA, { total: 180, epa: 180, dha: 0 });
  assert.deepEqual(res.epaDhaB, { total: 22.5, epa: 22.5, dha: 0 });

  // Sodio y grasas saturadas nunca deben aparecer como destacados "ventaja"
  assert.equal(res.destacadosA.some((d) => d.id === 'sodio' || d.id === 'grasas_saturadas'), false);
  assert.equal(res.destacadosB.some((d) => d.id === 'sodio' || d.id === 'grasas_saturadas'), false);
});

test('omite Sólidos totales cuando el alimento no reporta Agua (Zero Fabrication)', () => {
  const res = calcularComparacionAlimentos(
    { alimento: LECHE_SIN_AGUA, peso: 25 },
    { alimento: NORI, peso: 25 },
  );

  const solidos = res.filas.find((f) => f.id === 'solidos_totales')!;
  assert.equal(solidos.valorA, null);
  assert.equal(solidos.sinDatoA, true);
  assert.notEqual(solidos.valorB, null);

  const vitD = res.filas.find((f) => f.id === 'vitamina_d')!;
  assert.equal(vitD.valorA, null); // Sin dato en leche
  assert.equal(vitD.valorB, 0); // 0 confirmado en nori
  assert.equal(vitD.estado, 'sin_datos');
});

test('ignora claves peligrosas de prototipo y filtra correctamente por categoría y búsqueda', () => {
  const malicioso = {
    id: 'malicioso',
    nombre: 'Alimento malicioso',
    composicion: JSON.parse('{"Energía":100,"__proto__":{"polluted":1},"constructor":999,"prototype":888}'),
  } as Alimento;

  const res = calcularComparacionAlimentos(
    { alimento: malicioso, peso: 100 },
    { alimento: WAKAME, peso: 100 },
  );
  assert.equal(({} as Record<string, unknown>)['polluted'], undefined);

  const soloA = filtrarFilasComparacion(res.filas, 'solo_a', '');
  assert.equal(soloA.length, 0);

  const sinDatos = filtrarFilasComparacion(res.filas, 'sin_datos', '');
  assert.ok(sinDatos.length > 0);

  const buscarYodo = filtrarFilasComparacion(res.filas, 'todos', 'yodo');
  assert.equal(buscarYodo.length, 1);
  assert.equal(buscarYodo[0].id, 'yodo');

  const texto = formatearTextoComparacion(res);
  assert.ok(texto.includes('Comparativa Nutricional'));
  assert.ok(texto.includes('Sin dato'));
  assert.equal(formatearNumeroComparacion(null), 'Sin dato');
  assert.equal(formatearDiferencia(null, 'g'), '—');
});
