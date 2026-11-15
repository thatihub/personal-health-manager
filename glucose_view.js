/* Glucose page — Dexcom Clarity export data (window.GLUCOSE_DATA).
   Sections: window stats pills, Time in Range, AGP chart, 7-day balance,
   dose journey (weekly tracking grouped by Mounjaro dose), day explorer
   with insulin / meal markers, and an hour-by-day heatmap. */
(function (root) {
  const D = root.GLUCOSE_DATA || null;
  let curWin = '30';
  let curDay = null;

  const $ = id => document.getElementById(id);
  const fmtD = s => new Date(s + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const fmtDs = s => new Date(s + 'T00:00:00Z').toLocaleDateString('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' });

  function statsHTML(w) {
    const s = D.windows[w];
    const pill = (cls, tag, val, unit, meta) =>
      `<div class="bp-pill ${cls}"><div class="bp-pill-tag">${tag}</div>`
      + `<div class="bp-pill-value">${val} <span class="bp-pill-unit">${unit}</span></div>`
      + `<div class="bp-pill-meta">${meta}</div></div>`;
    return `<div class="g-pills">`
      + pill('g-p-avg', 'Average glucose', s.avg, 'mg/dL', `${fmtDs(D.range.end)} window · ${s.days} days`)
      + pill('g-p-gmi', 'GMI · est. A1c', s.gmi + '%', '', 'from average glucose')
      + pill('g-p-tir', 'Time in range', s.tir.in_range + '%', '', '70–180 mg/dL')
      + pill('g-p-cv', 'Variability · CV', s.cv + '%', '', 'target ≤ 36%')
      + pill('g-p-wear', 'Sensor wear', s.wear_pct + '%', '', `${s.readings.toLocaleString('en-US')} readings`)
      + `</div>`;
  }

  function tirHTML(w) {
    const t = D.windows[w].tir;
    const bands = [
      ['very_low', 'Very low', '<54', '#2563eb'],
      ['low', 'Low', '54–69', '#38bdf8'],
      ['in_range', 'In range', '70–180', '#22c55e'],
      ['high', 'High', '181–250', '#f59e0b'],
      ['very_high', 'Very high', '>250', '#ef4444']
    ];
    const bar = bands.map(([k, , , c]) =>
      `<div class="tir-seg" style="width:${t[k]}%;background:${c};" title="${t[k]}%"></div>`).join('');
    const pills = bands.map(([k, label, range, c]) =>
      `<div class="tir-pill" style="background:${c};"><div class="tir-pill-tag">${label} · ${range}</div>`
      + `<div class="tir-pill-val">${t[k]}%</div>`
      + `<div class="tir-pill-meta">${(t[k] * 24 / 100).toFixed(1)} h/day</div></div>`).join('');
    return `<div class="g-card"><div class="g-head">🎯 Time in Range · last ${w} days</div>`
      + `<div class="tir-bar">${bar}</div><div class="tir-pills">${pills}</div>`
      + `<div class="bp-method">Share of readings in each band. The usual goal is more than 70% of the day in range, with under 4% below 70.</div></div>`;
  }

  /* ---- shared SVG helpers ---- */
  const W = 1000, H = 340, PL = 44, PR = 10, PT = 14, PB = 30;
  const xOf = mins => PL + (mins / 1440) * (W - PL - PR);
  const yOf = (v, max) => PT + (1 - (v - 40) / (max - 40)) * (H - PT - PB);
  function frame(max, label) {
    let g = `<rect x="${PL}" y="${yOf(180, max)}" width="${W - PL - PR}" height="${yOf(70, max) - yOf(180, max)}" fill="rgba(34,197,94,.10)"/>`;
    [40, 70, 120, 180, 250, max].filter((v, i, a) => a.indexOf(v) === i && v <= max).forEach(v => {
      g += `<line x1="${PL}" y1="${yOf(v, max)}" x2="${W - PR}" y2="${yOf(v, max)}" stroke="rgba(149,177,199,${v === 70 || v === 180 ? '.55' : '.22'})" stroke-width="1"/>`
        + `<text x="${PL - 6}" y="${yOf(v, max) + 4}" text-anchor="end" class="svg-lab">${v}</text>`;
    });
    [0, 360, 720, 1080, 1440].forEach(m => {
      const lab = m === 0 || m === 1440 ? '12a' : m === 360 ? '6a' : m === 720 ? '12p' : '6p';
      g += `<text x="${xOf(m)}" y="${H - 8}" text-anchor="middle" class="svg-lab">${lab}</text>`;
    });
    return `<svg viewBox="0 0 ${W} ${H}" class="g-svg" role="img" aria-label="${label}">${g}`;
  }
  const pts = arr => arr.map(p => p.join(',')).join(' ');

  function agpSVG(w) {
    const bins = (D.agp[w] || []).filter(b => b);
    if (!bins.length) return '';
    const max = 300;
    const X = b => { const [h, m] = b.t.split(':').map(Number); return xOf(h * 60 + m); };
    const band = (lo, hi, fill) => {
      const top = bins.map(b => [X(b), yOf(b[hi], max)]);
      const bot = bins.slice().reverse().map(b => [X(b), yOf(b[lo], max)]);
      return `<polygon points="${pts(top.concat(bot))}" fill="${fill}"/>`;
    };
    let s = frame(max, 'Ambulatory glucose profile');
    s += band('p10', 'p90', 'rgba(56,189,248,.16)');
    s += band('p25', 'p75', 'rgba(56,189,248,.32)');
    s += `<polyline points="${pts(bins.map(b => [X(b), yOf(b.med, max)]))}" fill="none" stroke="#38bdf8" stroke-width="2.6"/>`;
    s += `<text x="${W - PR}" y="${PT + 6}" text-anchor="end" class="svg-note">median line · inner band 25–75% · outer band 10–90% · green = target 70–180</text>`;
    return s + '</svg>';
  }

  function daySVG(date) {
    const tr = D.traces[date];
    if (!tr) return '';
    const max = 350;
    let s = frame(max, 'Glucose trace for ' + date);
    const line = tr.g.map(([t, v]) => { const [h, m] = t.split(':').map(Number); return [xOf(h * 60 + m), yOf(v, max)]; });
    s += `<polyline points="${pts(line)}" fill="none" stroke="#38bdf8" stroke-width="2"/>`;
    (tr.ins || []).forEach(([t, u, sub]) => {
      const [h, m] = t.split(':').map(Number); const x = xOf(h * 60 + m);
      s += `<path d="M ${x} ${PT + 2} l 5 8 h -10 z" fill="#f0a43a"><title>Insulin ${u}u ${sub} at ${t}</title></path>`;
    });
    (tr.meal || []).forEach(([t, g]) => {
      const [h, m] = t.split(':').map(Number); const x = xOf(h * 60 + m);
      s += `<path d="M ${x} ${PT + 14} l 5 5 l -5 5 l -5 -5 z" fill="#22c55e"><title>Meal ${g} g carbs at ${t}</title></path>`;
    });
    s += `<text x="${W - PR}" y="${PT + 6}" text-anchor="end" class="svg-note">▼ insulin (amber) · ◆ meal (green) — hover a marker for detail</text>`;
    return s + '</svg>';
  }

  function dayStats(date) {
    const sum = D.days.find(d => d.date === date);
    const tr = D.traces[date] || {};
    const ins = (tr.ins || []).reduce((s, e) => s + e[1], 0);
    const carbs = (tr.meal || []).reduce((s, e) => s + e[1], 0);
    if (!sum) return '';
    return `<div class="bp-pill-meta day-meta">Average <b>${sum.avg}</b> mg/dL · in range <b>${sum.tir}%</b> · low–high <b>${sum.min}–${sum.max}</b>`
      + (ins ? ` · insulin <b>${ins.toFixed(1)} u</b>` : '') + (carbs ? ` · carbs logged <b>${Math.round(carbs)} g</b>` : '')
      + ` · ${sum.n} readings</div>`;
  }

  function heatHTML() {
    const color = v => v == null ? 'rgba(148,177,199,.07)' : v < 54 ? '#1d4ed8' : v < 70 ? '#38bdf8'
      : v <= 140 ? '#22c55e' : v <= 180 ? '#84cc16' : v <= 250 ? '#f59e0b' : '#ef4444';
    const rows = D.days.slice().reverse().map(d => {
      const cells = d.heat.map((v, h) =>
        `<div class="hm-cell" style="background:${color(v)};" title="${fmtDs(d.date)}, ${h}:00 — ${v == null ? 'no data' : 'avg ' + v + ' mg/dL'}"></div>`).join('');
      return `<div class="hm-row"><span class="hm-date">${fmtDs(d.date)}</span>${cells}</div>`;
    }).join('');
    return `<div class="g-card"><div class="g-head">🌡️ Every Day × Hour · average glucose</div>`
      + `<div class="hm-wrap">${rows}</div>`
      + `<div class="bp-method">Each cell is one hour's average. <span class="hm-key" style="background:#1d4ed8"></span> &lt;54 `
      + `<span class="hm-key" style="background:#38bdf8"></span> 54–69 <span class="hm-key" style="background:#22c55e"></span> 70–140 `
      + `<span class="hm-key" style="background:#84cc16"></span> 141–180 <span class="hm-key" style="background:#f59e0b"></span> 181–250 `
      + `<span class="hm-key" style="background:#ef4444"></span> &gt;250. Hover any cell for its value.</div></div>`;
  }

  /* ---- insights (whole export) ---- */
  const bandColor = v => v == null ? '#5b7186' : v <= 140 ? '#22c55e' : v <= 180 ? '#84cc16' : v <= 250 ? '#f59e0b' : '#ef4444';

  function hourChartSVG() {
    const hs = D.insights.hourly;
    const max = 220, bw = (W - PL - PR) / 24;
    let s = `<svg viewBox="0 0 560 300" class="g-svg" role="img" aria-label="Average glucose by hour of day">`;
    const y = v => 250 - ((v - 40) / (max - 40)) * 210;
    s += `<rect x="40" y="${y(180)}" width="505" height="${y(70) - y(180)}" fill="rgba(34,197,94,.08)"/>`;
    s += `<line x1="40" y1="${y(180)}" x2="545" y2="${y(180)}" stroke="#f59e0b" stroke-width="1.4" stroke-dasharray="5 4"/>`
      + `<text x="545" y="${y(180) - 5}" text-anchor="end" class="svg-lab">180</text>`;
    hs.forEach(e => {
      if (e.mean == null) return;
      const x = 40 + e.h * bw;
      s += `<rect x="${x + 2}" y="${y(e.mean)}" width="${bw - 4}" height="${250 - y(e.mean)}" rx="3" fill="${bandColor(e.mean)}"><title>${e.h}:00 — avg ${e.mean} mg/dL, ${e.high}% above 180</title></rect>`;
      if (e.h % 3 === 0) s += `<text x="${x + bw / 2}" y="268" text-anchor="middle" class="svg-lab">${e.h === 0 ? '12a' : e.h === 12 ? '12p' : e.h < 12 ? e.h + 'a' : (e.h - 12) + 'p'}</text>`;
    });
    const peak = hs.reduce((a, b) => (b.mean > (a.mean || 0) ? b : a), {});
    s += `<text x="40" y="292" class="svg-note">Tallest bar = highest hour: ${peak.h}:00 averages ${peak.mean} mg/dL (${peak.high}% of readings above 180). Green band = target 70–180.</text>`;
    return s + '</svg>';
  }

  function blocksHTML() {
    const rows = D.insights.blocks.map(b => {
      const inW = Math.max(b.in, 0), hiW = Math.max(b.high, 0), loW = Math.max(b.low, 0);
      return `<div class="ins-row"><div class="ins-row-head"><span>${b.label}</span><b style="color:${bandColor(b.mean)};">avg ${b.mean}</b></div>`
        + `<div class="ins-track"><div style="width:${loW}%;background:#38bdf8;"></div><div style="width:${inW}%;background:#22c55e;"></div><div style="width:${hiW}%;background:#f59e0b;"></div></div>`
        + `<div class="ins-row-meta">${b.in}% in range · ${b.high}% above 180${b.low ? ` · ${b.low}% low` : ''}</div></div>`;
    }).join('');
    return `<div class="g-card"><div class="g-head g-head-ins">🕐 Where the Highs Live · parts of the day</div>${hourChartSVG()}${rows}</div>`;
  }

  function dawnHTML() {
    const d = D.insights.dawn, n = D.insights.night, l = D.insights.lows;
    return `<div class="ins-grid"><div class="g-card"><div class="g-head g-head-ins">🌅 Overnight &amp; Dawn</div>`
      + `<div class="dawn-row"><div class="bp-pill g-p-night"><div class="bp-pill-tag">Overnight low · 2–5 AM</div><div class="bp-pill-value">${d.nadir}</div><div class="bp-pill-meta">typical lowest point</div></div>`
      + `<div class="dawn-arrow">▲ +${d.rise}</div>`
      + `<div class="bp-pill g-p-morn"><div class="bp-pill-tag">Morning · 7–9 AM</div><div class="bp-pill-value">${d.morning}</div><div class="bp-pill-meta">the dawn rise, before breakfast</div></div></div>`
      + `<div class="bp-method">Overnight (12–6 AM) averages ${n.mean} with only ${n.lowPct}% low readings — nights run calm and steady.</div></div>`
      + `<div class="g-card"><div class="g-head g-head-ins">🛡️ Lows · all ${D.days.length} days</div>`
      + `<div class="dawn-row"><div class="bp-pill g-p-safe"><div class="bp-pill-tag">Below 70</div><div class="bp-pill-value">${l.n70}</div><div class="bp-pill-meta">readings · ${l.pct70}% of all</div></div>`
      + `<div class="bp-pill g-p-safe"><div class="bp-pill-tag">Below 54</div><div class="bp-pill-value">${l.n54}</div><div class="bp-pill-meta">readings</div></div>`
      + `<div class="bp-pill g-p-safe"><div class="bp-pill-tag">Lowest ever</div><div class="bp-pill-value">${l.min}</div><div class="bp-pill-meta">mg/dL</div></div></div>`
      + `<div class="bp-method">Lows are rare in this record — about ${D.insights.episodesPerDay} excursions above 180 per day happen far more often than any low.</div></div></div>`;
  }

  function mealBars(list, key, color, fmt) {
    const max = Math.max(...list.map(e => e[key] || 0), 1);
    return list.filter(e => e.n).map(e =>
      `<div class="bar-row"><span class="bar-lab">${e.label}</span><div class="bar-track"><div class="bar-fill" style="width:${Math.round(100 * (e[key] || 0) / max)}%;background:${color};"></div></div><span class="bar-val">${fmt(e)}</span></div>`).join('');
  }
  function mealsHTML() {
    const m = D.insights.meals;
    return `<div class="g-card"><div class="g-head g-head-ins">🍽️ Meal Responses · ${m.n} logged meals</div>`
      + `<div class="bp-method" style="margin:0 0 10px;">Average meal: <b style="color:#eaf4fb;">${m.avgCarbs} g carbs → +${m.rise} rise → peak ${m.peak}</b>. ${m.over}% of meals still peak above 180 — mostly when the meal starts on top of an earlier high. Working carb ratio ≈ <b style="color:#eaf4fb;">${m.carbRatio} u per 10 g</b>.</div>`
      + `<div class="ins-sub">Rise after eating, by meal size</div>${mealBars(m.byCarbs, 'rise', '#38bdf8', e => `+${e.rise} · ${e.over}% over 180`)}`
      + `<div class="ins-sub">Rise after eating, by meal</div>${mealBars(m.bySlot, 'rise', '#f0a43a', e => `+${e.rise} · peak ${e.peak}`)}`
      + `<div class="bp-method">Bigger meals spike less often than mid-size ones (31% vs 61% over 180) — they get bigger doses. The 30–50 g meal is the one that most often outruns its insulin.</div></div>`;
  }

  function weeksSVG() {
    const ws = D.insights.weeks;
    const bw = (1000 - 50) / ws.length;
    const y = tir => 235 - (tir / 100) * 195;
    let s = `<svg viewBox="0 0 1000 300" class="g-svg" role="img" aria-label="Weekly time in range trend">`;
    s += `<line x1="40" y1="${y(70)}" x2="990" y2="${y(70)}" stroke="#f59e0b" stroke-width="1.2" stroke-dasharray="5 4"/><text x="990" y="${y(70) - 5}" text-anchor="end" class="svg-lab">70% goal</text>`;
    ws.forEach((w, i) => {
      const x = 40 + i * bw, c = w.tir >= 90 ? '#22c55e' : w.tir >= 85 ? '#4ade80' : w.tir >= 80 ? '#84cc16' : w.tir >= 75 ? '#f59e0b' : '#f97316';
      s += `<rect x="${x + 3}" y="${y(w.tir)}" width="${bw - 6}" height="${235 - y(w.tir)}" rx="4" fill="${c}"><title>Week of ${w.label}: TIR ${w.tir}%, avg ${w.mean}</title></rect>`
        + `<text x="${x + bw / 2}" y="${y(w.tir) - 6}" text-anchor="middle" class="svg-lab">${Math.round(w.tir)}</text>`
        + `<text x="${x + bw / 2}" y="255" text-anchor="middle" class="svg-lab">${w.label}</text>`;
    });
    s += `<text x="40" y="285" class="svg-note">Bar = % of the week in range (70–180). Best weeks: late Aug – early Sep (92–93%). Recent weeks hold ~84%.</text>`;
    return s + '</svg>';
  }

  function insulinHTML() {
    const i = D.insights.insulin;
    return `<div class="g-card"><div class="g-head g-head-ins">💉 Insulin · daily average, last 30 days</div>`
      + `<div class="dawn-row"><div class="bp-pill g-p-fast"><div class="bp-pill-tag">Fast-acting</div><div class="bp-pill-value">${i.fast} <span class="bp-pill-unit">u/day</span></div><div class="bp-pill-meta">meals + corrections</div></div>`
      + `<div class="bp-pill g-p-long"><div class="bp-pill-tag">Long-acting</div><div class="bp-pill-value">${i.long} <span class="bp-pill-unit">u/day</span></div><div class="bp-pill-meta">background basal</div></div>`
      + `<div class="bp-pill g-p-total"><div class="bp-pill-tag">Total</div><div class="bp-pill-value">${i.total} <span class="bp-pill-unit">u/day</span></div><div class="bp-pill-meta">from your Clarity log</div></div></div></div>`;
  }

  let curWeekOffset = 0;
  let curWeekView = 'table';
  function saturdayOf(dateStr) {
    const d = new Date(dateStr + 'T12:00:00');
    d.setDate(d.getDate() - ((d.getDay() + 1) % 7));
    return d;
  }
  function dateKey(dt) {
    return dt.getFullYear() + '-' + String(dt.getMonth() + 1).padStart(2, '0') + '-' + String(dt.getDate()).padStart(2, '0');
  }
  function getWeekDates(offset) {
    const all = Object.keys(D.traces).sort();
    if (!all.length) return [];
    const sat = saturdayOf(all[all.length - 1]);
    sat.setDate(sat.getDate() - offset * 7);
    const out = [];
    for (let i = 0; i < 7; i++) {
      const d = new Date(sat);
      d.setDate(d.getDate() + i);
      out.push(dateKey(d));
    }
    return out;
  }
  function getMaxWeekOffset() {
    const all = Object.keys(D.traces).sort();
    if (all.length < 2) return 0;
    const a = saturdayOf(all[0]), b = saturdayOf(all[all.length - 1]);
    return Math.max(0, Math.round((b - a) / 604800000));
  }
  function mounjaroBadge(dateStr) {
    if (new Date(dateStr + 'T12:00:00').getDay() !== 6) return '';
    const dose = dateStr >= '2026-10-17' ? '7.5' : '5';
    return ' <span style="display:inline-block;font-size:11px;font-weight:700;color:#231a03;background:#fbbf24;border-radius:999px;padding:2px 9px;margin-left:6px;vertical-align:2px;white-space:nowrap;">Mounjaro ' + dose + ' mg</span>';
  }
  function miniSVG(title, vals, color, isBars) {
    const nums = vals.filter(v => v != null);
    if (!nums.length) return '<div style="background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09);border-radius:14px;padding:10px 8px;"><div style="font-size:12px;font-weight:700;">' + title + '</div><div style="opacity:.4;font-size:12px;padding:18px 0;text-align:center;">no data</div></div>';
    const W = 320, H = 132, PL = 34, PR = 10, PT = 10, PB = 22;
    let mn = Math.min.apply(null, nums), mx = Math.max.apply(null, nums);
    if (isBars) { mn = 0; if (mx <= 0) mx = 1; mx = mx * 1.2; }
    else { if (mx - mn < 2) { mx += 1; mn -= 1; } const pad = (mx - mn) * 0.18; mn -= pad; mx += pad; }
    const X = i => PL + (i / 6) * (W - PL - PR);
    const Y = v => PT + (1 - (v - mn) / (mx - mn)) * (H - PT - PB);
    const dlab = ['S', 'S', 'M', 'T', 'W', 'T', 'F'];
    let g = '';
    if (!isBars) {
      const tTop = Math.max(PT, Math.min(H - PB, Y(180)));
      const tBot = Math.max(PT, Math.min(H - PB, Y(70)));
      if (tBot - tTop > 2) g += '<rect x="' + PL + '" y="' + tTop.toFixed(1) + '" width="' + (W - PL - PR) + '" height="' + (tBot - tTop).toFixed(1) + '" fill="rgba(52,211,153,.10)"/>';
    }
    [mn, (mn + mx) / 2, mx].forEach(v => {
      g += '<line x1="' + PL + '" y1="' + Y(v).toFixed(1) + '" x2="' + (W - PR) + '" y2="' + Y(v).toFixed(1) + '" stroke="rgba(255,255,255,.09)"/>'
        + '<text x="' + (PL - 5) + '" y="' + (Y(v) + 3).toFixed(1) + '" text-anchor="end" font-size="8.5" fill="rgba(255,255,255,.55)">' + Math.round(v) + '</text>';
    });
    vals.forEach((_, i) => { g += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 7) + '" text-anchor="middle" font-size="8.5" fill="rgba(255,255,255,.55)">' + dlab[i] + '</text>'; });
    if (isBars) {
      const bw = (W - PL - PR) / 7 * 0.55;
      vals.forEach((v, i) => {
        if (v == null) return;
        g += '<rect x="' + (X(i) - bw / 2).toFixed(1) + '" y="' + Y(v).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1.5, Y(mn) - Y(v)).toFixed(1) + '" rx="3" fill="' + color + '" opacity=".85"/>';
        const blab = (v % 1 === 0) ? String(Math.round(v)) : v.toFixed(1);
        g += '<text x="' + X(i).toFixed(1) + '" y="' + (Y(v) - 5).toFixed(1) + '" text-anchor="middle" font-size="8.5" font-weight="700" fill="rgba(255,255,255,.9)">' + blab + '</text>';
      });
    } else {
      let d = '', started = false;
      vals.forEach((v, i) => {
        if (v == null) { started = false; return; }
        d += (started ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1) + ' ';
        started = true;
      });
      g += '<path d="' + d.trim() + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round"/>';
      vals.forEach((v, i) => { if (v != null) g += '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(v).toFixed(1) + '" r="3" fill="' + color + '"/>'; });
    }
    return '<div style="background:#0d1626;border:1px solid rgba(255,255,255,.09);border-radius:14px;padding:10px 8px 4px;">'
      + '<div style="font-size:12px;font-weight:700;margin-bottom:2px;">' + title + '</div>'
      + '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block;">' + g + '</svg></div>';
  }
  function weekGraphHTML(rows) {
    const col = k => rows.map(r => r[k]);
    let s = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(215px,1fr));gap:10px;">';
    s += miniSVG('Fasting glucose', col('fasting'), '#38bdf8', false);
    s += miniSVG('1 PM glucose', col('onePm'), '#a78bfa', false);
    s += miniSVG('8 PM glucose', col('eightPm'), '#f472b6', false);
    s += miniSVG('Humalog per day (u)', col('humalog'), '#fbbf24', true);
    s += '</div>';
    s += '<div class="bp-method" style="margin-top:8px;">Glucose panels in mg/dL · Humalog in units. Each panel scales to its own range. Gaps mean no reading that day.</div>';
    return s;
  }
  function minsOf(t) { const a = String(t).split(':'); return (+a[0]) * 60 + (+a[1] || 0); }
  function peakInWindow(pts, target, halfWin) {
    let best = null;
    (pts || []).forEach(p => {
      const v = p[1];
      if (typeof v !== 'number' || !isFinite(v)) return;
      if (Math.abs(minsOf(p[0]) - target) <= halfWin && (best === null || v > best)) best = v;
    });
    return best == null ? null : Math.round(best);
  }
  function buildWeekRows(dates) {
    return dates.map(d => {
      const t = D.traces[d] || {};
      const gv = (t.g || []).map(p => p[1]).filter(v => typeof v === 'number' && isFinite(v));
      const avgG = gv.length ? gv.reduce((a, b) => a + b, 0) / gv.length : null;
      const hasMeal = (t.meal || []).length > 0;
      const hasIns = (t.ins || []).length > 0;
      const carbs = (t.meal || []).reduce((a, m) => a + (Number(m[1]) || 0), 0);
      const humalog = (t.ins || []).filter(e => !String(e[2] || '').toLowerCase().startsWith('long')).reduce((a, e) => a + (Number(e[1]) || 0), 0);
      const gpts = t.g || [];
      return { d, avgG, carbs, humalog, hasMeal, hasIns,
        fasting: peakInWindow(gpts, 420, 90), onePm: peakInWindow(gpts, 780, 90), eightPm: peakInWindow(gpts, 1200, 90) };
    });
  }
  function trendSVG(title, vals, labels, color, isBars, markerIdx, markerLabel) {
    const n = vals.length;
    const nums = vals.filter(v => v != null);
    if (nums.length < 2) return '<div style="background:rgba(255,255,255,.04);border:1px solid rgba(255,255,255,.09);border-radius:14px;padding:10px;"><div style="font-size:12px;font-weight:700;">' + title + '</div><div style="opacity:.4;font-size:12px;padding:16px 0;text-align:center;">not enough data</div></div>';
    const W = 640, H = 150, PL = 38, PR = 12, PT = 12, PB = 24;
    let mn = Math.min.apply(null, nums), mx = Math.max.apply(null, nums);
    if (isBars) { mn = 0; if (mx <= 0) mx = 1; mx = mx * 1.18; }
    else { if (mx - mn < 1e-9) { mn -= 1; mx += 1; } const pd = (mx - mn) * 0.15; mn -= pd; mx += pd; }
    const X = i => PL + (n <= 1 ? 0.5 : i / (n - 1)) * (W - PL - PR);
    const Y = v => PT + (1 - (v - mn) / (mx - mn)) * (H - PT - PB);
    let g = '';
    if (!isBars) {
      const tTop = Math.max(PT, Math.min(H - PB, Y(180)));
      const tBot = Math.max(PT, Math.min(H - PB, Y(70)));
      if (tBot - tTop > 2) g += '<rect x="' + PL + '" y="' + tTop.toFixed(1) + '" width="' + (W - PL - PR) + '" height="' + (tBot - tTop).toFixed(1) + '" fill="rgba(52,211,153,.10)"/>';
    }
    [mn, (mn + mx) / 2, mx].forEach(v => {
      g += '<line x1="' + PL + '" y1="' + Y(v).toFixed(1) + '" x2="' + (W - PR) + '" y2="' + Y(v).toFixed(1) + '" stroke="rgba(255,255,255,.09)"/>'
        + '<text x="' + (PL - 5) + '" y="' + (Y(v) + 3).toFixed(1) + '" text-anchor="end" font-size="8.5" fill="rgba(255,255,255,.55)">' + Math.round(v) + '</text>';
    });
    const step = Math.max(1, Math.ceil(n / 7));
    for (let i = 0; i < n; i += step) {
      g += '<text x="' + X(i).toFixed(1) + '" y="' + (H - 7) + '" text-anchor="middle" font-size="8.5" fill="rgba(255,255,255,.55)">' + labels[i] + '</text>';
    }
    if (markerIdx >= 0 && markerIdx < n) {
      const mxp = X(markerIdx);
      g += '<line x1="' + mxp.toFixed(1) + '" y1="' + PT + '" x2="' + mxp.toFixed(1) + '" y2="' + (H - PB) + '" stroke="#fbbf24" stroke-width="1.5" stroke-dasharray="5,4" opacity=".85"/>'
        + '<text x="' + (mxp + 5).toFixed(1) + '" y="' + (PT + 11) + '" font-size="9" font-weight="700" fill="#fbbf24">' + markerLabel + '</text>';
    }
    if (isBars) {
      const bw = (W - PL - PR) / n * 0.55;
      vals.forEach((v, i) => {
        if (v == null) return;
        g += '<rect x="' + (X(i) - bw / 2).toFixed(1) + '" y="' + Y(v).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(1.5, Y(mn) - Y(v)).toFixed(1) + '" rx="2" fill="' + color + '" opacity=".8"/>';
      });
    } else {
      let d = '', started = false;
      vals.forEach((v, i) => {
        if (v == null) { started = false; return; }
        d += (started ? 'L' : 'M') + X(i).toFixed(1) + ' ' + Y(v).toFixed(1) + ' ';
        started = true;
      });
      g += '<path d="' + d.trim() + '" fill="none" stroke="' + color + '" stroke-width="2" stroke-linecap="round"/>';
      vals.forEach((v, i) => { if (v != null) g += '<circle cx="' + X(i).toFixed(1) + '" cy="' + Y(v).toFixed(1) + '" r="2.5" fill="' + color + '"/>'; });
    }
    return '<div style="background:#0d1626;border:1px solid rgba(255,255,255,.09);border-radius:14px;padding:10px 8px 4px;">'
      + '<div style="font-size:12px;font-weight:700;margin-bottom:2px;">' + title + '</div>'
      + '<svg viewBox="0 0 ' + W + ' ' + H + '" style="width:100%;height:auto;display:block;">' + g + '</svg></div>';
  }
  function weekTrendHTML() {
    const maxOff = getMaxWeekOffset();
    const nWeeks = Math.min(26, maxOff + 1);
    const weeks = [];
    for (let off = nWeeks - 1; off >= 0; off--) {
      const ds = getWeekDates(off);
      if (!ds.length) continue;
      const rs = buildWeekRows(ds);
      const avg = k => {
        const vs = rs.map(r => r[k]).filter(v => v != null);
        return vs.length ? vs.reduce((a, b) => a + b, 0) / vs.length : null;
      };
      const hum = rs.filter(r => r.hasIns);
      weeks.push({
        label: fmtDs(ds[0]),
        fasting: avg('fasting'), onePm: avg('onePm'), eightPm: avg('eightPm'), avgG: avg('avgG'),
        humalog: hum.length ? hum.reduce((a, r) => a + r.humalog, 0) / hum.length : null,
        dose: ds[0] >= '2026-10-17' ? 7.5 : 5
      });
    }
    let markerIdx = -1;
    weeks.forEach((w, i) => { if (w.dose === 7.5 && (i === 0 || weeks[i - 1].dose !== 7.5)) markerIdx = i; });
    const col = k => weeks.map(w => w[k]);
    const labs = weeks.map(w => w.label);
    let s = '<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:10px;">';
    s += trendSVG('Fasting glucose (weekly avg)', col('fasting'), labs, '#38bdf8', false, markerIdx, '7.5 mg');
    s += trendSVG('1 PM glucose (weekly avg)', col('onePm'), labs, '#a78bfa', false, markerIdx, '7.5 mg');
    s += trendSVG('8 PM glucose (weekly avg)', col('eightPm'), labs, '#f472b6', false, markerIdx, '7.5 mg');
    s += trendSVG('Humalog per day (weekly avg)', col('humalog'), labs, '#fbbf24', true, markerIdx, '7.5 mg');
    s += trendSVG('Avg glucose (weekly avg)', col('avgG'), labs, '#34d399', false, markerIdx, '7.5 mg');
    s += '</div>';
    s += '<div class="bp-method" style="margin-top:8px;">Week-by-week averages, Saturday to Friday, last ' + weeks.length + ' weeks. Gold dashed line marks the 5 mg \u2192 7.5 mg dose increase on Oct 17.</div>';
    return s;
  }
  function weekPillsHTML(offset) {
    const dates = getWeekDates(offset);
    if (!dates.length) return '';
    const maxOff = getMaxWeekOffset();
    const rows = buildWeekRows(dates);
    const avgOf = (key, flag) => {
      const vs = rows.filter(r => r[flag]).map(r => r[key]).filter(v => v != null);
      return vs.length ? { v: vs.reduce((a, b) => a + b, 0) / vs.length, n: vs.length } : null;
    };
    const h = avgOf('humalog', 'hasIns');
    const gVals = rows.map(r => r.avgG).filter(v => v != null);
    const g = gVals.length ? { v: gVals.reduce((a, b) => a + b, 0) / gVals.length, n: gVals.length } : null;
    const pill = (tag, val, unit, meta, cls) =>
      `<div class="bp-pill ${cls}"><div class="bp-pill-tag">${tag}</div><div class="bp-pill-value">${val} <span class="bp-pill-unit">${unit}</span></div><div class="bp-pill-meta">${meta}</div></div>`;
    const fmtWday = d => { const p = d.split('-'); return new Date(+p[0], +p[1] - 1, +p[2]).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' }); };
    const weekLabel = fmtWday(dates[0]) + ' \u2013 ' + fmtWday(dates[6]);
    const navBtn_GONE = (id, ch, dis, lab) => `<button id="${id}" type="button"${dis ? ' disabled' : ''} aria-label="${lab}" style="cursor:${dis ? 'default' : 'pointer'};opacity:${dis ? '.35' : '1'};background:rgba(56,189,248,.12);border:1px solid rgba(56,189,248,.35);color:#eaf4fb;border-radius:999px;width:34px;height:34px;font-size:17px;line-height:1;flex:none;">${ch}</button>`;
    let s = `<div class="g-card"><div class="g-head g-head-ins">\u2696\uFE0F 7-Day Balance \u00B7 Mounjaro week pattern</div><div class="dawn-row">`;
    s += pill('Humalog', h ? h.v.toFixed(1) : '\u2013', 'u/day', h ? `avg of ${h.n} day${h.n > 1 ? 's' : ''} \u00B7 fast-acting` : 'no doses logged', 'g-p-long');
    s += pill('Avg glucose', g ? Math.round(g.v) : '\u2013', 'mg/dL', g ? `avg of ${g.n} day${g.n > 1 ? 's' : ''}` : 'no readings', 'g-p-total');
    s += `</div>`;
    const vwBtn = (id, lab, active) => `<button id="${id}" type="button" style="padding:7px 18px;border-radius:999px;border:1px solid ${active ? '#38bdf8' : 'rgba(255,255,255,.18)'};background:${active ? '#38bdf8' : 'rgba(255,255,255,.05)'};color:${active ? '#0b1220' : '#cfe3f5'};font-size:13px;font-weight:700;cursor:pointer;">${lab}</button>`;
    s += `<div style="display:flex;gap:8px;justify-content:center;align-items:center;margin:0 0 10px;">${vwBtn('wv-table', 'Table', curWeekView === 'table')}${vwBtn('wv-graph', 'Graph', curWeekView === 'graph')}${vwBtn('wv-trend', 'Trend', curWeekView === 'trend')}</div>`;
    s += `<div style="background:linear-gradient(135deg,rgba(139,92,246,.28),rgba(56,189,248,.28));border:1px solid rgba(139,92,246,.45);border-radius:20px;padding:14px 18px 10px 18px;margin:0 auto 10px;max-width:900px;">`;
    s += `<div style="display:flex;align-items:center;justify-content:center;gap:12px;margin-bottom:10px;">`;
    s += `<button id="wk-prev" type="button"${offset >= maxOff ? ' disabled' : ''} aria-label="Previous week" style="width:32px;height:32px;flex:none;border-radius:999px;border:none;background:#38bdf8;color:#0b1220;font-size:16px;font-weight:700;line-height:1;cursor:${offset >= maxOff ? 'default' : 'pointer'};opacity:${offset >= maxOff ? '.35' : '1'};box-shadow:0 2px 10px rgba(56,189,248,.45);">←</button>`;
    s += `<div style="font-size:14px;font-weight:700;text-align:center;">${weekLabel}${mounjaroBadge(dates[0])}</div>`;
    s += `<button id="wk-next" type="button"${offset <= 0 ? ' disabled' : ''} aria-label="Next week" style="width:32px;height:32px;flex:none;border-radius:999px;border:none;background:#38bdf8;color:#0b1220;font-size:16px;font-weight:700;line-height:1;cursor:${offset <= 0 ? 'default' : 'pointer'};opacity:${offset <= 0 ? '.35' : '1'};box-shadow:0 2px 10px rgba(56,189,248,.45);">→</button>`;
    s += `</div>`;
    if (curWeekView === 'graph') { s += weekGraphHTML(rows); }
    else if (curWeekView === 'trend') { s += weekTrendHTML(); }
    else {
    const cellB = 'border-bottom:1px solid rgba(255,255,255,.10);';
    const cellV = 'border-right:1px solid rgba(255,255,255,.05);';
    const thS = 'font-size:11px;font-weight:700;opacity:.85;padding:8px 6px;line-height:1.35;';
    const tdS = 'font-size:13px;padding:10px 8px;';
    const dash = '<span style="opacity:.35;">-</span>';
    s += `<table style="width:100%;border-collapse:collapse;table-layout:fixed;">`;
    s += `<colgroup><col style="width:27%"><col style="width:14.5%"><col style="width:14.5%"><col style="width:14.5%"><col style="width:16%"><col style="width:13.5%"></colgroup>`;
    s += `<thead><tr><th style="${thS}text-align:left;${cellB}${cellV}">Date</th><th style="${thS}text-align:right;${cellB}${cellV}">Fasting</th><th style="${thS}text-align:right;${cellB}${cellV}">1 PM</th><th style="${thS}text-align:right;${cellB}${cellV}">8 PM</th><th style="${thS}text-align:right;${cellB}${cellV}">Humalog</th><th style="${thS}text-align:right;${cellB}">Avg</th></tr></thead><tbody>`;
    rows.forEach(r => {
      s += `<tr><td style="${tdS}font-weight:600;white-space:nowrap;text-align:left;${cellB}${cellV}">${fmtWday(r.d)}</td>`
        + `<td style="${tdS}text-align:right;${cellB}${cellV}">${r.fasting != null ? r.fasting : dash}</td>`
        + `<td style="${tdS}text-align:right;${cellB}${cellV}">${r.onePm != null ? r.onePm : dash}</td>`
        + `<td style="${tdS}text-align:right;${cellB}${cellV}">${r.eightPm != null ? r.eightPm : dash}</td>`
        + `<td style="${tdS}text-align:right;${cellB}${cellV}">${r.hasIns ? r.humalog.toFixed(1) + ' u' : dash}</td>`
        + `<td style="${tdS}text-align:right;${cellB}">${r.avgG != null ? Math.round(r.avgG) : dash}</td></tr>`;
    });
    s += `</tbody></table>`;
    }
    s += `</div>`;
    s += `<div class="bp-method" style="margin-top:10px;">Basal holds steady around 33 u/day, so it's left out \u2014 Humalog is the part that moves with your meals.</div>`;
    s += `<div class="bp-method" style="margin-top:8px;">Mounjaro 7.5 mg every Saturday \u2014 increased from 5 mg on Oct 17. Humalog needs tend to climb toward end of week.</div>`;
    s += `<div class="bp-method" style="margin-top:8px;">Mounjaro's ~5-day half-life means Thursday–Friday readings show your body as the dose wears off — compare them against Saturday–Monday to see the pattern.</div>`;
    s += `<div class="bp-method" style="margin-top:8px;opacity:.75;">Fasting, 1 PM and 8 PM show the peak glucose in a 3-hour window around each time (5:30–8:30 AM, 11:30 AM–2:30 PM, 6:30–9:30 PM), so spikes are never missed.</div>`;
    s += `<div class="bp-method" style="margin-top:8px;opacity:.65;">Don't change your treatments without talking to your doctor.</div></div>`;
    return s;
  }
  /* ---- Dose journey: weekly tracking grouped by Mounjaro dose ----
     Dose changes land on Saturdays, which is also the Sat–Fri week start,
     so every week belongs to exactly one dose. GMI is a ~90-day number:
     the table shows the trailing 90-day GMI ending each week, and only
     once a full 90 days of data trail that week — earlier weeks show –.
     Humalog/day = the week's total fast-acting insulin ÷ days with data. */
  const DOSE_STARTS = [['2.5', '2026-04-24'], ['5', '2026-06-24'], ['7.5', '2026-10-17']];
  function doseOf(dateStr) {
    let dose = null;
    DOSE_STARTS.forEach(([d, s]) => { if (dateStr >= s) dose = d; });
    return dose;
  }
  function firstSatOnOrAfter(dateStr) {
    const d = new Date(dateStr + 'T12:00:00');
    while (d.getDay() !== 6) d.setDate(d.getDate() + 1);
    return d;
  }
  function gmiOf(meanGlucose) { return 3.31 + 0.02392 * meanGlucose; }
  /* Yellow deepens as the dose rises: 2.5 pale, 5 medium, 7.5 deep. */
  function doseYellow(dose) {
    if (dose === '7.5') return { bg: '#f59e0b', fg: '#231a03' };
    if (dose === '5') return { bg: '#fcd34d', fg: '#231a03' };
    return { bg: '#fef3c7', fg: '#231a03' };
  }
  function doseBadge(dose) {
    const c = doseYellow(dose);
    return `<span style="display:inline-block;font-size:11px;font-weight:700;color:${c.fg};background:${c.bg};border-radius:999px;padding:2px 9px;white-space:nowrap;">Mounjaro ${dose} mg</span>`;
  }
  let curDoseView = 'table';
  function doseJourneyHTML() {
    const days = (D.days || []).slice().sort((a, b) => a.date < b.date ? -1 : 1);
    if (!days.length) return '';
    const lastDate = days[days.length - 1].date;
    const weeks = [];
    let cur = null;
    days.forEach(d => {
      const sat = dateKey(saturdayOf(d.date));
      if (!cur || cur.sat !== sat) { cur = { sat, dates: [] }; weeks.push(cur); }
      cur.dates.push(d);
    });
    const weekStats = weeks.map(w => {
      const present = w.dates.filter(d => d.n > 0);
      const n = present.reduce((s, d) => s + d.n, 0);
      const avg = n ? present.reduce((s, d) => s + d.avg * d.n, 0) / n : null;
      const hum = present.length ? present.reduce((s, d) => s + (Number(d.insulin_fast) || 0), 0) / present.length : null;
      const fri = new Date(w.sat + 'T12:00:00'); fri.setDate(fri.getDate() + 6);
      const friKey = dateKey(fri);
      const inProgress = friKey > lastDate;
      const dose = doseOf(w.sat);
      let weekNo = null;
      if (dose) {
        const firstSat = firstSatOnOrAfter(DOSE_STARTS.find(x => x[0] === dose)[1]);
        weekNo = Math.round((new Date(w.sat + 'T12:00:00') - firstSat) / 604800000) + 1;
      }
      const end = new Date(w.dates[w.dates.length - 1].date + 'T12:00:00');
      const start90 = new Date(end); start90.setDate(start90.getDate() - 89);
      const trail = days.filter(d => d.date >= dateKey(start90) && d.date <= w.dates[w.dates.length - 1].date && d.n > 0);
      let gmi = null, gmiEnd = null;
      if (trail.length >= 90) {
        const tn = trail.reduce((s, d) => s + d.n, 0);
        gmi = gmiOf(trail.reduce((s, d) => s + d.avg * d.n, 0) / tn);
        gmiEnd = w.dates[w.dates.length - 1].date;
      }
      return { sat: w.sat, fri: friKey, inProgress, dose, weekNo, avg, hum, gmi, gmiEnd, ndays: present.length };
    });
    const cardS = 'background:#0d1626;border:1px solid rgba(255,255,255,.09);border-radius:14px;padding:12px 14px;';
    const rowS = 'font-size:13px;padding:7px 0;border-bottom:1px solid rgba(255,255,255,.07);';
    const cards = DOSE_STARTS.map(([dose, start]) => {
      const ds = days.filter(d => doseOf(d.date) === dose);
      const doseWeeks = weekStats.filter(w => w.dose === dose);
      const dc = doseYellow(dose);
      if (!ds.length) {
        return `<div style="${cardS}border-top:4px solid ${dc.bg};"><div style="font-size:14px;font-weight:800;">Mounjaro ${dose} mg</div>`
          + `<div style="font-size:12px;opacity:.6;margin-top:6px;">No CGM days in the current ~120-day window — this dose predates the export.</div></div>`;
      }
      const n = ds.reduce((s, d) => s + d.n, 0);
      const avg = ds.reduce((s, d) => s + d.avg * d.n, 0) / n;
      const hum = ds.reduce((s, d) => s + (Number(d.insulin_fast) || 0), 0) / ds.length;
      const lastW = doseWeeks[doseWeeks.length - 1];
      const gmiLine = lastW && lastW.gmi != null
        ? `Trailing 90-day GMI <b>${lastW.gmi.toFixed(1)}%</b> · ending ${fmtDs(lastW.gmiEnd)}`
        : 'Trailing 90-day GMI — not yet 90 days of data';
      const soFar = dose === '7.5' ? ' · so far' : '';
      return `<div style="${cardS}border-top:4px solid ${dc.bg};"><div style="font-size:14px;font-weight:800;">Mounjaro ${dose} mg</div>`
        + `<div style="font-size:12px;opacity:.75;margin:4px 0 8px;">${doseWeeks.length} week${doseWeeks.length > 1 ? 's' : ''}${soFar} · ${ds.length} days of CGM</div>`
        + `<div style="${rowS}">Avg glucose <b>${Math.round(avg)} mg/dL</b></div>`
        + `<div style="${rowS}">Humalog <b>${hum.toFixed(1)} u/day</b></div>`
        + `<div style="${rowS}border-bottom:none;">${gmiLine}</div></div>`;
    }).join('');
    const cellB = 'border-bottom:1px solid rgba(255,255,255,.10);';
    const cellV = 'border-right:1px solid rgba(255,255,255,.05);';
    const thS = 'font-size:11px;font-weight:700;opacity:.85;padding:8px 6px;line-height:1.35;';
    const tdS = 'font-size:13px;padding:9px 8px;';
    const dash = '<span style="opacity:.35;">-</span>';
    let rows = '';
    weekStats.slice().reverse().forEach(w => {
      rows += `<tr><td style="${tdS}font-weight:600;white-space:nowrap;text-align:left;${cellB}${cellV}">${fmtDs(w.sat)} – ${fmtDs(w.fri)}${w.inProgress ? ' <span style="display:inline-block;font-size:10px;font-weight:700;color:#231a03;background:#fbbf24;border-radius:999px;padding:1px 7px;margin-left:5px;vertical-align:2px;">in progress</span>' : ''}</td>`
        + `<td style="${tdS}text-align:left;${cellB}${cellV}">${w.dose ? doseBadge(w.dose) : dash}</td>`
        + `<td style="${tdS}text-align:center;${cellB}${cellV}">${w.weekNo != null ? 'Wk ' + w.weekNo : dash}</td>`
        + `<td style="${tdS}text-align:right;${cellB}${cellV}">${w.avg != null ? Math.round(w.avg) : dash}</td>`
        + `<td style="${tdS}text-align:right;${cellB}${cellV}">${w.hum != null ? w.hum.toFixed(1) + ' u' : dash}</td>`
        + `<td style="${tdS}text-align:right;${cellB}">${w.gmi != null ? w.gmi.toFixed(1) + '%' : dash}</td></tr>`;
    });
    let s = `<div class="g-card"><div class="g-head g-head-ins">💊 Dose Journey · weekly tracking by Mounjaro dose</div>`;
    const doseRows = DOSE_STARTS.map(([dose, start]) => {
      const dc = doseYellow(dose);
      return `<tr><td style="font-size:13px;padding:5px 16px 5px 0;font-weight:800;color:${dc.bg};">${dose} mg</td><td style="font-size:13px;padding:5px 0;">${fmtDs(start)}</td></tr>`;
    }).join('');
    s += `<table style="width:auto;background:transparent;border-collapse:collapse;margin:2px 0 14px;"><thead><tr><th style="font-size:10.5px;text-transform:uppercase;letter-spacing:.8px;opacity:.6;text-align:left;padding:0 16px 5px 0;border-bottom:1px solid rgba(255,255,255,.18);">Dose</th><th style="font-size:10.5px;text-transform:uppercase;letter-spacing:.8px;opacity:.6;text-align:left;padding:0 0 5px;border-bottom:1px solid rgba(255,255,255,.18);">Started</th></tr></thead><tbody>${doseRows}</tbody></table>`;
    s += `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(240px,1fr));gap:10px;margin-bottom:14px;">${cards}</div>`;
    const dvBtn = (id, lab, active) => `<button id="${id}" type="button" style="padding:7px 18px;border-radius:999px;border:1px solid ${active ? '#38bdf8' : 'rgba(255,255,255,.18)'};background:${active ? '#38bdf8' : 'rgba(255,255,255,.05)'};color:${active ? '#0b1220' : '#cfe3f5'};font-size:13px;font-weight:700;cursor:pointer;">${lab}</button>`;
    s += `<div style="display:flex;gap:8px;justify-content:center;align-items:center;margin:0 0 12px;">${dvBtn('dv-table', 'Table', curDoseView === 'table')}${dvBtn('dv-graph', 'Graph', curDoseView === 'graph')}</div>`;
    if (curDoseView === 'graph') { s += doseGraphHTML(weekStats); } else {
    s += `<table style="width:100%;border-collapse:collapse;table-layout:fixed;">`;
    s += `<colgroup><col style="width:29%"><col style="width:21%"><col style="width:11%"><col style="width:13%"><col style="width:13%"><col style="width:13%"></colgroup>`;
    s += `<thead><tr><th style="${thS}text-align:left;${cellB}${cellV}">Week (Sat – Fri)</th><th style="${thS}text-align:left;${cellB}${cellV}">Dose</th><th style="${thS}text-align:center;${cellB}${cellV}">Week #</th><th style="${thS}text-align:right;${cellB}${cellV}">Avg glucose</th><th style="${thS}text-align:right;${cellB}${cellV}">Humalog/day</th><th style="${thS}text-align:right;${cellB}">GMI · trailing 90d</th></tr></thead><tbody>${rows}</tbody></table>`; }
    s += `<div class="bp-method" style="margin-top:10px;">Week # counts Saturdays on each dose — Oct 17–23 is week 1 on 7.5 mg. Humalog/day = the week's total fast-acting insulin ÷ days with data. GMI = 3.31 + 0.02392 × mean glucose over the trailing 90 days, shown only once a full 90 days trail the week — earlier weeks show –. Dose changes land on Saturdays, so every week belongs to exactly one dose.</div>`;
    s += `<div class="bp-method" style="margin-top:8px;opacity:.65;">Don't change your treatments without talking to your doctor.</div></div>`;
    return s;
  }
  function doseGraphHTML(weekStats) {
    const labs = weekStats.map(w => fmtDs(w.sat));
    let markerIdx = -1;
    weekStats.forEach((w, i) => { if (w.dose === '7.5' && markerIdx < 0) markerIdx = i; });
    const strip = weekStats.map(w => {
      const bg = w.dose ? doseYellow(w.dose).bg : 'rgba(255,255,255,.07)';
      return `<div style="flex:1;height:26px;background:${bg};border-radius:3px;" title="${fmtDs(w.sat)} – ${fmtDs(w.fri)} · ${w.dose ? w.dose + ' mg · Wk ' + w.weekNo : 'no dose'}"></div>`;
    }).join('');
    let s = `<div style="display:flex;gap:3px;margin-bottom:8px;">${strip}</div>`;
    s += `<div style="display:flex;gap:8px;flex-wrap:wrap;align-items:center;margin-bottom:12px;font-size:12px;">`
      + `<span style="opacity:.75;">Yellow deepens as the dose rises:</span>`
      + `<span>${doseBadge('2.5')}</span><span>${doseBadge('5')}</span><span>${doseBadge('7.5')}</span>`
      + `<span style="opacity:.6;">each block = one week, oldest → newest</span></div>`;
    s += `<div style="display:grid;grid-template-columns:repeat(auto-fit,minmax(280px,1fr));gap:10px;">`;
    s += trendSVG('Avg glucose (weekly avg)', weekStats.map(w => w.avg != null ? Math.round(w.avg) : null), labs, '#34d399', false, markerIdx, '7.5 mg');
    s += trendSVG('Humalog per day (weekly avg)', weekStats.map(w => w.hum), labs, '#fbbf24', true, markerIdx, '7.5 mg');
    s += trendSVG('GMI · trailing 90 days', weekStats.map(w => w.gmi != null ? +w.gmi.toFixed(1) : null), labs, '#a78bfa', false, markerIdx, '7.5 mg');
    s += `</div>`;
    s += `<div class="bp-method" style="margin-top:8px;">Same weeks as the table, oldest → newest. Gold dashed line marks the 5 mg → 7.5 mg dose increase on Oct 17. GMI starts once a full 90 days trail the week.</div>`;
    return s;
  }
  function renderDose() {
    const sec = $('g-dose');
    if (!sec) return;
    sec.innerHTML = doseJourneyHTML();
    const t = document.getElementById('dv-table');
    const g = document.getElementById('dv-graph');
    if (t) t.addEventListener('click', () => { curDoseView = 'table'; renderDose(); });
    if (g) g.addEventListener('click', () => { curDoseView = 'graph'; renderDose(); });
  }
  function renderWeek() {
    const sec = document.getElementById('g-week');
    if (!sec || !D) return;
    sec.innerHTML = weekPillsHTML(curWeekOffset);
    const prev = document.getElementById('wk-prev');
    const next = document.getElementById('wk-next');
    if (prev) prev.addEventListener('click', () => { curWeekOffset = Math.min(curWeekOffset + 1, getMaxWeekOffset()); renderWeek(); });
    if (next) next.addEventListener('click', () => { curWeekOffset = Math.max(curWeekOffset - 1, 0); renderWeek(); });
    const wvt = document.getElementById('wv-table');
    const wvg = document.getElementById('wv-graph');
    if (wvt) wvt.addEventListener('click', () => { curWeekView = 'table'; renderWeek(); });
    if (wvg) wvg.addEventListener('click', () => { curWeekView = 'graph'; renderWeek(); });
    const wvtr = document.getElementById('wv-trend');
    if (wvtr) wvtr.addEventListener('click', () => { curWeekView = 'trend'; renderWeek(); });
  }

  function insightsHTML() {
    if (!D.insights) return '';
    return blocksHTML() + dawnHTML() + mealsHTML()
      + `<div class="g-card"><div class="g-head g-head-ins">📅 Week by Week · time in range %</div>${weeksSVG()}</div>`
      + insulinHTML();
  }

  const TAKE_GREENS = [
    'linear-gradient(135deg,#4ade80,#16a34a)',
    'linear-gradient(135deg,#6ee7a0,#22c55e)',
    'linear-gradient(135deg,#86efb5,#34d399)',
    'linear-gradient(135deg,#a7f3c9,#4ade80)',
    'linear-gradient(135deg,#bbf7d0,#6ee7a7)',
    'linear-gradient(135deg,#d1fae0,#86efb5)'
  ];
  function takeHTML() {
    const o = D.opinion;
    if (!o) return '';
    const pill = (inner, detail, style) =>
      `<button type="button" class="take-pill" style="background:${style};" aria-expanded="false">`
      + `<span class="take-pill-line">${inner}<span class="take-chev">▾</span></span>`
      + `<span class="take-detail">${detail}</span></button>`;
    const pts = o.points.map((p, i) =>
      pill(`${p.icon} ${p.title}`, p.text, TAKE_GREENS[i % TAKE_GREENS.length])).join('');
    const sugs = o.suggestions.map(s =>
      pill(`💡 ${s.title}`, s.text, 'linear-gradient(135deg,#ffd081,#f0a43a)')).join('');
    return `<div class="g-card take-card">`
      + `<button type="button" class="take-toggle" id="take-toggle" aria-expanded="false"><span>🧠 Muse's Take · data through ${fmtD(o.asOf)}</span><span class="take-chev">▾</span></button>`
      + `<div class="take-body" id="take-body" hidden>`
      + `<div class="take-headline">${o.headline}</div>${pts}`
      + (sugs ? `<div class="take-sug-head">Worth trying / discussing</div>${sugs}` : '')
      + `<div class="bp-method">Pills are ordered most important first — the deepest green is the biggest story. Tap any pill to open its details, tap again to close. A logical read of your own logged data, recomputed at every refresh; patterns to discuss with Dr. Munir — not dosing instructions. Best week so far: week of ${o.bestWeek.label}, ${o.bestWeek.tir}% in range.</div>`
      + `</div></div>`;
  }

  function renderWindow() {
    $('g-stats').innerHTML = statsHTML(curWin);
    $('g-tir').innerHTML = tirHTML(curWin);
    $('g-agp').innerHTML = `<div class="g-card"><div class="g-head">📈 Daily Pattern (AGP) · last ${curWin} days</div>${agpSVG(curWin)}`
      + `<div class="bp-method">Your typical day, all readings folded into 24 hours: the median line, the middle band where half your readings fall, and the wider band covering 80%.</div></div>`;
    document.querySelectorAll('.g-toggle button').forEach(b =>
      b.classList.toggle('active', b.getAttribute('data-win') === curWin));
  }
  function renderDay() {
    const dates = Object.keys(D.traces).sort();
    const sel = $('day-select');
    sel.innerHTML = dates.slice().reverse().map(d => `<option value="${d}">${fmtD(d)}</option>`).join('');
    sel.value = curDay;
    $('g-day-chart').innerHTML = daySVG(curDay);
    $('g-day-stats').innerHTML = dayStats(curDay);
    const i = dates.indexOf(curDay);
    $('day-prev').disabled = i <= 0;
    $('day-next').disabled = i >= dates.length - 1;
  }
  /* ---- Dexcom sync bar ---- */
  function fmtSync(s) {
    const m = /^(\d{4})-(\d{2})-(\d{2})[ T](\d{2}):(\d{2})/.exec(s || "");
    if (!m) return s || "";
    const months = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
    let h = +m[4];
    const ap = h >= 12 ? "PM" : "AM";
    h = h % 12; if (h === 0) h = 12;
    return `${months[+m[2] - 1]} ${+m[3]}, ${m[1]} · ${h}:${m[5]} ${ap}`;
  }

  function syncBar(st, msg, isErr, forceForm) {
    const el = $('g-sync');
    if (!el) return;
    let inner = `<div class="g-card sync-card"><div class="sync-row"><div class="sync-title">🩸 Dexcom</div>`;
    if (!st) {
      inner += `<div class="sync-status">Sync is available when this page is served by the Health Manager app.</div>`;
    } else if (!st.configured || forceForm) {
      inner += `<div class="sync-status">Not connected yet. Enter your Dexcom developer app's Client ID and Secret — they stay on this Mac only.</div></div>`
        + `<div class="sync-form"><input id="dx-id" type="text" placeholder="Client ID" autocomplete="off">`
        + `<input id="dx-secret" type="password" placeholder="Client Secret" autocomplete="off">`
        + `<button type="button" id="dx-save" class="sync-btn">Save &amp; Connect</button></div>`
        + `<div class="sync-note">In your Dexcom app, set the Redirect URI to <b>${st.redirect_uri}</b> — then Save &amp; Connect opens Dexcom's sign-in.</div>`;
    } else if (!st.connected) {
      inner += `<div class="sync-status">App keys saved. One step left: sign in to Dexcom and approve.</div>`
        + `<a class="sync-btn" href="${st.authorize_url}">Connect Dexcom</a>`
        + `<button type="button" id="dx-replace" class="sync-linkbtn">Use different app keys</button></div>`
        + `<div class="sync-note">Dexcom's Redirect URI for this app must be <b>${st.redirect_uri}</b>.</div>`;
    } else {
      inner += `<div class="sync-status">${st.last_sync ? 'Last synced ' + fmtSync(st.last_sync) : 'Connected — not synced yet'}${st.auto_sync ? ' · 🔄 Auto-sync daily' : ''}</div>`
        + `<button type="button" id="dx-sync" class="sync-btn">⟳ Sync now</button>`
        + `<button type="button" id="dx-replace" class="sync-linkbtn">Use different app keys</button></div>`;
    }
    if (msg) inner += `<div class="sync-msg${isErr ? ' err' : ''}">${msg}</div>`;
    inner += `</div>`;
    el.innerHTML = inner;
    const save = document.getElementById('dx-save');
    if (save) save.addEventListener('click', async () => {
      const cid = document.getElementById('dx-id').value.trim();
      const sec = document.getElementById('dx-secret').value.trim();
      if (!cid || !sec) { syncBar(st, 'Enter both the Client ID and the Client Secret.', true); return; }
      save.disabled = true; save.textContent = 'Saving…';
      try {
        const r = await fetch('/api/dexcom/config', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ client_id: cid, client_secret: sec }) });
        const j = await r.json();
        if (j.ok && j.authorize_url) { window.location.href = j.authorize_url; return; }
        syncBar(st, j.error || 'Could not save.', true);
      } catch (e) { syncBar(st, 'Could not reach the app server.', true); }
    });
    const replaceBtn = document.getElementById('dx-replace');
    if (replaceBtn) replaceBtn.addEventListener('click', () => syncBar(st, null, false, true));
    const syncBtn = document.getElementById('dx-sync');
    if (syncBtn) syncBtn.addEventListener('click', async () => {
      syncBtn.disabled = true; syncBtn.textContent = '⟳ Syncing…';
      try {
        const r = await fetch('/api/dexcom/sync', { method: 'POST' });
        const j = await r.json();
        if (j.ok) {
          syncBar(st, `Synced ✓ ${j.readings.toLocaleString('en-US')} readings through ${fmtD(j.range.end)} — refreshing…`);
          setTimeout(() => window.location.replace('/glucose.html'), 1100);
        } else {
          syncBar(st, j.error === 'not_connected' ? 'The Dexcom sign-in is missing — use Connect Dexcom first.' : 'Dexcom said: ' + j.error, true);
        }
      } catch (e) { syncBar(st, 'Sync failed — the app server did not answer.', true); }
    });
  }
  async function initSync() {
    const q = new URLSearchParams(window.location.search);
    let msg = null, isErr = false;
    if (q.get('dexcom') === 'connected') msg = 'Dexcom connected ✓ — tap Sync now to pull your readings.';
    if (q.get('dexcom') === 'error') { msg = 'Dexcom connect failed: ' + (q.get('msg') || 'unknown error'); isErr = true; }
    try {
      const r = await fetch('/api/dexcom/status');
      const st = await r.json();
      syncBar(st, msg, isErr);
    } catch (e) {
      syncBar(null, msg, isErr);
    }
  }

  function init() {
    initSync();
    if (!D) {
      $('g-missing').style.display = 'block';
      return;
    }
    curDay = Object.keys(D.traces).sort().slice(-1)[0];
    document.querySelectorAll('.g-toggle button').forEach(b =>
      b.addEventListener('click', () => { curWin = b.getAttribute('data-win'); renderWindow(); }));
    $('day-select').addEventListener('change', e => { curDay = e.target.value; renderDay(); });
    $('day-prev').addEventListener('click', () => stepDay(-1));
    $('day-next').addEventListener('click', () => stepDay(1));
    $('g-take').innerHTML = takeHTML();
    const takeSec = $('g-take');
    const toggle = document.getElementById('take-toggle');
    if (toggle) toggle.addEventListener('click', () => {
      const body = document.getElementById('take-body');
      const open = body.hidden;
      body.hidden = !open;
      toggle.setAttribute('aria-expanded', String(open));
      toggle.classList.toggle('open', open);
    });
    takeSec.querySelectorAll('.take-pill').forEach(p => p.addEventListener('click', () => {
      const open = p.classList.toggle('open');
      p.setAttribute('aria-expanded', String(open));
    }));
    renderWindow();
    renderWeek();
    renderDose();
    $('g-insights').innerHTML = insightsHTML();
    renderDay();
    $('g-heat').innerHTML = heatHTML();
    $('g-source').textContent = `Source: ${D.source} (${fmtD(D.range.start)} – ${fmtD(D.range.end)}) · ${D.total_readings.toLocaleString('en-US')} readings · generated ${D.generated}. Refresh: export a fresh CSV from Clarity and ask Muse to rebuild.`;
  }
  function stepDay(d) {
    const dates = Object.keys(D.traces).sort();
    const i = dates.indexOf(curDay);
    const n = dates[i + d];
    if (n) { curDay = n; renderDay(); }
  }
  root.GlucoseView = { init, statsHTML, tirHTML, agpSVG, daySVG, heatHTML, insightsHTML, takeHTML };
  if (typeof document !== 'undefined' && document.getElementById('g-stats')) {
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
    else init();
  }
})(typeof window !== 'undefined' ? window : globalThis);
