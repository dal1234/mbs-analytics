// Page behaviour around the UI: render on view or scenario change, the scenario follow list, card tools, tooltips.
function render(B){ polRender(B);
  const groups = {}; Object.entries(B.scenarios).forEach(([id, s]) => { if (s.type === 'monte_carlo') return; (groups[s.type || 'other'] = groups[s.type || 'other'] || []).push([id, s]); });
  const lab = {base: 'Base', parallel: 'Parallel', parallel_ramp: 'Parallel ramp', shape: 'Curve shape', forward: 'Forwards'};
  $('followSel').innerHTML = `<option value=""${FOCUS ? '' : ' selected'}>None: pick a scenario to follow</option>` + Object.entries(groups).map(([t, rows]) =>
    `<optgroup label="${lab[t] || t}">` + rows.map(([id, s]) => `<option value="${id}"${id === FOCUS ? ' selected' : ''}>${short(s.name)}</option>`).join('') + '</optgroup>').join('');
  $('followSel').value = FOCUS || ''; $('followClear').classList.toggle('off', !FOCUS); }
function setFocus(id){ FOCUS = id || null; render(R.views[CUR_VIEW]); }
function setView(v){ if (!R.views[v]) return; CUR_VIEW = v; render(R.views[v]);
  document.querySelectorAll('.vbtn').forEach(b => b.classList.toggle('on', b.dataset.v === v)); }
$('viewToggle').innerHTML = Object.keys(R.views).map(v => `<button class="vbtn" data-v="${v}" title="${R.view_labels[v]}">${{gaap: 'GAAP view', market: 'Market view'}[v] || R.view_labels[v]}</button>`).join('');
document.querySelectorAll('.vbtn').forEach(b => b.onclick = () => setView(b.dataset.v));

// card tools, as on the app: CSV of the card's data, collapse
function dl(name, rows){ const q = c => { c = c == null ? '' : String(c); return /[",\n]/.test(c) ? '"' + c.replace(/"/g, '""') + '"' : c; };
  const a = document.createElement('a'); a.href = URL.createObjectURL(new Blob(['﻿' + rows.map(r => r.map(q).join(',')).join('\n')], {type: 'text/csv'}));
  a.download = name; document.body.appendChild(a); a.click(); a.remove(); }
const clean = s => { const t = String(s).replace(/\s+/g, ' ').trim(); return /^[+\-−]?[\d,]*\.?\d+%?$/.test(t) ? t.replace(/,/g, '').replace('−', '-').replace(/^\+/, '') : t; };
function tableRows(c){ const out = []; c.querySelectorAll('table').forEach((t, i) => { if (i) out.push([]);
  t.querySelectorAll('tr').forEach(tr => out.push([...tr.children].map(td => clean(td.innerText || td.textContent)))); }); return out; }
function exportCard(id){ const c = $(id), gen = CSVGEN[id];
  dl(`${id.replace(/Card$/, '')}_${CUR_VIEW}_${R.run.run_id}.csv`, [['# run_id', R.run.run_id], ['# as_of', R.run.as_of], ['# income view', R.view_labels[CUR_VIEW]], [], ...(gen ? gen() : tableRows(c))]); }
function toggleCard(id){ $(id).classList.toggle('collapsed'); }
document.querySelectorAll('.card[id]').forEach(c => { const h = c.querySelector('h2'); if (!h || c.id === 'ppDemoReq') return;
  const s = document.createElement('span'); s.className = 'tools';
  s.innerHTML = `<button type="button" class="dl" title="Download this card's data as CSV" onclick="exportCard('${c.id}')">CSV</button><button type="button" class="dl" title="Collapse or expand this card" aria-label="Collapse or expand this card" onclick="toggleCard('${c.id}')">–</button>`;
  h.appendChild(s); });

setView(R.primary);

(function(){ if (!document.addEventListener || !document.createElement) return;
  const tt = document.createElement('div'); tt.className = 'tt'; tt.setAttribute('role', 'tooltip'); tt.hidden = true; document.body.appendChild(tt);
  const at = e => e.target && e.target.closest ? e.target.closest('.i') : null;
  const show = e => { const t = at(e); if (!t) return; tt.textContent = t.getAttribute('data-tip'); tt.hidden = false;
    const r = t.getBoundingClientRect(), w = Math.min(300, window.innerWidth - 24); tt.style.width = w + 'px';
    tt.style.left = Math.min(Math.max(12, r.left - 8), window.innerWidth - w - 12) + 'px';
    const below = r.bottom + 6; tt.style.top = (below + tt.offsetHeight > window.innerHeight ? r.top - 6 - tt.offsetHeight : below) + 'px'; };
  const hide = e => { if (at(e)) tt.hidden = true; };
  document.addEventListener('mouseover', show); document.addEventListener('focusin', show);
  document.addEventListener('mouseout', hide); document.addEventListener('focusout', hide);
  window.addEventListener('scroll', () => { tt.hidden = true; }, {passive: true});
  document.addEventListener('keydown', e => { if (e.key === 'Escape') tt.hidden = true; });
})();
(function(){ if (!document.addEventListener) return; const b = document.getElementById('asofBtn'), p = document.getElementById('asofPop'); if (!b || !p) return;
  const set = o => { p.hidden = !o; b.setAttribute('aria-expanded', String(o)); if (!o) return;
    const r = b.getBoundingClientRect(), w = Math.min(460, window.innerWidth - 32);
    p.style.width = w + 'px'; p.style.left = Math.min(Math.max(16, r.right - w), window.innerWidth - w - 16) + 'px'; p.style.top = (r.bottom + 6) + 'px';
    p.style.maxHeight = Math.max(200, window.innerHeight - r.bottom - 22) + 'px'; };
  window.addEventListener('scroll', () => { if (!p.hidden && p.getBoundingClientRect().top > 0 && !p.matches(':hover')) set(false); }, {passive: true});
  b.addEventListener('click', e => { e.stopPropagation(); set(p.hidden); });
  p.addEventListener('click', e => { if (e.target.closest('a')) set(false); });
  document.addEventListener('click', e => { if (!p.hidden && !p.contains(e.target)) set(false); });
  document.addEventListener('keydown', e => { if (e.key === 'Escape' && !p.hidden) { set(false); b.focus(); } });
})();
(function(){ try { if (history.scrollRestoration) history.scrollRestoration = 'manual'; } catch(e) {}
  if (typeof location === 'undefined' || !document.addEventListener) return;
  // in-page links scroll without leaving #section in the address, so a refresh opens at the top
  document.addEventListener('click', e => { const a = e.target.closest && e.target.closest('a[href^="#"]'); if (!a) return;
    const t = document.getElementById(a.getAttribute('href').slice(1)); if (!t) return; e.preventDefault();
    t.scrollIntoView({block: 'start', behavior: window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth'}); });
  // arriving from another page with #section: go there once, then drop it from the address
  const h = location.hash.slice(1), t = h && document.getElementById(h);
  if (t) t.scrollIntoView({block: 'start'}); else window.scrollTo(0, 0);
  if (location.hash) try { history.replaceState(null, '', location.pathname + location.search); } catch(e) {}
})();
