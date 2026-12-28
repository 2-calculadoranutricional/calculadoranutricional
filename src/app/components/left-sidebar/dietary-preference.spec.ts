import { provideRouter } from '@angular/router';
import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import foodsJson from '../../../../public/assets/data/foods.json';
import { App } from '../../app';
import { parseFoodsJson } from '../../data/foods.data';
import { FoodsCatalog } from '../../services/foods-catalog';
import { NutritionStore } from '../../services/nutrition-store';
import { UiOverlay } from '../../services/ui-overlay';

const ALIMENTOS = parseFoodsJson(foodsJson);

describe('Preferencia dietética de perfil (Ninguno / Vegetariano / Vegano)', () => {
  beforeEach(async () => {
    vi.useFakeTimers();
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
      providers: [provideRouter([])],
    }).compileComponents();

    const foodsCatalog = TestBed.inject(FoodsCatalog);
    foodsCatalog.setAlimentos(ALIMENTOS);
  });

  afterEach(() => {
    vi.useRealTimers();
    localStorage.clear();
  });

  async function flush(fixture: ReturnType<typeof TestBed.createComponent<App>>): Promise<void> {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  function obtenerOpcionesCategoria(root: HTMLElement): string[] {
    const select = root.querySelector('#cat-Desayuno') as HTMLSelectElement | null;
    if (!select) return [];
    return Array.from(select.querySelectorAll('option')).map((opt) => opt.value);
  }

  async function obtenerNombresSugeridos(
    fixture: ReturnType<typeof TestBed.createComponent<App>>,
    root: HTMLElement,
    query: string,
  ): Promise<string[]> {
    const input = root.querySelector('#buscar-Desayuno') as HTMLInputElement;
    input.focus();
    input.value = query;
    input.dispatchEvent(new Event('input', { bubbles: true }));
    await flush(fixture);
    return Array.from(root.querySelectorAll('#sugerencias-Desayuno li')).map((li) =>
      (li.textContent || '').trim(),
    );
  }

  it('crea un perfil Vegano desde el menú lateral, persiste y filtra alimentos y categorías', async () => {
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(NutritionStore);
    const ui = TestBed.inject(UiOverlay);
    const root = fixture.nativeElement as HTMLElement;

    await flush(fixture);

    // Abrir creador de perfil en el menú lateral
    (root.querySelector('#btn-crear-perfil-sidebar') as HTMLElement).click();
    await flush(fixture);

    expect(root.querySelector('#sidebar-preferencia-dietetica')).toBeTruthy();

    const nombreInput = root.querySelector('#sidebar-input-nombre-usuario') as HTMLInputElement;
    nombreInput.value = 'Sofía';
    nombreInput.dispatchEvent(new Event('input', { bubbles: true }));

    // Seleccionar Vegano
    (root.querySelector('#sidebar-diet-vegano') as HTMLButtonElement).click();
    await flush(fixture);
    expect(
      root.querySelector('#sidebar-diet-vegano')?.getAttribute('aria-checked'),
    ).toBe('true');

    // Guardar y confirmar
    (root.querySelector('#sidebar-btn-guardar-perfil') as HTMLButtonElement).click();
    vi.advanceTimersByTime(50);
    await flush(fixture);

    (root.querySelector('#alerta-aceptar') as HTMLButtonElement).click();
    vi.advanceTimersByTime(150);
    await flush(fixture);

    expect(store.preferenciaDieteticaActiva()).toBe('vegano');
    const rawSaved = JSON.parse(
      localStorage.getItem('calculadora_nutricional_state_v2') || '{}',
    ) as { usuariosMap?: Record<string, { preferenciaDietetica?: string }> };
    expect(rawSaved.usuariosMap?.['Sofía']?.preferenciaDietetica).toBe('vegano');

    // Abrir Desayuno y verificar categorías ocultas
    ui.openMealPage('Desayuno');
    await flush(fixture);

    const catsVegano = obtenerOpcionesCategoria(root);
    expect(catsVegano).not.toContain('Carnes');
    expect(catsVegano).not.toContain('Pescados y mariscos');
    expect(catsVegano).not.toContain('Huevos');
    expect(catsVegano).not.toContain('Lácteos');
    expect(catsVegano).toContain('Legumbres');

    // Buscar alimentos excluidos vs permitidos
    const polloVegano = await obtenerNombresSugeridos(fixture, root, 'pollo');
    expect(polloVegano).not.toContain('Pollo cocido');

    const huevoVegano = await obtenerNombresSugeridos(fixture, root, 'huevo');
    expect(huevoVegano).not.toContain('Huevo entero crudo');

    const formulaVegano = await obtenerNombresSugeridos(fixture, root, 'formula');
    expect(formulaVegano).not.toContain('Fórmula láctea infantil en polvo (etapa 1)');

    const avenaVegano = await obtenerNombresSugeridos(fixture, root, 'avena');
    expect(avenaVegano.some((n) => n.includes('Avena arrollada'))).toBe(true);
  });

  it('edita el perfil a Vegetariano y luego a Ninguno actualizando el filtro sin borrar historial', async () => {
    const fixture = TestBed.createComponent(App);
    const store = TestBed.inject(NutritionStore);
    const ui = TestBed.inject(UiOverlay);
    const root = fixture.nativeElement as HTMLElement;

    await flush(fixture);

    // Crear perfil y registrar pollo histórico previo al cambio de dieta
    store.guardarPerfil({
      nombreInput: 'Lucas',
      emoji: '🙂',
      fechaNacimiento: '',
      edad: 28,
      peso: 70,
      altura: 175,
      preferenciaDietetica: 'ninguno',
    });
    const pollo = ALIMENTOS.find((a) => a.id === 'pollo_cocido')!;
    store.agregarAlimento('Desayuno', pollo, 100);
    await flush(fixture);

    // Cambiar preferencia a Vegetariano
    store.guardarPerfil({
      nombreInput: 'Lucas',
      emoji: '🙂',
      fechaNacimiento: '',
      edad: 28,
      peso: 70,
      altura: 175,
      preferenciaDietetica: 'vegetariano',
      editandoKey: 'Lucas',
    });
    await flush(fixture);

    // El historial ya registrado se conserva intacto
    expect(store.datosComidas()['Desayuno']?.length).toBe(1);
    expect(store.datosComidas()['Desayuno']?.[0].alimento.id).toBe('pollo_cocido');

    ui.openMealPage('Desayuno');
    await flush(fixture);

    const catsVeg = obtenerOpcionesCategoria(root);
    expect(catsVeg).not.toContain('Carnes');
    expect(catsVeg).not.toContain('Pescados y mariscos');
    expect(catsVeg).toContain('Huevos');
    expect(catsVeg).toContain('Lácteos');

    expect(await obtenerNombresSugeridos(fixture, root, 'pollo')).not.toContain('Pollo cocido');
    expect(await obtenerNombresSugeridos(fixture, root, 'huevo')).toContain('Huevo entero crudo');
    expect(await obtenerNombresSugeridos(fixture, root, 'formula')).toContain(
      'Fórmula láctea infantil en polvo (etapa 1)',
    );

    // Volver a Ninguno restaura todas las categorías y pollo
    store.guardarPerfil({
      nombreInput: 'Lucas',
      emoji: '🙂',
      fechaNacimiento: '',
      edad: 28,
      peso: 70,
      altura: 175,
      preferenciaDietetica: 'ninguno',
      editandoKey: 'Lucas',
    });
    await flush(fixture);

    const catsAll = obtenerOpcionesCategoria(root);
    expect(catsAll).toContain('Carnes');
    expect(catsAll).toContain('Pescados y mariscos');
    expect(await obtenerNombresSugeridos(fixture, root, 'pollo')).toContain('Pollo cocido');
  });
});
