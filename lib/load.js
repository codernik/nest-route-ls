import { createRequire } from 'node:module';
import { dirname } from 'node:path';
import { pathToFileURL } from 'node:url';

const tryRequire = (require, id) => {
  try {
    return require(id);
  } catch {
    return undefined;
  }
};

// esbuild-based loaders (tsx) drop emitDecoratorMetadata, which Nest's DI needs, so .ts goes through ts-node.
function registerTypeScript(require, entry) {
  if (require.extensions['.ts']) return; // already registered (e.g. node -r ts-node/register)
  const tsNode = tryRequire(require, 'ts-node');
  if (!tsNode) throw new Error('running a .ts entry needs ts-node in your project (npm i -D ts-node), or build first and pass dist/main.js');
  try {
    tsNode.register({ transpileOnly: true, projectSearchDir: dirname(entry) });
  } catch (e) {
    throw new Error(`ts-node could not start (${e.message}). TypeScript 7 has no JS API for ts-node: build first and pass dist/main.js`);
  }
  tryRequire(require, 'tsconfig-paths/register');
}

/**
 * Runs the app's bootstrap file with listen() replaced by init(), and returns the initialised NestApplication
 * plus the helpers listRoutes() needs, all loaded from the app's own node_modules.
 */
export async function loadNestApp(entry, { timeoutMs = 30_000 } = {}) {
  const require = createRequire(entry);
  const core = tryRequire(require, '@nestjs/core');
  if (!core?.NestApplication) throw new Error(`@nestjs/core not found from ${entry}; run this inside your NestJS project`);
  const isTs = /\.[cm]?ts$/.test(entry);
  if (isTs) registerTypeScript(require, entry);

  let resolveApp, rejectApp;
  const ready = new Promise((resolve, reject) => ((resolveApp = resolve), (rejectApp = reject)));
  // Patch the prototype: the app object NestFactory returns is a Proxy that ignores property writes.
  core.NestApplication.prototype.listen = async function () {
    await this.init();
    resolveApp(this);
    return this.getHttpServer();
  };
  // a bootstrap file calls NestFactory.create() right away; if nothing does, fail fast instead of waiting
  let creating = false;
  const factoryProto = Object.getPrototypeOf(core.NestFactory);
  const create = factoryProto.create;
  factoryProto.create = function (...args) {
    creating = true;
    return create.apply(this, args);
  };
  const notBootstrap = setTimeout(() => {
    if (!creating) rejectApp(new Error(`${entry} did not call NestFactory.create(); pass the file that bootstraps the app (usually main.ts / dist/main.js)`));
  }, 5_000);
  const onError = (e) => rejectApp(e instanceof Error ? e : new Error(String(e)));
  process.once('unhandledRejection', onError);
  const timer = setTimeout(
    () => rejectApp(new Error(`app.listen() was not called within ${timeoutMs / 1000}s; is ${entry} the file that bootstraps the app?`)),
    timeoutMs,
  );
  // the app's startup logs ("Mapped {...} route") would bury the output; errors still go to stderr
  const write = process.stdout.write;
  process.stdout.write = () => true;
  try {
    if (isTs) require(entry);
    else await import(pathToFileURL(entry).href);
    const app = await ready;
    return {
      app,
      deps: {
        RoutePathFactory: require('@nestjs/core/router/route-path-factory').RoutePathFactory,
        classValidator: tryRequire(require, 'class-validator'),
        classTransformer: tryRequire(require, 'class-transformer/cjs/storage'),
      },
    };
  } finally {
    clearTimeout(timer);
    clearTimeout(notBootstrap);
    process.stdout.write = write;
    process.off('unhandledRejection', onError);
  }
}
