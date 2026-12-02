/* Linea Color · cashflow: proyección semanal, compromisos, ficha y plan sugerido */
window.LCF2 = (function () {
  const DAY = 864e5;
  const num = (v) => { const n = Number(v); return Number.isFinite(n) ? n : 0; };
  const r0 = (v) => Math.round(v);
  const iso = (t) => new Date(t).toISOString().slice(0, 10);
  const todayAR = () => iso(Date.now() - 3 * 3600e3);
  const t0 = (s) => Date.parse(s + 'T00:00:00Z');
  const addDays = (s, n) => iso(t0(s) + n * DAY);
  const ddmm = (s) => (s ? s.slice(8, 10) + '/' + s.slice(5, 7) + (s.slice(0, 4) !== todayAR().slice(0, 4) && t0(s) - Date.now() > 120 * DAY ? '/' + s.slice(2, 4) : '') : '—');
  const SEMANAS = 13;
  const ACTIVOS = ['pendiente', 'negociado', 'comprometido'];
  const CAT_PESO = { prestamo: 0, impuestos: 1, sueldos: 1, financiero: 2, materia_prima: 2, proveedores: 3, logistica: 4, servicios: 5, otro: 5 };
  const PRIO_PESO = { alta: 0, media: 1, baja: 2 };
  const CATS = { prestamo: 'Préstamo', financiero: 'Financiero', impuestos: 'Impuestos / moratoria', sueldos: 'Sueldos', materia_prima: 'Materia prima', proveedores: 'Proveedores', logistica: 'Logística', servicios: 'Servicios', otro: 'Otro' };
  const ESTADOS = { pendiente: 'Pendiente', negociado: 'Plazo negociado', comprometido: 'Comprometido', pagado: 'Pagado', refinanciado: 'Refinanciado' };
  const CAJA_DEF = { saldo_inicial: 0, fecha_saldo: null, dias_acreditacion: 14, comision_pct: 6, factor_venta: 1, colchon: 3000000 };

  function caja(rows) {
    const r = (rows && rows[0]) || {};
    const g = (k) => (r[k] === undefined || r[k] === null || r[k] === '' ? CAJA_DEF[k] : r[k]);
    return {
      saldo: num(g('saldo_inicial')), fecha: r.fecha_saldo || todayAR(), lag: Math.max(0, Math.round(num(g('dias_acreditacion')))),
      comision: num(g('comision_pct')) / 100, factor: num(g('factor_venta')) || 1, colchon: num(g('colchon')),
    };
  }

  function semanas(inicio) {
    return Array.from({ length: SEMANAS }, (_, i) => {
      const desde = addDays(inicio, 7 * i), hasta = addDays(inicio, 7 * i + 6);
      return { semana: i + 1, desde, hasta, label: ddmm(desde) + '–' + ddmm(hasta) };
    });
  }
  const semanaDe = (fecha, inicio) => Math.floor((t0(fecha) - t0(inicio)) / (7 * DAY));

  // Cobranza de Tiendanube: venta diaria (total de pedidos pagos) corrida por los días de acreditación
  function cobranzaTN(ventas, C) {
    const hoy = todayAR();
    const porDia = new Map();
    for (const r of ventas || []) if (num(r.linea) === 0) porDia.set(r.fecha, (porDia.get(r.fecha) || 0) + num(r.total));
    let suma = 0;
    for (let i = 1; i <= 28; i++) suma += porDia.get(addDays(hoy, -i)) || 0;
    const promedio = suma / 28;
    const semanal = new Array(SEMANAS).fill(0);
    for (let d = 0; d < SEMANAS * 7; d++) {
      const dia = addDays(C.fecha, d);
      const venta = addDays(dia, -C.lag);
      let v;
      if (venta < hoy) v = porDia.has(venta) ? porDia.get(venta) : promedio;
      else v = promedio * C.factor;
      semanal[Math.floor(d / 7)] += v * (1 - C.comision);
    }
    return { semanal: semanal.map(r0), promedio_diario: r0(promedio) };
  }

  function activos(compromisos) {
    return (compromisos || []).filter((c) => ACTIVOS.includes(c.estado) && num(c.saldo) > 0.5);
  }
  function fechaEfectiva(c) { return c.estado === 'comprometido' && c.fecha_compromiso ? c.fecha_compromiso : c.vencimiento; }

  function flex(c) {
    if (c.estado === 'comprometido') return { fijo: true, max: 0 };
    const critico = ['prestamo', 'financiero', 'impuestos', 'sueldos'].includes(c.categoria) && c.prioridad === 'alta';
    if (critico) return { fijo: !!fechaEfectiva(c), max: fechaEfectiva(c) ? 0 : 2 };
    if (c.prioridad === 'alta') return { fijo: false, max: c.negociable ? 2 : 1 };
    if (c.prioridad === 'media') return { fijo: false, max: c.negociable ? 4 : 2 };
    return { fijo: false, max: 6 };
  }

  function plan(compromisos, ingresos, cajaRows, ventas) {
    const C = caja(cajaRows);
    const S = semanas(C.fecha);
    const tn = cobranzaTN(ventas, C);
    const otros = new Array(SEMANAS).fill(0);
    for (const i of ingresos || []) { const w = semanaDe(i.fecha, C.fecha); if (w >= 0 && w < SEMANAS) otros[w] += num(i.monto); }
    const items = activos(compromisos).map((c) => {
      const f = fechaEfectiva(c);
      let w = f ? semanaDe(f, C.fecha) : 0;
      const vencido = !!f && w < 0;
      if (w < 0) w = 0;
      return { c, f, due: w, sinFecha: !f, vencido, ...flex(c) };
    });

    // Escenario 1: según vencimientos (lo sin fecha se toma esta semana)
    const egVenc = new Array(SEMANAS).fill(0);
    let fueraVenc = 0;
    for (const it of items) { if (it.due < SEMANAS) egVenc[it.due] += num(it.c.saldo); else fueraVenc += num(it.c.saldo); }

    // Escenario 2: sugerido
    const egSug = new Array(SEMANAS).fill(0);
    const sug = new Map();
    let saldo = C.saldo;
    const saldoSug = [];
    const pendientes = items.filter((it) => it.due < SEMANAS);
    const orden = (a, b) => {
      if (a.fijo !== b.fijo) return a.fijo ? -1 : 1;
      return (a.due + a.max) - (b.due + b.max) || PRIO_PESO[a.c.prioridad] - PRIO_PESO[b.c.prioridad]
        || (CAT_PESO[a.c.categoria] ?? 5) - (CAT_PESO[b.c.categoria] ?? 5) || a.due - b.due;
    };
    for (let w = 0; w < SEMANAS; w++) {
      saldo += tn.semanal[w] + otros[w];
      const cand = pendientes.filter((it) => !sug.has(it.c.id) && it.due <= w).sort(orden);
      for (const it of cand) {
        const monto = num(it.c.saldo);
        const ultima = w >= Math.min(SEMANAS - 1, it.due + it.max);
        if (it.fijo || ultima || saldo - monto >= C.colchon) {
          saldo -= monto; egSug[w] += monto;
          sug.set(it.c.id, { w, sinCaja: saldo < 0 });
        }
      }
      saldoSug.push(r0(saldo));
    }
    let s1 = C.saldo;
    const saldoVenc = egVenc.map((e, w) => r0((s1 += tn.semanal[w] + otros[w] - e)));

    const filas = S.map((s, w) => ({
      ...s, ingresos_tn: tn.semanal[w], ingresos_otros: r0(otros[w]), egresos_venc: r0(egVenc[w]), saldo_venc: saldoVenc[w],
      egresos_sug: r0(egSug[w]), saldo_sug: saldoSug[w],
    }));

    const detalle = items.map((it) => {
      const s = sug.get(it.c.id);
      let fecha = null, accion, motivo;
      if (!s) {
        accion = it.due >= SEMANAS ? 'Fuera del horizonte' : 'Refinanciar o negociar';
        motivo = it.due >= SEMANAS ? 'Vence después de las 13 semanas.' : 'No entra en la caja de las próximas 13 semanas.';
      } else {
        const w = s.w;
        fecha = w === it.due && it.f && !it.vencido ? it.f : S[w].desde;
        if (it.sinFecha) { accion = 'Confirmar fecha'; motivo = 'Sin fecha: conviene fijarla para la semana del ' + S[w].label + '.'; }
        else if (w > it.due) { accion = 'Negociar plazo'; motivo = 'Pedir pasarlo a la semana del ' + S[w].label + ' (' + (w - it.due) + (w - it.due === 1 ? ' semana' : ' semanas') + ' más).'; }
        else if (it.vencido) { accion = 'Pagar (vencido)'; motivo = 'Venció el ' + ddmm(it.f) + '.'; }
        else { accion = 'Pagar en fecha'; motivo = it.fijo ? 'Pago prioritario.' : 'Hay caja para pagarlo en fecha.'; }
        if (s.sinCaja) { accion = it.fijo ? 'Pagar: falta caja' : accion; motivo += ' Con este pago la caja queda en negativo: buscar refinanciación o adelanto de cobranza.'; }
      }
      return { id: it.c.id, semana_sug: s ? s.w + 1 : null, fecha_sug: fecha, accion_sug: accion, motivo_sug: motivo };
    });

    const minIdx = (arr) => arr.reduce((m, v, i) => (v < arr[m] ? i : m), 0);
    const iV = minIdx(saldoVenc), iS = minIdx(saldoSug);
    const resumen = [{
      saldo_inicial: r0(C.saldo), fecha_saldo: C.fecha, colchon: r0(C.colchon),
      cobranza_tn: r0(tn.semanal.reduce((a, b) => a + b, 0)), otros_ingresos: r0(otros.reduce((a, b) => a + b, 0)),
      compromisos_13s: r0(egVenc.reduce((a, b) => a + b, 0)), fuera_horizonte: r0(fueraVenc),
      sin_fecha: items.filter((it) => it.sinFecha).length, vencidos: items.filter((it) => it.vencido).length,
      minimo_venc: saldoVenc[iV], semana_min_venc: S[iV].label, minimo_sug: saldoSug[iS], semana_min_sug: S[iS].label,
      a_negociar: detalle.filter((d) => d.accion_sug === 'Negociar plazo').length,
      sin_lugar: detalle.filter((d) => d.accion_sug === 'Refinanciar o negociar').length,
      venta_diaria_tn: tn.promedio_diario,
    }];
    return { filas, detalle, resumen };
  }

  function lista(compromisos, detalle) {
    const d = new Map((detalle || []).map((x) => [x.id, x]));
    return (compromisos || []).map((c) => ({ ...c, fecha_efectiva: fechaEfectiva(c), ...(d.get(c.id) || { semana_sug: null, fecha_sug: null, accion_sug: '', motivo_sug: '' }) }))
      .sort((a, b) => {
        const aa = ACTIVOS.includes(a.estado) ? 0 : 1, bb = ACTIVOS.includes(b.estado) ? 0 : 1;
        if (aa !== bb) return aa - bb;
        const fa = a.fecha_efectiva || '0000', fb = b.fecha_efectiva || '0000';
        return fa < fb ? -1 : fa > fb ? 1 : a.concepto.localeCompare(b.concepto, 'es');
      });
  }

  return { plan, lista, CATS, ESTADOS, ACTIVOS, ddmm, todayAR, CAJA_DEF };
})();

