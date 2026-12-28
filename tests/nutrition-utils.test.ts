import test from 'node:test';
import assert from 'node:assert/strict';
import {
  COLORES_VDR,
  migrarMapaNutrientesLegacy,
  NOMBRE_SODIO,
} from '../src/app/data/nutrients.data';
import {
  calcularCoberturaNutrientes,
  calcularDesgloseEpaDha,
  calcularEdadDesdeTexto,
  calcularTotalesComida,
  convertir,
  desglosesEpaDhaIguales,
  dividirNombrePerfil,
  evaluarMetaOLimite,
  formatearDesgloseEpaDhaDetalle,
  formatearDesgloseEpaDhaReporte,
  formatearDesgloseEpaDhaTabla,
  soloLetras,
} from '../src/app/utils/nutrition.utils';

test('calcularEdadDesdeTexto parses valid DD/MM/YYYY dates and rejects invalid calendar dates', () => {
  const today = new Date();
  const pastYear = today.getFullYear() - 29;
  assert.equal(calcularEdadDesdeTexto(`01/01/${pastYear}`), 29);

  // Impossible calendar rollover dates & future years must yield null
  assert.equal(calcularEdadDesdeTexto('29/02/2023'), null);
  assert.equal(calcularEdadDesdeTexto('31/04/2020'), null);
  assert.equal(calcularEdadDesdeTexto('14/13/1997'), null);
  assert.equal(calcularEdadDesdeTexto('1997-01-14'), null);
  assert.equal(calcularEdadDesdeTexto(`01/01/${today.getFullYear() + 2}`), null);
});

test('soloLetras keeps Unicode letters and spaces while stripping digits and symbols', () => {
  assert.equal(soloLetras('Ana Sofía 2026!'), 'Ana Sofía ');
  assert.equal(soloLetras('Beto-🥗'), 'Beto');
  assert.equal(soloLetras('__proto__'), 'proto');
});

test('dividirNombrePerfil splits first name and surname onto separate parts cleanly', () => {
  assert.deepEqual(dividirNombrePerfil('Alejandro Díaz'), {
    nombrePrincipal: 'Alejandro',
    apellido: 'Díaz',
  });
  assert.deepEqual(dividirNombrePerfil('  Agustín   Díaz  '), {
    nombrePrincipal: 'Agustín',
    apellido: 'Díaz',
  });
  assert.deepEqual(dividirNombrePerfil('Ana María Gómez'), {
    nombrePrincipal: 'Ana',
    apellido: 'María Gómez',
  });
  assert.deepEqual(dividirNombrePerfil('Valentina'), {
    nombrePrincipal: 'Valentina',
    apellido: '',
  });
  assert.deepEqual(dividirNombrePerfil('123!'), {
    nombrePrincipal: '',
    apellido: '',
  });
});

test('convertir transforms metric mass/energy/volume units accurately', () => {
  assert.equal(convertir(1000, 'mg', 'g'), 1);
  assert.equal(convertir(1, 'g', 'mg'), 1000);
  assert.ok(Math.abs(convertir(100, 'kcal', 'kJ') - 418.4) < 1e-9);
  assert.equal(convertir(500, 'ml', 'L', 'Agua'), 0.5);
});

test('calcularTotalesComida derives solidos_totales dynamically as peso minus water', () => {
  const totales = calcularTotalesComida([
    {
      peso: 200,
      alimento: {
        nombre: 'Arroz cocido',
        composicion: {
          Energía: 130,
          Agua: 68.4,
          Proteínas: 2.7,
        },
      },
    },
  ]);

  assert.equal(totales['Energía'], 260);
  assert.equal(totales['Agua'], 136.8);
  assert.ok(Math.abs((totales['Sólidos totales'] ?? 0) - 63.2) < 0.001);
});

test('evaluarMetaOLimite enforces clinical zero-limit alerts and VDR targets', () => {
  const exceededZero = evaluarMetaOLimite(0.5, 0, 25, false, true);
  assert.equal(exceededZero.color, COLORES_VDR.rojo);
  assert.equal(exceededZero.porcTxt, 'Excedido');
  assert.equal(exceededZero.icono, '❌');

  const safeZero = evaluarMetaOLimite(0, 0, 25, false, true);
  assert.equal(safeZero.color, COLORES_VDR.verde);
  assert.equal(safeZero.porcTxt, '0.0%');
  assert.equal(safeZero.icono, '✔️');
});

