import { Component, OnInit, computed, effect, inject, untracked } from '@angular/core';
import {AuthenticationService} from './model/network/authentication.service';
import {Config} from '../../common/config/public/Config';
import {Title} from '@angular/platform-browser';
import {ShareService} from './ui/gallery/share.service';
import {NavigationService} from './model/navigation.service';
import {ThemeService} from './model/theme.service';
import { RouterOutlet } from '@angular/router';
import {ToastContainerComponent} from './ui/toast/toast-container.component';
import {ReleaseNotesPopupComponent} from './ui/release-notes/release-notes-popup.component';
import {ActionModalComponent} from './ui/extension/action-modal/action-modal.component';
import {ExtensionActionService} from './ui/extension/extension-action.service';
import {ExtensionModuleService} from './ui/extension/extension-module.service';

@Component({
    selector: 'app-pi-gallery2',
    template: `
    <router-outlet />
    <app-toast-container />
    <!-- only admins load the "What's new" popup -->
    @defer (when isAdmin()) {
      <app-release-notes-popup />
    }
    <!-- the form popup of the actions of extensions, loaded on the first one -->
    @defer (when hasActionModal()) {
      <app-extension-action-modal />
    }`,
    imports: [RouterOutlet, ToastContainerComponent, ReleaseNotesPopupComponent, ActionModalComponent]
})
export class AppComponent implements OnInit {
  private authenticationService = inject(AuthenticationService);
  readonly isAdmin = this.authenticationService.isAdmin;
  private extensionActionService = inject(ExtensionActionService);
  readonly hasActionModal = computed((): boolean => !!this.extensionActionService.modal());
  private shareService = inject(ShareService);
  private navigation = inject(NavigationService);
  private title = inject(Title);
  // ThemeService applies the theme when it is created
  private themeService = inject(ThemeService);
  private extensionModuleService = inject(ExtensionModuleService);

  constructor() {
    // the client modules of extensions: now and whenever the user gets new ones
    this.extensionModuleService.start();
    // redirects between the login page and the gallery when the user logs in or out
    effect(() => {
      if (!this.shareService.ready()) {
        return;
      }
      const authenticated = this.authenticationService.isAuthenticated();
      untracked(() => this.redirect(authenticated)?.catch(console.error));
    });
  }

  ngOnInit(): void {
    this.title.setTitle(Config.Server.applicationTitle);
  }

  private redirect(authenticated: boolean): Promise<boolean> | undefined {
    if (this.navigation.isErrorPage()) { //stay on the error page, do not auto navigate
      return;
    }
    if (authenticated) {
      if (this.navigation.isLoginPage()) {
        return this.navigation.toAfterLogin();
      }
    } else {
      // before the first page, the auth guard sends the user to the login page (with the url they opened)
      if (!this.navigation.isLoginPage() && this.navigation.hasNavigated()) {
        // the session ended (e.g. the user was deleted): the login takes the user back to this page; not after logging out
        return this.navigation.toLogin(this.authenticationService.loggedOutByUser ? undefined : this.navigation.url());
      }
    }
    return undefined;
  }

}
