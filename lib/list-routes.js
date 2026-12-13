// Reads routes from a NestJS application's decorator metadata, the same metadata Nest uses to register them.
// Metadata keys are plain strings (see @nestjs/common/constants), so they are spelled out here instead of
// importing @nestjs/common: this package then has no dependencies and works with whatever Nest version the app uses.

const K = {
  path: 'path',
  method: 'method',
  version: '__version__',
  host: 'host',
  guards: '__guards__',
  interceptors: '__interceptors__',
  pipes: '__pipes__',
  filters: '__exceptionFilters__',
  args: '__routeArguments__',
  customArgs: '__customRouteArgs__',
  httpCode: '__httpCode__',
  headers: '__headers__',
  redirect: '__redirect__',
  render: '__renderTemplate__',
  sse: '__sse__',
  modulePath: '__module_path__',
  paramTypes: 'design:paramtypes',
};
// Everything else found on a handler or controller is user metadata (SetMetadata / Reflector decorators): shown as-is.
const NEST_KEYS = new Set([
  ...Object.values(K),
  '__sseOptions__',
  '__responsePassthrough__',
  '__controller__',
  '__injectable__',
  'scope:options',
]);
const isNestKey = (k) => typeof k !== 'string' || NEST_KEYS.has(k) || k.startsWith('design:') || k.startsWith('swagger/');

// @nestjs/common RequestMethod and RouteParamtypes enums
const METHODS = ['GET', 'POST', 'PUT', 'DELETE', 'PATCH', 'ALL', 'OPTIONS', 'HEAD', 'SEARCH', 'PROPFIND', 'PROPPATCH', 'MKCOL', 'COPY', 'MOVE', 'LOCK', 'UNLOCK'];
const ALL = 5;
const PARAM_SOURCES = ['Req', 'Res', 'Next', 'Body', 'Query', 'Param', 'Headers', 'Session', 'UploadedFile', 'UploadedFiles', 'HostParam', 'Ip', 'RawBody', 'Ack'];
const VALIDATED_SOURCES = { Body: 'body', Query: 'query', Param: 'param', Headers: 'headers' };
const PRIMITIVE_NAMES = new Map([[String, 'string'], [Number, 'number'], [Boolean, 'boolean'], [Object, 'object'], [Array, 'array']]);
const BUILTIN_TYPES = new Set([String, Number, Boolean, Object, Array, Function, Promise, Symbol, BigInt, Date]);

const meta = (key, target, prop) => (prop === undefined ? Reflect.getMetadata(key, target) : Reflect.getMetadata(key, target, prop));
const nameOf = (x) => (typeof x === 'function' ? x.name : x?.constructor?.name) || '<anonymous>';
const names = (list) => (list ?? []).map((x) => nameOf(x?.metatype ?? x?.instance ?? x));
const slash = (p) => `/${String(p ?? '').replace(/^\/+|\/+$/g, '')}`;
const join = (...parts) => slash(parts.filter(Boolean).map((p) => String(p).replace(/^\/+|\/+$/g, '')).filter(Boolean).join('/'));
const asArray = (v) => (v === undefined ? [] : Array.isArray(v) ? v : [v]);
const versionText = (v) =>
  v === undefined ? undefined : asArray(v).map((x) => (typeof x === 'symbol' ? 'neutral' : String(x))).join(',');
const short = (v) => {
  const text = typeof v === 'function' ? v.name || 'fn' : JSON.stringify(v) ?? String(v);
  return text.length > 60 ? `${text.slice(0, 57)}...` : text;
};

function methodNames(proto) {
  const seen = new Set();
  for (let p = proto; p && p !== Object.prototype; p = Object.getPrototypeOf(p)) {
    for (const name of Object.getOwnPropertyNames(p)) {
      if (name === 'constructor' || seen.has(name)) continue;
      const desc = Object.getOwnPropertyDescriptor(p, name);
      if (typeof desc.value === 'function') seen.add(name);
    }
  }
  return [...seen];
}

/** Nest middleware route patterns ('users/*', '{*splat}', ':id', '(.*)') to a RegExp over the route path. */
function patternToRegExp(path) {
  const source = slash(path)
    .replace(/[.+?^$|[\]\\]/g, '\\$&')
    .replace(/\{\*\w*\}|\(\.\*\)|\*\w*/g, '\u0000')
    .replace(/\{([^}]*)\}/g, '(?:$1)?')
    .replace(/:\w+/g, '[^/]+')
    .replace(/\u0000/g, '.*');
  return new RegExp(`^${source}/?$`);
}