test('evaluarMetaOLimite treats Sodium (Na) as healthy dual-band AI-CDRR instead of deficit red', () => {
  // Consumo diario bajo (600 mg frente a AI 1500 mg = 40.0%) -> verde, sin rojo de déficit
  const bajoSaludable = evaluarMetaOLimite(600, 1500, 100, true, false, NOMBRE_SODIO, 2300);
  assert.equal(bajoSaludable.color, COLORES_VDR.verde);
  assert.equal(bajoSaludable.porcTxt, '40.0%');
  assert.equal(bajoSaludable.icono, '✔️');

  // Dentro de banda AI-CDRR (1800 mg -> 120% AI, <= 90% de 2300 = 2070 mg) -> verde
  const dentroBanda = evaluarMetaOLimite(1800, 1500, 100, true, false, NOMBRE_SODIO, 2300);
  assert.equal(dentroBanda.color, COLORES_VDR.verde);
  assert.equal(dentroBanda.porcTxt, '120.0%');

  // Acercándose al techo CDRR (2150 mg entre 90% y 100% de 2300 mg) -> amarillo
  const cercaCdrr = evaluarMetaOLimite(2150, 1500, 100, true, false, NOMBRE_SODIO, 2300);
  assert.equal(cercaCdrr.color, COLORES_VDR.amarillo);
  assert.equal(cercaCdrr.icono, '❗');

  // Excediendo techo CDRR (> 2300 mg) -> rojo
  const excesoCdrr = evaluarMetaOLimite(2450, 1500, 100, true, false, NOMBRE_SODIO, 2300);
  assert.equal(excesoCdrr.color, COLORES_VDR.rojo);
  assert.equal(excesoCdrr.icono, '❌');

  // Comida individual (Desayuno 25% -> techo escalado = 575 mg): 600 mg excede tramo
  const excesoComida = evaluarMetaOLimite(600, 1500, 25, false, false, NOMBRE_SODIO, 2300);
  assert.equal(excesoComida.color, COLORES_VDR.rojo);
});

test('migrarMapaNutrientesLegacy merges 70-nutrient pairs, drops pruned keys, and avoids double counting', () => {
  const legado = JSON.parse(
    '{"Metionina":250,"Cisteína":150,"epa":80,"dha":120,"Colesterol":300,"Purinas":40,"Energía":2000,"__proto__":99}',
  ) as Record<string, number>;
  const migrado = migrarMapaNutrientesLegacy(legado);

  assert.equal(migrado['Metionina + Cisteína'], 400);
  assert.equal(migrado['EPA + DHA'], 200);
  assert.equal(migrado['Energía'], 2000);
  assert.equal(Object.hasOwn(migrado, 'Colesterol'), false);
  assert.equal(Object.hasOwn(migrado, 'Purinas'), false);
  assert.equal(Object.hasOwn(migrado, '__proto__'), false);

  // Si ya viene la clave fusionada canónica, no suma encima las legadas
  const mixto = migrarMapaNutrientesLegacy({
    'Metionina + Cisteína': 450,
    Metionina: 250,
    Cisteína: 150,
  });
  assert.equal(mixto['Metionina + Cisteína'], 450);
});

test('calcularCoberturaNutrientes distinguishes verified zero, partial coverage, manual entries, and unmeasured sin_datos', () => {
  const cobVacia = calcularCoberturaNutrientes([]);
  assert.equal(cobVacia['Molibdeno (Mo)'].estado, 'sin_datos');
  assert.equal(cobVacia['Molibdeno (Mo)'].total, 0);

  const cobMixta = calcularCoberturaNutrientes([
    {
      peso: 100,
      alimento: {
        nombre: 'Arroz blanco cocido',
        composicion: { Energía: 130, Agua: 68.4, 'Vitamina C': 0, Hierro: 0.2 },
      },
    },
    {
      peso: 100,
      alimento: {
        nombre: 'Avena arrollada',
        composicion: { Energía: 389, Agua: 8.2, 'Vitamina C': 0, 'Molibdeno (Mo)': 160.4 },
      },
    },
    {
      peso: 100,
      alimento: {
        nombre: 'Vitamina B12 (cobalamina)',
        unidad: 'µg',
        esManual: true,
        composicion: { 'Vitamina B12 (cobalamina)': 2.4 },
      },
    },
  ]);

  assert.equal(cobMixta['Energía'].estado, 'completo');
  assert.equal(cobMixta['Energía'].medidos, 2);
  assert.equal(cobMixta['Energía'].total, 2);

  assert.equal(cobMixta['Vitamina C'].estado, 'completo');
  assert.equal(cobMixta['Vitamina C'].medidos, 2);

  assert.equal(cobMixta['Sólidos totales'].estado, 'completo');
  assert.equal(cobMixta['Sólidos totales'].medidos, 2);

  assert.equal(cobMixta['Molibdeno (Mo)'].estado, 'parcial');
  assert.equal(cobMixta['Molibdeno (Mo)'].medidos, 1);
  assert.equal(cobMixta['Molibdeno (Mo)'].total, 2);
  assert.equal(cobMixta['Molibdeno (Mo)'].tieneManual, false);

  assert.equal(cobMixta['Vitamina B12 (cobalamina)'].estado, 'parcial');
  assert.equal(cobMixta['Vitamina B12 (cobalamina)'].medidos, 0);
  assert.equal(cobMixta['Vitamina B12 (cobalamina)'].tieneManual, true);

  assert.equal(cobMixta['Cloruro (Cl)'].estado, 'sin_datos');
  assert.equal(cobMixta['Cloruro (Cl)'].medidos, 0);
  assert.equal(cobMixta['Cloruro (Cl)'].total, 2);

  const soloManual = calcularCoberturaNutrientes([
    {
      peso: 100,
      alimento: {
        nombre: 'Agua manual',
        unidad: 'ml',
        esManual: true,
        composicion: { Agua: 250 },
      },
    },
  ]);
  assert.equal(soloManual['Agua'].estado, 'completo');
  assert.equal(soloManual['Agua'].tieneManual, true);
  assert.equal(soloManual['Molibdeno (Mo)'].estado, 'sin_datos');
});

