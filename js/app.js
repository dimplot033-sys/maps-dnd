/* Интерфейс приложения: привязка настроек, карта, маршрут, экспорт. */
(function () {
  'use strict';

  const U = window.MapUtils;
  const T = window.MapTerrain;
  const G = window.MapGenerator;
  const P = window.MapPath;
  const R = window.MapRender;

  const $ = (id) => document.getElementById(id);
  const MARGIN = 24;

  /* ---------- Состояние ---------- */
  const state = {
    map: null,
    params: { width: 56, height: 40, islands: 7, avgSize: 7, sea: 0.62, seed: null },
    gridMode: 'square',
    cellSize: 18,
    cellMeters: 5,
    cellDays: 1,
    islandRule: 'x2',
    diagonal: true,
    showCoords: false,
    showGrid: true,
    showNumbers: true,
    showFeatures: true,
    showLabels: true,
    showSettlements: true,
    showRoads: true,
    showRoute: true,
    showWrecks: true,
    showCompass: true,
    showScale: true,
    marks: new Set(),       // клетки с крушениями
    start: null,
    goal: null,
    route: null,            // { path, cost, steps }
    preview: null            // предпросмотр при наведении
  };

  let canvas = null, ctx = null;
  let dims = { width: 1400, height: 1000, margin: MARGIN };
  let dpr = 1;

  /* ---------- Сообщения ---------- */
  let toastTimer = null;
  function toast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.hidden = false;
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.hidden = true; }, 2600);
  }

  const logLines = [];
  function log(msg, html) {
    const now = new Date();
    const stamp = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    logLines.unshift(`<p><b>${stamp}</b> — ${html ? msg : escapeHtml(msg)}</p>`);
    logLines.length = Math.min(logLines.length, 12);
    const htmlOut = logLines.join('');
    $('log').innerHTML = htmlOut;
    if ($('logNarrow')) $('logNarrow').innerHTML = htmlOut;
  }
  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  /* ---------- Легенда ---------- */
  function buildLegend() {
    const order = ['plains', 'beach', 'steppe', 'forest', 'hills', 'jungle', 'swamp', 'mountains', 'sea', 'deep'];
    const byKey = Object.fromEntries(T.TERRAIN.map(t => [t.key, t]));
    const list = order.map(k => byKey[k]).concat(T.TERRAIN.filter(t => !order.includes(t.key)));
    const rowsHtml = list.map(t => {
      const extra = t.key === 'deep' ? 4 : t.cost;
      return `<tr><td><span class="sw" style="background:${t.color}"></span>${t.name}${t.key === 'deep' ? ' (вдали от берега)' : t.key === 'sea' ? ' (сразу от берега)' : ''}</td><td>${extra}</td><td style="color:#6c7780">${t.color}</td></tr>`;
    }).join('');
    $('legendBody').innerHTML = rowsHtml;
    // Компактная легенда для узких экранов, где правая колонка со таблицей скрыта.
    const chips = $('legendChips');
    if (chips) {
      const chipOrder = ['plains', 'beach', 'steppe', 'forest', 'hills', 'jungle', 'swamp', 'mountains', 'shoal', 'sea', 'deep'];
      chips.innerHTML = chipOrder.map(k => {
        const t = byKey[k];
        if (!t) return '';
        return `<span class="chip"><i class="sw" style="background:${t.color}"></i>${t.name} — <b>${t.cost}</b></span>`;
      }).join('');
    }
  }

  /* ---------- Отрисовка ---------- */
  function rulesForRoute() {
    return { gridMode: state.gridMode, diagonal: state.diagonal, islandRule: state.islandRule };
  }

  function render() {
    if (!state.map) return;
    dims = R.draw(ctx, state.map, state);
    updateStatus();
    updatePlanner();
    updateSettlementList();
    saveSession();
  }

  function updateSettlementList() {
    const html = R.listSettlements(state.map);
    for (const id of ['settleList', 'settleListNarrow']) {
      const el = $(id);
      if (el) el.innerHTML = html;
    }
    const cities = state.map && state.map.settlements ? state.map.settlements.filter(s => s.kind === 'city').length : 0;
    const dead = state.map && state.map.settlements ? state.map.settlements.filter(s => s.kind === 'village' && s.abandoned).length : 0;
    const villages = state.map && state.map.settlements ? state.map.settlements.length - cities : 0;
    const countText = state.map && state.map.settlements && state.map.settlements.length ? `${cities} гор. · ${villages} дер.${dead ? ` (${dead} забр.)` : ''}` : '';
    if ($('settleTabCount')) $('settleTabCount').textContent = countText;
  }

  function bindTabs() {
    const tabs = [['tabLegend', 'paneLegend'], ['tabSettle', 'paneSettle']];
    for (const [tabId, paneId] of tabs) {
      const tab = $(tabId);
      if (!tab) continue;
      tab.addEventListener('click', () => {
        for (const [tId, pId] of tabs) {
          const active = tId === tabId;
          $(tId).classList.toggle('is-active', active);
          $(tId).setAttribute('aria-selected', active ? 'true' : 'false');
          $(pId).hidden = !active;
        }
      });
    }
  }

  /* ---------- Автосохранение сессии (последняя карта и настройки) ---------- */
  const STORAGE_KEY = 'ostrovnye-zemli:v1';
  let saveTimer = null;

  function saveSession() {
    if (!state.map) return;
    clearTimeout(saveTimer);
    saveTimer = setTimeout(() => {
      try {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeProject()));
      } catch (err) { /* localStorage недоступен или переполнен — просто работаем без сохранения */ }
    }, 350);
  }

  function loadSession() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      const data = JSON.parse(raw);
      if (!data || data.app !== 'ostrovnye-zemli' || !data.params || !data.terrain) return null;
      return data;
    } catch (err) { return null; }
  }

  function updateStatus() {
    const map = state.map;
    if (!map) return;
    const islandCount = map.islands.length;
    const parts = [];
    parts.push(`<span>Клетка <b>${state.cellSize} px</b> · ${state.gridMode === 'hex' ? 'гексы' : 'квадраты'}</span>`);
    parts.push(`<span>Островов: <b>${islandCount}</b>${islandCount !== map.params.islands ? ` <span style="color:#8a4a16">(заказано ${map.params.islands})</span>` : ''}</span>`);
    parts.push(`<span>Суша: <b>${Math.round(map.landCount / map.N * 100)}%</b> · море: <b>${Math.round((1 - map.landCount / map.N) * 100)}%</b></span>`);
    parts.push(`<span>Seed: <b>${map.seed}</b></span>`);
    parts.push(`<span><b>1 клетка = ${U.formatNumber(state.cellMeters, state.cellMeters % 1 ? 1 : 0)} км = ${U.formatNumber(state.cellDays, state.cellDays % 1 ? 1 : 0)} дн.</b></span>`);
    $('statusbar').innerHTML = parts.join('');
  }

  function updatePlanner() {
    const map = state.map;
    if (!map) return;
    const cellText = (i) => {
      if (i == null) return null;
      const c = i % map.W, r = (i / map.W) | 0;
      const t = T.BY_ID[map.terrain[i]];
      const iid = map.islandOf[i];
      const sid = map.settlementOf ? map.settlementOf[i] : -1;
      const st = sid >= 0 && map.settlements ? map.settlements[sid] : null;
      return { c, r, t, iid, st, label: `${String.fromCharCode(65 + (c % 26))}${c >= 26 ? Math.floor(c / 26) + 1 : ''}${r + 1} · ${st ? (st.kind === 'city' ? 'город ' : 'деревня ') + st.name : t.name}${iid >= 0 && !st ? ' · ' + map.islands[iid].name : ''}` };
    };

    const A = cellText(state.start), B = cellText(state.goal);
    $('pointA').textContent = A ? A.label : 'не выбрано';
    $('pointB').textContent = B ? B.label : 'не выбрано';

    const route = state.route;
    const preview = state.preview;
    const shown = route || preview;
    const isPreview = !route && !!preview;
    const badge = $('routeBadge');
    const summary = $('summary');
    if (shown) {
      const km = shown.steps * state.cellMeters;
      const days = shown.steps * state.cellDays;
      $('sumCost').textContent = U.formatNumber(shown.cost);
      $('sumKm').textContent = `${U.formatNumber(km, km % 1 ? 1 : 0)} км`;
      $('sumDays').textContent = `${U.formatNumber(days, days % 1 ? 1 : 0)} дн.`;
      $('sumKmNote').textContent = `${shown.steps} шаг. × ${U.formatNumber(state.cellMeters, state.cellMeters % 1 ? 1 : 0)} км`;
      $('sumDaysNote').textContent = `${shown.steps} шаг. × ${U.formatNumber(state.cellDays, state.cellDays % 1 ? 1 : 0)} дн.`;
      summary.classList.add('has-route');
      badge.className = 'badge ok';
      badge.textContent = isPreview ? `предпросмотр: ${U.formatNumber(shown.cost)} кл.` : `маршрут: ${U.formatNumber(shown.cost)} кл.`;
    } else {
      $('sumCost').textContent = '—';
      $('sumKm').textContent = '—';
      $('sumDays').textContent = '—';
      $('sumKmNote').textContent = 'постройте маршрут';
      $('sumDaysNote').textContent = 'постройте маршрут';
      summary.classList.remove('has-route');
      badge.className = 'badge';
      if (state.start != null && state.goal == null) badge.textContent = 'выберите цель B';
      else if (state.start != null && state.goal != null) { badge.className = 'badge warn'; badge.textContent = 'маршрут не найден'; }
      else if (state.start != null) badge.textContent = 'выберите цель B';
      else badge.textContent = 'маршрут не задан';
    }
    $('btnRoute').disabled = state.start == null || state.goal == null;
    $('btnClearRoute').disabled = state.start == null && state.goal == null && !state.route;
  }

  /* ---------- Генерация ---------- */
  function readNumericInput(el, min, max, fallback) {
    let v = parseFloat(String(el.value).replace(',', '.'));
    if (!isFinite(v)) v = fallback;
    v = U.clamp(v, min, max);
    return v;
  }

  function generateNew(forceSeed) {
    const width = Math.round(readNumericInput($('width'), 16, 120, 56));
    const height = Math.round(readNumericInput($('height'), 16, 120, 40));
    const islands = Math.round(readNumericInput($('islands'), 1, 24, 7));
    const avgSize = Math.round(readNumericInput($('avgSize'), 1, 10, 7));
    const sea = Math.round(readNumericInput($('sea'), 30, 85, 62)) / 100;
    $('width').value = width; $('height').value = height;

    // Генерация «всегда новой карты»: старый seed из поля не используем,
    // иначе кнопка после правок настроек возвращала бы ту же самую карту.
    let seed = null;
    if (forceSeed != null) seed = Math.abs(Math.floor(Number(forceSeed))) >>> 0 || null;

    state.params = { width, height, islands, avgSize, sea, seed };
    const map = G.generate(state.params);
    state.map = map;
    state.params.seed = map.seed;
    $('seed').value = map.seed;

    if (map.islands.length !== islands) {
      log(`Заказано островов: ${islands}, получилось ${map.islands.length}. Увеличьте карту, уменьшите занятость моря или средний размер.`, true);
    } else {
      log(`Новая карта: ${islands} ${plural(islands, 'остров', 'острова', 'островов')}, seed ${map.seed}.`, true);
    }
    log(`Суша ${Math.round(map.landCount / map.N * 100)}% · море ${Math.round((1 - map.landCount / map.N) * 100)}%.`);
    logSettlements(map);
    resetRouteInternal();
    state.marks.clear();
    resizeCanvas();
  }

  function logSettlements(map) {
    if (!map.settlements) return;
    const cities = map.settlements.filter(s => s.kind === 'city').length;
    const dead = map.settlements.filter(s => s.kind === 'village' && s.abandoned).length;
    const villages = map.settlements.filter(s => s.kind === 'village' && !s.abandoned).length;
    if (cities || villages || dead) log(`Городов: ${cities}, деревень: ${villages}${dead ? `, заброшенных: ${dead}` : ''}.`);
    const roads = map.roads ? map.roads.length : 0;
    if (roads) {
      const spurs = map.roads.filter(r => r.kind === 'village').length;
      log(`Дорог: ${roads}${spurs ? ` (в т. ч. ${spurs} ${plural(spurs, 'подъезд', 'подъезда', 'подъездов')} к деревням)` : ''}.`);
    }
  }

  function plural(n, one, few, many) {
    const n10 = n % 10, n100 = n % 100;
    if (n10 === 1 && n100 !== 11) return one;
    if (n10 >= 2 && n10 <= 4 && (n100 < 12 || n100 > 14)) return few;
    return many;
  }

  function regenerateWithSeed(newSeed) {
    state.params.seed = newSeed >>> 0;
    $('seed').value = state.params.seed;
    const map = G.run(state.params);
    state.map = map;
    if (map.islands.length !== state.params.islands) {
      log(`Островов: ${map.islands.length} из ${state.params.islands} заказанных.`, true);
    } else {
      log(`Карта по seed ${map.seed}: ${map.islands.length} ${plural(map.islands.length, 'остров', 'острова', 'островов')}.`, true);
    }
    logSettlements(map);
    resetRouteInternal();
    state.marks.clear();
    resizeCanvas();
  }

  /* ---------- Маршрут ---------- */
  function resetRouteInternal() {
    state.start = null; state.goal = null; state.route = null; state.preview = null;
  }

  function clearRoute() {
    resetRouteInternal();
    render();
  }

  function recomputeRoute(keepPreview) {
    state.route = null;
    if (state.start != null && state.goal != null) {
      const found = P.findPath(state.map, state.start, state.goal, rulesForRoute());
      if (found) {
        state.route = { path: found.path, cost: found.cost, steps: found.steps, startIsland: found.startIsland };
      } else {
        log('Маршрут не найден: клетки недоступны.', true);
      }
    }
    if (!keepPreview) state.preview = null;
    render();
  }

  function onCellClick(i) {
    if (state.start === i) { state.start = null; state.goal = null; state.route = null; state.preview = null; render(); return; }
    if (state.goal === i) { state.goal = null; state.route = null; state.preview = null; render(); return; }
    if (state.start == null || (state.start != null && state.goal != null)) {
      state.start = i; state.goal = null; state.route = null; state.preview = null;
      render();
      return;
    }
    state.goal = i;
    recomputeRoute();
    const r = state.route;
    if (r) log(`Маршрут: ${r.steps} ${plural(r.steps, 'шаг', 'шага', 'шагов')}, стоимость ${U.formatNumber(r.cost)} кл. движения.`, true);
  }

  /* ---------- Крушения и особые места: правый клик ---------- */
  function onCellContext(i) {
    if (state.marks.has(i)) state.marks.delete(i); else state.marks.add(i);
    render();
  }

  /* ---------- Координаты указателя -> клетка ---------- */
  function eventToCell(ev) {
    const rect = canvas.getBoundingClientRect();
    const x = (ev.clientX - rect.left) * (dims.width / rect.width);
    const y = (ev.clientY - rect.top) * (dims.height / rect.height);
    return U.pickCell(x, y, state.map.W, state.map.H, state.gridMode, state.cellSize, MARGIN);
  }

  function bindCanvas() {
    canvas = $('map');
    ctx = canvas.getContext('2d');

    canvas.addEventListener('click', (ev) => {
      if (!state.map) return;
      const cell = eventToCell(ev);
      if (!cell) return;
      onCellClick(cell[1] * state.map.W + cell[0]);
    });

    canvas.addEventListener('contextmenu', (ev) => {
      ev.preventDefault();
      if (!state.map) return;
      const cell = eventToCell(ev);
      if (!cell) return;
      onCellContext(cell[1] * state.map.W + cell[0]);
    });

    canvas.addEventListener('mousemove', (ev) => {
      if (!state.map) return;
      const cell = eventToCell(ev);
      if (!cell) { if (state.preview) { state.preview = null; render(); } return; }
      const i = cell[1] * state.map.W + cell[0];
      if (state.start != null && state.goal == null && i !== state.start) {
        if (state.preview && state.preview._target === i) return;
        const found = P.findPath(state.map, state.start, i, rulesForRoute());
        state.preview = found ? { path: found.path, cost: found.cost, steps: found.steps, _target: i } : null;
        render();
      } else if (state.preview) {
        state.preview = null; render();
      }
    });

    canvas.addEventListener('mouseleave', () => {
      if (state.preview) { state.preview = null; render(); }
    });
  }

  /* ---------- Размер полотна ---------- */
  function resizeCanvas() {
    if (!state.map) return;
    const d = U.canvasSize(state.map.W, state.map.H, state.gridMode, state.cellSize, MARGIN);
    dims = d;
    dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = Math.round(d.width * dpr);
    canvas.height = Math.round(d.height * dpr);
    canvas.style.width = d.width + 'px';
    canvas.style.height = d.height + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    render();
  }

  /* ---------- Привязка элементов ---------- */
  function bindControls() {
    // Живые подписи ползунков
    const bindRange = (id, outId, fmt) => {
      const el = $(id);
      const update = () => { $(outId).textContent = fmt(el.value); };
      el.addEventListener('input', update);
      update();
    };
    bindRange('islands', 'islandsValue', (v) => v);
    bindRange('avgSize', 'avgSizeValue', (v) => v);
    bindRange('sea', 'seaValue', (v) => v + '%');
    bindRange('cellSize', 'cellSizeValue', (v) => v + ' px');

    // Перерисовка без генерации: размер клетки
    $('cellSize').addEventListener('input', () => {
      state.cellSize = parseInt($('cellSize').value, 10);
      resizeCanvas();
    });

    // Генерация
    $('btnGenerate').addEventListener('click', () => { generateNew(); });
    $('btnDice').addEventListener('click', () => {
      generateNew(Math.floor(Math.random() * 0x7FFFFFFF) + 1);
    });
    $('seed').addEventListener('keydown', (ev) => {
      if (ev.key === 'Enter') { ev.preventDefault(); applySeedFromInput(); }
    });
    $('seed').addEventListener('change', () => {
      // Если seed ввели вручную, перегенерируем по нему.
      if ($('seed').value.trim() !== '' && state.map && Number($('seed').value) !== state.map.seed) applySeedFromInput();
    });

    // Сетка / правила
    $('gridMode').addEventListener('change', () => {
      state.gridMode = $('gridMode').value;
      if (state.map) { state.map.params.gridMode = state.gridMode; }
      state.preview = null;
      resizeCanvas();
      if (state.start != null && state.goal != null) recomputeRoute();
    });
    $('islandRule').addEventListener('change', () => {
      state.islandRule = $('islandRule').value;
      if (state.start != null && state.goal != null) recomputeRoute();
    });
    $('routeEight').addEventListener('change', () => {
      state.diagonal = $('routeEight').checked;
      if (state.start != null && state.goal != null) recomputeRoute();
    });
    $('cellMeters').addEventListener('change', () => {
      state.cellMeters = readNumericInput($('cellMeters'), 0.5, 500, 5);
      $('cellMeters').value = state.cellMeters;
      render();
    });
    $('cellMeters').addEventListener('input', () => {
      const v = parseFloat(String($('cellMeters').value).replace(',', '.'));
      if (isFinite(v) && v >= 0.5 && v <= 500) { state.cellMeters = v; render(); }
    });
    $('cellDays').addEventListener('change', () => {
      state.cellDays = readNumericInput($('cellDays'), 0.5, 30, 1);
      $('cellDays').value = state.cellDays;
      render();
    });
    $('cellDays').addEventListener('input', () => {
      const v = parseFloat(String($('cellDays').value).replace(',', '.'));
      if (isFinite(v) && v >= 0.5 && v <= 30) { state.cellDays = v; render(); }
    });
    $('showCoords').addEventListener('change', () => { state.showCoords = $('showCoords').checked; render(); });

    // Слои
    const layer = (id, key) => $(id).addEventListener('change', () => { state[key] = $(id).checked; render(); });
    layer('showGrid', 'showGrid');
    layer('showNumbers', 'showNumbers');
    layer('showFeatures', 'showFeatures');
    layer('showLabels', 'showLabels');
    layer('showSettlements', 'showSettlements');
    layer('showRoads', 'showRoads');
    layer('showRoute', 'showRoute');
    layer('showWrecks', 'showWrecks');
    layer('showCompass', 'showCompass');

    $('btnResetMarks').addEventListener('click', () => {
      state.marks.clear();
      render();
      toast('Метки крушений сброшены');
    });

    // Кнопки маршрута
    $('btnRoute').addEventListener('click', () => { if (state.start != null && state.goal != null) recomputeRoute(); });
    $('btnClearRoute').addEventListener('click', clearRoute);

    // Экспорт
    $('btnPng').addEventListener('click', exportPNG);
    $('btnCsv').addEventListener('click', exportCSV);
    $('btnSave').addEventListener('click', saveProject);
    $('fileLoad').addEventListener('change', (ev) => {
      const file = ev.target.files && ev.target.files[0];
      if (file) loadProjectFromFile(file);
      ev.target.value = '';
    });

    // Увеличение карты колесом мыши с зажатым Ctrl
    const area = $('mapArea');
    area.addEventListener('wheel', (ev) => {
      if (!ev.ctrlKey) return;
      ev.preventDefault();
      setCellSize(state.cellSize + (ev.deltaY < 0 ? 2 : -2));
    }, { passive: false });

    // Сохранить сессию при закрытии вкладки
    window.addEventListener('pagehide', () => {
      clearTimeout(saveTimer);
      try { if (state.map) localStorage.setItem(STORAGE_KEY, JSON.stringify(serializeProject())); } catch (err) { /* ignore */ }
    });

    // Помощь
    $('btnHelp').addEventListener('click', () => { $('helpModal').hidden = false; });
    $('btnHelpClose').addEventListener('click', () => { $('helpModal').hidden = true; });
    $('helpModal').addEventListener('click', (ev) => { if (ev.target === $('helpModal')) $('helpModal').hidden = true; });

    // Горячие клавиши
    window.addEventListener('keydown', (ev) => {
      const tag = (ev.target && ev.target.tagName || '').toLowerCase();
      if (tag === 'input' || tag === 'select' || tag === 'textarea') return;
      if (ev.key === 'Escape') {
        if (!$('helpModal').hidden) { $('helpModal').hidden = true; return; }
        clearRoute();
      } else if (ev.key === 'r' || ev.key === 'R' || ev.key === 'к' || ev.key === 'К') {
        if (state.start != null && state.goal != null) recomputeRoute();
      } else if (ev.key === 'g' || ev.key === 'G' || ev.key === 'п' || ev.key === 'П') {
        generateNew();
      } else if (ev.key === '+' || ev.key === '=') {
        setCellSize(state.cellSize + 2);
      } else if (ev.key === '-' || ev.key === '_') {
        setCellSize(state.cellSize - 2);
      }
    });
  }

  function applySeedFromInput() {
    const raw = $('seed').value.trim();
    if (raw === '' || !isFinite(Number(raw))) { toast('Введите числовой seed'); return; }
    const seed = Math.abs(Math.floor(Number(raw))) >>> 0;
    // Настройки берём с ползунков, если пользователь их менял
    state.params.width = Math.round(readNumericInput($('width'), 16, 120, state.params.width));
    state.params.height = Math.round(readNumericInput($('height'), 16, 120, state.params.height));
    state.params.islands = Math.round(readNumericInput($('islands'), 1, 24, state.params.islands));
    state.params.avgSize = Math.round(readNumericInput($('avgSize'), 1, 10, state.params.avgSize));
    state.params.sea = Math.round(readNumericInput($('sea'), 30, 85, 62)) / 100;
    regenerateWithSeed(seed);
  }

  function setCellSize(v) {
    v = U.clamp(v, 12, 48);
    $('cellSize').value = v;
    $('cellSizeValue').textContent = v + ' px';
    state.cellSize = v;
    resizeCanvas();
  }

  /* ---------- Экспорт и сохранение ---------- */
  function download(filename, content, mime) {
    const blob = content instanceof Blob ? content : new Blob([content], { type: mime || 'application/octet-stream' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(() => { document.body.removeChild(a); URL.revokeObjectURL(url); }, 400);
  }

  function exportPNG() {
    if (!state.map) return;
    const data = R.toPNG(state.map, state);
    const a = document.createElement('a');
    a.href = data;
    a.download = `ostrova-${state.map.seed}-${state.map.W}x${state.map.H}.png`;
    document.body.appendChild(a); a.click(); setTimeout(() => document.body.removeChild(a), 300);
    log('Карта экспортирована в PNG.', true);
  }

  function exportCSV() {
    if (!state.map) return;
    const csv = R.toCSV(state.map, state);
    download(`ostrova-${state.map.seed}.csv`, csv, 'text/csv;charset=utf-8');
    log('Легенда клеток экспортирована в CSV.', true);
  }

  function serializeProject() {
    const map = state.map;
    return {
      app: 'ostrovnye-zemli', version: 1,
      savedAt: new Date().toISOString(),
      params: {
        width: map.W, height: map.H, seed: map.seed,
        islands: map.params.islands, avgSize: map.params.avgSize, sea: map.params.sea
      },
      view: {
        gridMode: state.gridMode, cellSize: state.cellSize, cellMeters: state.cellMeters, cellDays: state.cellDays,
        islandRule: state.islandRule, diagonal: state.diagonal, showCoords: state.showCoords,
        showGrid: state.showGrid, showNumbers: state.showNumbers, showFeatures: state.showFeatures,
        showLabels: state.showLabels, showSettlements: state.showSettlements, showRoads: state.showRoads, showRoute: state.showRoute, showWrecks: state.showWrecks, showCompass: state.showCompass
      },
      // Поселения храним отдельно: если карта сгенерирована в старой версии, без них она всё равно откроется.
      settlements: map.settlements || [],
      roads: (map.roads || []).map(r => ({ kind: r.kind, a: r.a, b: r.b, cells: r.cells })),
      // Двойное сохранение: и компактные данные клеток, и настройки для повторной генерации.
      terrain: Array.from(map.terrain),
      islandOf: Array.from(map.islandOf),
      marks: Array.from(state.marks),
      start: state.start, goal: state.goal
    };
  }

  function saveProject() {
    if (!state.map) return;
    download(`ostrova-${state.map.seed}.json`, JSON.stringify(serializeProject()), 'application/json');
    log('Проект сохранён в JSON.', true);
    toast('Проект сохранён');
  }

  function loadProjectFromFile(file) {
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const data = JSON.parse(String(reader.result));
        if (!data || data.app !== 'ostrovnye-zemli' || !data.params || !data.terrain) throw new Error('Формат файла не распознан');
        loadProject(data);
        log(`Проект загружен: seed ${state.map.seed}, ${state.map.islands.length} ${plural(state.map.islands.length, 'остров', 'острова', 'островов')}.`, true);
        toast('Проект загружен');
      } catch (err) {
        log('Не удалось открыть файл: ' + err.message, true);
        toast('Не удалось открыть файл: ' + err.message);
      }
    };
    reader.onerror = () => toast('Не удалось прочитать файл');
    reader.readAsText(file);
  }

  function loadProject(data) {
    const expectN = data.params.width * data.params.height;
    let map;
    if (Array.isArray(data.terrain) && data.terrain.length === expectN && Array.isArray(data.islandOf) && data.islandOf.length === expectN) {
      // Пересоздаём полную карту по сохранённым клеткам: генератор даёт высоты/названия/особые места,
      // а тип местности и принадлежность острову подменяем сохранёнными.
      map = G.run(data.params);
      for (let i = 0; i < expectN; i++) {
        map.terrain[i] = data.terrain[i];
        map.islandOf[i] = data.islandOf[i];
      }
      // Пересчитываем ячейки островов и подписи по сохранённым данным.
      const byIsl = new Map();
      for (let i = 0; i < expectN; i++) {
        const id = data.islandOf[i];
        if (id < 0) continue;
        if (!byIsl.has(id)) byIsl.set(id, []);
        byIsl.get(id).push(i);
      }
      const ids = Array.from(byIsl.keys()).sort((a, b) => a - b);
      const oldIslands = map.islands;
      map.islands = ids.map((id, k) => {
        const cells = byIsl.get(id);
        const base = oldIslands[k] || oldIslands[0] || { name: 'Остров ' + (k + 1), stats: [], center: { c: 0, r: 0 }, bbox: { c0: 0, r0: 0, c1: 0, r1: 0 } };
        const stats = new Array(T.TERRAIN.length).fill(0);
        let minC = map.W, maxC = -1, minR = map.H, maxR = -1;
        for (const i of cells) {
          stats[map.terrain[i]]++;
          const c = i % map.W, r = (i / map.W) | 0;
          minC = Math.min(minC, c); maxC = Math.max(maxC, c); minR = Math.min(minR, r); maxR = Math.max(maxR, r);
        }
        return Object.assign({}, base, { id: k, cells, count: cells.length, stats, center: { c: Math.round((minC + maxC) / 2), r: Math.round((minR + maxR) / 2) }, bbox: { c0: minC, r0: minR, c1: maxC, r1: maxR } });
      });
      // Приводим islandOf к новой нумерации (0..k-1)
      const remap = new Map(ids.map((id, k) => [id, k]));
      for (let i = 0; i < expectN; i++) if (map.islandOf[i] >= 0) map.islandOf[i] = remap.get(map.islandOf[i]);
      map.wasLoaded = true;
    } else {
      map = G.run(Object.assign({ seed: data.params.seed }, data.params));
    }
    // Поселения из файла (или из свежей генерации, если файл старого формата).
    if (Array.isArray(data.settlements)) {
      map.settlements = data.settlements.filter(s => s && Array.isArray(s.cells) && s.cells.length).map((s, k) => ({
        id: k, name: String(s.name || ('Поселение ' + (k + 1))), kind: s.kind === 'village' ? 'village' : 'city',
        abandoned: !!s.abandoned,
        island: Number.isInteger(s.island) ? s.island : -1,
        cells: s.cells.filter(i => Number.isInteger(i) && i >= 0 && i < expectN),
        size: 0, c: 0, r: 0
      })).filter(s => s.cells.length).map((s, k) => {
        s.id = k; s.size = s.cells.length; s.c = s.cells[0] % map.W; s.r = (s.cells[0] / map.W) | 0;
        return s;
      });
    }
    if (!Array.isArray(map.settlements)) map.settlements = [];
    map.settlementOf = new Int16Array(expectN).fill(-1);
    for (const s of map.settlements) for (const i of s.cells) map.settlementOf[i] = s.id;
    map.roadOf = new Uint8Array(expectN);
    // Дороги из файла; в файлах старого формата их нет — пересчитываем по карте.
    const W = map.W;
    const loadedRoads = Array.isArray(data.roads) ? data.roads.filter(r => r && Array.isArray(r.cells)).map(r => {
      const cells = r.cells.filter(i => Number.isInteger(i) && i >= 0 && i < expectN);
      // Путь может отрезаться по краям карты — оставляем только связные 4-соседние отрезки.
      const out = [];
      let seg = [];
      for (const i of cells) {
        if (seg.length) {
          const p = seg[seg.length - 1];
          const adj = Math.abs((p % W) - (i % W)) + Math.abs(((p / W) | 0) - ((i / W) | 0)) === 1;
          if (!adj) { if (seg.length >= 2) out.push(seg); seg = []; }
        }
        seg.push(i);
      }
      if (seg.length >= 2) out.push(seg);
      return out.map(cs => ({
        kind: r.kind === 'village' ? 'village' : 'city',
        a: Number.isInteger(r.a) ? r.a : -1,
        b: Number.isInteger(r.b) ? r.b : -1,
        island: Number.isInteger(r.island) ? r.island : -1,
        cells: cs
      }));
    }).reduce((acc, arr) => acc.concat(arr), []) : null;
    if (loadedRoads && loadedRoads.length) {
      map.roads = loadedRoads;
      for (const r of map.roads) for (const i of r.cells) map.roadOf[i] = 1;
    } else if (G.buildRoads) {
      G.buildRoads(map);
    }
    state.map = map;
    state.params = { width: map.W, height: map.H, islands: map.params.islands, avgSize: map.params.avgSize, sea: map.params.sea, seed: map.seed };

    // Восстанавливаем интерфейс
    $('width').value = map.W; $('height').value = map.H;
    $('islands').value = U.clamp(map.params.islands, 1, 24); $('islandsValue').textContent = $('islands').value;
    $('avgSize').value = U.clamp(map.params.avgSize, 1, 10); $('avgSizeValue').textContent = $('avgSize').value;
    $('sea').value = Math.round(U.clamp(map.params.sea, 0.3, 0.85) * 100); $('seaValue').textContent = $('sea').value + '%';
    $('seed').value = map.seed;

    const v = data.view || {};
    // Настройки слоёв из старой сессии: недостающий «Дороги» включаем по умолчанию.
    state.showRoads = true;
    state.gridMode = v.gridMode === 'hex' ? 'hex' : 'square'; $('gridMode').value = state.gridMode;
    state.cellSize = U.clamp(parseInt(v.cellSize, 10) || 18, 12, 48); $('cellSize').value = state.cellSize; $('cellSizeValue').textContent = state.cellSize + ' px';
    state.cellMeters = U.clamp(Number(v.cellMeters) || 5, 0.5, 500); $('cellMeters').value = state.cellMeters;
    state.cellDays = U.clamp(Number(v.cellDays) || 1, 0.5, 30); $('cellDays').value = state.cellDays;
    state.islandRule = ['x1', 'x2', 'x3'].includes(v.islandRule) ? v.islandRule : 'x2'; $('islandRule').value = state.islandRule;
    state.diagonal = v.diagonal !== false; $('routeEight').checked = state.diagonal;
    const layerKeys = [['showCoords', 'showCoords'], ['showGrid', 'showGrid'], ['showNumbers', 'showNumbers'], ['showFeatures', 'showFeatures'], ['showLabels', 'showLabels'], ['showSettlements', 'showSettlements'], ['showRoads', 'showRoads'], ['showRoute', 'showRoute'], ['showWrecks', 'showWrecks'], ['showCompass', 'showCompass']];
    for (const [k, id] of layerKeys) {
      if (typeof v[k] === 'boolean') { state[k] = v[k]; $(id).checked = v[k]; }
    }

    state.marks = new Set((data.marks || []).filter(i => Number.isInteger(i) && i >= 0 && i < expectN));
    state.start = (Number.isInteger(data.start) && data.start >= 0 && data.start < expectN) ? data.start : null;
    state.goal = (Number.isInteger(data.goal) && data.goal >= 0 && data.goal < expectN) ? data.goal : null;
    state.route = null; state.preview = null;
    resizeCanvas();
    if (state.start != null && state.goal != null) recomputeRoute(true);
  }

  /* ---------- Старт ---------- */
  function init() {
    buildLegend();
    bindTabs();
    bindControls();
    bindCanvas();
    // Продолжаем с последней карты, если она сохранена в браузере; иначе — новая случайная карта.
    const saved = loadSession();
    if (saved) {
      try {
        loadProject(saved);
        log(`Восстановлена последняя карта: seed ${state.map.seed}, ${state.map.islands.length} ${plural(state.map.islands.length, 'остров', 'острова', 'островов')}.`);
      } catch (err) {
        generateNew();
      }
    } else {
      generateNew();
    }
    log('Добро пожаловать! Кликните по клетке, чтобы поставить точку A, затем по другой — цель B.');
    log('Правый клик по клетке ставит или снимает метку крушения ⚓.');
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