function matchesRouteInfo(info, route) {
  if (info.method !== undefined && info.method !== ALL && info.method !== -1 && info.method !== route.methodCode) return false;
  if (info.version !== undefined && route.versionValue !== undefined && versionText(info.version) !== versionText(route.versionValue)) return false;
  return patternToRegExp(info.path).test(route.basePath);
}

function middlewareFor(app, route) {
  const configs = app.middlewareContainer?.getConfigurations?.();
  if (!configs) return [];
  const result = [];
  for (const set of configs.values()) {
    for (const config of set) {
      const included = (config.forRoutes ?? []).some((info) => matchesRouteInfo(info, route));
      const excluded = (config.exclude ?? []).some((info) => matchesRouteInfo(info, route));
      if (included && !excluded) result.push(...names(config.middleware));
    }
  }
  return result;
}

/** class-validator rules of a DTO class, recursing into @ValidateNested properties. */
function dtoRules(cls, prefix, deps, seen = new Set()) {
  const storage = deps.classValidator?.getMetadataStorage?.();
  if (!storage || seen.has(cls)) return [];
  seen.add(cls);
  const byProp = new Map();
  for (const m of storage.getTargetValidationMetadatas(cls, '', true, false)) {
    if (!byProp.has(m.propertyName)) byProp.set(m.propertyName, []);
    byProp.get(m.propertyName).unshift(m); // decorators run bottom-up: restore source order
  }
  const lines = [];
  for (const [prop, list] of byProp) {
    const optional = list.some((m) => m.type === 'conditionalValidation' && m.name === 'isOptional');
    const rules = [];
    let nested = false;
    for (const m of list) {
      if (m.type === 'conditionalValidation' && m.name === 'isOptional') continue;
      if (m.type === 'nestedValidation') {
        nested = true;
        continue;
      }
      const args = (m.constraints ?? []).filter((c) => c !== undefined && typeof c !== 'function');
      rules.push(`${m.name ?? m.type}${args.length ? `(${args.map(short).join(', ')})` : ''}${m.each ? ' each' : ''}`);
    }
    const field = `${prefix}.${prop}${optional ? '?' : ''}`;
    if (rules.length || !nested) lines.push(`${field}: ${rules.join(', ') || 'validated'}`);
    if (nested) {
      const type = deps.classTransformer?.defaultMetadataStorage?.findTypeMetadata?.(cls, prop)?.typeFunction?.() ?? meta('design:type', cls.prototype, prop);
      if (type && !BUILTIN_TYPES.has(type)) lines.push(...dtoRules(type, `${prefix}.${prop}`, deps, seen));
    }
  }
  return lines;
}

function describeParams(controller, methodName, deps) {
  const args = meta(K.args, controller, methodName) ?? {};
  const types = meta(K.paramTypes, controller.prototype, methodName) ?? [];
  return Object.entries(args)
    .map(([key, value]) => {
      const [typeKey] = key.split(':');
      const custom = typeKey.includes(K.customArgs);
      const source = custom ? `@${value.factory?.name || 'Custom'}` : `@${PARAM_SOURCES[Number(typeKey)] ?? typeKey}`;
      const type = types[value.index];
      return {
        index: value.index,
        decorator: source,
        source: custom ? 'custom' : PARAM_SOURCES[Number(typeKey)],
        name: typeof value.data === 'string' ? value.data : undefined,
        type: type ? (PRIMITIVE_NAMES.get(type) ?? nameOf(type)) : undefined,
        typeRef: type,
        pipes: names(value.pipes),
      };
    })
    .sort((a, b) => a.index - b.index);
}

function describeValidation(params, pipes, deps) {
  const lines = [];
  for (const p of params) {
    const prefix = VALIDATED_SOURCES[p.source];
    if (!prefix) continue;
    const field = p.name ? `${prefix}.${p.name}` : prefix;
    if (p.pipes.length) lines.push(`${field}: ${p.pipes.join(', ')}`);
    if (p.typeRef && !BUILTIN_TYPES.has(p.typeRef)) lines.push(...dtoRules(p.typeRef, field, deps));
  }
  const usesDtoRules = lines.some((l) => !/: \w+Pipe(, \w+Pipe)*$/.test(l));
  const hasValidationPipe = [...pipes, ...params.flatMap((p) => p.pipes)].includes('ValidationPipe');
  if (usesDtoRules && !hasValidationPipe) lines.push('warning: no ValidationPipe applies, so these DTO rules are not enforced');
  return lines;
}

function userMetadata(controller, handler) {
  const out = {};
  for (const target of [controller, handler]) {
    for (const key of Reflect.getMetadataKeys(target)) if (!isNestKey(key)) out[key] = meta(key, target);
  }
  return Object.fromEntries(Object.entries(out).map(([k, v]) => [k, short(v)]));
}

