/* Генератор архипелага: острова, рельеф, биомы, реки, особые места. */
(function (root) {
  'use strict';

  const U = root.MapUtils;
  const T = root.MapTerrain;

  const DEFAULTS = { width: 56, height: 40, islands: 7, avgSize: 7, sea: 0.62 };

  function run(params) {
    const p = Object.assign({}, DEFAULTS, params);
    const W = Math.max(8, Math.min(160, Math.round(p.width)));
    const H = Math.max(8, Math.min(160, Math.round(p.height)));
    const N = W * H;
    const seed = (p.seed >>> 0) || 1;
    const rng = U.makeRng(seed);
    const idx = (c, r) => r * W + c;
    const inb = (c, r) => c >= 0 && r >= 0 && c < W && r < H;

    /* ---------- 1. Суша и острова ---------- */
    const land = new Uint8Array(N);
    const islandOf = new Int16Array(N).fill(-1);
    const islandCells = [];
    const seaFrac = U.clamp(p.sea, 0.25, 0.9);
    const targetLand = Math.round(N * (1 - seaFrac));
    const wantIslands = U.clamp(Math.round(p.islands), 1, 40);
    const sizeFactor = 0.55 + p.avgSize * 0.11;            // 1 → 0.66, 7 → 1.32, 10 → 1.65
    // Средняя площадь острова: от размера карты и ползунка, но не меньше 8 клеток.
    const avgArea = Math.max(8, (targetLand / wantIslands) * sizeFactor);

    function occupied(i) { return land[i] === 1; }

    function registerIsland(cells) {
      const id = islandCells.length;
      islandCells.push(cells);
      for (const i of cells) islandOf[i] = id;
    }

    /* Один остров: жадный рост от центра. Кандидаты в копятся в куче по
       «штрафу» (расстояние/радиус + шум), поэтому форма получается
       органичной, а не идеальным кругом. Сажаем остров только вдали от чужих
       берегов, чтобы острова не сливались. */
    function growIsland(center, area, nseed) {
      const c0 = Math.round(center.c), r0 = Math.round(center.r);
      if (!inb(c0, r0) || occupied(idx(c0, r0))) return [];
      // Не сажаем остров вплотную к чужой суше, иначе острова сольются.
      for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
        const cc = c0 + dc, rr = r0 + dr;
        if ((dc || dr) && inb(cc, rr) && occupied(idx(cc, rr))) return [];
      }
      const R = Math.sqrt(area / Math.PI) * 1.75;
      const taken = [];
      const mine = new Set();
      const seen = new Set();
      const heap = new U.Heap();
      const push = (c, r) => {
        if (!inb(c, r)) return;
        const i = idx(c, r);
        if (land[i] || seen.has(i)) return;
        seen.add(i);
        const d = Math.hypot(c - c0, r - r0);
        if (d > R) return;
        let other = 0, own = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          if (!dc && !dr) continue;
          const cc = c + dc, rr = r + dr;
          if (!inb(cc, rr)) continue;
          const j = idx(cc, rr);
          if (!land[j]) continue;
          if (mine.has(j)) own++; else other++;
        }
        if (!own) return;
        const n = U.fbm(c * 0.3 + 3.1, r * 0.3 + 7.7, nseed, 3, 0.55, 2);
        heap.push({ i, c, r }, (d / R) * 1.6 + (n - 0.5) * 1.2 + other * 1.8);
      };
      land[c0 * 0 + idx(c0, r0)] = 1; mine.add(idx(c0, r0)); taken.push(idx(c0, r0)); seen.add(idx(c0, r0));
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) push(c0 + dc, r0 + dr);
      while (heap.size && taken.length < area) {
        const top = heap.pop();
        const i = top.node.i, c = top.node.c, r = top.node.r;
        if (land[i] || mine.has(i)) continue;
        // Перепроверяем: не появилась ли рядом чужая суша.
        let other = 0, own = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          if (!dc && !dr) continue;
          const cc = c + dc, rr = r + dr;
          if (!inb(cc, rr)) continue;
          const j = idx(cc, rr);
          if (!land[j]) continue;
          if (mine.has(j)) own++; else other++;
        }
        if (!own || other) continue;
        land[i] = 1; mine.add(i); taken.push(i);
      for (const [dc, dr] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) push(c + dc, r + dr);
      }
      return taken;
    }

    /* Размещение центров: «дробовик» (случайные точки с минимумом расстояния).
       Если места мало — уменьшаем дистанцию, но сохраняем число островов. */
    function placeCenters(count, minDist) {
      const centers = [];
      let guard = 0;
      while (centers.length < count && guard++ < 6000) {
        const c = 1 + Math.floor(rng() * Math.max(1, W - 2));
        const r = 1 + Math.floor(rng() * Math.max(1, H - 2));
        let ok = true;
        for (const k of centers) {
          const dx = Math.min(Math.abs(k.c - c), W - Math.abs(k.c - c));
          const dy = Math.min(Math.abs(k.r - r), H - Math.abs(k.r - r));
          if (dx * dx + dy * dy < minDist * minDist) { ok = false; break; }
        }
        if (ok) centers.push({ c, r });
      }
      return centers;
    }

    // Подбираем число центров под ёмкость карты: если островов больше, чем
    // может поместиться с проливами, уменьшаем число островов, а не размеры карты.
    const baseMinDist = Math.max(3, Math.sqrt((W * H) / Math.max(1, wantIslands)) * 0.5);
    let centers = placeCenters(wantIslands, baseMinDist);
    for (const f of [0.8, 0.65, 0.5]) {
      if (centers.length >= wantIslands) break;
      centers = placeCenters(wantIslands, baseMinDist * f);
    }
    if (!centers.length) centers = [{ c: (W - 1) >> 1, r: (H - 1) >> 1 }];
    // Заказано больше, чем помещается: предупреждаем через params.effectiveIslands.

    // Целевые площади: разброс вокруг средней, но в сумме ровно targetLand.
    const areas = centers.map(() => 0.55 + rng() * 0.9);
    const sumW = areas.reduce((a, b) => a + b, 0);
    const minArea = Math.min(8, Math.floor(targetLand / Math.max(1, centers.length)));
    for (let k = 0; k < areas.length; k++) areas[k] = Math.max(minArea, Math.round(targetLand * areas[k] / sumW));

    // После каждого острова проверяем, не появилась ли рядом чужая суша:
    // если да — откатываем остров и пробуем посадить его в другом месте.
    let totalLand = 0;
    const nSeeds = centers.map((_, k) => (seed ^ Math.imul(k + 1, 2654435761)) >>> 0);
    const grown = new Array(centers.length).fill(null);
    // Клетки уже посаженных островов: по ним проверяем, не сливаются ли острова.
    const owned = new Uint8Array(N);
    for (let k = 0; k < centers.length; k++) {
      let placed = false;
      for (let attempt = 0; attempt < 70 && !placed; attempt++) {
        const cells = growIsland(centers[k], areas[k], nSeeds[k]);
        let ok = cells.length >= 4;
        if (ok) {
          for (const i of cells) {
            const c = i % W, r = (i / W) | 0;
            for (const [nc, nr] of U.neighbors(c, r, W, H, 'square', false)) {
              if (owned[idx(nc, nr)]) { ok = false; break; }
            }
            if (!ok) break;
          }
        }
        if (!ok) {
          for (const i of cells) land[i] = 0;
          if (attempt < 69) centers[k] = { c: 1 + Math.floor(rng() * Math.max(1, W - 2)), r: 1 + Math.floor(rng() * Math.max(1, H - 2)) };
          continue;
        }
        grown[k] = cells; totalLand += cells.length; placed = true;
        for (const i of cells) owned[i] = 1;
      }
    }
    // Не посаженные острова пропускаем.
    for (let k = 0; k < grown.length; k++) {
      if (!grown[k]) { grown[k] = []; continue; }
    }

    // Если острова не добрали площадь (упёрлись в края или друг в друга) —
    // досыпаем к самым крупным, пока не наберём цель.
    let guard = 0;
    while (totalLand < targetLand * 0.99 && guard++ < 30) {
      const order = grown.map((c, k) => k).sort((a, b) => grown[b].length - grown[a].length);
      let grownAny = false;
      for (const k of order) {
        if (totalLand >= targetLand * 0.99) break;
        const before = grown[k].length;
        if (before < 4) continue;
        const extra = Math.max(3, Math.round((targetLand - totalLand) * 0.35));
        totalLand += growMore(grown[k], nSeeds[k], extra);
        if (grown[k].length > before) grownAny = true;
      }
      if (!grownAny) break;
    }
    // Убираем «лишние» клетки с краёв, если суши получилось больше цели:
    // случайно, а не у самого большого острова, чтобы сохранить разнообразие.
    let shrinkGuard = 0;
    while (totalLand > targetLand * 1.03 && shrinkGuard++ < 2000) {
      const candidates = grown.map((c, k) => k).filter(k => grown[k].length > 8);
      if (!candidates.length) break;
      const k = candidates[Math.floor(rng() * candidates.length)];
      const cells = grown[k];
      for (let t = cells.length - 1; t >= 0; t--) {
        const i = cells[t]; const c = i % W, r = (i / W) | 0;
        let nbr = 0;
        for (const [nc, nr] of U.neighbors(c, r, W, H, 'square', false)) {
          if (inb(nc, nr) && owned[idx(nc, nr)] && cells.includes(idx(nc, nr))) nbr++;
        }
        if (nbr <= 2) { cells.splice(t, 1); land[i] = 0; owned[i] = 0; totalLand--; break; }
      }
    }
    // Регистрируем острова, убирая слишком маленькие «огрызки».
    for (let k = 0; k < grown.length; k++) {
      if (grown[k].length >= 4) registerIsland(grown[k]);
      else for (const i of grown[k]) land[i] = 0;
    }
    if (!islandCells.length) {
      const ci = idx((W - 1) >> 1, (H - 1) >> 1);
      registerIsland([ci]); land[ci] = 1;
    }

    /* Озёра-«дырки»: вода, отрезанная от внешнего моря, превращается в сушу
       (клетка достаётся соседнему острову). Самый большой водоём всегда
       остаётся морем, даже если остров упёрся в края карты. */
    {
      const comp = new Int32Array(N).fill(-1);
      const sizes = [];
      const q = [];
      for (let i = 0; i < N; i++) {
        if (land[i] || comp[i] >= 0) continue;
        const id = sizes.length; let head = q.length, size = 0;
        comp[i] = id; q.push(i);
        while (head < q.length) {
          const j = q[head++]; size++;
          const c = j % W, r = (j / W) | 0;
          if (c > 0 && !land[j - 1] && comp[j - 1] < 0) { comp[j - 1] = id; q.push(j - 1); }
          if (c < W - 1 && !land[j + 1] && comp[j + 1] < 0) { comp[j + 1] = id; q.push(j + 1); }
          if (r > 0 && !land[j - W] && comp[j - W] < 0) { comp[j - W] = id; q.push(j - W); }
          if (r < H - 1 && !land[j + W] && comp[j + W] < 0) { comp[j + W] = id; q.push(j + W); }
        }
        sizes.push(size);
      }
      if (sizes.length > 1) {
        // Морской считается компонента, касающаяся края карты; если таких нет — самая большая.
        const touchesEdge = new Uint8Array(sizes.length);
        for (let c = 0; c < W; c++) { for (const r of [0, H - 1]) { const i = idx(c, r); if (!land[i]) touchesEdge[comp[i]] = 1; } }
        for (let r = 0; r < H; r++) { for (const c of [0, W - 1]) { const i = idx(c, r); if (!land[i]) touchesEdge[comp[i]] = 1; } }
        let keepId = -1;
        for (let k = 0; k < sizes.length; k++) {
          if (touchesEdge[k] && (keepId < 0 || sizes[k] > sizes[keepId])) keepId = k;
        }
        if (keepId < 0) for (let k = 0; k < sizes.length; k++) if (keepId < 0 || sizes[k] > sizes[keepId]) keepId = k;
        for (let i = 0; i < N; i++) {
          if (land[i] || comp[i] === keepId) continue;
          const c = i % W, r = (i / W) | 0;
          // Если озеро разделяет два разных острова — оставляем воду (лагуна).
          const owners = new Set();
          for (const [nc, nr] of U.neighbors(c, r, W, H, 'square', false)) {
            const j = idx(nc, nr);
            if (land[j]) owners.add(islandOf[j]);
          }
          if (owners.size !== 1) continue;
          const owner = owners.values().next().value;
          land[i] = 1; islandOf[i] = owner; islandCells[owner].push(i);
        }
      }
    }

    /* Доращивание существующего острова: берём клетки-соседи по возрастанию штрафа
       и добавляем их, пока не наберём add или не кончатся кандидаты.
       Клетки, примыкающие к чужой суше, отбрасываются — проливы сохраняются. */
    function growMore(cells, nseed, add) {
      const heap = new U.Heap();
      const mine = new Set(cells);
      const seen = new Set(cells);
      const push = (c, r) => {
        if (!inb(c, r)) return;
        const i = idx(c, r);
        if (land[i] || seen.has(i)) return;
        seen.add(i);
        let other = 0, own = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          if (!dc && !dr) continue;
          const cc = c + dc, rr = r + dr;
          if (!inb(cc, rr)) continue;
          const j = idx(cc, rr);
          if (!land[j]) continue;
          if (mine.has(j)) own++; else other++;
        }
        if (!own) return;
        const n = U.fbm(c * 0.3 + 3.1, r * 0.3 + 7.7, nseed, 3, 0.55, 2);
        heap.push({ i, c, r }, n + other * 1.6);
      };
      const seedCandidates = () => {
        for (const i of cells) {
          const c = i % W, r = (i / W) | 0;
          push(c + 1, r); push(c - 1, r); push(c, r + 1); push(c, r - 1);
        }
      };
      seedCandidates();
      let added = 0;
      while (heap.size && added < add) {
        const top = heap.pop();
        const i = top.node.i;
        if (land[i]) continue;
        const c = i % W, r = (i / W) | 0;
        // Перепроверяем соседей: за время роста могли появиться чужие клетки.
        let own = 0, other = 0;
        for (let dr = -1; dr <= 1; dr++) for (let dc = -1; dc <= 1; dc++) {
          if (!dc && !dr) continue;
          const cc = c + dc, rr = r + dr;
          if (!inb(cc, rr)) continue;
          const j = idx(cc, rr);
          if (!land[j]) continue;
          if (mine.has(j)) own++; else other++;
        }
        if (!own || other) continue;
        land[i] = 1;
        mine.add(i);
        cells.push(i);
        added++;
        push(c + 1, r); push(c - 1, r); push(c, r + 1); push(c, r - 1);
      }
      return added;
    }

    /* ---------- 2. Расстояния до воды и до суши (BFS) ---------- */
    function distanceField(source) {
      const dist = new Int16Array(N).fill(9999);
      const q = new Int32Array(N);
      let head = 0, tail = 0;
      for (let i = 0; i < N; i++) if (source(i)) { dist[i] = 0; q[tail++] = i; }
      while (head < tail) {
        const i = q[head++]; const c = i % W, r = (i / W) | 0; const d = dist[i] + 1;
        if (c > 0 && dist[i - 1] > d) { dist[i - 1] = d; q[tail++] = i - 1; }
        if (c < W - 1 && dist[i + 1] > d) { dist[i + 1] = d; q[tail++] = i + 1; }
        if (r > 0 && dist[i - W] > d) { dist[i - W] = d; q[tail++] = i - W; }
        if (r < H - 1 && dist[i + W] > d) { dist[i + W] = d; q[tail++] = i + W; }
      }
      return dist;
    }
    const distWater = distanceField((i) => !land[i]);
    const distLand = distanceField((i) => land[i] === 1);

    /* ---------- 3. Высота и влажность ---------- */
    const elev = new Float32Array(N);
    const moist = new Float32Array(N);
    const nElev = seed ^ 0x51ED, nMoist = seed ^ 0x9A1D, nRidge = seed ^ 0x2C6B;
    const s = 9.5;
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const i = idx(c, r);
      const big = U.fbm(c / s, r / s, nElev, 4, 0.52, 2.05);
      const ridge = Math.abs(U.fbm(c / (s * 0.62), r / (s * 0.62), nRidge, 3, 0.5, 2) - 0.5) * 2;
      const fine = U.fbm(c / (s * 0.24), r / (s * 0.24), nElev + 999, 2, 0.5, 2);
      const m = U.fbm(c / (s * 1.1) + 31.4, r / (s * 1.1) + 7.2, nMoist, 4, 0.55, 2.1);
      moist[i] = U.clamp((m - 0.26) / 0.46, 0, 1);
      if (islandOf[i] < 0) { elev[i] = 0.15 + (big - 0.5) * 0.2; continue; }
      const isl = islandCells[islandOf[i]];
      const islPeak = 0.78 + U.hash2(islandOf[i], 7, seed ^ 0x77) * 0.2; // у каждого острова свой «характер»
      // Нормализованное расстояние от берега: 1 в глубине острова.
      const shore = Math.min(1, distWater[i] / Math.max(2.6, Math.sqrt(isl.length) * 0.55));
      let e = 0.30 + (big - 0.5) * 1.9 + (ridge - 0.5) * 0.4 + (fine - 0.5) * 0.1;
      e += shore * 0.42 + (islPeak - 0.88) * 0.5;
      elev[i] = U.clamp(e, 0.05, 0.99);
    }

    /* ---------- 4. Типы местности ---------- */
    const terrain = new Uint8Array(N);
    const K = T.BY_KEY;
    const blobNoise = (c, r, k, salt) => U.fbm(c / (s * k) + salt, r / (s * k) + salt * 0.37, seed ^ (0x7000 + (salt | 0) * 131), 3, 0.55, 2.05);
    for (let r = 0; r < H; r++) for (let c = 0; c < W; c++) {
      const i = idx(c, r);
      if (!land[i]) {
        const d = Math.min(distLand[i], 99);
        // Отмель — первая полоса у берега (местами в две клетки), дальше море и глубина.
        const wobble = (U.valueNoise(c * 0.23, r * 0.23, seed ^ 0x0FF1) - 0.5) * 1.9;
        terrain[i] = (d + wobble < 1.45) ? K.shoal.id : (d + wobble < 4.2) ? K.sea.id : K.deep.id;
        continue;
      }
      const e = elev[i], m = moist[i], dw = distWater[i];
      const hilly = (U.valueNoise(c * 0.42, r * 0.42, seed ^ 0x3AB1) - 0.5) * 0.1;
      const sea = blobNoise(c, r, 0.55, 11.7);   // «сухость» внутри острова
      const dry = m < 0.42 - (sea - 0.5) * 0.22;
      const wet = m > 0.6 + (sea - 0.5) * 0.18;
      let id;
      if (dw === 1 && e < 0.52) {
        // Пляж — всегда у самой воды, но если берег обрывистый (высокий) — там скалы/холмы.
        id = K.beach.id;
      } else if (e > 0.78 + hilly * 0.4) {
        id = K.mountains.id;
      } else if (e > 0.64 + hilly) {
        id = wet && e < 0.70 ? K.forest.id : K.hills.id;
      } else if (e > 0.54 + hilly) {
        id = wet ? K.forest.id : K.hills.id;
      } else if (dw === 1) {
        id = K.beach.id;
      } else {
        // Равнины, степь, лес — по влажности крупными пятнами.
        if (wet) id = K.forest.id;
        else if (dry) id = K.steppe.id;
        else id = K.plains.id;
      }
      // Болото: сырые низкие места в глубине острова
      if (id !== K.beach.id && id !== K.mountains.id && m > 0.8 && e < 0.5 && dw >= 2 && blobNoise(c, r, 0.3, 4.2) > 0.52) id = K.swamp.id;
      // Джунгли: тёплые влажные низины
      if ((id === K.plains.id || id === K.forest.id) && e < 0.5 && m > 0.64 && blobNoise(c, r, 0.45, 9.9) > 0.55) id = K.jungle.id;
      terrain[i] = id;
    }

    /* Горные вершины: одиночные клетки на высоких холмах с крутыми склонами. */
    for (let r = 1; r < H - 1; r++) for (let c = 1; c < W - 1; c++) {
      const i = idx(c, r);
      if (!land[i] || terrain[i] !== K.hills.id) continue;
      let high = 0;
      for (const [nc, nr] of U.neighbors(c, r, W, H, 'square', false)) {
        const ni = idx(nc, nr);
        if (land[ni] && elev[ni] > 0.66) high++;
      }
      if (elev[i] > 0.76 && high >= 3) terrain[i] = K.mountains.id;
    }

    /* ---------- 5. Реки: от гор к морю ---------- */
    const rivers = [];
    {
      const sources = [];
      for (let i = 0; i < N; i++) if (terrain[i] === K.mountains.id) sources.push(i);
      rng.shuffle(sources);
      const wetCells = new Set();
      const riverRng = U.makeRng(seed ^ 0xBEEF);
      const wantRivers = U.clamp(Math.round(sources.length * 0.7), 0, Math.max(1, islandCells.length * 2));
      for (let k = 0; k < sources.length && rivers.length < wantRivers; k++) {
        let cur = sources[k];
        const path = [];
        const seen = new Set();
        let ok = false;
        for (let step = 0; step < 220; step++) {
          seen.add(cur);
          const c = cur % W, r = (cur / W) | 0;
          if (!land[cur]) { ok = true; break; }
          let best = -1, bestE = elev[cur] + 1e-4;
          for (const [nc, nr] of U.neighbors(c, r, W, H, 'square', false)) {
            const ni = idx(nc, nr);
            if (seen.has(ni) || wetCells.has(ni) || rivers.some(pp => pp.includes(ni))) continue;
            const ne = land[ni] ? elev[ni] : -1;
            if (ne < bestE) { bestE = ne; best = ni; }
          }
          if (best < 0) break;
          path.push(cur);
          cur = best;
        }
        if (!ok || path.length < 5) continue;
        for (const i of path) wetCells.add(i);
        rivers.push(path);
      }
      // Река меняет местность вдоль русла: лес → болото, равнины → джунгли/пойма.
      for (const path of rivers) for (const i of path) {
        const t = terrain[i];
        if (t === K.forest.id) terrain[i] = K.swamp.id;
        else if (t === K.plains.id || t === K.steppe.id) terrain[i] = K.jungle.id;
        else if (t === K.hills.id) terrain[i] = K.forest.id;
      }
    }

    /* ---------- 6. Особые места ---------- */
    const features = [];
    {
      const riverSet = new Set();
      rivers.forEach(pp => pp.forEach(i => riverSet.add(i)));
      const candidates = { anchor: [], portal: [], camp: [] };
      for (let i = 0; i < N; i++) {
        const t = terrain[i]; if (t === undefined) continue;
        if (riverSet.has(i)) continue;
        if ((t === K.beach.id || t === K.plains.id) && distWater[i] === 1) candidates.anchor.push(i);
        if (t === K.mountains.id) candidates.portal.push(i);
        if ((t === K.forest.id || t === K.hills.id) && distWater[i] >= 2) candidates.camp.push(i);
      }
      const pickFar = (list, avoid, minD) => {
        if (!list.length) return null;
        for (let tries = 0; tries < 80; tries++) {
          const i = list[Math.floor(rng() * list.length)];
          const c = i % W, r = (i / W) | 0;
          if (avoid.every(a => Math.hypot(a.c - c, a.r - r) >= minD)) return { c, r };
        }
        const i = list[0]; return { c: i % W, r: (i / W) | 0 };
      };
      // Якорь — на побережье; если пляжей нет (остров-скала) — на равнине.
      let anchor = pickFar(candidates.anchor, [], 0);
      if (!anchor) { const any = []; for (let i = 0; i < N; i++) if (terrain[i] === K.plains.id || terrain[i] === K.steppe.id) any.push(i); anchor = pickFar(any, [], 0); }
      if (anchor) { features.push({ c: anchor.c, r: anchor.r, type: 'anchor' }); }
      const portal = pickFar(candidates.portal, anchor ? [anchor] : [], 6);
      if (portal) features.push({ c: portal.c, r: portal.r, type: 'portal' });
      const camp = pickFar(candidates.camp, [anchor, portal].filter(Boolean), Math.max(4, Math.min(W, H) * 0.18));
      if (camp) features.push({ c: camp.c, r: camp.r, type: 'camp' });
      // Подземелья: 10-15 входов-спусков в случайных местах суши.
      const dCands = [];
      for (let i = 0; i < N; i++) {
        const t = terrain[i]; if (t === undefined || !land[i] || riverSet.has(i)) continue;
        let w;
        if (t === K.hills.id || t === K.mountains.id) w = 4;
        else if (t === K.forest.id || t === K.swamp.id || t === K.jungle.id) w = 3;
        else if (t === K.plains.id || t === K.steppe.id) w = 2;
        else w = 1;
        for (let k = 0; k < w; k++) dCands.push(i);
      }
      const wantDungeons = 10 + Math.floor(rng() * 6);   // от 10 до 15 штук на карту
      const chosenD = [];
      for (let attempt = 0; attempt < 600 && chosenD.length < wantDungeons && dCands.length; attempt++) {
        const i = dCands[Math.floor(rng() * dCands.length)];
        const c = i % W, r = (i / W) | 0;
        if (features.some(f => f.r === r && f.c === c)) continue;
        if (chosenD.some(d => Math.hypot(d.c - c, d.r - r) < 2.6)) continue;
        chosenD.push({ c, r, type: 'dungeon' });
      }
      for (const d of chosenD) features.push(d);
    }

    /* ---------- 7. Города и деревни ---------- */
    // Города занимают 2–4 клетки (связная «плитка»), деревни — одну клетку.
    // На крупных островах-«континентах» по 2–3 города, на маленьких — 1–2.
    const nameRng = U.makeRng(seed ^ 0xA5A5);
    const usedNames = new Set();
    const settlements = [];
    const settlementOf = new Int16Array(N).fill(-1);
    {
      const occupiedS = new Uint8Array(N);
      for (const f of features) occupiedS[f.r * W + f.c] = 1;
      const riverSet = new Set();
      rivers.forEach(pp => pp.forEach(i => riverSet.add(i)));
      const K2 = K;
      const orderIsl = islandCells.map((_, k) => k).sort((a, b) => islandCells[b].length - islandCells[a].length);
      const biggest = orderIsl.length ? islandCells[orderIsl[0]].length : 0;

      const canBuild = (i) => land[i] && !occupiedS[i] && terrain[i] !== K2.mountains.id && terrain[i] !== K2.swamp.id;
      const siteScore = (i) => {
        const t = terrain[i];
        let s = 0;
        if (t === K2.plains.id || t === K2.steppe.id) s += 2.2;
        else if (t === K2.beach.id) s += 1.6;
        else if (t === K2.hills.id) s += 1.0;
        else if (t === K2.forest.id || t === K2.jungle.id) s += 0.3;
        if (distWater[i] === 1) s += 1.0;          // порт/берег
        else if (distWater[i] === 2) s += 0.4;
        if (riverSet.has(i)) s -= 1.2;
        return s + rng() * 1.4;
      };
      const farEnough = (c, r, minD) => settlements.every(s => Math.hypot(s.c - c, s.r - r) >= minD);
      // Ближайшая к клетке река (по сетке, в клетках) — чтобы давать деревням «речные» имена.
      const nearestRiverDist = (i, cols, rows, riverSet) => {
        if (!riverSet.size) return Infinity;
        const c = i % cols, r = (i / cols) | 0;
        let best = Infinity;
        for (const j of riverSet) {
          const dd = Math.abs((j % cols) - c) + Math.abs(((j / cols) | 0) - r);
          if (dd < best) best = dd;
        }
        return best;
      };
      const addSettlement = (kind, islId, cells, name) => {
        const id = settlements.length;
        const seedCell = cells[0];
        const rec = {
          id, name, kind, island: islId, cells: cells.slice(), size: cells.length,
          c: seedCell % W, r: (seedCell / W) | 0
        };
        settlements.push(rec);
        for (const i of cells) { settlementOf[i] = id; occupiedS[i] = 1; }
        return rec;
      };

      // Сначала города, затем деревни: так города занимают лучшие места.
      for (const islId of orderIsl) {
        const isl = { cells: islandCells[islId], count: islandCells[islId].length };
        const n = isl.count;
        let wantCities = 0;
        if (n >= 90) wantCities = 3;
        else if (n >= 40) wantCities = 2;
        else if (n === biggest && n >= 16) wantCities = 2;
        else if (n >= 12) wantCities = 1;
        if (wantCities > 3) wantCities = 3;
        let placed = 0;
        const baseD = Math.max(3.2, Math.min(7, Math.sqrt(n) * 0.5));
        for (let attempt = 0; attempt < 90 && placed < wantCities; attempt++) {
          // Сначала ищем место подальше от других поселений, потом — ближе.
          const minD = attempt < 40 ? baseD : attempt < 65 ? baseD * 0.75 : 2.6;
          // Лучшая из нескольких случайных клеток острова.
          let best = -1, bestScore = -Infinity;
          for (let t = 0; t < 18; t++) {
            const i = isl.cells[Math.floor(rng() * isl.cells.length)];
            if (!canBuild(i)) continue;
            const c = i % W, r = (i / W) | 0;
            if (!farEnough(c, r, minD)) continue;
            const sc = siteScore(i);
            if (sc > bestScore) { bestScore = sc; best = i; }
          }
          if (best < 0) continue;
          const targetSize = Math.min(4, Math.max(2, 1 + Math.floor(rng() * 3) + (isl.count >= 40 ? 1 : 0)));
          // Растим плитку города по соседям (4 стороны) в пределах острова.
          const cells = [best];
          const inCity = new Set(cells);
          while (cells.length < targetSize) {
            const cand = [];
            for (const i of cells) {
              const c = i % W, r = (i / W) | 0;
              for (const [nc, nr] of [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]]) {
                if (nc < 0 || nr < 0 || nc >= W || nr >= H) continue;
                const j = idx(nc, nr);
                if (inCity.has(j) || !canBuild(j) || islandOf[j] !== islId) continue;
                if (riverSet.has(j)) continue;
                cand.push(j);
              }
            }
            if (!cand.length) break;
            // Предпочитаем равнину/пляж и клетки рядом с уже построенными.
            let pick = cand[Math.floor(rng() * cand.length)], pickScore = -Infinity;
            for (const j of cand) {
              const sc = siteScore(j);
              if (sc > pickScore) { pickScore = sc; pick = j; }
            }
            cells.push(pick); inCity.add(pick);
          }
          if (cells.length < 2) continue;
          addSettlement('city', islId, cells, T.makeName(nameRng, usedNames));
          placed++;
        }
      }
      for (const islId of orderIsl) {
        const isl = { cells: islandCells[islId], count: islandCells[islId].length };
        const n = isl.count;
        if (n < 8) continue;
        const wantVillages = Math.min(6, Math.max(1, Math.round(n / 16)));
        let placed = 0;
        for (let attempt = 0; attempt < 70 && placed < wantVillages; attempt++) {
          let best = -1, bestScore = -Infinity;
          for (let t = 0; t < 12; t++) {
            const i = isl.cells[Math.floor(rng() * isl.cells.length)];
            if (!canBuild(i) || riverSet.has(i)) continue;
            const c = i % W, r = (i / W) | 0;
            if (!farEnough(c, r, 3)) continue;
            const sc = siteScore(i);
            if (sc > bestScore) { bestScore = sc; best = i; }
          }
          if (best < 0) continue;
          // Деревне — «народное» имя по местности: Дубрава в лесу, Камнегорка в горах, Заречка у реки.
          const villageName = T.makeVillageName(nameRng, usedNames, {
            terrain: T.BY_ID[terrain[best]] ? T.BY_ID[terrain[best]].key : null,
            river: riverSet.has(best) || nearestRiverDist(best, W, H, riverSet) <= 2,
            nearWater: distWater[best] === 1
          });
          addSettlement('village', islId, [best], villageName);
          placed++;
        }
      }
      // Отдельные деревни: стоят в стороне от городов, в 5-6 клетках от них.
      // Часть из них заброшена. Часть ставим между городами - у середины
      // отрезка, соединяющего пару городов одного острова.
      const cityList = settlements.filter(s => s.kind === 'city');
      const distToCity = (c, r) => {
        let best = Infinity;
        for (const s of cityList) for (const i of s.cells) {
          const d = Math.hypot((i % W) - c, ((i / W) | 0) - r);
          if (d < best) best = d;
        }
        return best;
      };
      const midCands = [];
      for (let a = 0; a < cityList.length; a++) {
        for (let b = a + 1; b < cityList.length; b++) {
          const A = cityList[a], B = cityList[b];
          if (A.island !== B.island) continue;
          const mc = (A.c + B.c) / 2, mr = (A.r + B.r) / 2;
          for (const i of islandCells[A.island]) {
            const c = i % W, r = (i / W) | 0;
            if (Math.hypot(c - mc, r - mr) <= 1.6) midCands.push(i);
          }
        }
      }
      for (const islId of orderIsl) {
        const isl = islandCells[islId];
        const n = isl.length;
        if (n < 14) continue;
        const wantFree = Math.min(9, Math.max(2, Math.round(n / 12)));
        let placed = 0;
        for (let attempt = 0; attempt < 320 && placed < wantFree; attempt++) {
          const useMid = midCands.length > 0 && rng() < 0.5;
          const i = useMid ? midCands[Math.floor(rng() * midCands.length)] : isl[Math.floor(rng() * isl.length)];
          if (!canBuild(i) || riverSet.has(i)) continue;
          if (islandOf[i] !== islId) continue;
          const c = i % W, r = (i / W) | 0;
          const dc = distToCity(c, r);
          if (dc < 4.6 || dc > 6.6) continue;
          if (!farEnough(c, r, 3)) continue;
          const villageName = T.makeVillageName(nameRng, usedNames, {
            terrain: T.BY_ID[terrain[i]] ? T.BY_ID[terrain[i]].key : null,
            river: riverSet.has(i) || nearestRiverDist(i, W, H, riverSet) <= 2,
            nearWater: distWater[i] === 1
          });
          const rec = addSettlement('village', islId, [i], villageName);
          rec.free = true;
          rec.abandoned = rng() < 0.42;
          placed++;
        }
      }
      // Гарантируем на карте и живые, и заброшенные отдельные деревни.
      const freeVill = settlements.filter(s => s.kind === 'village' && s.free);
      if (freeVill.length >= 2) {
        if (!freeVill.some(s => s.abandoned)) freeVill[Math.floor(rng() * freeVill.length)].abandoned = true;
        if (!freeVill.some(s => !s.abandoned)) freeVill[Math.floor(rng() * freeVill.length)].abandoned = false;
      }
    }

    /* ---------- 7b. Дороги: тракты между городами и подъезды к деревням ---------- */
    const { roads, roadOf } = buildRoadsData({ W, H, N, terrain, land, islandOf, settlements, settlementOf, rivers });

    /* ---------- 8. Острова: имена, границы, статистика ---------- */
    const islands = islandCells.map((cells, id) => {
      const stats = new Array(T.TERRAIN.length).fill(0);
      let minC = W, maxC = -1, minR = H, maxR = -1, sumE = 0;
      for (const i of cells) {
        stats[terrain[i]]++;
        const c = i % W, r = (i / W) | 0;
        if (c < minC) minC = c; if (c > maxC) maxC = c;
        if (r < minR) minR = r; if (r > maxR) maxR = r;
        sumE += elev[i];
      }
      let peak = 0;
      for (let t = 0; t < stats.length; t++) if (stats[t] > stats[peak]) peak = t;
      const landKinds = [3, 4, 5, 6, 7, 8, 9, 10].filter(t => stats[t] > 0).sort((a, b) => stats[b] - stats[a]).slice(0, 3);
      return {
        id, name: T.makeName(nameRng, usedNames), cells, count: cells.length, stats,
        types: landKinds.map(t => T.BY_ID[t].name), mainType: peak,
        center: { c: Math.round((minC + maxC) / 2), r: Math.round((minR + maxR) / 2) },
        bbox: { c0: minC, r0: minR, c1: maxC, r1: maxR },
        avgElev: sumE / Math.max(1, cells.length)
      };
    });

    const counts = new Array(T.TERRAIN.length).fill(0);
    let landCount = 0;
    for (let i = 0; i < N; i++) { counts[terrain[i]]++; if (land[i]) landCount++; }

    return {
      params: {
        width: W, height: H, islands: Math.round(p.islands), effectiveIslands: islands.length,
        avgSize: p.avgSize, sea: p.sea, effectiveSea: 1 - landCount / N, seed, gridMode: p.gridMode || 'square'
      },
      seed, W, H, N, terrain, islandOf, land, elev, moist,
      islands, features, rivers, counts, landCount, settlements, settlementOf, roads, roadOf
    };
  }

  /* Генерация без seed: перебираем зёрна, пока число островов не совпадёт с заказанным. */
  /* Дороги по готовой карте: тракты между городами одного острова и подъезды
     к деревням. Возвращает { roads, roadOf } и ничего не меняет в map, поэтому
     годится и для старых сохранений без дорог. */
  function buildRoadsData(map) {
    const { W, H, N, terrain, land, islandOf, settlements, settlementOf } = map;
    const AK = T.BY_KEY;
    const roads = [];
    const roadOf = new Uint8Array(N);
    if (!settlements || settlements.length < 2) return { roads, roadOf };
    const riverSet = new Set();
    (map.rivers || []).forEach(pp => { for (const i of pp) riverSet.add(i); });
    // Цена прокладки тракта по клетке: ровные земли дёшевы, лес и горы дороги,
    // брод через реку — с надбавкой; идти по уже проложенной дороге выгодно.
    const roadCost = (i) => {
      const t = terrain[i];
      let c;
      if (t === AK.plains.id || t === AK.steppe.id) c = 1;
      else if (t === AK.beach.id) c = 1.25;
      else if (t === AK.hills.id) c = 2.2;
      else if (t === AK.forest.id) c = 2.6;
      else if (t === AK.jungle.id) c = 2.8;
      else if (t === AK.swamp.id) c = 3.8;
      else if (t === AK.mountains.id) c = 7;
      else c = 3;
      if (riverSet.has(i)) c += 2.5;
      if (settlementOf[i] >= 0) c *= 0.55;
      if (roadOf[i]) c *= 0.7;
      return c;
    };
    // Кратчайший путь по суше одного острова (алгоритм Дейкстры, 4 стороны).
    const traceRoad = (startCells, targetSet, islId) => {
      const dist = new Float64Array(N).fill(Infinity);
      const prev = new Int32Array(N).fill(-1);
      const heap = new U.Heap();
      for (const i of startCells) { dist[i] = 0; heap.push(i, 0); }
      let goal = -1;
      while (heap.size) {
        const top = heap.pop();
        const i = top.node, d = top.priority;
        if (d > dist[i] + 1e-9) continue;
        if (targetSet.has(i)) { goal = i; break; }
        const c = i % W, r = (i / W) | 0;
        for (const [nc, nr] of [[c + 1, r], [c - 1, r], [c, r + 1], [c, r - 1]]) {
          if (nc < 0 || nr < 0 || nc >= W || nr >= H) continue;
          const j = nr * W + nc;
          if (!land[j] || islandOf[j] !== islId) continue;
          const nd = d + roadCost(j);
          if (nd < dist[j] - 1e-9) { dist[j] = nd; prev[j] = i; heap.push(j, nd); }
        }
      }
      if (goal < 0) return null;
      const cells = [];
      for (let cur = goal; cur >= 0; cur = prev[cur]) cells.push(cur);
      cells.reverse();
      return cells;
    };
    const addRoad = (kind, a, b, islId, cells) => {
      roads.push({ kind, a, b, island: islId, cells });
      for (const i of cells) roadOf[i] = 1;
    };
    const cityCellsOf = new Map(); // id города -> множество его клеток
    for (const s of settlements) if (s.kind === 'city') cityCellsOf.set(s.id, new Set(s.cells));

    const islIds = new Set();
    for (const s of settlements) islIds.add(s.island);
    for (const islId of islIds) {
      // Города одного острова соединяем «минимальным остовом»: каждый новый
      // город подключается к ближайшему из уже связанных.
      const cities = settlements.filter(s => s.kind === 'city' && s.island === islId);
      if (cities.length < 2) continue;
      const linked = [cities[0]];
      const rest = cities.slice(1);
      while (rest.length) {
        let bi = 0, bj = 0, bd = Infinity;
        for (let i = 0; i < linked.length; i++) {
          for (let j = 0; j < rest.length; j++) {
            const d = Math.hypot(linked[i].c - rest[j].c, linked[i].r - rest[j].r);
            if (d < bd) { bd = d; bi = i; bj = j; }
          }
        }
        const from = linked[bi], to = rest[bj];
        rest.splice(bj, 1);
        const cells = traceRoad(from.cells, cityCellsOf.get(to.id), islId);
        if (cells) addRoad('city', from.id, to.id, islId, cells);
        linked.push(to);
      }
    }
    // Подъездные дороги к деревням: от деревни до ближайшей дороги или города.
    // Заброшенные деревни дорогами не связаны.
    for (const s of settlements) {
      if (s.kind !== 'village' || s.abandoned || roadOf[s.cells[0]]) continue;
      const target = new Set();
      for (let i = 0; i < N; i++) if (roadOf[i] && islandOf[i] === s.island) target.add(i);
      for (const c of settlements) if (c.kind === 'city' && c.island === s.island) for (const i of c.cells) target.add(i);
      if (!target.size) continue;
      const cells = traceRoad([s.cells[0]], target, s.island);
      if (!cells || cells.length < 2 || cells.length > 18) continue;
      const endCell = cells[cells.length - 1];
      const sid = settlementOf[endCell];
      const linkedCity = (sid >= 0 && sid !== s.id && settlements[sid].kind === 'city') ? sid : -1;
      addRoad('village', s.id, linkedCity, s.island, cells);
    }
    return { roads, roadOf };
  }

  /* Дописывает дороги в map (для сохранений старого формата). */
  function buildRoads(map) {
    const res = buildRoadsData(map);
    map.roads = res.roads;
    map.roadOf = res.roadOf;
    return res;
  }

  function generate(params) {
    const base = Object.assign({}, DEFAULTS, params);
    const hasSeed = params.seed != null && params.seed !== '' && isFinite(params.seed);
    if (hasSeed) return run(base);
    const want = U.clamp(Math.round(base.islands), 1, 40);
    let best = null;
    for (let attempt = 0; attempt < 16; attempt++) {
      const seed = (Math.floor(Math.random() * 0x7FFFFFFE) + 1) >>> 0;
      const map = run(Object.assign({}, base, { seed }));
      if (!best || Math.abs(map.islands.length - want) < Math.abs(best.islands.length - want)) best = map;
      if (map.islands.length === want) break;
    }
    return best;
  }

  root.MapGenerator = { DEFAULTS, run, generate, buildRoads };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.MapGenerator;
})(typeof window !== 'undefined' ? window : globalThis);
