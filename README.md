# nest-route-ls

Laravel `route:list` for NestJS. Lists every route with its final path (global prefix, versioning and
RouterModule applied), handler, guards, interceptors, pipes, filters, middleware, parameters and DTO validation rules.
Zero dependencies: it uses your project's own `@nestjs/core`.

```sh
npx nest-route-ls                      # uses dist/main.js, or src/main.ts
npx nest-route-ls dist/main.js -d      # one detailed card per route
```

```
 ┌────────┬───────────────────┬─────────┬───────────────────────────┬──────────────────────────────────────┐
 │ METHOD │ PATH              │ VERSION │ HANDLER                   │ GUARDS                               │
 ├────────┼───────────────────┼─────────┼───────────────────────────┼──────────────────────────────────────┤
 │ GET    │ /health           │ neutral │ HealthController#check    │ ThrottleGuard                        │
 ├────────┼───────────────────┼─────────┼───────────────────────────┼──────────────────────────────────────┤
 │ GET    │ /api/v1/users     │ 1       │ UsersController#findAll   │ ThrottleGuard, AuthGuard             │
 │ POST   │ /api/v1/users     │ 1       │ UsersController#create    │ ThrottleGuard, AuthGuard, RolesGuard │
 └────────┴───────────────────┴─────────┴───────────────────────────┴──────────────────────────────────────┘
```

With `-d`:

```
 POST  /api/v1/users  UsersController#create  (UsersModule)
   info          version 1 · status 202
   middleware    TenantMiddleware
   guards        ThrottleGuard → AuthGuard → RolesGuard
   interceptors  LoggingInterceptor
   pipes         ValidationPipe
   filters       HttpErrorFilter
   params        @Body(): CreateUserDto
                 @Headers('x-tenant'): string
   validation    body.email: isEmail
                 body.name: isString, maxLength(50)
                 body.age?: isInt, min(18)
                 body.address.city: isString
   metadata      roles = ["admin"]
```

## Options

```
Usage: nest-route-ls [entry-file] [options]

  entry-file              File that bootstraps the app (calls NestFactory.create + app.listen).
                          Defaults to dist/main.js, then src/main.ts. A .ts file runs through ts-node.

  -p, --path <text>       Filter by path (substring)
  -m, --method <list>     Filter by method, e.g. get or get,post
  -g, --guard <text>      Filter by guard name (substring)
  -c, --controller <text> Filter by controller or handler, e.g. Users or Users#create
  -d, --details           One card per route
      --json              Print routes as JSON
  -v, --version           Show version
  -h, --help              Show this help
```

## How it works

It runs your bootstrap file with `app.listen()` replaced by `app.init()`, so no port is opened, then reads the same
decorator metadata Nest uses to register routes, and exits. Paths are built with Nest's own `RoutePathFactory`, so
they match what Nest logs at startup. Your app's startup logs are hidden; errors still print. Because `init()` runs,
`onModuleInit` / `onApplicationBootstrap` hooks run too (e.g. database connections), as they would on a normal start.

- **guards / interceptors / pipes / filters**: global (`useGlobal*()` and `APP_*` providers), then controller, then method.
- **middleware**: from `configure(consumer)` in your modules, matched to each route.
- **validation**: class-validator rules of `@Body()`, `@Query()`, `@Param()` and `@Headers()` DTOs (nested DTOs
  included), plus parameter pipes like `ParseIntPipe`. Warns when DTO rules exist but no `ValidationPipe` applies.
- **metadata**: your own `SetMetadata()` / `Reflector` decorators, such as `@Roles()` or `@Public()`.

## TypeScript source

Passing a `.ts` file needs `ts-node` in your project (Nest projects include it) with TypeScript 5. `tsconfig-paths`
is registered too if installed. tsx does not work for Nest apps because esbuild does not emit decorator metadata.
On TypeScript 7, build first and pass `dist/main.js`.

## Limits

- Express-level `app.use()` middleware is not listed, only Nest middleware.
- HTTP routes only: microservice, GraphQL and WebSocket handlers are not listed.
