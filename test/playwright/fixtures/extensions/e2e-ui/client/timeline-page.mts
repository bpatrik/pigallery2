// A page of the e2e extension: its state (the year) is in the url. A button changes it with context.navigate(), which keeps the element.
// Like a page that can't work without a param, it fails with ?fail=1.
import type {
  ExtensionClientContext,
  UIPageData,
  UIPageElement,
  UIPageEnvironment
} from '../../../../../../src/common/entities/extension/IClientUIConfig.js';

export default class TimelinePage implements UIPageElement {
  readonly tag = 'e2e-ui-timeline-page';
  readonly template = '<h2>E2E timeline page</h2><p class="year"></p><p class="changes"></p><button type="button">Previous year</button>';
  private root!: ShadowRoot;
  private year = 2024;
  private changes = 0;

  onInit(context: ExtensionClientContext, environment: UIPageEnvironment): void {
    this.root = environment.root;
    this.root.querySelector('button')!.addEventListener('click', () => void context.navigate(`${environment.path}?year=${this.year - 1}`));
  }

  onChange({params}: UIPageData): void {
    if (params.has('fail')) {
      throw new Error('The e2e page fails');
    }
    this.year = Number(params.get('year') ?? 2024);
    this.root.querySelector('.year')!.textContent = `Year ${this.year}`;
    // counts on while the element stays
    this.root.querySelector('.changes')!.textContent = `Changes ${++this.changes}`;
  }
}
