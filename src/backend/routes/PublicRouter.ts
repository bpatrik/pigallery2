import {Express, NextFunction, Request, Response} from 'express';
import * as path from 'node:path';
import * as ejs from 'ejs';
import {Config} from '../../common/config/private/Config';
import {ProjectPath} from '../ProjectPath';
import {AuthenticationMWs} from '../middlewares/user/AuthenticationMWs';
import {CookieNames} from '../../common/CookieNames';
import {ErrorCodes, ErrorDTO} from '../../common/entities/Error';
import {ServerTimeEntry} from '../middlewares/ServerTimingMWs';
import {QueryParams} from '../../common/QueryParams';
import {PhotoProcessing} from '../model/fileaccess/fileprocessing/PhotoProcessing';
import {ObjectManagers} from '../model/ObjectManagers';
import {RequestParams} from '../middlewares/RequestParams';
import {UserRoles} from '../../common/entities/UserDTO';
import {BuildInfo} from '../model/BuildInfo';

declare global {
  // eslint-disable-next-line @typescript-eslint/no-namespace
  namespace Express {
    interface Request {
      localePath?: string;
      tpl?: Record<string, unknown>;
      timing?: Record<string, ServerTimeEntry>;
    }

    interface Response {
      tpl?: Record<string, unknown>;
    }
  }
}

