import * as fs from 'node:fs';
import * as path from 'node:path';
import * as ts from 'typescript';

const EXTENSIONS_FOLDER = __dirname;
const TSCONFIG = path.join(__dirname, '..', '..', 'tsconfig.json');

/** The sources of the e2e extensions: .ts files become CommonJS .js (server side), .mts files ES module .mjs (client side). */
const sources = (folder: string): string[] => fs.readdirSync(folder, {withFileTypes: true}).flatMap(entry => {
  const p = path.join(folder, entry.name);
  if (entry.isDirectory()) {
    return sources(p);
  }
  return /\.m?ts$/.test(entry.name) && !entry.name.endsWith('.d.ts') && p !== __filename ? [p] : [];
});

/**
 * Type-checks the e2e extensions with the e2e tests' tsconfig and transpiles them next to their sources,
 * like an extension author builds theirs. Throws on a type error, so the e2e run fails on an extension API that
 * doesn't type-check (e.g. a module's init() or an element's context).
 */
export const buildE2eExtensions = (): void => {
  const files = sources(EXTENSIONS_FOLDER);
  const config = ts.getParsedCommandLineOfConfigFile(TSCONFIG, {}, {
    ...ts.sys,
    onUnRecoverableConfigFileDiagnostic: d => {
      throw new Error(ts.flattenDiagnosticMessageText(d.messageText, '\n'));
    }
  })!;
  // with the global typings of the tsconfig (e.g. the backend's), as the extensions use the backend's types
  const program = ts.createProgram([...files, ...config.fileNames.filter(f => f.endsWith('.d.ts'))], {...config.options, noEmit: true});
  const diagnostics = ts.getPreEmitDiagnostics(program);
  if (diagnostics.length > 0) {
    throw new Error('The e2e extensions have type errors:\n' + ts.formatDiagnostics(diagnostics, {
      getCanonicalFileName: f => f,
      getCurrentDirectory: () => process.cwd(),
      getNewLine: () => '\n'
    }));
  }
  for (const file of files) {
    const esm = file.endsWith('.mts');
    const {outputText} = ts.transpileModule(fs.readFileSync(file, 'utf8'), {
      fileName: file,
      compilerOptions: {target: ts.ScriptTarget.ES2022, module: esm ? ts.ModuleKind.ES2022 : ts.ModuleKind.CommonJS}
    });
    fs.writeFileSync(file.replace(/\.m?ts$/, esm ? '.mjs' : '.js'), outputText);
  }
};
