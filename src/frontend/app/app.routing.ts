import {
  Routes,
  UrlMatchResult,
  UrlSegment,
} from '@angular/router';
import { GalleryComponent } from './ui/gallery/gallery.component';
import { QueryParams } from '../../common/QueryParams';
import { adminGuard, authGuard } from './model/network/helper/auth.guard';
import { sharingGuard } from './model/network/helper/sharing.guard';
import { ErrorComponent } from './ui/error/error.component';

export function galleryMatcherFunction(
  segments: UrlSegment[]
): UrlMatchResult | null {
  if (segments.length === 0) {
    return null;
  }
  const path = segments[0].path;

  const posParams: Record<string, UrlSegment> = {};
  if (path === 'gallery') {
    if (segments.length > 1) {
      posParams[QueryParams.gallery.directory] = segments[1];
    }
    return {
      consumed: segments.slice(0, Math.min(segments.length, 2)),
      posParams,
    };
  }
  if (path === 'search') {
    if (segments.length > 1) {
      posParams[QueryParams.gallery.search.query] = segments[1];
    }
    return {
      consumed: segments.slice(0, Math.min(segments.length, 2)),
      posParams,
    };
  }
  if (path === 'share') {
    if (segments.length > 1) {
      posParams[QueryParams.gallery.sharingKey_params] = segments[1];
    }
    return {
      consumed: segments.slice(0, Math.min(segments.length, 2)),
      posParams,
    };
  }
  return null;
}

export const routes: Routes = [
  {
    path: 'login',
    loadComponent: () => import('./ui/login/login.component').then(m => m.LoginComponent),
  },
  {
    path: 'shareLogin',
    loadComponent: () => import('./ui/sharelogin/share-login.component').then(m => m.ShareLoginComponent),
  },
  {
    path: 'admin',
    loadComponent: () => import('./ui/admin/admin.component').then(m => m.AdminComponent),
    canActivate: [adminGuard],
  },
  {
    path: 'about',
    loadComponent: () => import('./ui/about/about.component').then(m => m.AboutComponent),
    canActivate: [authGuard],
  },
  {
    path: 'duplicates',
    loadComponent: () => import('./ui/duplicates/duplicates.component').then(m => m.DuplicateComponent),
    canActivate: [authGuard],
  },
  {
    path: 'albums',
    loadComponent: () => import('./ui/albums/albums.component').then(m => m.AlbumsComponent),
    data: {preload: true},
    canActivate: [authGuard],
  },
  {
    path: 'faces',
    loadComponent: () => import('./ui/faces/faces.component').then(m => m.FacesComponent),
    data: {preload: true},
    canActivate: [authGuard],
  },
  {
    path: 'ext/:extensionId/:pageId',
    loadComponent: () => import('./ui/extension/page/page.component').then(m => m.PageComponent),
    canActivate: [authGuard],
  },
  {
    path: 'error',
    component: ErrorComponent,
  },
  // #1307: shown without changing the address bar (NavigationService.INVALID_SHARING_URL)
  {
    path: 'invalidSharing',
    loadComponent: () => import('./ui/invalid-sharing/invalid-sharing.component').then(m => m.InvalidSharingComponent),
  },
  {
    matcher: galleryMatcherFunction,
    component: GalleryComponent,
    canActivate: [sharingGuard],
  },
  { path: '', redirectTo: '/login', pathMatch: 'full' },
  // #1305: the server answers these with HTTP 404
  {
    path: '**',
    loadComponent: () => import('./ui/not-found/not-found.component').then(m => m.NotFoundComponent),
  },
];
