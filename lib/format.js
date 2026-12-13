const METHOD_COLORS = { GET: 32, HEAD: 36, POST: 33, PUT: 34, PATCH: 34, DELETE: 31, OPTIONS: 90, ALL: 35 };

const painter = (color) => (code, text) => (color ? `\x1b[${code}m${text}\x1b[0m` : text);
const plural = (n, word) => `${n} ${word}${n === 1 ? '' : 's'}`;
const header = (c, title) => (title ? `\n ${c(1, 'NestJS routes')} ${c(90, '· ' + title)}\n` : '');
const paintPath = (c, path) => path.replace(/:\w+\??|\*\w*|\{[^}]*\}/g, (m) => c(33, m));

export function formatTable(routes, { color = false, title } = {}) {
  const c = painter(color);
  if (!routes.length) return `${header(c, title)}\n ${c(33, 'No routes found.')}\n`;
  const columns = [
    { title: 'METHOD', value: (r) => r.method, style: (t, r) => c(`1;${METHOD_COLORS[r.method] ?? 37}`, t) },
    { title: 'PATH', value: (r) => r.path, style: (t) => paintPath(c, t) },
    ...(routes.some((r) => r.version) ? [{ title: 'VERSION', value: (r) => r.version ?? '—', style: (t) => c(35, t) }] : []),
    { title: 'HANDLER', value: (r) => r.handler, style: (t) => t.replace(/#.*/, (m) => c(36, m)) },
    { title: 'GUARDS', value: (r) => r.guards.join(', ') || '—', style: (t) => c(2, t) },
  ];
  const widths = columns.map((col) => Math.max(col.title.length, ...routes.map((r) => col.value(r).length)));
  const rule = (l, m, r) => c(90, ` ${l}${widths.map((w) => '─'.repeat(w + 2)).join(m)}${r}`);
  const bar = c(90, '│');
  // pad on the plain text, then style, so ANSI codes do not skew the column widths
  const row = (cells) => ` ${bar}${cells.map(([text, styled], i) => ` ${styled}${' '.repeat(widths[i] - text.length)} `).join(bar)}${bar}`;

  const lines = [header(c, title), rule('┌', '┬', '┐'), row(columns.map((col) => [col.title, c(1, col.title)])), rule('├', '┼', '┤')];
  routes.forEach((r, i) => {
    if (i > 0 && r.controller !== routes[i - 1].controller) lines.push(rule('├', '┼', '┤'));
    lines.push(row(columns.map((col) => [col.value(r), col.style(col.value(r), r)])));
  });
  lines.push(rule('└', '┴', '┘'));
  const counts = {};
  for (const r of routes) counts[r.method] = (counts[r.method] ?? 0) + 1;
  const summary = Object.entries(counts).map(([m, n]) => `${c(METHOD_COLORS[m] ?? 37, m)} ${n}`).join(c(90, '  ·  '));
  const controllers = new Set(routes.map((r) => r.controller)).size;
  lines.push(` ${c(1, plural(routes.length, 'route'))}${c(90, ` in ${plural(controllers, 'controller')}`)}   ${summary}\n`);
  return lines.join('\n');
}

/** One card per route with everything known about it. */
export function formatDetails(routes, { color = false, title } = {}) {
  const c = painter(color);
  if (!routes.length) return `${header(c, title)}\n ${c(33, 'No routes found.')}\n`;
  const label = (name) => c(90, `   ${name.padEnd(14)}`);
  const indent = ' '.repeat(17);
  const chain = (list) => (list.length ? list.join(c(90, ' → ')) : c(90, '—'));
  const methodWidth = Math.max(...routes.map((r) => r.method.length));
  const pathWidth = Math.max(...routes.map((r) => r.path.length));
  const handlerWidth = Math.max(...routes.map((r) => r.handler.length));

  const lines = [header(c, title)];
  routes.forEach((r, i) => {
    if (i > 0) lines.push(c(90, ` ${'─'.repeat(methodWidth + pathWidth + handlerWidth + 6)}`));
    lines.push(
      ` ${c(`1;${METHOD_COLORS[r.method] ?? 37}`, r.method.padEnd(methodWidth))}  ${c(1, paintPath(c, r.path))}${' '.repeat(pathWidth - r.path.length)}  ` +
        `${r.handler.replace(/#.*/, (m) => c(36, m))}${c(90, r.module ? `  (${r.module})` : '')}`,
    );
    const facts = [r.version && `version ${r.version}`, `status ${r.status}`, r.scope && `${r.scope}-scoped`, r.host && `host ${r.host}`, r.sse && 'SSE']
      .filter(Boolean)
      .join(c(90, ' · '));
    lines.push(label('info') + facts);
    if (r.middleware.length) lines.push(label('middleware') + chain(r.middleware));
    lines.push(label('guards') + chain(r.guards));
    if (r.interceptors.length) lines.push(label('interceptors') + chain(r.interceptors));
    if (r.pipes.length) lines.push(label('pipes') + chain(r.pipes));
    if (r.filters.length) lines.push(label('filters') + chain(r.filters));
    r.params.forEach((p, j) => {
      const args = [p.name && `'${p.name}'`, ...p.pipes].filter(Boolean).join(', ');
      lines.push((j ? indent : label('params')) + `${c(35, p.decorator)}(${args})${p.type ? c(90, ': ') + p.type : ''}`);
    });
    r.validation.forEach((v, j) => lines.push((j ? indent : label('validation')) + (v.startsWith('warning:') ? c(31, v) : c(32, v))));
    Object.entries(r.metadata).forEach(([k, v], j) => lines.push((j ? indent : label('metadata')) + `${k} = ${c(33, v)}`));
    if (r.responseHeaders) lines.push(label('headers') + Object.entries(r.responseHeaders).map(([k, v]) => `${k}: ${v}`).join(', '));
    if (r.redirect) lines.push(label('redirect') + r.redirect);
    if (r.render) lines.push(label('render') + r.render);
  });
  const validated = routes.filter((r) => r.validation.some((v) => !v.startsWith('warning:'))).length;
  const guarded = routes.filter((r) => r.guards.length).length;
  lines.push('', ` ${c(1, plural(routes.length, 'route'))}${c(90, `   ·   ${guarded} guarded   ·   ${validated} with validation`)}\n`);
  return lines.join('\n');
}
