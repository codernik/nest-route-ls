#!/usr/bin/env node
import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { parseArgs } from 'node:util';
import { formatDetails, formatTable } from '../lib/format.js';
import { filterRoutes, listRoutes } from '../lib/list-routes.js';
import { loadNestApp } from '../lib/load.js';

const HELP = `
Usage: nest-route-ls [entry-file] [options]

  entry-file              File that bootstraps the app (calls NestFactory.create + app.listen).
                          Defaults to dist/main.js, then src/main.ts. A .ts file runs through ts-node.

Options:
  -p, --path <text>       Filter by path (substring)
  -m, --method <list>     Filter by method, e.g. get or get,post
  -g, --guard <text>      Filter by guard name (substring)
  -c, --controller <text> Filter by controller or handler, e.g. Users or Users#create
  -d, --details           One card per route: middleware, guards, interceptors, pipes, filters,
                          params, DTO validation rules, metadata, status, version
      --json              Print routes as JSON
  -v, --version           Show version
  -h, --help              Show this help

Examples:
  npx nest-route-ls
  npx nest-route-ls dist/main.js -m post,put -c Users
  npx nest-route-ls src/main.ts -d -g Auth
`;

const fail = (message) => {
  console.error(`nest-route-ls: ${message}`);
  process.exit(1);
};

let opts, positionals;
try {
  ({ values: opts, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      path: { type: 'string', short: 'p' },
      method: { type: 'string', short: 'm' },
      guard: { type: 'string', short: 'g' },
      controller: { type: 'string', short: 'c' },
      details: { type: 'boolean', short: 'd' },
      json: { type: 'boolean' },
      version: { type: 'boolean', short: 'v' },
      help: { type: 'boolean', short: 'h' },
    },
  }));
} catch (e) {
  fail(`${e.message}\n${HELP}`);
}

if (opts.help) {
  console.log(HELP);
  process.exit(0);
}
if (opts.version) {
  console.log(JSON.parse(readFileSync(new URL('../package.json', import.meta.url))).version);
  process.exit(0);
}

const file = positionals[0] ?? ['dist/main.js', 'src/main.ts'].find((f) => existsSync(f));
if (!file) fail(`no entry file given and neither dist/main.js nor src/main.ts exists\n${HELP}`);
if (!existsSync(file)) fail(`${file} does not exist`);

try {
  const { app, deps } = await loadNestApp(resolve(file));
  const routes = filterRoutes(listRoutes(app, deps), opts);
  const color = process.stdout.isTTY && !process.env.NO_COLOR;
  const format = opts.details ? formatDetails : formatTable;
  console.log(opts.json ? JSON.stringify(routes, null, 2) : format(routes, { color, title: file }));
  process.exit(0); // the app may hold DB connections or timers open
} catch (e) {
  fail(e.message);
}
