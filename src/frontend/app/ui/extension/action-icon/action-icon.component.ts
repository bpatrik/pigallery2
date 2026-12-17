import {Component, computed, input} from '@angular/core';
import {IClientSVGIconConfig} from '../../../../../common/entities/extension/IClientUIConfig';
import {SafeHtmlPipe} from '../../../pipes/SafeHTMLPipe';

/**
 * The icon of an extension's action or page. 1em big and in the text color: the button around it sizes and colors it.
 */
@Component({
  selector: 'app-extension-action-icon',
  templateUrl: './action-icon.component.html',
  styleUrl: './action-icon.component.css',
  imports: [SafeHtmlPipe]
})
export class ActionIconComponent {
  readonly svgIcon = input.required<IClientSVGIconConfig>();
  readonly viewBox = computed((): string => this.svgIcon().viewBox || '0 0 512 512');
}
