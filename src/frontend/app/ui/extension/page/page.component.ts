import {Component, OnDestroy, computed, effect, inject} from '@angular/core';
import {toSignal} from '@angular/core/rxjs-interop';
import {ActivatedRoute} from '@angular/router';
import {UIPageData, UIPageEnvironment} from '../../../../../common/entities/extension/IClientUIConfig';
import {ExtensionActionUtils} from '../../../../../common/ExtensionActionUtils';
import {QueryParams} from '../../../../../common/QueryParams';
import {PiTitleService} from '../../../model/pi-title.service';
import {FrameComponent} from '../../frame/frame.component';
import {NotFoundComponent} from '../../not-found/not-found.component';
import {SpinnerComponent} from '../../utils/spinner/spinner.component';
import {ElementComponent} from '../element/element.component';
import {ClientExtensionPage, ExtensionService} from '../extension.service';

// the params of the app itself: the sharing key, the language (see PublicRouter) and the open photo
const APP_PARAMS = [QueryParams.gallery.sharingKey_query, 'ln', QueryParams.gallery.photo];

/**
 * A page of an extension (`/ext/<extension id>/<page id>`): the app's frame with the page's element below the navbar.
 * The element stays the same while only the params of the url change: it gets them through `onChange`.
 */
@Component({
  selector: 'app-extension-page',
  templateUrl: './page.component.html',
  imports: [FrameComponent, NotFoundComponent, SpinnerComponent, ElementComponent]
})
export class PageComponent implements OnDestroy {
  private route = inject(ActivatedRoute);
  private piTitleService = inject(PiTitleService);
  private extensionService = inject(ExtensionService);

  private readonly paramMap = toSignal(this.route.paramMap, {requireSync: true});
  private readonly queryParamMap = toSignal(this.route.queryParamMap, {requireSync: true});
  private readonly extensionId = computed((): string => this.paramMap().get('extensionId') ?? '');
  private readonly pageId = computed((): string => this.paramMap().get('pageId') ?? '');

  readonly page = computed((): ClientExtensionPage | undefined => this.extensionService.findPage(this.extensionId(), this.pageId()));
  readonly ready = this.extensionService.ready;
  readonly loadFailed = this.extensionService.loadFailed;

  // the same object while only the params change, so the element stays
  readonly environment = computed((): Omit<UIPageEnvironment, 'root'> & Record<string, unknown> =>
    ({place: 'page', path: ExtensionActionUtils.pagePath(this.extensionId(), this.pageId())}));
  readonly data = computed((): UIPageData => {
    const query = this.queryParamMap();
    const params = new URLSearchParams();
    for (const key of query.keys.filter(k => !APP_PARAMS.includes(k))) {
      query.getAll(key).forEach(value => params.append(key, value));
    }
    return {params};
  });

  constructor() {
    effect(() => this.piTitleService.setTitle(this.page()?.name ?? ''));
  }

  ngOnDestroy(): void {
    this.piTitleService.setTitle('');
  }
}
