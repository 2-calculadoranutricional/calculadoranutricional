import test from 'node:test';
import assert from 'node:assert/strict';
import { formatearReporteNutricional } from '../src/app/utils/share-report.utils';
import { Alimento, ComidaItem, UsuarioPerfil } from '../src/app/models/nutrition.model';

const AVENA: Alimento = {
  nombre: 'Avena arrollada tradicional',
  unidad: 'g',
  composicion: {
    Agua: 8.2,
    Energía: 389,
    Proteínas: 16.9,
    Carbohidratos: 66.3,
    'Grasas totales': 6.9,
    'Fibra total': 10.6,
    'Sodio (Na)': 2,
    'Potasio (K)': 429,
    'Grasas saturadas': 1.2,
    'Omega 3 (ácido alfa-linolénico)': 0.11,
    'Omega 6 (ácido linoleico)': 2.42,
  },
};

const CABALLA: Alimento = {
  nombre: 'Caballa fresca',
  unidad: 'g',
  composicion: {
    Agua: 63.55,
    Energía: 205,
    Proteínas: 18.6,
    Carbohidratos: 0,
    'Grasas totales': 13.89,
    'EPA + DHA': 2299,
    'Vitamina C': 0,
    'Sodio (Na)': 90,
    'Potasio (K)': 314,
    'Grasas saturadas': 3.26,
  },
};

function crearPerfilPrueba(): UsuarioPerfil {
  return {
    nombre: 'Maria',
    nombreVisual: 'María 🙂',
    edad: 34,
    peso: 62,
    altura: 165,
    vdr: {
      Energía: 2000,
      Proteínas: 75,
      Carbohidratos: 250,
      'Grasas totales': 65,
      'Sólidos totales': 500,
      'Sodio (Na)': 1500,
      'Grasas saturadas': 20,
      'Grasas trans': 0,
    },
    distribucionVDR: {
      Desayuno: 25,
      Almuerzo: 25,
      Merienda: 25,
      Cena: 25,
      Total: 100,
    },
  };
}

test('formatearReporteNutricional total includes profile, foods, total weight, macro kcal split, clinical ratios and VDR targets', () => {
  const itemsPorComida: Record<string, ComidaItem[]> = {
    Desayuno: [{ alimento: AVENA, peso: 60 }],
    Almuerzo: [{ alimento: CABALLA, peso: 150 }],
    Merienda: [
      {
        alimento: {
          nombre: 'Vitamina B12 (cobalamina)',
          unidad: 'µg',
          esManual: true,
          displayManual: 'Vitamina B12 (cobalamina) 2.4 µg',
          composicion: { 'Vitamina B12 (cobalamina)': 2.4 },
        },
        peso: 100,
      },
    ],
    Cena: [],
  };

  const reporte = formatearReporteNutricional({
    comida: 'total',
    usuarioKey: 'Maria',
    ghostUserKey: 'Calculadora Nutricional',
    perfil: crearPerfilPrueba(),
    fecha: '2026-12-15',
    fechaHoy: '2026-12-15',
    itemsPorComida,
    vdr: crearPerfilPrueba().vdr,
    distribucionVDR: crearPerfilPrueba().distribucionVDR,
  });

  // Profile & date context
  assert.match(reporte, /Resultados Totales de María \(Hoy, 15 de diciembre · 2026-12-15\)/);
  assert.match(reporte, /Edad: 34 años/);
  assert.match(reporte, /Peso corporal: 62 kg \| Altura: 165 cm \| IMC: 22\.8 kg\/m²/);

  // Total food weight excludes synthetic peso:100 of manual items
  assert.match(reporte, /Peso total de alimentos: 210 g \(2 alimentos en 3 comidas \+ 1 registro manual\)/);
  assert.match(reporte, /Agua: 100\.25 g \| Sólidos totales: 109\.75 g/);

  // Meal & food breakdown
  assert.match(reporte, /• Desayuno — Peso: 60 g \| 233\.4 kcal/);
  assert.match(reporte, /- Avena arrollada tradicional: 60 g \(233\.4 kcal \| P: 10\.1 g \| C: 39\.8 g \| G: 4\.1 g\)/);
  assert.match(reporte, /• Almuerzo — Peso: 150 g \| 307\.5 kcal/);
  assert.match(reporte, /- Caballa fresca: 150 g \(307\.5 kcal \| P: 27\.9 g \| C: 0 g \| G: 20\.8 g\)/);
  assert.match(reporte, /• Merienda — Peso: 1 registro manual \| 0 kcal/);
  assert.match(reporte, /- \[Manual\] Vitamina B12 \(cobalamina\) 2\.4 µg/);

  // Clinical ratios & macro split
  assert.match(reporte, /Distribución calórica \(macros\): Proteínas .*Carbohidratos .*Grasas /);
  assert.match(reporte, /Proteína relativa: 0\.61 g\/kg\/día/);
  assert.match(reporte, /Omega 6 : Omega 3 = 22\.0 : 1 \| EPA \+ DHA: 3448\.5 mg/);
  assert.match(reporte, /Relación Sodio : Potasio \(Na:K\): 0\.19 : 1/);

  // Exact nutrient lines, targets, coverage & verified-zero vs unmeasured separation
  assert.match(reporte, /\[Peso Total\]/);
  assert.match(reporte, /\[Macronutrientes\]/);
  assert.match(reporte, /\[Micronutrientes\]/);
  assert.match(reporte, /\[Nutrientes no esenciales\]/);
  assert.match(reporte, /Sólidos totales: 109\.75 g \(21\.9%\) \[Meta: 500 g\]/);
  assert.match(reporte, /Sodio \(Na\): 136\.2 mg \(9\.1%\) \[AI: 1500 mg \| Límite CDRR: 2300 mg\]/);
  assert.match(reporte, /Fibra total: 6\.36 g \(-\) \[cobertura: 1\/2 alimentos\]/);
  assert.match(reporte, /Vitamina B12 \(cobalamina\): 2\.4 µg \(-\) \[solo manual; 2 alimentos sin dato\]/);
  assert.match(reporte, /Grasas trans: 0 g \(0\.0%\) \[Límite: 0 g\]/);
  assert.match(reporte, /Nutrientes esenciales con ingesta 0 \(comprobada\): .*Vitamina C/);
  assert.match(reporte, /Nutrientes esenciales sin datos medidos en los alimentos cargados \(no implica ingesta 0\): .*Molibdeno \(Mo\)/);
});

