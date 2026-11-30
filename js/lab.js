/* Simulator lab (shared kit): pick inputs, switch controls on/off, run, and read the hop-by-hop trace.
   Each project defines window.SIM = { fields, controls, env, defaults, run(cfg) }. Nothing leaves the browser. */
window.LAB = (function () {
  const clone = o => JSON.parse(JSON.stringify(o));
  const RES = { pass: ['✓', 'ok'], block: ['⛔', 'blk'], flag: ['⚑', 'flg'], fail: ['✕', 'bad'], warn: ['!', 'flg'], info: ['·', 'inf'] };
  const VER = { SAFE: ['allow', '✓ SAFE'], BLOCKED: ['allow', '⛔ ATTACK STOPPED'], INCIDENT: ['deny', '✕ INCIDENT'], CONTAINED: ['cont', '◐ DETECTED & CONTAINED'] };
  function css() {
    if (document.getElementById('simCss')) return; const s = document.createElement('style'); s.id = 'simCss'; s.textContent = `
.simwrap{position:absolute;inset:0;display:flex;flex-direction:column;gap:8px;padding:48px 12px 10px;box-sizing:border-box;overflow:hidden}
.simwrap .sbx-task{position:static;flex:none}
.simw{display:grid;grid-template-columns:minmax(230px,300px) 1fr;gap:14px;flex:1;min-height:0}
.simo{display:flex;flex-direction:column}.simo .labout{flex:1;min-height:0;overflow:auto}
.simf{overflow:auto;padding-right:4px;font-size:12px}.simf h4{margin:10px 0 5px;font-size:10.5px;letter-spacing:.12em;color:var(--blue)}
.simf select{width:100%;padding:6px;border:1.5px solid var(--line);border-radius:6px;background:var(--panel);color:var(--ink);font:inherit;font-size:12px}
.simf label.fl{display:block;margin:6px 0 2px;font-size:11px;color:var(--mute)}
.simf .ck{display:flex;gap:7px;align-items:flex-start;padding:4px 6px;border-radius:6px;cursor:pointer;line-height:1.35}
.simf .ck:hover{background:var(--blueSoft)}.simf .ck input{margin-top:2px;accent-color:var(--green)}.simf .ck small{display:block;color:var(--mute);font-size:10.5px}
.simf .ck.off b{color:var(--red)}
.simo{overflow:auto;min-height:0}.simo .hop{display:grid;grid-template-columns:22px 150px 1fr;gap:8px;padding:6px 8px;border-bottom:1px solid var(--line);font-size:12px;opacity:0;animation:hopin .25s forwards}
@keyframes hopin{to{opacity:1}}
.hop .i{font-weight:800;text-align:center}.hop.ok .i{color:var(--green)}.hop.blk .i,.hop.bad .i{color:var(--red)}.hop.flg .i{color:var(--amber)}.hop.inf .i{color:var(--mute)}
.hop .s{font-weight:700}.hop .n{color:var(--mute);display:block;font-size:11px}
.simbox{border:1.5px solid var(--line);border-radius:8px;padding:8px 10px;margin:8px 0;font-size:12px}
.simbox b.h{display:block;font-size:10px;letter-spacing:.12em;color:var(--blue);margin-bottom:4px}
.simbox.bad{border-color:var(--red)}.simbox.bad b.h{color:var(--red)}.simbox.ok{border-color:var(--green)}.simbox.ok b.h{color:var(--green)}
.simm{display:grid;grid-template-columns:repeat(auto-fill,minmax(130px,1fr));gap:6px;margin:8px 0}.simm div{border:1.5px solid var(--line);border-radius:6px;padding:6px 8px}
.simm span{display:block;font-size:10px;letter-spacing:.08em;color:var(--mute)}.simm b{font-size:14px}
.dec.cont{background:color-mix(in srgb,var(--amber) 18%,transparent);color:var(--amber)}
@media (max-width:900px){.simw{grid-template-columns:1fr;overflow:auto}.simwrap{position:static}}`; document.head.append(s);
  }
  function run(mode, cfg) { return SIM.run(typeof cfg === 'string' ? JSON.parse(cfg) : cfg); }
  function form(esc, cfg) {
    let h = '';
    for (const f of SIM.fields) h += `<label class="fl">${esc(f.label)}</label><select data-f="${f.id}">${f.options.map(o => `<option value="${o[0]}" ${cfg[f.id] === o[0] ? 'selected' : ''}>${esc(o[1])}</option>`).join('')}</select>`;
    const groups = [...new Set(SIM.controls.map(c => c.group))];
    for (const g of groups) h += `<h4>${esc(g)}</h4>` + SIM.controls.filter(c => c.group === g).map(c => `<label class="ck ${cfg.controls[c.id] ? '' : 'off'}"><input type="checkbox" data-c="${c.id}" ${cfg.controls[c.id] ? 'checked' : ''}><span><b>${esc(c.label)}</b><small>${esc(c.desc)}</small></span></label>`).join('');
    if (SIM.env && SIM.env.length) h += `<h4>WHAT GOES WRONG</h4>` + SIM.env.map(e => `<label class="ck"><input type="checkbox" data-e="${e.id}" ${cfg.env[e.id] ? 'checked' : ''}><span><b>${esc(e.label)}</b><small>${esc(e.desc)}</small></span></label>`).join('');
    return h;
  }
  function renderResult(esc, r) {
    const v = VER[r.verdict] || VER.SAFE;
    let h = `<div class="dec ${v[0]}">${v[1]} · ${esc(r.headline)}</div>`;
    if (r.metrics && r.metrics.length) h += `<div class="simm">${r.metrics.map(m => `<div><span>${esc(m[0])}</span><b>${esc(m[1])}</b></div>`).join('')}</div>`;
    h += `<div class="lh" style="margin:8px 0 2px">HOP-BY-HOP TRACE <span>${r.trace.length} hops</span></div>` + r.trace.map((t, i) => { const x = RES[t.res] || RES.info; return `<div class="hop ${x[1]}" style="animation-delay:${i * 70}ms"><span class="i">${x[0]}</span><span class="s">${esc(t.svc)}</span><span>${esc(t.act)}${t.note ? `<span class="n">${esc(t.note)}</span>` : ''}</span></div>`; }).join('');
    if (r.incidents.length) h += `<div class="simbox bad"><b class="h">WHAT WENT WRONG</b>${r.incidents.map(x => '• ' + esc(x)).join('<br>')}</div>`;
    if (r.saves.length) h += `<div class="simbox ok"><b class="h">CONTROLS THAT SAVED YOU</b>${r.saves.map(x => '• ' + esc(x)).join('<br>')}</div>`;
    if (r.notes && r.notes.length) h += `<div class="simbox"><b class="h">NOTES</b>${r.notes.map(x => '• ' + esc(x)).join('<br>')}</div>`;
    return h;
  }
  function render(body, l, api) {
    css(); const ch = l.challenge || {}; const esc = api.esc;
    let cfg = api.drafts[l.id] ? JSON.parse(api.drafts[l.id]) : clone(ch.starter || SIM.defaults);
    for (const c of SIM.controls) if (cfg.controls[c.id] == null) cfg.controls[c.id] = true;
    cfg.env = cfg.env || {};
    body.innerHTML = `<div class="simwrap"><div class="simw"><div class="simf"><div class="lh">${esc(SIM.title)} <span>change, then RUN</span></div>${form(esc, cfg)}</div>
      <div class="simo"><div class="btnrow"><button class="btn" id="runBtn">▶ RUN THE SCENARIO</button><button class="btn ghost" id="allBtn">ALL CONTROLS ON</button><button class="btn ghost" id="simReset">RESET</button></div>
      <div id="labOut" class="labout"><span class="cm">${esc(SIM.intro)}</span></div></div></div>` + api.taskBar(l) + `</div>`;
    const save = () => api.drafts[l.id] = JSON.stringify(cfg);
    body.querySelectorAll('[data-f]').forEach(s => s.onchange = () => { cfg[s.dataset.f] = s.value; save(); });
    body.querySelectorAll('[data-c]').forEach(s => s.onchange = () => { cfg.controls[s.dataset.c] = s.checked; s.closest('.ck').classList.toggle('off', !s.checked); save(); });
    body.querySelectorAll('[data-e]').forEach(s => s.onchange = () => { cfg.env[s.dataset.e] = s.checked; save(); });
    const out = body.querySelector('#labOut');
    body.querySelector('#runBtn').onclick = () => {
      const r = run('sim', cfg); let h = renderResult(esc, r);
      if (ch.check) { let res; try { res = ch.check(r, cfg); } catch (e) { res = 'check error: ' + e.message; }
        if (res === true) { api.solve(l.id); h = `<div class="dec allow" style="margin-bottom:8px">✓ Challenge requirements met</div>` + h; }
        else h = `<div class="dec imp" style="margin-bottom:8px;font-size:12px">Challenge: ${esc(typeof res === 'string' ? res : 'not met yet')}</div>` + h; }
      out.innerHTML = h; out.scrollTop = 0;
    };
    body.querySelector('#allBtn').onclick = () => { SIM.controls.forEach(c => cfg.controls[c.id] = true); save(); render(body, l, api); };
    body.querySelector('#simReset').onclick = () => { api.drafts[l.id] = null; render(body, l, api); };
  }
  return { render, run, modeOf: () => 'sim' };
})();
