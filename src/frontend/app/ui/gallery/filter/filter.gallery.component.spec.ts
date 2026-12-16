import {ComponentFixture, TestBed} from '@angular/core/testing';
import {signal} from '@angular/core';
import {provideIcons} from '@ng-icons/core';
import {appIcons} from '../../../icons';
import {GalleryFilterComponent} from './filter.gallery.component';
import {FilterService} from './filter.service';
import {PhotoDTO} from '../../../../../common/entities/PhotoDTO';
import {ContentLoaderService, DirectoryContent} from '../contentLoader.service';

describe('GalleryFilterComponent', () => {
  let fixture: ComponentFixture<GalleryFilterComponent>;
  let element: HTMLElement;

  const photo = (name: string, keywords: string[], day: number): PhotoDTO => ({
    id: day,
    name,
    directory: {path: '/', name: 'test'},
    metadata: {keywords, creationDate: Date.UTC(2020, 1, day), size: {width: 1, height: 1}, fileSize: 1}
  } as unknown as PhotoDTO);

  // the first filter is the keywords
  const options = (): HTMLElement[] => [...element.querySelectorAll<HTMLElement>('.filter-box:first-child .filter-option')];
  const option = (name: string): HTMLElement => options().find(o => o.textContent!.includes(name))!;
  const selected = (): string[] => options().filter(o => o.getAttribute('aria-checked') === 'true')
    .map(o => o.querySelector('div')!.textContent!.trim()).sort();
  const result = (): string => element.querySelector('.filter-result')!.textContent!.trim();
  const click = async (button: HTMLElement): Promise<void> => {
    button.click();
    await fixture.whenStable();
  };

  beforeEach(async () => {
    const originalContent = signal<DirectoryContent>({
      directories: [],
      media: [photo('a.jpg', ['tree'], 1), photo('b.jpg', ['tree', 'árvíz'], 2), photo('c.jpg', ['car'], 3)],
      metaFile: []
    });
    TestBed.configureTestingModule({
      imports: [GalleryFilterComponent],
      providers: [provideIcons(appIcons), FilterService, {provide: ContentLoaderService, useValue: {originalContent}}]
    });
    fixture = TestBed.createComponent(GalleryFilterComponent);
    element = fixture.nativeElement;
    await fixture.whenStable();
  });

  it('should toggle a value and reset', async () => {
    expect(selected()).toEqual(['car', 'tree', 'árvíz']);

    await click(option('car'));
    expect(selected()).toEqual(['tree', 'árvíz']);
    expect(result()).toBe('2 of 3 items shown');

    await click(element.querySelector<HTMLElement>('.btn-primary')!);
    expect(selected()).toEqual(['car', 'tree', 'árvíz']);
    expect(result()).toBe('3 of 3 items shown');
  });

  it('should select only one value, then all again', async () => {
    await click(option('árvíz').querySelector<HTMLElement>('.pin')!);
    expect(selected()).toEqual(['árvíz']);
    expect(result()).toBe('1 of 3 items shown');

    await click(option('árvíz').querySelector<HTMLElement>('.pin')!);
    expect(selected()).toEqual(['car', 'tree', 'árvíz']);
    expect(result()).toBe('3 of 3 items shown');
  });

  it('should show the number of photos over time only when asked', async () => {
    expect(element.querySelector('.date-frequency')).toBeNull();

    await click(element.querySelector<HTMLElement>('.date-toggle')!);
    const counts = [...element.querySelectorAll('.date-frequency-count')].map(c => Number(c.textContent));
    expect(counts.length).toBeGreaterThan(1);
    expect(counts.reduce((a, b) => a + b)).toBe(3);

    await click(element.querySelector<HTMLElement>('.date-toggle')!);
    expect(element.querySelector('.date-frequency')).toBeNull();
  });

  it('should filter by date', async () => {
    const from = element.querySelector<HTMLInputElement>('.date-filter-wrapper input')!;
    from.value = String(Date.UTC(2020, 1, 2, 12));
    from.dispatchEvent(new Event('input'));
    from.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(result()).toBe('1 of 3 items shown');
  });
});