export class PublicRouter {
  public static route(app: Express): void {
    const setLocale = (req: Request, res: Response, next: NextFunction) => {
      let selectedLocale = req.locale;
      const langCookie = (req.cookies as Record<string, string | undefined> | undefined)?.[CookieNames.lang];
      if (langCookie) {
        if (
          (Config.Server.languages ?? []).indexOf(langCookie) !== -1
        ) {
          selectedLocale = langCookie;
        }
      }
      res.cookie(CookieNames.lang, selectedLocale);
      req.localePath = selectedLocale;
      next();
    };

    // index.html should not be cached as it contains template that can change
    const renderIndex = (req: Request, res: Response, next: NextFunction) => {
      ejs.renderFile(
        path.join(ProjectPath.FrontendFolder, req.localePath ?? req.locale, 'index.html'),
        res.tpl ?? {},
        (err, str) => {
          if (err) {
            return next(new ErrorDTO(ErrorCodes.GENERAL_ERROR, err.message));
          }
          res.send(str);
        }
      );
    };

    // /<locale>/<page> links (e.g. from the language menu) set the language, then open the same page
    const redirectToLocalePage = (req: Request, res: Response, next: NextFunction) => {
      const locale = RequestParams.get(req, 'locale');
      if (!locale || (Config.Server.languages ?? []).indexOf(locale) === -1) {
        return next();
      }
      res.cookie(CookieNames.lang, locale);
      // req.path is still url encoded, so the page is passed on as it is
      const page = req.path.substring(locale.length + 1);
      // keep the query, but drop the ln of an earlier language switch
      const queryStart = req.originalUrl.indexOf('?');
      const query = queryStart === -1 ? [] : req.originalUrl.substring(queryStart + 1)
        .split('&').filter((p) => p !== '' && !p.startsWith('ln='));
      query.push('ln=' + locale);
      res.redirect(Config.Server.getAppUrl(page) + '?' + query.join('&'));
    };

    const addTPl = (req: Request, res: Response, next: NextFunction) => {

      res.tpl = {};

      res.tpl['user'] = null;
      if (req.session.context?.user) {
        res.tpl['user'] = {
          id: req.session.context.user.id,
          name: req.session.context.user.name,
          role: req.session.context.user.role,
          usedSharingKey: req.session.context.user.usedSharingKey,
          preventDownload: req.session.context.user.preventDownload,
          projectionKey: req.session.context.user.projectionKey,
        };

      }
      const confCopy = Config.getClientConfig();
      // Escaping html tags, like <script></script>
      confCopy.Server.customHTMLHead =
        confCopy.Server.customHTMLHead
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#039;');
      res.tpl['Config'] = confCopy;
      res.tpl['baseHref'] = Config.Server.getAppUrl();
      res.tpl['customHTMLHead'] = Config.Server.customHTMLHead;
      const selectedTheme = Config.Gallery.Themes.availableThemes.find(th => th.name === Config.Gallery.Themes.selectedTheme)?.theme || '';
      res.tpl['usedTheme'] = selectedTheme;

      const uiExtensions = ObjectManagers.getInstance().ExtensionManager.getUIExtensionConfigs();
      res.tpl['UIExtensionConfigs'] = uiExtensions;
      // built here, not looped in index.html: the template linter reads the file as an
      // Angular template and fails on the braces of an EJS loop
      res.tpl['extensionScripts'] = uiExtensions
        .flatMap(ext => ext.scripts)
        .map(src => `<script defer src="${src.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;')}"></script>`)
        .join('\n  ');
      // only admins learn the version; anyone else could look up the known bugs of it
      res.tpl['buildInfo'] = (req.session.context?.user?.role ?? 0) >= UserRoles.Admin ? BuildInfo.get() : null;

      return next();
    };

    app.use(addTPl);

    app.get('/heartbeat', (req: Request, res: Response) => {
      res.sendStatus(200);
    });

    // home screen icons: 180 is the apple-touch-icon, 192 and 512 are what Android asks for
    const appIconSizes = [192, 512];

    app.get('/manifest.json', (req: Request, res: Response) => {
      res.send({
        name: Config.Server.applicationTitle,
        icons: [
          {
            src: 'icon_auto.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any'
          },
          {
            src: 'icon_padding_auto.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'maskable'
          },
          // png for the browsers that take no svg icon
          ...appIconSizes.map(size => ({
            src: 'icon_' + size + '.png',
            sizes: size + 'x' + size,
            type: 'image/png',
            purpose: 'any'
          })),
        ],
        display: 'standalone',
        categories: [
          'photo'
        ],
        // host relative: the app is installed from the host it was opened on (publicUrl can be another one)
        id: Config.Server.getAppUrl(),
        start_url: Config.Server.getAppUrl(),
        scope: Config.Server.getAppUrl(),
        background_color: '#000000',
        theme_color: '#000000',
      });
    });

    const getIcon = (theme: string | null = null, paddingPercent = 0, size: number | null = null): string => {
      const vBs = (Config.Server.svgIcon.viewBox || '').split(' ').slice(0, 4).map(s => parseFloat(s));
      vBs[0] = vBs[0] || 0;
      vBs[1] = vBs[1] || 0;
      vBs[2] = vBs[2] || 512;
      vBs[3] = vBs[3] || 512;

      // make icon rectangle
      //add padding to all sides equally. ie: center icon
      const icon_size = Math.max(vBs[2], vBs[3]);
      const pw = icon_size - vBs[2];
      const ph = icon_size - vBs[3];
      vBs[0] -= pw / 2;
      vBs[1] -= ph / 2;
      vBs[2] = icon_size;
      vBs[3] = icon_size;

      const getCanvasSize = () => Math.max(vBs[2], vBs[3]);

      const addPadding = (p: number) => {
        if (p <= 0) {
          return;
        }
        const size = getCanvasSize();
        vBs[0] -= size * (p / 2);
        vBs[1] -= size * (p / 2);
        vBs[2] += size * (p);
        vBs[3] += size * (p);
      };

      addPadding(paddingPercent);


      const canvasSize = getCanvasSize();
      const canvasStart = {
        x: vBs[0],
        y: vBs[1]
      };
      return '<svg ' +
        ' xmlns="http://www.w3.org/2000/svg"' +
        (size ? ' width="' + size + '" height="' + size + '"' : '') +
        ' viewBox="' + vBs.join(' ') + '">' +
        (theme === 'auto' ? ('<style>' +
            '    path, circle {' +
            '      fill: black;' +
            '    }' +
            '   circle.bg,rect.bg {' +
            '    fill: white;' +
            '   }' +
            '    @media (prefers-color-scheme: dark) {' +
            '      path, circle {' +
            '        fill: white;' +
            '      }' +
            '   circle.bg,rect.bg {' +
            '    fill: black;' +
            '   }' +
            '    }' +
            '  </style>') :
          (theme != null ?
            ('<style>' +
              '    path, circle {' +
              '      fill: ' + theme + ';' +
              '    }' +
              '   circle.bg {' +
              '    fill: black;' +
              '   }' +
              '  </style>')
            : '<style>' +
            '   circle.bg,rect.bg {' +
            '    fill: white;' +
            '   }' +
            '  </style>')) +
        `<rect class="bg" x="${canvasStart.x}" y="${canvasStart.y}" width="${canvasSize}" height="${canvasSize}" rx="15" />` +
        Config.Server.svgIcon.items + '</svg>';
    };

    // Icons change with Config.Server.svgIcon under the same URL, so the browser revalidates them with the ETag.
    app.get('/icon.svg', (req: Request, res: Response) => {
      res.set('Cache-Control', 'no-cache');
      res.header('Content-Type', 'image/svg+xml');
      res.send(getIcon());
    });


    app.get('/icon_padding_auto.svg', (req: Request, res: Response) => {
      res.set('Cache-Control', 'no-cache');
      res.header('Content-Type', 'image/svg+xml');
      // Use 40% padding: https://w3c.github.io/manifest/#icon-masks
      res.send(getIcon('auto', 0.7));
    });


    app.get('/icon_auto.svg', (req: Request, res: Response) => {
      res.set('Cache-Control', 'no-cache');
      res.header('Content-Type', 'image/svg+xml');
      res.send(getIcon('auto'));
    });

    app.get('/icon_white.svg', (req: Request, res: Response) => {
      res.set('Cache-Control', 'no-cache');
      res.header('Content-Type', 'image/svg+xml');
      res.send(getIcon('white'));
    });


    app.get('/icon.png', async (req: Request, res: Response, next: NextFunction) => {
      try {
        const p = path.join(ProjectPath.TempFolder, '/icon.png');
        const outP = await PhotoProcessing.renderSVG(Config.Server.svgIcon, p);
        res.set('Cache-Control', 'no-cache');
        res.sendFile(outP, {
          cacheControl: false,
          dotfiles: 'allow',
        });
      } catch (e) {
        return next(e);
      }
    });

    app.get('/icon_white.png', async (req: Request, res: Response, next: NextFunction) => {
      try {
        const p = path.join(ProjectPath.TempFolder, '/icon_inv.png');
        const outP = await PhotoProcessing.renderSVG(Config.Server.svgIcon, p, 'white');
        res.set('Cache-Control', 'no-cache');
        res.sendFile(outP, {
          cacheControl: false,
          dotfiles: 'allow',
        });
      } catch (e) {
        return next(e);
      }
    });

    // The icon on its white background: a see-through png would get a black one on the iOS home screen.
    for (const size of [180, ...appIconSizes]) {
      app.get('/icon_' + size + '.png', async (req: Request, res: Response, next: NextFunction) => {
        try {
          const p = path.join(ProjectPath.TempFolder, '/icon_' + size + '.png');
          const outP = await PhotoProcessing.renderSVGString(getIcon(null, 0, size), size, p);
          res.set('Cache-Control', 'no-cache');
          res.sendFile(outP, {
            cacheControl: false,
            dotfiles: 'allow',
          });
        } catch (e) {
          return next(e);
        }
      });
    }

    app.get(
      [
        '/error'
      ],
      addTPl, // add template after authentication was successful
      setLocale,
      renderIndex
    );

    app.get(
      [
        '/',
        '/login',
        '/gallery{*rest}',
        '/share/:' + QueryParams.gallery.sharingKey_params,
        '/shareLogin',
        '/admin',
        '/about',
        '/duplicates',
        '/faces',
        '/albums',
        '/search{*rest}',
      ],
      AuthenticationMWs.tryAuthenticate,
      addTPl, // add template after authentication was successful
      setLocale,
      renderIndex
    );
    app.get(['/:locale', '/:locale/*page'], redirectToLocalePage);

    // a missing file: a plain 404, unless notFoundNext is set (the page catch-all below decides)
    const renderFile = (subDir = '', notFoundNext = false) => {
      return (req: Request, res: Response, next: NextFunction) => {
        // esbuild puts a content hash in the name of the build output (e.g. hu.main-PCUX7IQM.js, styles-GXRELOEQ.css).
        // Other files (robots.txt, copied assets, the unhashed dev build) are revalidated with the ETag.
        const file = RequestParams.getRequired(req, 'file');
        const hashed = /-[A-Z0-9]{8}.[a-z0-9]+$/.test(file);
        if (!hashed) {
          res.set('Cache-Control', 'no-cache');
        }
        res.sendFile(file, {
          // sendFile refuses paths that would leave the root
          root: path.join(ProjectPath.FrontendFolder, req.localePath ?? req.locale, subDir),
          dotfiles: 'allow',
          ...(hashed ? {
            maxAge: '365d', // number would be in ms
            immutable: true,
          } : {cacheControl: false}),
        }, (err) => {
          if (err && !res.headersSent) {
            res.removeHeader('Cache-Control');
            if (notFoundNext) {
              return next();
            }
            res.sendStatus(404);
          }
        });
      };
    };

    // Nothing above matched: the API answers its own JSON 404 (ErrorRouter), a file gets a plain 404,
    // any other path is a page of the app that does not exist: the app shows "Page not found" with HTTP 404.
    const notFound = (req: Request, res: Response, next: NextFunction) => {
      const apiPath = Config.Server.apiPath;
      if (req.path === apiPath || req.path.startsWith(apiPath + '/')) {
        return next('route');
      }
      if (path.extname(req.path) !== '') {
        return res.sendStatus(404);
      }
      res.status(404);
      next();
    };

    app.get(
      '/assets/*file',
      setLocale,
      AuthenticationMWs.normalizePathParam('file'),
      renderFile('assets')
    );
    app.get(
      '/:file',
      setLocale,
      AuthenticationMWs.normalizePathParam('file'),
      renderFile('', true)
    );
    app.get(
      '/{*rest}',
      notFound,
      AuthenticationMWs.tryAuthenticate,
      addTPl,
      setLocale,
      renderIndex
    );
  }
}