/**
 * @param app the NestApplication instance (after init)
 * @param deps { RoutePathFactory, classValidator?, classTransformer? } loaded from the app's own node_modules
 */
export function listRoutes(app, deps) {
  const config = app.config;
  const container = app.container;
  if (!config || !container) throw new Error('Not a NestJS application instance');
  const factory = new deps.RoutePathFactory(config);
  const globalPrefix = slash(config.getGlobalPrefix()).replace(/^\/$/, '');
  const versioningOptions = config.getVersioning();
  const global = {
    guards: names([...config.getGlobalGuards(), ...config.getGlobalRequestGuards()]),
    interceptors: names([...config.getGlobalInterceptors(), ...config.getGlobalRequestInterceptors()]),
    pipes: names([...config.getGlobalPipes(), ...config.getGlobalRequestPipes()]),
    filters: names([...config.getGlobalFilters(), ...config.getGlobalRequestFilters()]),
  };
  const modules = container.getModules();

  const routes = [];
  for (const module of modules.values()) {
    const modulePath = meta(K.modulePath + modules.applicationId, module.metatype) ?? meta(K.modulePath, module.metatype);
    for (const wrapper of module.controllers.values()) {
      const controller = wrapper.metatype;
      if (typeof controller !== 'function') continue;
      const controllerVersion = versioningOptions ? (meta(K.version, controller) ?? versioningOptions.defaultVersion) : undefined;
      const host = meta(K.host, controller);
      const requestScoped = wrapper.isDependencyTreeStatic?.() === false;

      for (const methodName of methodNames(controller.prototype)) {
        const handler = controller.prototype[methodName];
        const methodPaths = meta(K.path, handler);
        if (methodPaths === undefined) continue;
        const methodCode = meta(K.method, handler) ?? 0;
        const methodVersion = meta(K.version, handler);
        const params = describeParams(controller, methodName, deps);
        const enhancer = (key) => [...global[key], ...names(meta(K[key], controller)), ...names(meta(K[key], handler))];
        const pipes = enhancer('pipes');
        const headers = meta(K.headers, handler);
        const redirect = meta(K.redirect, handler);

        for (const ctrlPath of asArray(meta(K.path, controller))) {
          for (const methodPath of asArray(methodPaths)) {
            const pathMeta = { ctrlPath: slash(ctrlPath), methodPath: slash(methodPath), modulePath, globalPrefix, controllerVersion, methodVersion, versioningOptions };
            const versionValue = versioningOptions ? factory.getVersion(pathMeta) : undefined;
            const base = { basePath: join(modulePath, ctrlPath, methodPath), methodCode, versionValue };
            for (const path of factory.create(pathMeta, methodCode)) {
              routes.push({
                method: METHODS[methodCode] ?? String(methodCode),
                path,
                ...(versionValue !== undefined && { version: versionText(versionValue) }),
                controller: controller.name,
                handler: `${controller.name}#${methodName}`,
                module: module.metatype?.name,
                middleware: middlewareFor(app, base),
                guards: enhancer('guards'),
                interceptors: enhancer('interceptors'),
                pipes,
                filters: enhancer('filters'),
                params: params.map(({ typeRef, index, ...p }) => p),
                validation: describeValidation(params, pipes, deps),
                metadata: userMetadata(controller, handler),
                status: meta(K.httpCode, handler) ?? (methodCode === 1 ? 201 : 200),
                ...(headers?.length && { responseHeaders: Object.fromEntries(headers.map((h) => [h.name, h.value])) }),
                ...(redirect && { redirect: redirect.url }),
                ...(meta(K.render, handler) && { render: meta(K.render, handler) }),
                ...(meta(K.sse, handler) && { sse: true }),
                ...(host && { host: versionText(host) }),
                ...(requestScoped && { scope: 'request' }),
              });
            }
          }
        }
      }
    }
  }
  return routes;
}

/** Case-insensitive filters; `method` takes a comma list (get,post). ALL routes match any method. */
export function filterRoutes(routes, { path, method, guard, controller } = {}) {
  const methods = method?.toUpperCase().split(',').map((m) => m.trim());
  const has = (text, needle) => String(text).toLowerCase().includes(needle.toLowerCase());
  return routes.filter(
    (r) =>
      (!path || has(r.path, path)) &&
      (!methods || methods.includes(r.method) || r.method === 'ALL') &&
      (!guard || r.guards.some((g) => has(g, guard))) &&
      (!controller || has(r.handler, controller)),
  );
}
