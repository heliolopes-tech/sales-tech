// Sales Tech: app independiente de Datapar. Confirma el login de Cloudflare Access en TODA solicitud,
// entrega las páginas del entrenamiento y registra las notas del quiz en KV (binding NOTAS).
// Sin la configuración de Access no muestra nada (falla cerrada).
const ARQUIVOS = { '/': 'index.html', '/index.html': 'index.html', '/quiz.html': 'quiz.html', '/fichas.html': 'fichas.html', '/painel.html': 'painel.html', '/videos.html': 'videos.html', '/slides.pdf': 'slides.pdf' };
const TOTAIS = [10, 7, 8, 4]; // preguntas por módulo (quiz.html)
const MIN = 60 * 1000;
const SEGURANCA = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', 'x-robots-tag': 'noindex, nofollow', 'referrer-policy': 'no-referrer' };

let chaves = { em: 0, lista: [] };
const texto = (status, msg) => new Response(msg, { status, headers: { 'content-type': 'text/plain; charset=utf-8', ...SEGURANCA } });
const json = (corpo, status = 200) => new Response(JSON.stringify(corpo), { status, headers: { 'content-type': 'application/json; charset=utf-8', ...SEGURANCA } });
const b64 = (s) => Uint8Array.from(atob(s.replace(/-/g, '+').replace(/_/g, '/')), (c) => c.charCodeAt(0));
const parte = (s) => JSON.parse(new TextDecoder().decode(b64(s)));
const gestores = (env) => String(env.GESTORES || '').toLowerCase().split(',').map((s) => s.trim()).filter(Boolean);

async function buscarChaves(team, forcar) {
  if (!forcar && chaves.lista.length && Date.now() - chaves.em < 60 * MIN) return chaves.lista;
  const r = await fetch(`https://${team}/cdn-cgi/access/certs`);
  if (!r.ok) throw new Error('certs');
  chaves = { em: Date.now(), lista: (await r.json()).keys || [] };
  return chaves.lista;
}

// Valida el token que Cloudflare Access pone en la solicitud. Devuelve el e-mail o null.
export async function usuario(request, env) {
  try {
    const token = request.headers.get('cf-access-jwt-assertion');
    if (!token) return null;
    const [h, p, s] = token.split('.');
    const cab = parte(h), dados = parte(p);
    if (cab.alg !== 'RS256') return null;
    let jwk = (await buscarChaves(env.ACCESS_TEAM, false)).find((k) => k.kid === cab.kid);
    if (!jwk && Date.now() - chaves.em > MIN) jwk = (await buscarChaves(env.ACCESS_TEAM, true)).find((k) => k.kid === cab.kid);
    if (!jwk) return null;
    const chave = await crypto.subtle.importKey('jwk', jwk, { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' }, false, ['verify']);
    if (!(await crypto.subtle.verify('RSASSA-PKCS1-v1_5', chave, b64(s), new TextEncoder().encode(`${h}.${p}`)))) return null;
    const agora = Date.now() / 1000;
    if (!(dados.exp > agora) || (dados.nbf && dados.nbf > agora + 60)) return null;
    if (dados.iss !== `https://${env.ACCESS_TEAM}` || ![].concat(dados.aud).includes(env.ACCESS_AUD)) return null;
    const email = String(dados.email || '').toLowerCase();
    return email.endsWith('@' + env.EMAIL_DOMINIO.toLowerCase()) ? email : null;
  } catch { return null; }
}

async function tratar(request, env, url, email) {
  const p = url.pathname;
  if (request.method !== 'GET' && request.method !== 'HEAD' && !p.startsWith('/api/')) return json({ erro: 'método no permitido' }, 405);
  if (/^\/videos\/regla-\d\d-\d\.mp4$/.test(p)) {
    // Video: pasa el Range para poder avanzar y reanudar.
    const r = await env.ASSETS.fetch(new Request(new URL(p, url.origin), { headers: request.headers }));
    if (!r.ok && r.status !== 206) return json({ erro: 'no encontrado' }, 404);
    const h = new Headers(r.headers);
    h.set('cache-control', 'private, max-age=3600'); h.set('x-content-type-options', 'nosniff'); h.set('x-robots-tag', 'noindex, nofollow'); h.set('content-type', 'video/mp4'); h.set('accept-ranges', 'bytes');
    return new Response(request.method === 'HEAD' ? null : r.body, { status: r.status, headers: h });
  }
  if (ARQUIVOS[p]) {
    const arquivo = ARQUIVOS[p];
    if (arquivo === 'painel.html' && !gestores(env).includes(email)) return json({ erro: 'acceso restringido al gestor' }, 403);
    const r = await env.ASSETS.fetch(new URL('/' + arquivo, url.origin));
    if (!r.ok) return json({ erro: 'no encontrado' }, 404);
    const pdf = arquivo.endsWith('.pdf');
    return new Response(request.method === 'HEAD' ? null : r.body, { headers: { 'content-type': pdf ? 'application/pdf' : 'text/html; charset=utf-8', 'x-frame-options': 'DENY', ...SEGURANCA } });
  }
  if (p === '/api/sales-tech/eu' && request.method === 'GET') return json({ email, gestor: gestores(env).includes(email), registro: !!env.NOTAS });
  if (p === '/api/sales-tech/nota' && request.method === 'POST') {
    if (request.headers.get('x-painel') !== '1') return json({ erro: 'rechazado' }, 403);
    if (!env.NOTAS) return json({ erro: 'registro no activado' }, 503);
    let d;
    try { d = await request.json(); } catch { return json({ erro: 'solicitud inválida' }, 400); }
    const m = Number(d.modulo), acertos = Number(d.acertos), total = Number(d.total);
    if (!Number.isInteger(m) || m < 1 || m > 4 || total !== TOTAIS[m - 1] || !Number.isInteger(acertos) || acertos < 0 || acertos > total) return json({ erro: 'datos inválidos' }, 400);
    const chave = 'nota:' + email;
    const atual = (await env.NOTAS.get(chave, 'json')) || {};
    const ant = atual['m' + m] || {};
    atual['m' + m] = { ultima: acertos, melhor: Math.max(ant.melhor || 0, acertos), de: total, tentativas: (ant.tentativas || 0) + 1, em: new Date().toISOString() };
    // El resumen va también en los metadatos de la clave: el panel lee todo con una sola llamada.
    await env.NOTAS.put(chave, JSON.stringify(atual), { metadata: atual });
    return json({ ok: true });
  }
  if (p === '/api/sales-tech/notas' && request.method === 'GET') {
    if (!gestores(env).includes(email)) return json({ erro: 'acceso restringido al gestor' }, 403);
    if (!env.NOTAS) return json({ erro: 'registro no activado' }, 503);
    const lista = await env.NOTAS.list({ prefix: 'nota:', limit: 1000 });
    return json({ pessoas: lista.keys.map((k) => ({ email: k.name.slice(5), ...(k.metadata || {}) })) });
  }
  return json({ erro: 'no encontrado' }, 404);
}

export default {
  async fetch(request, env) {
    if (!env.ACCESS_TEAM || !env.ACCESS_AUD || !env.EMAIL_DOMINIO) return texto(503, 'Login todavía no configurado.');
    const email = await usuario(request, env);
    if (!email) return texto(403, 'Acceso restringido. Entra con tu correo de la empresa.');
    return tratar(request, env, new URL(request.url), email);
  },
};
