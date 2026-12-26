/* Общие утилиты: ГПСЧ, шум, куча, геометрия сетки. */
(function (root) {
  'use strict';

  const U = {};

  U.clamp = (v, a, b) => (v < a ? a : v > b ? b : v);
  U.lerp = (a, b, t) => a + (b - a) * t;
  U.smoothstep = (t) => t * t * (3 - 2 * t);

  /* Детерминированный ГПСЧ (mulberry32) */
  U.makeRng = function (seed) {
    let a = (seed >>> 0) || 1;
    const rng = function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
    };
    rng.int = (n) => Math.floor(rng() * n);
    rng.range = (a, b) => a + rng() * (b - a);
    rng.pick = (arr) => arr[Math.floor(rng() * arr.length)];
    rng.shuffle = (arr) => {
      for (let i = arr.length - 1; i > 0; i--) {
        const j = Math.floor(rng() * (i + 1));
        const t = arr[i]; arr[i] = arr[j]; arr[j] = t;
      }
      return arr;
    };
    return rng;
  };

  /* Хеш целочисленных координат в [0,1) */
  function hash2(ix, iy, seed) {
    let h = (ix | 0) * 374761393 + (iy | 0) * 668265263 + (seed | 0) * 144665;
    h = (h ^ (h >>> 13)) | 0;
    h = Math.imul(h, 1274126177);
    h = (h ^ (h >>> 16)) >>> 0;
    return h / 4294967296;
  }
  U.hash2 = hash2;

  /* Гладкий value-noise в [0,1] */
  U.valueNoise = function (x, y, seed) {
    const ix = Math.floor(x), iy = Math.floor(y);
    const fx = U.smoothstep(x - ix), fy = U.smoothstep(y - iy);
    const a = hash2(ix, iy, seed), b = hash2(ix + 1, iy, seed);
    const c = hash2(ix, iy + 1, seed), d = hash2(ix + 1, iy + 1, seed);
    return U.lerp(U.lerp(a, b, fx), U.lerp(c, d, fx), fy);
  };

  /* Фрактальный шум: октавы с затуханием, результат примерно в [0,1] */
  U.fbm = function (x, y, seed, octaves, gain, lacunarity) {
    octaves = octaves || 4;
    gain = gain == null ? 0.5 : gain;
    lacunarity = lacunarity || 2;
    let amp = 1, freq = 1, sum = 0, norm = 0;
    for (let o = 0; o < octaves; o++) {
      sum += amp * U.valueNoise(x * freq, y * freq, seed + o * 1013);
      norm += amp;
      amp *= gain;
      freq *= lacunarity;
    }
    return sum / norm;
  };

  /* Двоичная min-куча для Дейкстры и роста островов */
  U.Heap = class Heap {
    constructor() { this.items = []; }
    get size() { return this.items.length; }
    push(node, priority) {
      const items = this.items;
      items.push({ node, priority });
      let i = items.length - 1;
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (items[p].priority <= items[i].priority) break;
        const t = items[p]; items[p] = items[i]; items[i] = t;
        i = p;
      }
    }
    pop() {
      const items = this.items;
      if (!items.length) return null;
      const top = items[0];
      const last = items.pop();
      if (items.length) {
        items[0] = last;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let m = i;
          if (l < items.length && items[l].priority < items[m].priority) m = l;
          if (r < items.length && items[r].priority < items[m].priority) m = r;
          if (m === i) break;
          const t = items[m]; items[m] = items[i]; items[i] = t;
          i = m;
        }
      }
      return top;
    }
  };

  U.formatNumber = function (n, digits) {
    if (!isFinite(n)) return '—';
    const d = digits == null ? 0 : digits;
    const s = n.toFixed(d);
    return s.replace(/\B(?=(\d{3})+(?!\d))/g, '\u00A0').replace('.', ',');
  };

  U.debounce = function (fn, ms) {
    let t = null;
    return function () {
      const args = arguments, self = this;
      clearTimeout(t);
      t = setTimeout(() => fn.apply(self, args), ms);
    };
  };

  /* ------------------------------------------------------------------
     Геометрия сетки.
     Квадрат: ячейка cellSize × cellSize, ряд r, колонка c.
     Шестиугольник: pointy-top, «odd-r» — нечётные ряды сдвинуты вправо.
     ------------------------------------------------------------------ */
  const SQRT3 = Math.sqrt(3);

  /* Полный размер полотна карты в пикселях */
  U.canvasSize = function (cols, rows, mode, size, margin) {
    const m = margin == null ? 24 : margin;
    if (mode === 'hex') {
      const w = SQRT3 * size * (cols + 0.5) + m * 2;
      const h = (1.5 * (rows - 1) + 2) * size + m * 2;
      return { width: Math.ceil(w), height: Math.ceil(h), margin: m };
    }
    return { width: cols * size + m * 2, height: rows * size + m * 2, margin: m };
  };

  /* Центр клетки в пикселях полотна */
  U.cellCenter = function (c, r, mode, size, margin) {
    if (mode === 'hex') {
      return {
        x: margin + SQRT3 * size * (c + 0.5 + 0.5 * (r & 1)),
        y: margin + size + 1.5 * size * r
      };
    }
    return { x: margin + (c + 0.5) * size, y: margin + (r + 0.5) * size };
  };

  /* Полигон клетки (для квадрата — 4 точки, для гекса — 6) */
  U.cellPolygon = function (c, r, mode, size, margin) {
    const ctr = U.cellCenter(c, r, mode, size, margin);
    const pts = [];
    if (mode === 'hex') {
      for (let i = 0; i < 6; i++) {
        const a = Math.PI / 180 * (60 * i - 30);
        pts.push([ctr.x + size * Math.cos(a), ctr.y + size * Math.sin(a)]);
      }
    } else {
      const h = size / 2;
      pts.push([ctr.x - h, ctr.y - h], [ctr.x + h, ctr.y - h], [ctr.x + h, ctr.y + h], [ctr.x - h, ctr.y + h]);
    }
    return pts;
  };

  /* Соседи клетки. diagonal=false — только 4 стороны для квадратов (у гексов всегда 6). */
  U.neighbors = function (c, r, cols, rows, mode, diagonal) {
    const out = [];
    const add = (cc, rr) => { if (cc >= 0 && rr >= 0 && cc < cols && rr < rows) out.push([cc, rr]); };
    if (mode === 'hex') {
      if (r & 1) {
        add(c + 1, r); add(c + 1, r - 1); add(c, r - 1); add(c - 1, r); add(c, r + 1); add(c + 1, r + 1);
      } else {
        add(c + 1, r); add(c, r - 1); add(c - 1, r - 1); add(c - 1, r); add(c - 1, r + 1); add(c, r + 1);
      }
      return out;
    }
    add(c + 1, r); add(c - 1, r); add(c, r + 1); add(c, r - 1);
    if (diagonal) { add(c + 1, r + 1); add(c + 1, r - 1); add(c - 1, r + 1); add(c - 1, r - 1); }
    return out;
  };

  /* Клетка под курсором по координатам полотна (null, если мимо) */
  U.pickCell = function (px, py, cols, rows, mode, size, margin) {
    if (mode === 'hex') {
      // Обратное преобразование через грубую оценку + выбор ближайшего центра среди кандидатов
      const approxRow = Math.round(((py - margin - size) / (1.5 * size)));
      let best = null, bestD = Infinity;
      for (let rr = approxRow - 2; rr <= approxRow + 2; rr++) {
        if (rr < 0 || rr >= rows) continue;
        for (let cc = -2; cc <= cols + 1; cc++) {
          if (cc < 0 || cc >= cols) continue;
          const ctr = U.cellCenter(cc, rr, mode, size, margin);
          const dx = px - ctr.x, dy = py - ctr.y;
          const d = dx * dx + dy * dy;
          if (d < bestD) { bestD = d; best = [cc, rr]; }
        }
      }
      return bestD <= size * size ? best : null;
    }
    const c = Math.floor((px - margin) / size);
    const r = Math.floor((py - margin) / size);
    if (c < 0 || r < 0 || c >= cols || r >= rows) return null;
    return [c, r];
  };

  /* Точка внутри полигона (нужна, чтобы клики по гексам были точными) */
  U.pointInPolygon = function (px, py, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const xi = pts[i][0], yi = pts[i][1], xj = pts[j][0], yj = pts[j][1];
      if (((yi > py) !== (yj > py)) && (px < (xj - xi) * (py - yi) / (yj - yi) + xi)) inside = !inside;
    }
    return inside;
  };

  root.MapUtils = U;
  if (typeof module !== 'undefined' && module.exports) module.exports = U;
})(typeof window !== 'undefined' ? window : globalThis);