dash.calc('cf_plan', { inputs: ['compromisos', 'ingresos', 'caja', 'ventas_cf'], title: 'Plan de cashflow', description: 'Proyección semanal según vencimientos y plan sugerido.',
  fn: (compromisos, ingresos, caja, ventas_cf) => LCF2.plan(compromisos, ingresos, caja, ventas_cf) });
dash.calc('cf_semanas', { inputs: ['cf_plan'], title: 'Cashflow semanal', fn: (p) => p.filas });
dash.calc('cf_resumen', { inputs: ['cf_plan'], title: 'Resumen de caja', fn: (p) => p.resumen });
dash.calc('cf_items', { inputs: ['compromisos', 'cf_plan'], title: 'Compromisos', fn: (compromisos, p) => LCF2.lista(compromisos, p.detalle) });

(function () {
  const $ = (id) => document.getElementById(id);
  const money = (v) => (v == null ? '—' : (v < 0 ? '−' : '') + '$ ' + Math.abs(Math.round(v)).toLocaleString('es-AR'));
  const short = (v) => { const a = Math.abs(v), s = v < 0 ? '−' : ''; return a >= 1e6 ? s + '$' + (a / 1e6).toLocaleString('es-AR', { maximumFractionDigits: 1 }) + 'M' : s + '$' + Math.round(a / 1e3).toLocaleString('es-AR') + 'k'; };
  const ddmm = LCF2.ddmm;
  const el = (tag, attrs, ...kids) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs || {})) { if (k === 'class') e.className = v; else if (k === 'text') e.textContent = v; else if (k.startsWith('on')) e[k] = v; else if (v !== undefined && v !== null && v !== false) e.setAttribute(k, v === true ? '' : v); }
    for (const k of kids) if (k !== null && k !== undefined) e.append(k.nodeType ? k : document.createTextNode(String(k)));
    return e;
  };
  async function api(method, url, body) {
    const r = await fetch(url, { method, credentials: 'same-origin', headers: body ? { 'Content-Type': 'application/json' } : {}, body: body ? JSON.stringify(body) : undefined });
    if (r.status === 401) { location.href = '/login'; throw new Error('Sesión vencida'); }
    let j = null; try { j = await r.json(); } catch (e) { /* vacío */ }
    if (!r.ok) throw new Error((j && j.error) || r.statusText);
    return j;
  }
  const refreshAll = () => { ['compromisos', 'ingresos', 'caja'].forEach((s) => dash.refresh(s)); };
  let filtro = 'horizonte';

  // ---- Resumen
  dash.draw('cf-k', (e) => {
    const d = dash.data('cf_resumen');
    if (d.status !== 'loading') e.classList.remove('dash-skeleton');
    if (d.status === 'error') { e.textContent = 'Error'; return; }
    if (d.status !== 'ok' || !d.data[0]) { e.textContent = '—'; return; }
    const v = d.data[0][e.dataset.field];
    e.textContent = e.dataset.fmt === 'text' ? String(v ?? '—') : e.dataset.fmt === 'int' ? String(v ?? 0) : e.dataset.fmt === 'date' ? ddmm(v) : money(v);
    if (e.dataset.sign) e.classList.toggle('lc-neg', Number(v) < 0);
  });
  dash.draw('cf-alerta', (e) => {
    const d = dash.data('cf_resumen');
    if (d.status !== 'ok' || !d.data[0]) return;
    const r = d.data[0];
    const msgs = [];
    if (r.saldo_inicial === 0) msgs.push('Cargá el saldo de caja de hoy en "Caja y supuestos" para que la proyección arranque bien.');
    if (r.sin_fecha) msgs.push(r.sin_fecha + (r.sin_fecha === 1 ? ' compromiso no tiene' : ' compromisos no tienen') + ' fecha: se toman esta semana en el escenario por vencimientos.');
    if (r.minimo_sug < 0) msgs.push('Aun con el plan sugerido la caja queda en ' + money(r.minimo_sug) + ' en la semana del ' + r.semana_min_sug + ': hace falta refinanciar o conseguir fondeo.');
    else if (r.minimo_venc < 0) msgs.push('Pagando todo en fecha la caja queda en ' + money(r.minimo_venc) + ' (semana del ' + r.semana_min_venc + '). El plan sugerido lo evita negociando ' + r.a_negociar + (r.a_negociar === 1 ? ' plazo.' : ' plazos.'));
    if (r.sin_lugar) msgs.push(r.sin_lugar + (r.sin_lugar === 1 ? ' compromiso no entra' : ' compromisos no entran') + ' en la caja de las 13 semanas: refinanciar o negociar.');
    e.replaceChildren(...msgs.map((m) => el('li', { text: m })));
  });

  // ---- Gráfico
  dash.draw('cf-chart', (e) => {
    const d = dash.data('cf_semanas'), rr = dash.data('cf_resumen');
    if (d.status === 'error') { e.classList.remove('dash-skeleton'); e.textContent = 'No se pudo calcular la proyección.'; return; }
    if (d.status !== 'ok' || rr.status !== 'ok') return;
    e.classList.remove('dash-skeleton'); e.replaceChildren();
    const rows = d.data, col = rr.data[0].colchon;
    const W = Math.max(300, e.clientWidth || 700), H = 280, m = { t: 12, r: 10, b: 28, l: 10 };
    const vals = rows.flatMap((r) => [r.saldo_venc, r.saldo_sug, r.ingresos_tn + r.ingresos_otros, r.egresos_sug, col, 0]);
    const y = d3.scaleLinear().domain([d3.min(vals), d3.max(vals)]).nice().range([H - m.b, m.t]);
    const svg = d3.select(e).append('svg').attr('width', W).attr('height', H).attr('role', 'img').attr('aria-label', 'Saldo de caja semanal según vencimientos y según plan sugerido');
    const ya = svg.append('g').call(d3.axisLeft(y).ticks(5).tickFormat(short).tickSize(0)); let lw = 0; ya.selectAll('text').each(function () { lw = Math.max(lw, this.getComputedTextLength()); }); ya.remove();
    m.l = Math.ceil(lw) + 10;
    const x = d3.scaleBand().domain(rows.map((r) => r.semana)).range([m.l, W - m.r]).padding(0.3);
    svg.append('g').attr('class', 'lc-gridline').attr('transform', `translate(${m.l},0)`).call(d3.axisLeft(y).ticks(5).tickFormat(short).tickSize(-(W - m.l - m.r))).call((g) => g.select('.domain').remove());
    const every = Math.max(1, Math.ceil(rows.length / Math.floor((W - m.l) / 52)));
    svg.append('g').attr('transform', `translate(0,${H - m.b})`).call(d3.axisBottom(x).tickSize(0).tickPadding(6).tickValues(rows.map((r) => r.semana).filter((_, i) => i % every === 0)).tickFormat((s) => ddmm(rows[s - 1].desde)));
    const bw = x.bandwidth() / 2;
    svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', (r) => x(r.semana)).attr('width', bw - 1).attr('y', (r) => y(r.ingresos_tn + r.ingresos_otros)).attr('height', (r) => Math.max(0, y(0) - y(r.ingresos_tn + r.ingresos_otros))).attr('rx', 2).style('fill', 'var(--lc-c4)').style('opacity', 0.7);
    svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', (r) => x(r.semana) + bw).attr('width', bw - 1).attr('y', (r) => y(r.egresos_sug)).attr('height', (r) => Math.max(0, y(0) - y(r.egresos_sug))).attr('rx', 2).style('fill', 'var(--lc-c2)').style('opacity', 0.7);
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(col)).attr('y2', y(col)).style('stroke', 'var(--color-warn)').attr('stroke-dasharray', '4 4');
    svg.append('line').attr('x1', m.l).attr('x2', W - m.r).attr('y1', y(0)).attr('y2', y(0)).style('stroke', 'var(--cds-chart-axis)');
    const cx = (r) => x(r.semana) + x.bandwidth() / 2;
    const line = (k) => d3.line().x(cx).y((r) => y(r[k]));
    svg.append('path').datum(rows).attr('d', line('saldo_venc')).attr('fill', 'none').style('stroke', 'var(--color-bad)').attr('stroke-width', 2).attr('stroke-dasharray', '5 3');
    svg.append('path').datum(rows).attr('d', line('saldo_sug')).attr('fill', 'none').style('stroke', 'var(--lc-c1)').attr('stroke-width', 2.5);
    svg.append('g').selectAll('circle').data(rows).join('circle').attr('cx', cx).attr('cy', (r) => y(r.saldo_sug)).attr('r', 3).style('fill', 'var(--lc-c1)');
    const tip = el('div', { class: 'lc-tip', style: 'display:none' }); e.append(tip);
    svg.append('g').selectAll('rect').data(rows).join('rect').attr('x', (r) => x(r.semana) - (x.step() - x.bandwidth()) / 2).attr('width', x.step()).attr('y', m.t).attr('height', H - m.t - m.b).attr('fill', 'transparent')
      .on('pointerenter pointermove', (ev, r) => {
        tip.replaceChildren(el('div', { style: 'font-weight:600', text: 'Semana ' + r.label }), el('div', { text: 'Ingresos ' + money(r.ingresos_tn + r.ingresos_otros) }), el('div', { text: 'Pagos sugeridos ' + money(r.egresos_sug) }), el('div', { text: 'Saldo sugerido ' + money(r.saldo_sug) }), el('div', { text: 'Saldo pagando en fecha ' + money(r.saldo_venc) }));
        tip.style.display = ''; const [px] = d3.pointer(ev, e); tip.style.left = Math.min(Math.max(0, px + 10), W - tip.offsetWidth - 4) + 'px'; tip.style.top = '8px';
      }).on('pointerleave', () => { tip.style.display = 'none'; });
  });

  // ---- Tabla semanal
  dash.draw('cf-semanas', (tb) => {
    const d = dash.data('cf_semanas');
    if (d.status === 'error') { tb.replaceChildren(el('tr', {}, el('td', { colspan: 7, text: 'No se pudo calcular.' }))); return; }
    if (d.status !== 'ok') return;
    tb.replaceChildren(...d.data.map((r) => el('tr', { 'data-key': r.semana },
      el('td', { text: r.label }), el('td', { class: 'n', text: money(r.ingresos_tn) }), el('td', { class: 'n', text: money(r.ingresos_otros) }),
      el('td', { class: 'n', text: money(r.egresos_venc) }), el('td', { class: 'n' + (r.saldo_venc < 0 ? ' lc-neg' : ''), text: money(r.saldo_venc) }),
      el('td', { class: 'n', text: money(r.egresos_sug) }), el('td', { class: 'n' + (r.saldo_sug < 0 ? ' lc-neg' : ''), text: money(r.saldo_sug) }))));
  });

  // ---- Compromisos
  const chip = (t, cls) => el('span', { class: 'lc-chip ' + (cls || ''), text: t });
  dash.draw('cf-items', (tb) => {
    const d = dash.data('cf_items');
    if (d.status === 'error') { tb.replaceChildren(el('tr', {}, el('td', { colspan: 7, text: 'No se pudieron cargar los compromisos.' }))); return; }
    if (d.status !== 'ok') return;
    const hoy = LCF2.todayAR(), fin = new Date(Date.parse(hoy) + 6 * 864e5).toISOString().slice(0, 10), limite = new Date(Date.parse(hoy) + 90 * 864e5).toISOString().slice(0, 10);
    const rows = d.data.filter((r) => {
      const act = LCF2.ACTIVOS.includes(r.estado);
      if (filtro === 'horizonte') return act && (!r.fecha_efectiva || r.fecha_efectiva <= limite);
      if (filtro === 'activos') return act;
      if (filtro === 'semana') return act && (!r.fecha_efectiva || r.fecha_efectiva <= fin);
      if (filtro === 'sinfecha') return act && !r.fecha_efectiva;
      if (filtro === 'negociar') return act && (r.accion_sug === 'Negociar plazo' || r.accion_sug === 'Refinanciar o negociar');
      if (filtro === 'cerrados') return !act;
      return true;
    });
    if (!rows.length) { tb.replaceChildren(el('tr', {}, el('td', { colspan: 7, class: 'lc-muted', text: 'No hay compromisos con este filtro.' }))); return; }
    tb.replaceChildren(...rows.map((r) => {
      const venc = r.fecha_efectiva ? ddmm(r.fecha_efectiva) + (r.fecha_efectiva < hoy && LCF2.ACTIVOS.includes(r.estado) ? ' · vencido' : '') : 'Sin fecha';
      const tr = el('tr', { 'data-key': r.id, class: 'cf-row', tabindex: 0 },
        el('td', { class: r.fecha_efectiva && r.fecha_efectiva < hoy && LCF2.ACTIVOS.includes(r.estado) ? 'lc-neg' : '', text: venc }),
        el('td', {}, el('div', { class: 'cf-concepto', text: r.concepto }), el('div', { class: 'lc-muted', text: [r.acreedor, LCF2.CATS[r.categoria]].filter(Boolean).join(' · ') })),
        el('td', {}, chip(r.prioridad[0].toUpperCase() + r.prioridad.slice(1), 'p-' + r.prioridad)),
        el('td', { class: 'n', text: money(r.saldo) }),
        el('td', {}, chip(LCF2.ESTADOS[r.estado] || r.estado, 'e-' + r.estado)),
        el('td', {}, r.accion_sug ? el('div', { text: r.accion_sug + (r.fecha_sug && r.accion_sug !== 'Pagar en fecha' ? ' · ' + ddmm(r.fecha_sug) : '') }) : '—'));
      tr.onclick = () => abrirFicha(r.id);
      tr.onkeydown = (ev) => { if (ev.key === 'Enter') abrirFicha(r.id); };
      return tr;
    }));
  });
  document.querySelectorAll('#cf-filtro').forEach((s) => s.addEventListener('change', () => { filtro = s.value; dash.draw('cf-items'); }));

  // ---- Ingresos manuales
  dash.draw('cf-ingresos', (tb) => {
    const d = dash.data('ingresos');
    if (d.status !== 'ok') return;
    const hoy = LCF2.todayAR();
    const rows = d.data.filter((r) => r.fecha >= hoy);
    if (!rows.length) { tb.replaceChildren(el('tr', {}, el('td', { colspan: 4, class: 'lc-muted', text: 'Sin ingresos manuales cargados (Mercado Libre, mayoristas, etc.).' }))); return; }
    tb.replaceChildren(...rows.map((r) => el('tr', { 'data-key': r.id }, el('td', { text: ddmm(r.fecha) }), el('td', { text: r.concepto }), el('td', { class: 'n', text: money(r.monto) }),
      el('td', {}, el('button', { class: 'lc-btn cf-edit', type: 'button', text: 'Borrar', onclick: async () => { try { await api('DELETE', '/api/ingresos/' + r.id); dash.refresh('ingresos'); } catch (e) { alert(e.message); } } })))));
  });

  // ---- Caja
  const fC = $('cf-caja');
  function syncCaja() {
    if (!fC) return;
    const d = dash.data('caja'); if (d.status !== 'ok') return;
    const r = d.data[0] || {};
    fC.querySelectorAll('input').forEach((i) => { if (document.activeElement === i) return; const v = r[i.name]; i.value = v == null || v === '' ? (i.name === 'fecha_saldo' ? LCF2.todayAR() : LCF2.CAJA_DEF[i.name] ?? '') : v; });
  }
  dash.onData(syncCaja);
  if ($('cf-caja-guardar')) $('cf-caja-guardar').onclick = async () => {
    const row = {}; fC.querySelectorAll('input').forEach((i) => { row[i.name] = i.value; });
    try { await api('PUT', '/api/caja', row); dash.refresh('caja'); msg('cf-caja-msg', 'Guardado.'); } catch (e) { msg('cf-caja-msg', e.message, true); }
  };
  function msg(id, t, bad) { const m = $(id); if (!m) return; m.textContent = t; m.classList.toggle('lc-neg', !!bad); m.hidden = false; }

  // ---- Nuevo ingreso
  if ($('cf-ing-ok')) $('cf-ing-ok').onclick = async () => {
    const f = $('cf-ing-form'); const b = {}; f.querySelectorAll('input,select').forEach((i) => { b[i.name] = i.value; });
    try { await api('POST', '/api/ingresos', b); f.reset(); dash.refresh('ingresos'); msg('cf-ing-msg', 'Ingreso cargado.'); } catch (e) { msg('cf-ing-msg', e.message, true); }
  };

  // ---- Ficha
  const dlg = $('cf-ficha');
  const CAT_OPTS = Object.entries(LCF2.CATS);
  function campo(label, input) { return el('label', { class: 'cf-f' }, label, input); }
  function input(name, value, type, extra) { return el('input', { name, value: value ?? '', type: type || 'text', ...(extra || {}) }); }
  function select(name, opts, value) { const s = el('select', { name, class: 'dash-select' }); for (const [v, t] of opts) s.add(new Option(t, v)); s.value = value ?? opts[0][0]; return s; }
  function datos(form) { const b = {}; form.querySelectorAll('input,select,textarea').forEach((i) => { b[i.name] = i.type === 'checkbox' ? i.checked : i.value; }); return b; }

  function formEdicion(c, nuevo) {
    const f = el('form', { class: 'cf-grid', onsubmit: (e) => e.preventDefault() },
      campo('Concepto', input('concepto', c.concepto, 'text', { maxlength: 140, required: true })),
      campo('Acreedor', input('acreedor', c.acreedor, 'text', { maxlength: 80 })),
      campo('Rubro', select('categoria', CAT_OPTS, c.categoria || 'proveedores')),
      campo('Monto total ($)', input('monto', c.monto, 'number', { step: '0.01', min: 0 })),
      campo('Vencimiento (vacío = a confirmar)', input('vencimiento', c.vencimiento, 'date')),
      campo('Importancia', select('prioridad', [['alta', 'Alta'], ['media', 'Media'], ['baja', 'Baja']], c.prioridad || 'media')),
      el('label', { class: 'cf-f cf-check' }, el('input', { type: 'checkbox', name: 'negociable', ...(c.negociable ? { checked: true } : {}) }), 'Negociable'),
      nuevo ? campo('Repetir todos los meses (cantidad)', input('repetir_meses', 1, 'number', { min: 1, max: 36 })) : null,
      el('label', { class: 'cf-f cf-wide' }, 'Notas', el('textarea', { name: 'notas', rows: 2, maxlength: 1000 }, c.notas || '')));
    return f;
  }

  async function abrirFicha(id) {
    const c = (dash.data('cf_items').data || []).find((x) => x.id === id);
    if (!c || !dlg) return;
    let ev = [];
    try { ev = ((await api('GET', '/api/compromiso-eventos')).rows || []).filter((e) => e.compromiso_id === id); } catch (e) { /* sin historial */ }
    const body = $('cf-ficha-body'); body.replaceChildren();
    const activo = LCF2.ACTIVOS.includes(c.estado);
    body.append(
      el('div', { class: 'cf-ficha-head' },
        el('h2', { text: c.concepto }),
        el('div', { class: 'cf-chips' }, chip(LCF2.ESTADOS[c.estado] || c.estado, 'e-' + c.estado), chip('Importancia ' + c.prioridad, 'p-' + c.prioridad), c.negociable ? chip('Negociable') : null, chip(LCF2.CATS[c.categoria] || c.categoria))),
      el('div', { class: 'cf-datos' },
        dato('Saldo a pagar', money(c.saldo)), dato('Monto', money(c.monto)), dato('Pagado', money(c.pagado)),
        dato('Vence', c.vencimiento ? ddmm(c.vencimiento) + '/' + c.vencimiento.slice(0, 4) : 'A confirmar'),
        c.vencimiento_original && c.vencimiento_original !== c.vencimiento ? dato('Vencimiento original', ddmm(c.vencimiento_original)) : null,
        c.fecha_compromiso ? dato('Pago comprometido', ddmm(c.fecha_compromiso) + (c.medio ? ' · ' + c.medio : '')) : null,
        c.acreedor ? dato('Acreedor', c.acreedor) : null, c.referencia ? dato('Referencia', c.referencia) : null),
      activo && c.accion_sug ? el('div', { class: 'cf-sug' }, el('strong', { text: 'Sugerido: ' + c.accion_sug + (c.fecha_sug ? ' · ' + ddmm(c.fecha_sug) : '') }), el('div', { text: c.motivo_sug || '' })) : null,
      c.notas ? el('p', { class: 'lc-muted', text: c.notas }) : null);

    if (activo) {
      const tabs = el('div', { class: 'cf-acc cf-edit' });
      const panel = el('div', { class: 'cf-panel cf-edit' });
      const hoy = LCF2.todayAR();
      const ACC = {
        pagar: { t: 'Pagar', f: () => [campo('Monto ($)', input('monto', c.saldo, 'number', { step: '0.01', min: 0 })), campo('Fecha', input('fecha', hoy, 'date')), campo('Medio', select('medio', [['transferencia', 'Transferencia'], ['echeq', 'E-cheq'], ['cheque', 'Cheque'], ['efectivo', 'Efectivo']])), campo('Nota', input('nota', ''))], ok: 'Registrar pago' },
        comprometer: { t: 'Comprometer', f: () => [campo('Fecha de pago comprometida', input('fecha', c.fecha_sug || c.vencimiento || hoy, 'date')), campo('Medio', select('medio', [['transferencia', 'Transferencia'], ['echeq', 'E-cheq'], ['cheque', 'Cheque diferido'], ['efectivo', 'Efectivo']])), campo('Nota', input('nota', ''))], ok: 'Comprometer pago' },
        refinanciar: { t: 'Refinanciar', f: () => [campo('Cuotas', input('cuotas', 3, 'number', { min: 1, max: 60 })), campo('Primera cuota', input('primera_fecha', c.fecha_sug || hoy, 'date')), campo('Frecuencia', select('cada_dias', [['30', 'Mensual'], ['15', 'Quincenal'], ['7', 'Semanal']])), campo('Recargo / interés total (%)', input('recargo_pct', 0, 'number', { step: '0.1', min: 0 })), campo('Nota', input('nota', ''))], ok: 'Refinanciar' },
        negociar: { t: 'Negociar plazo', f: () => [campo('Nueva fecha', input('nueva_fecha', c.fecha_sug || c.vencimiento || hoy, 'date')), campo('Nuevo monto (opcional)', input('nuevo_monto', '', 'number', { step: '0.01', min: 0 })), campo('Nota', input('nota', ''))], ok: 'Guardar nuevo plazo' },
      };
      const show = (k) => {
        tabs.querySelectorAll('button').forEach((b) => b.classList.toggle('lc-on', b.dataset.k === k));
        const f = el('form', { class: 'cf-grid', onsubmit: (e) => e.preventDefault() }, ...ACC[k].f());
        const out = el('span', { class: 'lc-muted' });
        const go = el('button', { class: 'lc-btn lc-primary', type: 'button', text: ACC[k].ok, onclick: async () => {
          go.disabled = true;
          try { await api('POST', '/api/compromisos/' + c.id + '/accion', { tipo: k, ...datos(f) }); refreshAll(); dlg.close(); }
          catch (e) { out.textContent = e.message; out.classList.add('lc-neg'); go.disabled = false; }
        } });
        panel.replaceChildren(f, el('div', { class: 'lc-bar' }, go, out));
      };
      for (const [k, a] of Object.entries(ACC)) tabs.append(el('button', { type: 'button', class: 'lc-btn', 'data-k': k, text: a.t, onclick: () => show(k) }));
      body.append(el('h3', { text: '¿Qué hacemos?' }), tabs, panel);
      const pref = c.accion_sug === 'Negociar plazo' ? 'negociar' : c.accion_sug === 'Refinanciar o negociar' ? 'refinanciar' : c.accion_sug === 'Confirmar fecha' ? 'comprometer' : 'pagar';
      show(pref);
    } else {
      body.append(el('div', { class: 'lc-bar cf-edit' }, el('button', { class: 'lc-btn', type: 'button', text: 'Reabrir', onclick: async () => { try { await api('POST', '/api/compromisos/' + c.id + '/accion', { tipo: 'reabrir' }); refreshAll(); dlg.close(); } catch (e) { alert(e.message); } } })));
    }

    const fe = formEdicion(c, false);
    const outE = el('span', { class: 'lc-muted' });
    body.append(el('details', { class: 'cf-edit' }, el('summary', { text: 'Editar datos' }), fe,
      el('div', { class: 'lc-bar' },
        el('button', { class: 'lc-btn lc-primary', type: 'button', text: 'Guardar cambios', onclick: async () => { try { await api('PUT', '/api/compromisos/' + c.id, datos(fe)); refreshAll(); dlg.close(); } catch (e) { outE.textContent = e.message; outE.classList.add('lc-neg'); } } }),
        el('button', { class: 'lc-btn', type: 'button', text: 'Borrar compromiso', onclick: async () => { if (!confirm('¿Borrar "' + c.concepto + '"? No se puede deshacer.')) return; try { await api('DELETE', '/api/compromisos/' + c.id); refreshAll(); dlg.close(); } catch (e) { outE.textContent = e.message; } } }),
        outE)));

    const ACCION_TXT = { alta: 'Alta', pago: 'Pago', compromiso: 'Pago comprometido', negociacion: 'Plazo negociado', refinanciacion: 'Refinanciado', reapertura: 'Reabierto', edicion: 'Edición' };
    const det = (e) => {
      const d = e.detalle || {};
      if (e.accion === 'pago') return money(d.monto) + ' · ' + ddmm(d.fecha) + (d.medio ? ' · ' + d.medio : '') + (d.parcial ? ' (parcial)' : '');
      if (e.accion === 'compromiso') return 'Para el ' + ddmm(d.fecha) + (d.medio ? ' · ' + d.medio : '');
      if (e.accion === 'negociacion') return (d.de ? ddmm(d.de) : 'sin fecha') + ' → ' + ddmm(d.a) + (d.monto_despues !== d.monto_antes ? ' · ' + money(d.monto_despues) : '');
      if (e.accion === 'refinanciacion') return d.cuotas + ' cuotas de ' + money(d.cuota) + ' desde ' + ddmm(d.primera_fecha);
      if (e.accion === 'edicion') return Object.keys(d).join(', ');
      return '';
    };
    body.append(el('h3', { text: 'Historial' }), ev.length ? el('ul', { class: 'cf-hist' }, ...ev.map((e) => el('li', {},
      el('strong', { text: ACCION_TXT[e.accion] || e.accion }), ' ', det(e), el('span', { class: 'lc-muted', text: ' · ' + new Date(e.fecha).toLocaleDateString('es-AR') + (e.usuario ? ' · ' + e.usuario : '') }),
      e.detalle && e.detalle.nota ? el('div', { class: 'lc-muted', text: e.detalle.nota }) : null))) : el('p', { class: 'lc-muted', text: 'Sin movimientos todavía.' }));
    dlg.showModal();
  }
  function dato(k, v) { return el('div', {}, el('div', { class: 'lc-muted', text: k }), el('div', { class: 'cf-dato', text: v })); }

  if ($('cf-nuevo')) $('cf-nuevo').onclick = () => {
    const body = $('cf-ficha-body');
    const f = formEdicion({ prioridad: 'media', categoria: 'proveedores', negociable: false }, true);
    const out = el('span', { class: 'lc-muted' });
    body.replaceChildren(el('h2', { text: 'Nuevo compromiso' }), f, el('div', { class: 'lc-bar' },
      el('button', { class: 'lc-btn lc-primary', type: 'button', text: 'Crear', onclick: async () => { try { await api('POST', '/api/compromisos', datos(f)); refreshAll(); dlg.close(); } catch (e) { out.textContent = e.message; out.classList.add('lc-neg'); } } }), out));
    dlg.showModal();
  };
  if ($('cf-ficha-cerrar')) $('cf-ficha-cerrar').onclick = () => dlg.close();
  if (dlg) dlg.addEventListener('click', (e) => { if (e.target === dlg) dlg.close(); });
})();