test('desglosesEpaDhaIguales compares optional EPA/DHA subfraction records accurately', () => {
  assert.equal(desglosesEpaDhaIguales(undefined, undefined), true);
  assert.equal(desglosesEpaDhaIguales({ epa: 1200, dha: 0 }, undefined), false);
  assert.equal(desglosesEpaDhaIguales({ epa: 5, dha: 38 }, { epa: 5, dha: 38 }), true);
  assert.equal(desglosesEpaDhaIguales({ epa: 5, dha: 38 }, { epa: 5, dha: 39 }), false);
});

test('calcularDesgloseEpaDha and formatters separate EPA, DHA, and unsplit manual/custom totals', () => {
  // 100% EPA food (e.g. 10 g dried nori -> 120 mg EPA, 0 mg DHA)
  const noriSolo = calcularDesgloseEpaDha([
    {
      peso: 10,
      alimento: {
        nombre: 'Alga marina nori deshidratada',
        composicion: { 'EPA + DHA': 1200 },
        desgloseEpaDha: { epa: 1200, dha: 0 },
      },
    },
  ]);
  assert.equal(noriSolo.tieneDesglose, true);
  assert.equal(noriSolo.total, 120);
  assert.equal(noriSolo.epa, 120);
  assert.equal(noriSolo.dha, 0);
  assert.equal(noriSolo.sinDesglose, 0);
  assert.equal(formatearDesgloseEpaDhaTabla(noriSolo), 'EPA 120 · DHA 0 mg');
  assert.equal(formatearDesgloseEpaDhaReporte(noriSolo), 'EPA 120 mg · DHA 0 mg');
  assert.equal(
    formatearDesgloseEpaDhaDetalle(noriSolo),
    'Desglose verificado: EPA 120 mg (100%) · DHA 0 mg (0%).',
  );

  // Mixed catalog food (200 g boiled egg -> 10 mg EPA + 76 mg DHA) + manual supplement (200 mg unsplit)
  const mixtoConManual = calcularDesgloseEpaDha([
    {
      peso: 200,
      alimento: {
        nombre: 'Huevo entero cocido',
        composicion: { 'EPA + DHA': 43 },
        desgloseEpaDha: { epa: 5, dha: 38 },
      },
    },
    {
      peso: 100,
      alimento: {
        nombre: 'EPA + DHA',
        esManual: true,
        composicion: { 'EPA + DHA': 200 },
      },
    },
  ]);
  assert.equal(mixtoConManual.tieneDesglose, true);
  assert.equal(mixtoConManual.total, 286);
  assert.equal(mixtoConManual.epa, 10);
  assert.equal(mixtoConManual.dha, 76);
  assert.equal(mixtoConManual.sinDesglose, 200);
  assert.equal(
    formatearDesgloseEpaDhaTabla(mixtoConManual),
    'EPA 10 · DHA 76 · +200 sin desglose',
  );
  assert.equal(
    formatearDesgloseEpaDhaReporte(mixtoConManual),
    'EPA 10 mg · DHA 76 mg · +200 mg sin desglose',
  );
  assert.equal(
    formatearDesgloseEpaDhaDetalle(mixtoConManual),
    'Desglose verificado en alimentos: EPA 10 mg · DHA 76 mg (+200 mg sin desglose de registros manuales o alimentos sin separar).',
  );

  // Manual-only supplement returns null breakdown (no synthetic split)
  const soloManual = calcularDesgloseEpaDha([
    {
      peso: 100,
      alimento: {
        nombre: 'EPA + DHA',
        esManual: true,
        composicion: { 'EPA + DHA': 250 },
      },
    },
  ]);
  assert.equal(soloManual.tieneDesglose, false);
  assert.equal(soloManual.sinDesglose, 250);
  assert.equal(formatearDesgloseEpaDhaTabla(soloManual), null);
  assert.equal(formatearDesgloseEpaDhaReporte(soloManual), null);
  assert.equal(formatearDesgloseEpaDhaDetalle(soloManual), null);

  // Zero intake returns null breakdown
  const vacio = calcularDesgloseEpaDha([]);
  assert.equal(vacio.tieneDesglose, false);
  assert.equal(vacio.total, 0);
  assert.equal(formatearDesgloseEpaDhaTabla(vacio), null);
});


