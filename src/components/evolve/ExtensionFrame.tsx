'use client';

import { useEffect, useRef, useState } from 'react';

// Design-system classes available to generated UI (see the engine's system prompt).
const EXT_CSS = `
*{box-sizing:border-box}html,body{margin:0;background:transparent;color:var(--ink);font:14px/1.5 var(--font),system-ui,sans-serif}
body{padding:2px}
.card{background:var(--raised);border:1px solid var(--line);border-radius:12px;padding:16px;margin-bottom:12px}
.row{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.stack{display:flex;flex-direction:column;gap:8px}
.grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:12px}
.h1{font-size:22px;font-weight:600;letter-spacing:-.02em;margin:0 0 12px}.h2{font-size:15px;font-weight:600;margin:0 0 8px}
.muted{color:var(--ink-3)}.small{font-size:12px}
.btn{height:30px;padding:0 12px;border:1px solid var(--line);background:var(--raised);color:var(--ink);border-radius:8px;cursor:pointer;font:500 13px var(--font),system-ui}
.btn:hover{background:var(--hover)}.btn:disabled{opacity:.5;cursor:default}
.btn-primary{background:var(--ink);color:var(--paper);border-color:var(--ink)}.btn-primary:hover{opacity:.9;background:var(--ink)}
.btn-danger{color:var(--critical)}
.input,.select,.textarea,input,select,textarea{height:34px;padding:0 10px;border:1px solid var(--line);border-radius:8px;background:var(--raised);color:var(--ink);font:14px var(--font),system-ui}
textarea,.textarea{height:auto;padding:8px 10px}
.table{width:100%;border-collapse:collapse}.table th,.table td{text-align:left;padding:8px;border-bottom:1px solid var(--line)}
.table th{font-size:12px;color:var(--ink-3);font-weight:500}
.badge{display:inline-flex;align-items:center;height:20px;padding:0 8px;border-radius:999px;font-size:12px;background:var(--hover);color:var(--ink-2)}
.badge-success{background:color-mix(in srgb,var(--success) 14%,transparent);color:var(--success)}
.badge-warn{background:var(--coral-wash);color:var(--coral)}.badge-danger{background:var(--critical-wash);color:var(--critical)}
.error{color:var(--critical)}.success{color:var(--success)}.empty{padding:24px;text-align:center;color:var(--ink-3)}
`;

const TOKENS = ['--paper', '--side', '--raised', '--ink', '--ink-2', '--ink-3', '--ink-4', '--line', '--line-2', '--hover', '--press', '--coral', '--coral-wash', '--critical', '--critical-wash', '--success', '--data'];

let runtime: Promise<string> | null = null;
function loadRuntime() {
  runtime ??= Promise.all(['/vendor/react.production.min.js', '/vendor/react-dom.production.min.js']
    .map((u) => fetch(u).then((r) => { if (!r.ok) throw new Error('runtime unavailable'); return r.text(); })))
    .then((parts) => parts.join('\n;\n'));
  return runtime;
}

const esc = (s: string) => s.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--');

function buildDoc(reactJs: string, compiled: string, context: object) {
  const root = getComputedStyle(document.documentElement);
  const vars = TOKENS.map((t) => `${t}:${root.getPropertyValue(t).trim()}`).join(';');
  const font = getComputedStyle(document.body).fontFamily;
  // Opaque origin (no allow-same-origin) + CSP: no network, no forms to elsewhere, no nested frames.
  return `<!doctype html><html><head><meta charset="utf-8">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; img-src data:; font-src 'none'; connect-src 'none'; form-action 'none'">
<style>:root{${vars};--font:${font.replace(/[<>{}]/g, '')}}${EXT_CSS}</style></head><body><div id="root"></div>
<script>${esc(reactJs)}</script>
<script>
(function(){
  var n=0,pending={};
  window.addEventListener('message',function(e){var d=e.data;if(d&&d.__extRes&&pending[d.id]){pending[d.id](d.res);delete pending[d.id];}});
  window.api=function(method,opts){opts=opts||{};return new Promise(function(resolve){var id=++n;pending[id]=resolve;
    parent.postMessage({__extReq:true,id:id,method:String(method||'GET').toUpperCase(),query:opts.query||{},body:opts.body===undefined?null:opts.body},'*');});};
  new ResizeObserver(function(){parent.postMessage({__extSize:true,h:document.documentElement.scrollHeight},'*');}).observe(document.body);
})();
</script>
<script>
try {
${esc(compiled)}
  ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(App, { context: ${JSON.stringify(context).replace(/</g, '\\u003c')} }));
} catch (e) { document.body.innerHTML = '<p class="error">This add-on failed to load: ' + String(e && e.message || e).replace(/</g,'&lt;') + '</p>'; }
</script></body></html>`;
}

export function ExtensionFrame({ slug, compiled, title, context = {}, minHeight = 200, maxHeight = 2400 }: {
  slug: string; compiled: string; title: string; context?: { entity?: string; recordId?: string }; minHeight?: number; maxHeight?: number;
}) {
  const ref = useRef<HTMLIFrameElement>(null);
  const [doc, setDoc] = useState<string | null>(null);
  const [height, setHeight] = useState(minHeight);
  const [error, setError] = useState('');
  const ctxKey = JSON.stringify(context);

  useEffect(() => {
    let alive = true;
    loadRuntime().then((js) => { if (alive) setDoc(buildDoc(js, compiled, JSON.parse(ctxKey))); }).catch(() => setError('Add-on runtime unavailable'));
    return () => { alive = false; };
  }, [compiled, ctxKey]);

  useEffect(() => {
    const onMessage = async (e: MessageEvent) => {
      if (!ref.current || e.source !== ref.current.contentWindow) return; // only our frame
      const d = e.data;
      if (d?.__extSize) { setHeight(Math.max(minHeight, Math.min(maxHeight, Number(d.h) + 4 || minHeight))); return; }
      if (!d?.__extReq) return;
      let res;
      try {
        const r = await fetch(`/api/evolve/invoke/${slug}`, {
          method: 'POST', headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ method: d.method, query: d.query, body: d.body, context: JSON.parse(ctxKey) }),
        });
        res = await r.json();
      } catch { res = { status: 502, body: { error: 'network error' } }; }
      ref.current?.contentWindow?.postMessage({ __extRes: true, id: d.id, res }, '*');
    };
    window.addEventListener('message', onMessage);
    return () => window.removeEventListener('message', onMessage);
  }, [slug, ctxKey, minHeight, maxHeight]);

  if (error) return <p className="text-sm text-critical">{error}</p>;
  if (!doc) return <div className="animate-pulse rounded-card bg-hover" style={{ height: minHeight }} />;
  return <iframe ref={ref} title={title} sandbox="allow-scripts allow-forms" srcDoc={doc} className="w-full border-0" style={{ height }} />;
}