test('formatearReporteNutricional handles single meal and empty state without ghost name leak', () => {
  const reporte = formatearReporteNutricional({
    comida: 'Desayuno',
    usuarioKey: 'Calculadora Nutricional',
    ghostUserKey: 'Calculadora Nutricional',
    perfil: undefined,
    fecha: '2026-12-10',
    fechaHoy: '2026-12-15',
    itemsPorComida: { Desayuno: [] },
    vdr: {},
    distribucionVDR: { Desayuno: 25 },
  });

  assert.match(reporte, /🍽️ Desayuno \(Jueves, 10 de diciembre de 2026 · 2026-12-10\)/);
  assert.doesNotMatch(reporte, /Calculadora Nutricional/);
  assert.match(reporte, /Peso total de alimentos: 0 g \(sin alimentos registrados\)/);
  assert.match(reporte, /- Sin alimentos registrados\./);
  assert.doesNotMatch(reporte, /NaN|Infinity/);
});

test('formatearReporteNutricional prints verified EPA/DHA breakdown in summary and detailed lines', () => {
  const nori: Alimento = {
    nombre: 'Alga marina nori deshidratada',
    unidad: 'g',
    composicion: {
      Agua: 2.3,
      Energía: 297,
      Proteínas: 41.4,
      Carbohidratos: 44.3,
      'Grasas totales': 3.7,
      'EPA + DHA': 1200,
    },
    desgloseEpaDha: { epa: 1200, dha: 0 },
  };

  const reporteNori = formatearReporteNutricional({
    comida: 'Desayuno',
    usuarioKey: 'Maria',
    ghostUserKey: 'Calculadora Nutricional',
    perfil: crearPerfilPrueba(),
    fecha: '2026-12-16',
    fechaHoy: '2026-12-16',
    itemsPorComida: { Desayuno: [{ alimento: nori, peso: 10 }] },
    vdr: { 'EPA + DHA': 250 },
    distribucionVDR: { Desayuno: 25 },
  });

  assert.match(reporteNori, /EPA \+ DHA: 120 mg \(EPA 120 mg · DHA 0 mg\)/);
  assert.match(reporteNori, /EPA \+ DHA: 120 mg \(48\.0%\) \[Meta comida: 62\.5 mg\] \(EPA 120 mg · DHA 0 mg\)/);

  const reporteMixto = formatearReporteNutricional({
    comida: 'total',
    usuarioKey: 'Maria',
    ghostUserKey: 'Calculadora Nutricional',
    perfil: crearPerfilPrueba(),
    fecha: '2026-12-16',
    fechaHoy: '2026-12-16',
    itemsPorComida: {
      Desayuno: [
        { alimento: nori, peso: 10 },
        {
          alimento: {
            nombre: 'EPA + DHA',
            unidad: 'mg',
            esManual: true,
            composicion: { 'EPA + DHA': 150 },
          },
          peso: 100,
        },
      ],
      Almuerzo: [],
      Merienda: [],
      Cena: [],
    },
    vdr: { 'EPA + DHA': 250 },
    distribucionVDR: crearPerfilPrueba().distribucionVDR,
  });

  assert.match(reporteMixto, /EPA \+ DHA: 270 mg \(EPA 120 mg · DHA 0 mg · \+150 mg sin desglose\)/);
  assert.match(
    reporteMixto,
    /EPA \+ DHA: 270 mg \(108\.0%\) \[Meta: 250 mg\] \(EPA 120 mg · DHA 0 mg · \+150 mg sin desglose\)/,
  );
});

