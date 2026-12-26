/* Стоимость переходов и поиск кратчайшего маршрута (алгоритм Дейкстры). */
(function (root) {
  'use strict';

  const U = root.MapUtils;
  const T = root.MapTerrain;

  /* Правила движения по умолчанию. */
  const DEFAULT_RULES = {
    gridMode: 'square',
    diagonal: true,
    islandRule: 'x2'
  };

  /* Базовая цена входа в клетку — берётся из типа местности. */
  function enterCost(map, i) {
    return T.BY_ID[map.terrain[i]].cost;
  }

  function multiplierFor(rule) {
    return rule === 'x1' ? 1 : rule === 'x3' ? 3 : 2;
  }

  /* Полная цена шага s -> t.
     Вход в клетку стоит её базовую цену. Если маршрут начался на острове A,
     то высадка на любой другой остров умножается на коэффициент правила
     «чужого острова» (x2 или x3). Вода и свой остров считаются как обычно. */
  function stepCost(map, to, rules, startIsland) {
    let cost = enterCost(map, to);
    if (startIsland != null && startIsland >= 0 && rules.islandRule !== 'x1') {
      const b = map.islandOf[to];
      if (b >= 0 && b !== startIsland) cost *= multiplierFor(rules.islandRule);
    }
    return cost;
  }

  /* ------------------------------------------------------------------
     Дейкстра из одной клетки. Возвращает { dist, prev }.
     opts.stopAt — остановиться, когда цель обработана;
     opts.noWater — запретить вход в воду;
     opts.startIsland — принудительно задать «свой» остров (или null).
     ------------------------------------------------------------------ */
  function dijkstra(map, start, rules, opts) {
    opts = opts || {};
    const r = Object.assign({}, DEFAULT_RULES, rules || {});
    const W = map.W, H = map.H, N = map.N, mode = r.gridMode;
    const dist = new Float64Array(N).fill(Infinity);
    const prev = new Int32Array(N).fill(-1);
    let startIsland;
    if (opts.startIsland !== undefined) startIsland = opts.startIsland;
    else startIsland = r.islandRule !== 'x1' ? map.islandOf[start] : -1;

    const base = enterCost(map, start) * ((startIsland >= 0 && map.islandOf[start] !== startIsland && r.islandRule !== 'x1') ? multiplierFor(r.islandRule) : 1);
    dist[start] = base;
    const heap = new U.Heap();
    heap.push(start, dist[start]);
    const goal = opts.stopAt == null ? -1 : opts.stopAt;
    const blockWater = !!opts.noWater;

    while (heap.size) {
      const top = heap.pop();
      const u = top.node;
      if (top.priority > dist[u]) continue;
      if (u === goal) break;
      const c = u % W, row = (u / W) | 0;
      const nbrs = U.neighbors(c, row, W, H, mode, r.diagonal);
      for (let k = 0; k < nbrs.length; k++) {
        const nc = nbrs[k][0], nr = nbrs[k][1];
        const v = nr * W + nc;
        if (blockWater && T.BY_ID[map.terrain[v]].water) continue;
        const w = stepCost(map, v, r, startIsland);
        const nd = dist[u] + w;
        if (nd < dist[v]) {
          dist[v] = nd;
          prev[v] = u;
          heap.push(v, nd);
        }
      }
    }
    return { dist, prev, startIsland };
  }

  /* Восстановление пути по массиву prev. Возвращает массив индексов от start до goal. */
  function buildPath(prev, start, goal) {
    if (start == null || goal == null) return null;
    if (start === goal) return [start];
    const path = [];
    let cur = goal, guard = 0;
    while (cur !== -1 && guard++ < 100000) {
      path.push(cur);
      if (cur === start) break;
      cur = prev[cur];
    }
    if (path[path.length - 1] !== start) return null;
    path.reverse();
    return path;
  }

  /* Кратчайший маршрут между двумя клетками. */
  function findPath(map, start, goal, rules, opts) {
    if (start == null || goal == null) return null;
    const search = dijkstra(map, start, rules, Object.assign({}, opts || {}, { stopAt: goal }));
    if (!isFinite(search.dist[goal])) return null;
    const path = buildPath(search.prev, start, goal);
    if (!path) return null;
    return { path, cost: search.dist[goal], steps: path.length - 1, startIsland: search.startIsland, dist: search.dist };
  }

  /* Полная карта достижимости из точки: dist[i] — стоимость пути до i. */
  function reachable(map, start, rules, opts) {
    return dijkstra(map, start, rules, opts || {});
  }

  /* Проверка проходимости «только по суше» для заданного набора клеток. */
  function landPath(map, start, goal, rules) {
    return findPath(map, start, goal, Object.assign({}, DEFAULT_RULES, rules || {}, { islandRule: 'x1' }), { noWater: true, startIsland: null });
  }

  root.MapPath = { DEFAULT_RULES, enterCost, stepCost, dijkstra, findPath, reachable, landPath, buildPath };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.MapPath;
})(typeof window !== 'undefined' ? window : globalThis);
