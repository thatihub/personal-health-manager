/* Activity, sleep, resting heart rate and glucose from Apple Health.
   Data: window.ACTIVITY_DATA — daily {date, steps, active, exercise, dist,
   resting, glucose, gmin, gmax}; window.SLEEP_DATA — per-night
   {date, total, deep, rem, core, awake, eff, awakenings} (minutes).
   Windows: the same three calendar-month cycles as the BP comparison,
   anchored to the latest recorded day in the activity data. */
(function (root) {
  const iso = d => d.toISOString().slice(0, 10);
  const date = s => new Date(s + 'T00:00:00Z');
  function shiftMonths(d, months) {
    const result = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + months, 1));
    const last = new Date(Date.UTC(result.getUTCFullYear(), result.getUTCMonth() + 1, 0)).getUTCDate();
    result.setUTCDate(Math.min(d.getUTCDate(), last));
    return result;
  }
  function windows(rows) {
    const sorted = (rows || []).filter(r => /^\d{4}-\d{2}-\d{2}$/.test(r.date))
      .slice().sort((a, b) => a.date.localeCompare(b.date));
    if (!sorted.length) return null;
    const end = date(sorted[sorted.length - 1].date); end.setUTCDate(end.getUTCDate() + 1);
    const cur = shiftMonths(end, -3), prev = shiftMonths(end, -6), ear = shiftMonths(end, -9);
    const mk = (start, endEx) => {
      const e = new Date(endEx); e.setUTCDate(e.getUTCDate() - 1);
      return { start: iso(start), end: iso(e) };
    };
    return { earliest: mk(ear, prev), previous: mk(prev, cur), current: mk(cur, end) };
  }
  function avg(rows, k) {
    const vals = rows.map(r => Number(r[k])).filter(v => v > 0);
    return vals.length ? vals.reduce((s, v) => s + v, 0) / vals.length : null;
  }
  function summarize(rows, period, keys) {
    const sel = rows.filter(r => r.date >= period.start && r.date <= period.end);
    const out = { period, rows: sel, count: sel.length };
    keys.forEach(k => { out[k] = avg(sel, k); });
    return out;
  }
  const fmtD = s => date(s).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', timeZone: 'UTC' });
  const fmtDur = mins => {
    if (mins == null) return 'Needs data';
    const m = Math.round(mins), h = Math.floor(m / 60), r = m % 60;
    return h ? `${h}h ${String(r).padStart(2, '0')}m` : `${r}m`;
  };
  const fmtInt = v => v == null ? 'Needs data' : Math.round(v).toLocaleString('en-US');
  const meta = (s, unit) => s.count
    ? `<div class="bp-pill-meta">${fmtD(s.period.start)} – ${fmtD(s.period.end)}</div>`
      + `<div class="bp-pill-meta">${s.count} ${unit} measured</div>`
      + `<div class="bp-pill-meta">Recorded ${fmtD(s.rows[0].date)} – ${fmtD(s.rows[s.rows.length - 1].date)}</div>`
    : `<div class="bp-pill-meta">Awaiting data — no Apple Health days in this period yet</div>`;
  const delta = (from, to, k, fmt) => {
    if (from[k] == null || to[k] == null) return null;
    const v = to[k] - from[k];
    return (v < 0 ? '↓ ' : v > 0 ? '↑ ' : '') + fmt(Math.abs(v));
  };
  function section(el, cfg) {
    if (!el) return;
    const w = cfg.windows;
    const e = summarize(cfg.rows, w.earliest, cfg.keys);
    const p = summarize(cfg.rows, w.previous, cfg.keys);
    const c = summarize(cfg.rows, w.current, cfg.keys);
    const pill = (s, cls, tag) => `<div class="bp-pill ${cls}"><div class="bp-pill-tag">${tag}</div>`
      + `<div class="bp-pill-value">${s.count ? cfg.big(s) : 'Needs data'}</div>`
      + (s.count ? cfg.lines(s) : '') + meta(s, cfg.unit) + `</div>`;
    const deltaBody = (from, to) => (from.count && to.count)
      ? cfg.deltas.map(d => {
          const v = delta(from, to, d.k, d.fmt);
          return v == null ? '' : `<div class="bp-pill-delta-row">${d.label} ${v}${d.unit || ''}</div>`;
        }).join('') + `<div class="bp-pill-meta">based on unrounded daily averages</div>`
      : `<div class="bp-pill-value">Awaiting data</div><div class="bp-pill-meta">Both periods need Apple Health days</div>`;
    el.innerHTML = `<div class="act-card ${cfg.cls}">`
      + `<div class="act-card-head">${cfg.title}</div>`
      + pill(c, 'act-hero', 'Current 3 Months')
      + `<div class="act-halfrow">`
      + pill(e, 'act-half', 'Earliest 3 Months')
      + pill(p, 'act-half', 'Previous 3 Months')
      + `</div>`
      + `<div class="bp-pills bp-pills-deltas">`
      + `<div class="bp-pill bp-pill-delta"><div class="bp-pill-tag">Change · Previous − Earliest</div>${deltaBody(e, p)}</div>`
      + `<div class="bp-pill bp-pill-delta"><div class="bp-pill-tag">Change · Current − Previous</div>${deltaBody(p, c)}</div>`
      + `</div>`
      + `<div class="bp-detail bp-method">${cfg.method}</div>`
      + `</div>`;
  }
  function render(root2) {
    const act = (root.ACTIVITY_DATA || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    const slp = (root.SLEEP_DATA || []).slice().sort((a, b) => a.date.localeCompare(b.date));
    const w = windows(act);
    if (!w) {
      const el = root2.document.getElementById('activity-comparison');
      if (el) el.innerHTML = `<div class="act-card sec-activity"><div class="act-card-head">👟 Activity · Apple Health</div>`
        + `<div class="bp-detail bp-method" style="background:rgba(220,137,32,.16); border:1px solid rgba(220,137,32,.4); border-radius:12px; padding:14px; font-weight:700; color:#eaf4fb;">`
        + `Activity data files are not on this Mac yet. Save <b>activity_data.js</b> and <b>sleep_data.js</b> `
        + `(sent by Muse in chat) into the Health Manager folder — the same folder as heart_data.js — then refresh this page.</div></div>`;
      return;
    }
    const line = (label, val) => `<div class="bp-pill-meta">${label} ${val}</div>`;
    section(root2.document.getElementById('activity-comparison'), {
      title: '👟 Activity · Apple Health', cls: 'sec-activity', rows: act, windows: w, unit: 'days',
      keys: ['steps', 'exercise', 'active', 'dist'],
      big: s => `${fmtInt(s.steps)} <span class="bp-pill-unit">steps / day</span>`,
      lines: s => line('Exercise', `${fmtInt(s.exercise)} min/day`)
        + line('Active energy', `${fmtInt(s.active)} kcal/day`)
        + line('Distance', `${(s.dist / 1000).toFixed(1)} km/day`),
      deltas: [
        { k: 'steps', label: 'Steps', fmt: v => Math.round(v).toLocaleString('en-US') },
        { k: 'exercise', label: 'Exercise', fmt: v => v.toFixed(0), unit: ' min' }
      ],
      method: 'Daily Apple Health totals, equally weighted, in the same three windows as the blood pressure comparison. Days the watch was not worn are excluded.'
    });
    section(root2.document.getElementById('sleep-comparison'), {
      title: '😴 Sleep · Apple Health', cls: 'sec-sleep', rows: slp, windows: w, unit: 'nights',
      keys: ['total', 'deep', 'rem', 'eff', 'awakenings'],
      big: s => `${fmtDur(s.total)} <span class="bp-pill-unit">avg sleep</span>`,
      lines: s => line('Deep', fmtDur(s.deep)) + line('REM', fmtDur(s.rem))
        + line('Efficiency', s.eff != null ? `${s.eff.toFixed(0)}%` : '—')
        + line('Awakenings', s.awakenings != null ? s.awakenings.toFixed(1) : '—'),
      deltas: [
        { k: 'total', label: 'Sleep', fmt: v => fmtDur(v) },
        { k: 'eff', label: 'Efficiency', fmt: v => v.toFixed(1), unit: '%' }
      ],
      method: 'Sleep as recorded by Apple Watch, nights running noon to noon (an afternoon nap counts into that night). Nights under one hour are excluded, and nights the watch was not worn do not appear — so short averages mean short recorded sleep, not missing weeks.'
    });
    section(root2.document.getElementById('resting-comparison'), {
      title: '💓 Resting Heart Rate · Apple Health', cls: 'sec-resting', rows: act, windows: w, unit: 'days',
      keys: ['resting'],
      big: s => `${fmtInt(s.resting)} <span class="bp-pill-unit">bpm resting</span>`,
      lines: s => {
        const vals = s.rows.map(r => Number(r.resting)).filter(v => v > 0);
        return vals.length ? line('Lowest–highest daily', `${Math.min(...vals)}–${Math.max(...vals)} bpm`) : '';
      },
      deltas: [{ k: 'resting', label: 'Resting HR', fmt: v => v.toFixed(1), unit: ' bpm' }],
      method: 'Apple Health resting heart rate (the watch measures it during rest). The all-day average heart rate and HRV live on the BP page.'
    });
    section(root2.document.getElementById('glucose-comparison'), {
      title: '🩸 Blood Glucose · Apple Health', cls: 'sec-glucose', rows: act, windows: w, unit: 'days',
      keys: ['glucose', 'gmin', 'gmax'],
      big: s => `${fmtInt(s.glucose)} <span class="bp-pill-unit">mg/dL average</span>`,
      lines: s => line('Typical low', s.gmin != null ? `${fmtInt(s.gmin)} mg/dL` : '—')
        + line('Typical high', s.gmax != null ? `${fmtInt(s.gmax)} mg/dL` : '—'),
      deltas: [
        { k: 'glucose', label: 'Average', fmt: v => v.toFixed(0), unit: ' mg/dL' },
        { k: 'gmax', label: 'High', fmt: v => v.toFixed(0), unit: ' mg/dL' }
      ],
      method: 'Daily average blood glucose from Apple Health, with the typical daily low and high. Averages hide spikes — the daily detail sits in the glucose source app.'
    });
    renderRecent(act, slp);
    renderMore();
  }
  function renderRecent(act, slp) {
    const daysEl = document.getElementById('recent-days');
    if (daysEl) {
      const rows = act.slice(-14).reverse();
      daysEl.innerHTML = `<div class="act-card sec-recent"><div class="act-card-head-lite">📅 Last 14 Days</div>` + rows.map(r =>
        `<div class="recent-row"><span class="recent-date">${fmtD(r.date)}</span>`
        + `<span class="recent-chip chip-steps">${r.steps != null ? Math.round(r.steps).toLocaleString('en-US') + ' steps' : '—'}</span>`
        + `<span class="recent-chip chip-ex">${r.exercise != null ? Math.round(r.exercise) + ' min exercise' : '—'}</span>`
        + `<span class="recent-chip chip-rest">${r.resting != null ? Math.round(r.resting) + ' bpm resting' : '—'}</span>`
        + `<span class="recent-chip chip-glu">${r.glucose != null ? Math.round(r.glucose) + ' mg/dL glucose' : '—'}</span></div>`
      ).join('') + `</div>`;
    }
    const nightsEl = document.getElementById('recent-nights');
    if (nightsEl) {
      const rows = slp.slice(-14).reverse();
      nightsEl.innerHTML = `<div class="act-card sec-recent"><div class="act-card-head-lite">🌙 Last 14 Nights</div>` + rows.map(r => {
        const staged = (r.deep || 0) + (r.rem || 0) + (r.core || 0) > 0;
        return `<div class="recent-row"><span class="recent-date">${fmtD(r.date)}</span>`
          + `<span class="recent-chip chip-sleep">${fmtDur(r.total)} asleep</span>`
          + (staged
            ? `<span class="recent-chip chip-deep">Deep ${fmtDur(r.deep)}</span>`
              + `<span class="recent-chip chip-rem">REM ${fmtDur(r.rem)}</span>`
            : `<span class="recent-chip chip-deep">stages not recorded</span>`)
          + `<span class="recent-chip chip-eff">${r.eff != null ? Math.round(r.eff) + '% efficiency' : '—'}</span></div>`;
      }).join('') + `</div>`;
    }
  }
  function fmtTime(hhmm) {
    if (!hhmm || !/^\d{2}:\d{2}$/.test(hhmm)) return null;
    const h = +hhmm.slice(0, 2), m = hhmm.slice(3, 5);
    return `${h % 12 || 12}:${m} ${h < 12 ? 'AM' : 'PM'}`;
  }
  function avgN(rows, k) {
    const vals = rows.map(r => r[k]).filter(v => v != null && Number.isFinite(Number(v))).map(Number);
    if (!vals.length) return null;
    return { v: vals.reduce((s, x) => s + x, 0) / vals.length, n: vals.length };
  }
  function prettyType(t) {
    if (!t) return null;
    const s = String(t).replace(/^HKWorkoutActivityType/, '').replace(/([a-z])([A-Z])/g, '$1 $2').replace(/_/g, ' ');
    return s.charAt(0).toUpperCase() + s.slice(1);
  }
  function renderMore() {
    const el = document.getElementById('more-apple-health');
    if (!el) return;
    const extra = (root.APPLE_HEALTH_EXTRA || {}).days || [];
    const nights = (root.APPLE_HEALTH_EXTRA || {}).nights || [];
    const nightsByDate = {};
    nights.forEach(n => { nightsByDate[n.date] = n; });
    const naps = (root.APPLE_HEALTH_EXTRA || {}).naps || [];
    const workouts = (root.WORKOUT_DATA || []).slice();
    const days = extra.slice().sort((a, b) => a.date.localeCompare(b.date));
    const f1 = v => v.toFixed(1), f2 = v => v.toFixed(2);
    const f0 = v => Math.round(v).toLocaleString('en-US');
    const chip = (txt, cls) => txt ? `<span class="recent-chip ${cls || 'chip-glu'}">${txt}</span>` : '';
    const line = (label, a, fmt) => a ? `<div class="bp-method">${label} ${fmt(a.v)} <span style="opacity:.7">· ${a.n} days</span></div>` : '';
    const group = (title, lines) => {
      const body = lines.filter(Boolean).join('');
      return body ? `<div class="bp-method" style="font-weight:700;margin-top:12px">${title}</div>${body}` : '';
    };
    let html = `<div class="act-card sec-recent"><div class="act-card-head-lite">➕ More from Apple Health</div>`;
    if (!days.length && !nights.length && !workouts.length && !naps.length) {
      html += `<div class="bp-detail bp-method">No extra Apple Health data yet — tap Refresh above and it will appear here.</div></div>`;
      el.innerHTML = html;
      return;
    }
    if (days.length) {
      html += `<div class="bp-detail bp-method">Everything else Apple Health syncs, starting where its synced store begins (${fmtD(days[0].date)} — earlier history isn't available from Apple Health). Averages cover only days with that measurement.</div>`;
      html += group('💓 Heart detail', [
        line('Daily high', avgN(days, 'hr_max'), v => `${f0(v)} bpm`),
        line('Daily low', avgN(days, 'hr_min'), v => `${f0(v)} bpm`),
        line('Resting high', avgN(days, 'resting_max'), v => `${f0(v)} bpm`),
        line('Resting low', avgN(days, 'resting_min'), v => `${f0(v)} bpm`),
        line('HRV high', avgN(days, 'hrv_max'), v => `${f1(v)} ms`),
        line('HRV low', avgN(days, 'hrv_min'), v => `${f1(v)} ms`)
      ]);
      html += group('🫁 Breathing & oxygen', [
        line('Blood oxygen', avgN(days, 'spo2'), v => `${f1(v)}%`),
        line('Typical oxygen low', avgN(days, 'spo2_min'), v => `${f1(v)}%`),
        line('Typical oxygen high', avgN(days, 'spo2_max'), v => `${f1(v)}%`),
        line('Breathing rate', avgN(days, 'resp'), v => `${f1(v)}/min`)
      ]);
      html += group('🚶 Walking & movement', [
        line('Flights climbed', avgN(days, 'flights'), v => `${f1(v)}/day`),
        line('Walking speed', avgN(days, 'walk_speed'), v => `${f2(v)} m/s`),
        line('Step length', avgN(days, 'walk_step_length'), v => `${f2(v)} m`),
        line('Walking asymmetry', avgN(days, 'walk_asymmetry'), v => `${f1(v)}%`),
        line('Double support', avgN(days, 'walk_double_support'), v => `${f1(v)}%`),
        line('Walking heart rate', avgN(days, 'walk_hr'), v => `${f0(v)} bpm`),
        line('Stair ascent', avgN(days, 'stair_up'), v => `${f2(v)} m/s`),
        line('Stair descent', avgN(days, 'stair_down'), v => `${f2(v)} m/s`),
        line('Physical effort', avgN(days, 'effort'), v => f1(v))
      ]);
      html += group('🌙 Sleep extras & other', [
        line('Sleeping wrist temperature', avgN(days, 'wrist_temp'), v => `${f1(v)} °C`),
        line('Headphone audio', avgN(days, 'headphone'), v => `${f1(v)} dB`)
      ]);
      const recent = days.slice(-14).reverse();
      html += `<div class="bp-method" style="font-weight:700;margin-top:12px">📅 Last 14 days · extras</div>` + recent.map(r => {
        const nr = nightsByDate[r.date];
        const bed = nr && nr.bedtime && nr.wake ? `Bed ${fmtTime(nr.bedtime)} → ${fmtTime(nr.wake)}` : null;
        return `<div class="recent-row"><span class="recent-date">${fmtD(r.date)}</span>`
          + chip(r.hr_min != null && r.hr_max != null ? `HR ${f0(r.hr_min)}–${f0(r.hr_max)}` : null, 'chip-rest')
          + chip(r.spo2 != null ? `SpO2 ${f1(r.spo2)}%` : null, 'chip-glu')
          + chip(r.resp != null ? `Resp ${f1(r.resp)}/min` : null, 'chip-deep')
          + chip(r.flights != null ? `${f0(r.flights)} flights` : null, 'chip-steps')
          + chip(r.walk_speed != null ? `Walk ${f2(r.walk_speed)} m/s` : null, 'chip-ex')
          + chip(bed, 'chip-sleep') + `</div>`;
      }).join('');
      const nightRows = nights.slice().sort((a, b) => a.date.localeCompare(b.date)).slice(-14).reverse();
      if (nightRows.length) {
        html += `<div class="bp-method" style="font-weight:700;margin-top:12px">🌙 Bed & wake · last 14 nights</div>` + nightRows.map(r =>
          `<div class="recent-row"><span class="recent-date">${fmtD(r.date)}</span>`
          + chip(`Bed ${fmtTime(r.bedtime)}`, 'chip-sleep')
          + chip(r.wake ? `Wake ${fmtTime(r.wake)}` : null, 'chip-eff')
          + chip(r.inbed != null ? `In bed ${fmtDur(r.inbed)}` : null, 'chip-deep')
          + chip(r.quality != null ? `Quality ${r.quality}` : null, 'chip-rem') + `</div>`
        ).join('');
      }
      const bpDays = days.filter(d => d.bp_sys != null);
      const sixDay = days.find(d => d.six_min_walk != null);
      if (bpDays.length || sixDay) {
        html += `<div class="bp-method" style="font-weight:700;margin-top:12px">🩺 One-offs</div>`;
        if (bpDays.length) {
          const latestBp = bpDays[bpDays.length - 1];
          html += `<div class="bp-method">Blood pressure from Apple Health: ${bpDays.length} days, latest ${f0(latestBp.bp_sys)}/${f0(latestBp.bp_dia)} on ${fmtD(latestBp.date)} — full list on the <a href="./bp.html">Blood Pressure page</a>.</div>`;
        }
        if (sixDay) html += `<div class="bp-method">Six-minute walk test: ${f0(sixDay.six_min_walk)} m on ${fmtD(sixDay.date)}.</div>`;
      }
    }
    if (naps.length) {
      html += `<div class="bp-method" style="font-weight:700;margin-top:12px">😴 Recent naps</div>` + naps.slice(-10).reverse().map(n => {
        const bt = fmtTime(n.start), wt = fmtTime(n.end);
        return `<div class="recent-row"><span class="recent-date">${fmtD(n.date)}</span>`
          + chip(bt && wt ? `${bt}–${wt}` : null, 'chip-sleep')
          + chip(n.total != null ? `${fmtDur(n.total)} nap` : null, 'chip-eff') + `</div>`;
      }).join('');
    }
    if (workouts.length) {
      html += `<div class="bp-method" style="font-weight:700;margin-top:12px">🏋️ Recent workouts</div>` + workouts.slice(-12).reverse().map(w =>
        `<div class="recent-row"><span class="recent-date">${fmtD(w.date)}</span>`
        + chip(prettyType(w.type), 'chip-ex')
        + chip(w.start && w.end && fmtTime(w.start) && fmtTime(w.end) ? `${fmtTime(w.start)}–${fmtTime(w.end)}` : null, 'chip-sleep')
        + chip(w.dist != null ? `${(w.dist / 1000).toFixed(1)} km` : null, 'chip-steps')
        + chip(w.energy != null ? `${f0(w.energy)} kcal` : null, 'chip-glu')
        + chip(w.hr != null ? `HR ${f0(w.hr)}` : null, 'chip-rest') + `</div>`
      ).join('');
    } else {
      html += `<div class="bp-method" style="font-weight:700;margin-top:12px">🏋️ Workouts</div><div class="bp-method">No workouts recorded in Apple Health yet — they'll appear here when you log one.</div>`;
    }
    html += `</div>`;
    el.innerHTML = html;
  }
  root.ActivityPage = { windows, summarize, render };
  if (typeof document !== 'undefined' && document.getElementById('activity-comparison')) render(root);
})(typeof window !== 'undefined' ? window : globalThis);
