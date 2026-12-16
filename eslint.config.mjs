// @ts-check
import eslint from "@eslint/js";
import tseslint from "typescript-eslint";
import angular from "angular-eslint";
import chaiFriendly from 'eslint-plugin-chai-friendly';
import {builtinModules} from 'node:module';

export default tseslint.config(
  {
    files: ["src/frontend/**/*.ts"],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...tseslint.configs.stylistic,
      ...angular.configs.tsRecommended,
    ],
    processor: angular.processInlineTemplates,
    rules: {
      "@angular-eslint/directive-selector": [
        "error",
        {
          type: "attribute",
          prefix: "app",
          style: "camelCase",
        },
      ],
      "@angular-eslint/component-selector": [
        "error",
        {
          type: "element",
          prefix: "app",
          style: "kebab-case",
        },
      ],
      // Modernisation guardrails (#1250)
      "@angular-eslint/prefer-inject": "error",
      "@angular-eslint/prefer-output-readonly": "error",
      "@angular-eslint/prefer-signals": "error",
      // OnPush is the default since Angular 22, so components must not set changeDetection at all
      "@angular-eslint/prefer-on-push-component-change-detection": ["error", {allowExplicitOnPush: false}],
    },
  },
  {
    files: ["src/frontend/**/*.html"],
    extends: [
      ...angular.configs.templateRecommended,
      ...angular.configs.templateAccessibility,
    ],
    rules: {
      // Modernisation guardrails (#1250)
      "@angular-eslint/template/prefer-control-flow": "error",
      "@angular-eslint/template/prefer-self-closing-tags": "error",
      // a button without a type submits its form: the Enter key in any field of the form clicks the first one
      "@angular-eslint/template/button-has-type": "error",
    },
  },
  {
    files: ["src/common/**/*.ts", "src/backend/**/*.ts"],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommendedTypeChecked,
      ...tseslint.configs.stylistic,
    ],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
    rules: {
      '@typescript-eslint/prefer-for-of': 'off',
      // the jobs override abstract getters (Name, Supported, ...); fields would change when they are set
      '@typescript-eslint/class-literal-property-style': 'off',
      // CommonJS: native modules (sharp, ffmpeg) are loaded lazily, extensions and package.json from runtime paths
      '@typescript-eslint/no-require-imports': 'off',
      // ErrorDTO is the app's error: thrown or passed to next(), RenderingMWs sends it to the client
      '@typescript-eslint/only-throw-error': ['error', {
        allow: [{from: 'file', name: 'ErrorDTO', path: 'src/common/entities/Error.ts'}],
      }],
      // overrides of async hooks (Job.init, FileJob.filter*, Messenger.sendMedia, ...) stay async without awaiting anything
      '@typescript-eslint/require-await': 'off',
    }
  },
  {
    // routers list the static middlewares of the *MWs classes, which don't use `this`
    files: ["src/backend/routes/**/*.ts", "src/backend/model/extension/object/ExpressRouterWrapper.ts",
      "src/backend/model/extension/object/ExtensionRouteRegistrar.ts", "src/backend/model/extension/object/ui/UIRoutes.ts"],
    rules: {
      '@typescript-eslint/unbound-method': 'off',
    }
  },
  {
    // .mts: the client modules of the e2e extension (ES modules)
    files: ["test/**/*.ts", "test/**/*.mts"],
    extends: [
      eslint.configs.recommended,
      ...tseslint.configs.recommended,
      ...tseslint.configs.stylistic,
    ],
    plugins: {
      'chai-friendly': chaiFriendly
    },
    rules: {
      // turn off the strict TS version
      '@typescript-eslint/no-unused-expressions': 'off',
      // and enable the chai-friendly version
      'chai-friendly/no-unused-expressions': 'error',
      // JSON fixtures are loaded from runtime paths
      '@typescript-eslint/no-require-imports': 'off',
    }
  },
  {
    files: ["**/*.ts", "**/*.mts"],
    rules: {
      // the common setup from the typescript-eslint docs: `_` marks an intentionally unused name,
      // and `const {a, ...rest} = x` may drop `a`. Last, so the presets above don't reset the options.
      "@typescript-eslint/no-unused-vars": ["error", {
        argsIgnorePattern: "^_",
        varsIgnorePattern: "^_",
        destructuredArrayIgnorePattern: "^_",
        ignoreRestSiblings: true,
      }],
      "@typescript-eslint/no-explicit-any": "warn",
      // Node built-ins are imported with the node: prefix (node:fs, node:path, ...)
      "@typescript-eslint/no-restricted-imports": ["error", {
        paths: builtinModules
          .filter(name => !name.startsWith('_') && !name.startsWith('node:'))
          .map(name => ({name, message: `Import it as 'node:${name}'.`})),
      }],
    },
  },
  {
    // src is any-free (#1249, #1294)
    files: ["src/**/*.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "error",
    },
  },
  {
    // mocks and partial fixtures
    files: ["test/**/*.ts", "src/**/*.spec.ts"],
    rules: {
      "@typescript-eslint/no-explicit-any": "off",
    },
  },
  {
    // the parts of the extension object are reached through the object, which only ExtensionManager creates.
    // The base rule, so it doesn't replace the node: paths of @typescript-eslint/no-restricted-imports above.
    files: ["src/**/*.ts"],
    ignores: ["src/backend/model/extension/object/**", "src/backend/model/extension/ExtensionManager.ts"],
    rules: {
      "no-restricted-imports": ["error", {
        patterns: [{
          group: ["**/model/extension/object/**", "**/extension/object/**"],
          message: "Only ExtensionManager and the extension object itself use model/extension/object; go through the ExtensionObject.",
        }],
      }],
    },
  },
);
