import { TestBed } from '@angular/core/testing';
import { vi } from 'vitest';
import foodsJson from '../../../../public/assets/data/foods.json';
import { App } from '../../app';
import { parseFoodsJson } from '../../data/foods.data';
import { FoodsCatalog } from '../../services/foods-catalog';
import { UiOverlay } from '../../services/ui-overlay';

const ALIMENTOS = parseFoodsJson(foodsJson);

describe('FoodCompareModal and RightSidebar trigger', () => {
  beforeEach(async () => {
    localStorage.clear();
    await TestBed.configureTestingModule({
      imports: [App],
    }).compileComponents();
    TestBed.inject(FoodsCatalog).setAlimentos(ALIMENTOS);
  });

  it('opens from RightSidebar, applies Nori vs Wakame (15 g) preset, filters rows, swaps and equalizes weight', () => {
    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    const ui = TestBed.inject(UiOverlay);

    const btnAbrir = host.querySelector('#btn-comparar-alimentos') as HTMLButtonElement;
    expect(btnAbrir).toBeTruthy();
    expect(btnAbrir.textContent).toContain('Comparar alimentos');

    btnAbrir.click();
    fixture.detectChanges();

    expect(ui.activePanel()).toBe('compare-foods');
    const modal = host.querySelector('#compare-foods') as HTMLElement;
    expect(modal).toBeTruthy();
    expect(modal.querySelector('.cmp-empty-state')).toBeTruthy();

    const presetBtn = modal.querySelector(
      '[data-preset-id="nori_wakame_15"]',
    ) as HTMLButtonElement;
    expect(presetBtn).toBeTruthy();
    presetBtn.click();
    fixture.detectChanges();

    const weightA = modal.querySelector('#cmp-weight-a') as HTMLInputElement;
    const weightB = modal.querySelector('#cmp-weight-b') as HTMLInputElement;
    expect(weightA.value).toBe('15');
    expect(weightB.value).toBe('15');

    const table = modal.querySelector('table.cmp-table') as HTMLTableElement;
    expect(table).toBeTruthy();
    expect(modal.querySelector('.cmp-table-region .cmp-mobile-legend')).toBeTruthy();
    expect(table.querySelector('td.cmp-cell-a')).toBeTruthy();
    expect(table.querySelector('td.cmp-cell-b')).toBeTruthy();
    expect(table.textContent).toContain('Alga marina nori deshidratada');
    expect(table.textContent).toContain('Alga marina wakame deshidratada');
    expect(modal.textContent).toContain('EPA + DHA:');

    // Change weight A and equalize B
    weightA.value = '20';
    weightA.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();
    expect(weightB.value).toBe('15');

    const equalizeBtn = modal.querySelector('#cmp-equalize-btn') as HTMLButtonElement;
    equalizeBtn.click();
    fixture.detectChanges();
    expect(weightB.value).toBe('20');

    // Set distinct weight B and swap sides
    weightB.value = '5';
    weightB.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();

    const swapBtn = modal.querySelector('#cmp-swap-btn') as HTMLButtonElement;
    swapBtn.click();
    fixture.detectChanges();

    expect((modal.querySelector('#cmp-search-a') as HTMLInputElement).value).toBe(
      'Alga marina wakame deshidratada',
    );
    expect((modal.querySelector('#cmp-weight-a') as HTMLInputElement).value).toBe('5');
    expect((modal.querySelector('#cmp-weight-b') as HTMLInputElement).value).toBe('20');

    // Filter by nutrient search
    const filterInput = modal.querySelector('#cmp-nutrient-search') as HTMLInputElement;
    filterInput.value = 'yodo';
    filterInput.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();

    const rows = modal.querySelectorAll('tbody tr.cmp-data-row');
    expect(rows.length).toBe(1);
    expect(rows[0].getAttribute('data-nutrient-id')).toBe('yodo');

    // Clear search and test Solo A / Sin dato filter chip
    filterInput.value = '';
    filterInput.dispatchEvent(new Event('input', { bubbles: true }));
    fixture.detectChanges();

    const sinDatoChip = modal.querySelector('[data-filter="sin_datos"]') as HTMLButtonElement;
    sinDatoChip.click();
    fixture.detectChanges();
    expect(sinDatoChip.getAttribute('aria-pressed')).toBe('true');

    // Clear A returns to empty state
    const clearA = modal.querySelector('#cmp-clear-a') as HTMLButtonElement;
    clearA.click();
    fixture.detectChanges();
    expect(modal.querySelector('.cmp-empty-state')).toBeTruthy();
  });

  it('copies formatted comparison report to clipboard and shows toast', async () => {
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText },
      configurable: true,
    });

    const fixture = TestBed.createComponent(App);
    fixture.detectChanges();
    const ui = TestBed.inject(UiOverlay);
    ui.openPanel('compare-foods');
    fixture.detectChanges();

    const host: HTMLElement = fixture.nativeElement;
    const presetBtn = host.querySelector(
      '[data-preset-id="nori_wakame_15"]',
    ) as HTMLButtonElement;
    presetBtn.click();
    fixture.detectChanges();

    const copyBtn = host.querySelector('#cmp-copy-btn') as HTMLButtonElement;
    copyBtn.click();
    await fixture.whenStable();

    expect(writeText).toHaveBeenCalledTimes(1);
    const copiedText = writeText.mock.calls[0][0] as string;
    expect(copiedText).toContain('Comparativa Nutricional');
    expect(copiedText).toContain('Alga marina nori deshidratada (15 g)');
    expect(copiedText).toContain('Alga marina wakame deshidratada (15 g)');
  });
});
