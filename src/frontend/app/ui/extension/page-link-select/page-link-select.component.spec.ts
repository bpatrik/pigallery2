import {signal} from '@angular/core';
import {ComponentFixture, TestBed} from '@angular/core/testing';
import '../../../../../common/config/public/Config';
import {NavigationLinkTypes} from '../../../../../common/config/Enums';
import {NavigationLinkConfig} from '../../../../../common/config/public/ClientConfig';
import {ClientExtensionPage, ExtensionService} from '../extension.service';
import {PageLinkSelectComponent} from './page-link-select.component';

describe('extension PageLinkSelectComponent', () => {
  const pages = signal([
    {id: 'timeline', name: 'Idővonal', extensionId: 'ext', key: 'ext/timeline'},
    {id: 'map', name: '', extensionId: 'ext', key: 'ext/map'}
  ] as ClientExtensionPage[]);
  let fixture: ComponentFixture<PageLinkSelectComponent>;
  let changed: number;

  const render = async (link: NavigationLinkConfig): Promise<HTMLSelectElement> => {
    TestBed.configureTestingModule({
      providers: [{provide: ExtensionService, useValue: {
        pages, findPage: (e: string, p: string) => pages().find(x => x.extensionId === e && x.id === p)
      }}]
    });
    fixture = TestBed.createComponent(PageLinkSelectComponent);
    changed = 0;
    fixture.componentInstance.changed.subscribe(() => changed++);
    fixture.componentRef.setInput('link', link);
    fixture.componentRef.setInput('inputId', 'link_0');
    await settle();
    return (fixture.nativeElement as HTMLElement).querySelector('select')!;
  };
  const settle = async (): Promise<void> => {
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  };
  const options = (select: HTMLSelectElement): string[] => [...select.options].map(o => o.text.trim());
  const link = (extensionId?: string, extensionPageId?: string): NavigationLinkConfig =>
    new NavigationLinkConfig(NavigationLinkTypes.extensionPage, undefined, undefined, undefined, extensionId, extensionPageId);

  it('should set the picked page on a new link', async () => {
    const l = link();
    const select = await render(l);
    expect(options(select)).toEqual(['Select a page', 'Idővonal (ext)', 'map (ext)']);
    expect(select.selectedIndex).toBe(0);

    select.selectedIndex = 2;
    select.dispatchEvent(new Event('change'));
    await settle();
    expect([l.extensionId, l.extensionPageId]).toEqual(['ext', 'map']);
    expect(changed).toBe(1);
    expect(options(select)).toEqual(['Idővonal (ext)', 'map (ext)']);
    expect(select.selectedOptions[0].text).toBe('map (ext)');
  });

  it('should show the page of a link', async () => {
    const select = await render(link('ext', 'timeline'));
    expect(options(select)).toEqual(['Idővonal (ext)', 'map (ext)']);
    expect(select.selectedOptions[0].text).toBe('Idővonal (ext)');
  });

  it('should keep a missing page and say so', async () => {
    const l = link('gone', 'old page');
    const select = await render(l);
    expect(options(select)[0]).toBe('Missing page: gone / old page');
    expect(select.selectedIndex).toBe(0);
    expect([l.extensionId, l.extensionPageId]).toEqual(['gone', 'old page']);
    expect(changed).toBe(0);
  });
});
