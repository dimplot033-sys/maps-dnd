/* Отрисовка карты на canvas: местность, детали, сетка, маршрут, легенда. */
(function (root) {
  'use strict';

  const U = root.MapUtils;
  const T = root.MapTerrain;
  const R = (root.MapRender = {});

  const SQRT3 = Math.sqrt(3);
  const FONT_SANS = '"Segoe UI", Tahoma, Verdana, sans-serif';
  const FONT_SERIF = '"Palatino Linotype", "Book Antiqua", Palatino, Georgia, serif';

  /* ---------- Цветовые помощники ---------- */
  function hexToRgb(hex) {
    const h = hex.replace('#', '');
    return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
  }
  function shade(hex, amt) {
    const [r, g, b] = hexToRgb(hex);
    const f = (v) => Math.round(U.clamp(amt >= 0 ? v + (255 - v) * amt : v * (1 + amt), 0, 255));
    return `rgb(${f(r)},${f(g)},${f(b)})`;
  }
  function rgba(hex, a) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r},${g},${b},${a})`;
  }
  R.shade = shade;
  R.rgba = rgba;

  /* ---------- Заливка клеток ---------- */
  // Каждая клетка получает мягкий градиент (свет сверху-слева, тень снизу-справа),
  // прибрежное свечение у воды и мелкую крапчатую текстуру — карта перестаёт
  // выглядеть плоской заливкой и остаётся читаемой на любом масштабе.
  function fillCells(ctx, map, mode, size, margin, seed) {
    const W = map.W, H = map.H;
    const land = map.land;
    const dense = size >= 17;
    const nDots = size >= 30 ? 8 : dense ? 5 : 3;
    ctx.save();
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const i = r * W + c;
        const t = T.BY_ID[map.terrain[i]];
        const v = U.hash2(c, r, seed ^ 0x1F3D);
        const isWater = t.water;
        let amt;
        if (t.key === 'deep') amt = (v - 0.5) * 0.1 + (map.elev[i] * 0.24);
        else if (isWater) amt = (v - 0.5) * 0.14;
        else amt = (v - 0.5) * 0.13 + (map.elev[i] - 0.5) * 0.18;
        const pts = U.cellPolygon(c, r, mode, size, margin);
        const ctr = U.cellCenter(c, r, mode, size, margin);
        // Градиент: светлее к левому верхнему углу, темнее к правому нижнему.
        const g = ctx.createLinearGradient(ctr.x - size * 0.62, ctr.y - size * 0.62, ctr.x + size * 0.62, ctr.y + size * 0.62);
        g.addColorStop(0, shade(t.color, amt + (isWater ? 0.05 : 0.09)));
        g.addColorStop(1, shade(t.color, amt - (isWater ? 0.06 : 0.1)));
        polyPath(ctx, pts);
        ctx.fillStyle = g;
        ctx.fill();
        // Свечение у берега: вода рядом с сушей светлее и «теплее» по краю.
        if (isWater) {
          let coast = false;
          const nbrs = U.neighbors(c, r, W, H, mode, false);
          for (let n = 0; n < nbrs.length; n++) if (land[nbrs[n][1] * W + nbrs[n][0]]) { coast = true; break; }
          if (coast) {
            const rg = ctx.createRadialGradient(ctr.x - size * 0.1, ctr.y - size * 0.1, size * 0.15, ctr.x, ctr.y, size * 0.95);
            rg.addColorStop(0, 'rgba(214,244,240,0.1)');
            rg.addColorStop(0.72, 'rgba(214,244,240,0.2)');
            rg.addColorStop(1, 'rgba(232,250,244,0.42)');
            polyPath(ctx, pts);
            ctx.fillStyle = rg;
            ctx.fill();
          }
        }
        // Крапчатая текстура внутри клетки (не выходит за её пределы).
        ctx.save();
        polyPath(ctx, pts);
        ctx.clip();
        for (let k = 0; k < nDots; k++) {
          const hx = U.hash2(c * 31 + k * 7 + 1, r * 53 + k * 11 + 2, seed ^ 0x77);
          const hy = U.hash2(c * 17 + k * 13 + 5, r * 29 + k * 3 + 9, seed ^ 0x99);
          const a3 = U.hash2(c + k * 3, r - k * 5, seed ^ 0x55);
          const px = ctr.x + (hx - 0.5) * size * 1.08;
          const py = ctr.y + (hy - 0.5) * size * 1.08;
          const rr = size * (0.03 + a3 * 0.055);
          const light = (k + ((a3 * 4) | 0)) % 2 === 0;
          if (isWater) {
            ctx.fillStyle = light ? 'rgba(220,244,252,0.13)' : 'rgba(6,28,48,0.16)';
          } else {
            ctx.fillStyle = light ? 'rgba(255,250,228,0.16)' : 'rgba(34,40,20,0.11)';
          }
          ctx.beginPath();
          ctx.ellipse(px, py, rr * (1 + a3 * 0.8), rr, a3 * 3.1, 0, Math.PI * 2);
          ctx.fill();
        }
        // Травинки-штрихи на суше: мелкая «шёрстка» полей и лугов.
        if (!isWater && dense) {
          ctx.lineCap = 'round';
          ctx.lineWidth = Math.max(0.8, size * 0.035);
          for (let k = 0; k < 2; k++) {
            const hx = U.hash2(c * 11 + k * 29 + 3, r * 19 + k * 41 + 7, seed ^ 0x2b);
            const hy = U.hash2(c * 7 + k * 23 + 11, r * 37 + k * 17 + 13, seed ^ 0x4d);
            const px = ctr.x + (hx - 0.5) * size * 0.9;
            const py = ctr.y + (hy - 0.5) * size * 0.9;
            const len = size * (0.08 + hy * 0.07);
            ctx.strokeStyle = 'rgba(30,52,22,0.2)';
            ctx.beginPath();
            ctx.moveTo(px, py + len * 0.4);
            ctx.lineTo(px + len * 0.35, py - len * 0.6);
            ctx.stroke();
          }
        }
        ctx.restore();
      }
    }
    ctx.restore();
  }

  /* Крупная «бумажная» текстура поверх всей карты: редкие тёмные и светлые
     крапинки, из-за которых заливка не выглядит идеально ровной. */
  function drawSpeckle(ctx, map, mode, size, margin, seed, W, H) {
    const total = map.W * map.H;
    const n = Math.min(2600, total * 2);
    const minX = margin + size * 0.2, maxX = W - margin - size * 0.2;
    const minY = margin + size * 0.2, maxY = H - margin - size * 0.2;
    if (maxX <= minX || maxY <= minY) return;
    ctx.save();
    for (let k = 0; k < n; k++) {
      const x = minX + U.hash2(k, 11, seed ^ 0x3C1) * (maxX - minX);
      const y = minY + U.hash2(k, 29, seed ^ 0x5E7) * (maxY - minY);
      const a = U.hash2(k, 47, seed ^ 0x9A3);
      const rr = (0.5 + a * 1.3) * Math.max(0.7, size / 18);
      ctx.fillStyle = k % 3 === 0 ? 'rgba(255,248,230,0.16)' : 'rgba(40,34,22,0.075)';
      ctx.beginPath();
      ctx.arc(x, y, rr, 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.restore();
  }

  function polyPath(ctx, pts) {
    ctx.beginPath();
    ctx.moveTo(pts[0][0], pts[0][1]);
    for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
    ctx.closePath();
  }

  /* Детерминированное число из координат клетки: для «случайных» деталей. */
  function h(c, r, salt) { return U.hash2(c * 7 + 13, r * 11 + 5, salt | 0); }

  /* ---------- Детали рельефа ---------- */
  function drawTree(ctx, x, y, s, dark, light) {
    // Круглая крона с бликом
    ctx.fillStyle = dark;
    ctx.beginPath(); ctx.arc(x, y - s * 0.15, s * 0.42, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = light;
    ctx.beginPath(); ctx.arc(x - s * 0.12, y - s * 0.3, s * 0.2, 0, Math.PI * 2); ctx.fill();
  }

  function drawPine(ctx, x, y, s, dark, light) {
    ctx.fillStyle = '#5a4630';
    ctx.fillRect(x - s * 0.05, y, s * 0.1, s * 0.22);
    ctx.fillStyle = dark;
    ctx.beginPath();
    ctx.moveTo(x, y - s * 0.95); ctx.lineTo(x + s * 0.4, y - s * 0.25); ctx.lineTo(x + s * 0.16, y - s * 0.25);
    ctx.lineTo(x + s * 0.48, y + s * 0.15); ctx.lineTo(x - s * 0.48, y + s * 0.15); ctx.lineTo(x - s * 0.16, y - s * 0.25);
    ctx.lineTo(x - s * 0.4, y - s * 0.25); ctx.closePath(); ctx.fill();
    ctx.fillStyle = light;
    ctx.beginPath(); ctx.moveTo(x, y - s * 0.95); ctx.lineTo(x + s * 0.16, y - s * 0.6); ctx.lineTo(x - s * 0.04, y - s * 0.6); ctx.closePath(); ctx.fill();
  }

  /* Горная вершина: две грани (светлая и теневая) и снежная шапка. */
  function drawPeak(ctx, x, y, s, snow) {
    ctx.fillStyle = '#ad9f90';
    ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 0.1, y + s * 0.8); ctx.lineTo(x - s * 1.25, y + s * 0.8); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#6c6059';
    ctx.beginPath(); ctx.moveTo(x, y - s); ctx.lineTo(x + s * 1.25, y + s * 0.8); ctx.lineTo(x + s * 0.1, y + s * 0.8); ctx.closePath(); ctx.fill();
    // Тёмная прожилка-гребень на теневой стороне.
    ctx.strokeStyle = 'rgba(44,36,32,0.4)';
    ctx.lineWidth = Math.max(0.8, s * 0.07);
    ctx.beginPath(); ctx.moveTo(x + s * 0.06, y - s * 0.3); ctx.lineTo(x + s * 0.42, y + s * 0.3); ctx.lineTo(x + s * 0.34, y + s * 0.62); ctx.stroke();
    if (snow) {
      ctx.fillStyle = '#f6f3ec';
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + s * 0.4, y - s * 0.4);
      ctx.lineTo(x + s * 0.14, y - s * 0.52);
      ctx.lineTo(x + s * 0.02, y - s * 0.3);
      ctx.lineTo(x - s * 0.16, y - s * 0.48);
      ctx.lineTo(x - s * 0.42, y - s * 0.36);
      ctx.closePath(); ctx.fill();
      // Тень на снегу с правой стороны.
      ctx.fillStyle = 'rgba(140,130,122,0.38)';
      ctx.beginPath();
      ctx.moveTo(x, y - s);
      ctx.lineTo(x + s * 0.4, y - s * 0.4);
      ctx.lineTo(x + s * 0.14, y - s * 0.52);
      ctx.lineTo(x + s * 0.02, y - s * 0.3);
      ctx.closePath(); ctx.fill();
    }
  }

  function drawHill(ctx, x, y, hr, alpha) {
    ctx.fillStyle = `rgba(118,98,50,${alpha})`;
    ctx.beginPath(); ctx.arc(x, y, hr, Math.PI, 0); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(70,52,20,0.62)';
    ctx.lineWidth = Math.max(1, hr * 0.2);
    ctx.lineCap = 'round';
    ctx.beginPath(); ctx.arc(x, y, hr, Math.PI * 1.06, Math.PI * 1.94); ctx.stroke();
    ctx.strokeStyle = 'rgba(255,240,200,0.36)';
    ctx.lineWidth = Math.max(0.8, hr * 0.14);
    ctx.beginPath(); ctx.arc(x - hr * 0.36, y, hr * 0.6, Math.PI * 1.22, Math.PI * 1.7); ctx.stroke();
  }

  function drawDetails(ctx, map, mode, size, margin) {
    const W = map.W, H = map.H;
    const dense = size >= 17;
    const K = T.BY_KEY;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const i = r * W + c;
        const t = map.terrain[i];
        const ctr = U.cellCenter(c, r, mode, size, margin);
        const x = ctr.x, y = ctr.y;
        const a = h(c, r, 101), b = h(c, r, 202), d = h(c, r, 303);
        if (t === K.forest.id) {
          // Хвойный лес: несколько елей разной высоты, изредка лиственное дерево.
          const n = dense ? 2 + ((d * 3) | 0) : 1;
          for (let k = 0; k < n; k++) {
            const ang = a * 6.28 + k * 2.4;
            const rad = size * (0.2 + k * 0.08);
            const px = x + Math.cos(ang) * rad, py = y + Math.sin(ang) * rad + size * 0.12;
            if (dense) {
              ctx.fillStyle = 'rgba(24,52,28,0.2)';
              ctx.beginPath(); ctx.ellipse(px + size * 0.05, py + size * 0.07, size * 0.2, size * 0.07, 0, 0, 6.28); ctx.fill();
            }
            if (b > 0.8 && k === 0) drawTree(ctx, px, py, size * (dense ? 0.66 : 0.8), '#3c6b34', '#77a44e');
            else drawPine(ctx, px, py, size * (dense ? 0.48 + d * 0.12 : 0.62), '#2d5a35', '#4f8a4c');
          }
        } else if (t === K.jungle.id) {
          // Джунгли: раскидистые кроны с бликами.
          const n = dense ? 3 : 1;
          for (let k = 0; k < n; k++) {
            const ang = a * 6.28 + k * 2.1;
            const rad = size * 0.22;
            const px = x + Math.cos(ang) * rad, py = y + Math.sin(ang) * rad + size * 0.08;
            if (dense) {
              ctx.fillStyle = 'rgba(10,40,26,0.25)';
              ctx.beginPath(); ctx.ellipse(px, py + size * 0.14, size * 0.24, size * 0.08, 0, 0, 6.28); ctx.fill();
            }
            drawTree(ctx, px, py, size * (dense ? 0.62 + d * 0.24 : 0.8), '#1d5a3c', k === 0 ? '#4f9f66' : '#3f8f5e');
            if (dense) {
              ctx.fillStyle = '#9fd27a';
              ctx.beginPath(); ctx.arc(px + size * 0.1, py - size * 0.02, size * 0.035, 0, 6.28); ctx.fill();
            }
          }
        } else if (t === K.hills.id) {
          const s = size * (0.24 + d * 0.06);
          if (dense) {
            drawHill(ctx, x + size * 0.2, y - size * 0.02, s * 0.7, 0.4);
            drawHill(ctx, x - size * 0.16, y + size * 0.18, s, 0.62);
          } else drawHill(ctx, x, y + size * 0.18, s * 0.9, 0.6);
        } else if (t === K.mountains.id) {
          const s = size * (0.32 + d * 0.07);
          if (dense) {
            // Тень у подножия и дальняя вершина поменьше.
            ctx.fillStyle = 'rgba(55,45,40,0.2)';
            ctx.beginPath(); ctx.ellipse(x, y + size * 0.16 + s * 0.72, s * 1.15, s * 0.17, 0, 0, 6.28); ctx.fill();
            drawPeak(ctx, x - size * 0.22, y - size * 0.02, s * 0.6, b > 0.4);
            drawPeak(ctx, x + size * 0.08, y + size * 0.08, s, true);
          } else drawPeak(ctx, x, y + size * 0.08, s, true);
        } else if (t === K.swamp.id) {
          // Болото: лужи с бликом, камыши и кочки.
          ctx.fillStyle = 'rgba(38,84,86,0.55)';
          ctx.beginPath(); ctx.ellipse(x - size * 0.12, y + size * 0.16, size * 0.24, size * 0.12, 0, 0, 6.28); ctx.fill();
          if (dense) {
            ctx.fillStyle = 'rgba(38,84,86,0.5)';
            ctx.beginPath(); ctx.ellipse(x + size * 0.18, y - size * 0.14, size * 0.16, size * 0.08, 0, 0, 6.28); ctx.fill();
            ctx.fillStyle = 'rgba(190,226,214,0.5)';
            ctx.beginPath(); ctx.ellipse(x - size * 0.18, y + size * 0.12, size * 0.09, size * 0.035, 0, 0, 6.28); ctx.fill();
          }
          const reed = (rx, ry, hh) => {
            ctx.strokeStyle = 'rgba(30,66,44,0.75)';
            ctx.lineWidth = Math.max(0.9, size * 0.045);
            ctx.beginPath(); ctx.moveTo(rx, ry); ctx.lineTo(rx - hh * 0.12, ry - hh); ctx.stroke();
            ctx.fillStyle = '#6b4b26';
            ctx.beginPath(); ctx.ellipse(rx - hh * 0.12, ry - hh, Math.max(0.9, size * 0.04), Math.max(1.6, size * 0.09), -0.2, 0, 6.28); ctx.fill();
          };
          reed(x + size * 0.2, y + size * 0.22, size * 0.3);
          if (dense) { reed(x + size * 0.05, y + size * 0.24, size * 0.24); reed(x - size * 0.24, y - size * 0.02, size * 0.2); }
        } else if (t === K.beach.id) {
          // Пляж: песчаные дюны, камешки и ракушка.
          if (dense) {
            ctx.strokeStyle = 'rgba(160,124,66,0.42)';
            ctx.lineWidth = Math.max(1, size * 0.045);
            ctx.beginPath(); ctx.arc(x - size * 0.16, y + size * 0.05, size * 0.22, Math.PI * 1.1, Math.PI * 1.75); ctx.stroke();
            ctx.beginPath(); ctx.arc(x + size * 0.18, y - size * 0.12, size * 0.2, Math.PI * 1.15, Math.PI * 1.8); ctx.stroke();
            ctx.fillStyle = 'rgba(140,106,58,0.55)';
            for (let k = 0; k < 3; k++) {
              const ang = a * 6.28 + k * 2.1;
              ctx.beginPath(); ctx.ellipse(x + Math.cos(ang) * size * 0.24, y + 0.08 * size + Math.sin(ang) * size * 0.2, size * 0.045, size * 0.032, 0.4, 0, 6.28); ctx.fill();
            }
            if (b > 0.55) {
              ctx.fillStyle = '#fdf3e0';
              ctx.strokeStyle = 'rgba(150,104,66,0.8)';
              ctx.lineWidth = Math.max(0.8, size * 0.035);
              ctx.beginPath(); ctx.arc(x + size * 0.02, y - size * 0.02, size * 0.09, Math.PI * 0.25, Math.PI * 1.75); ctx.closePath(); ctx.fill(); ctx.stroke();
            }
          }
        } else if (t === K.plains.id || t === K.steppe.id) {
          const plains = t === K.plains.id;
          // Луговые травы, кустики и цветы (в степи — сухие пучки и камни).
          if (dense) {
            const tuft = (tx, ty, s, style) => {
              ctx.strokeStyle = style;
              ctx.lineWidth = Math.max(1, size * 0.05);
              ctx.beginPath();
              ctx.moveTo(tx - s, ty + s * 0.4); ctx.lineTo(tx - s * 1.3, ty - s * 0.8);
              ctx.moveTo(tx, ty + s * 0.4); ctx.lineTo(tx, ty - s);
              ctx.moveTo(tx + s, ty + s * 0.4); ctx.lineTo(tx + s * 1.3, ty - s * 0.8);
              ctx.stroke();
            };
            if (b > 0.3) {
              const grass = plains ? 'rgba(52,96,44,0.58)' : 'rgba(116,92,36,0.58)';
              tuft(x - size * 0.14, y + size * 0.1, size * 0.13, grass);
              tuft(x + size * 0.18, y - size * 0.08, size * 0.1, grass);
            }
            if (plains && a > 0.55) {
              // Кустик или полянка цветов.
              if (d > 0.5) {
                ctx.fillStyle = 'rgba(46,92,46,0.82)';
                ctx.beginPath(); ctx.arc(x + size * 0.16, y + size * 0.16, size * 0.1, 0, 6.28); ctx.fill();
                ctx.beginPath(); ctx.arc(x + size * 0.06, y + size * 0.2, size * 0.075, 0, 6.28); ctx.fill();
                ctx.fillStyle = 'rgba(120,168,92,0.85)';
                ctx.beginPath(); ctx.arc(x + size * 0.13, y + size * 0.13, size * 0.04, 0, 6.28); ctx.fill();
              } else {
                const fc = a > 0.8 ? '#fff3c4' : '#f2d15c';
                ctx.fillStyle = fc;
                for (let k = 0; k < 3; k++) {
                  const ang = a * 6.28 + k * 2.2;
                  ctx.beginPath(); ctx.arc(x - size * 0.06 + Math.cos(ang) * size * 0.17, y + size * 0.14 + Math.sin(ang) * size * 0.13, Math.max(0.9, size * 0.035), 0, 6.28); ctx.fill();
                }
              }
            }
            if (!plains && a > 0.5) {
              // Камень в степи.
              ctx.fillStyle = 'rgba(112,100,84,0.7)';
              ctx.beginPath(); ctx.ellipse(x + size * 0.14, y + size * 0.16, size * 0.09, size * 0.06, 0.2, 0, 6.28); ctx.fill();
              ctx.fillStyle = 'rgba(214,204,184,0.6)';
              ctx.beginPath(); ctx.ellipse(x + size * 0.12, y + size * 0.14, size * 0.045, size * 0.025, 0.2, 0, 6.28); ctx.fill();
            }
          }
        } else if (t.water) {
          // Вода: гребни волн; на отмели — светлые барашки и тёмные камешки.
          const wave = (wx, wy, w, amp, style, lw) => {
            ctx.strokeStyle = style; ctx.lineWidth = lw;
            ctx.beginPath();
            ctx.moveTo(wx - w, wy);
            ctx.quadraticCurveTo(wx - w * 0.5, wy - amp, wx, wy);
            ctx.quadraticCurveTo(wx + w * 0.5, wy + amp, wx + w, wy);
            ctx.stroke();
          };
          if (t.key === 'shoal') {
            if (dense) {
              wave(x, y - size * 0.12, size * 0.26, size * 0.09, 'rgba(228,247,247,0.6)', Math.max(1, size * 0.05));
              if (b > 0.4) wave(x + size * 0.06, y + size * 0.2, size * 0.2, size * 0.07, 'rgba(228,247,247,0.45)', Math.max(1, size * 0.045));
              if (a > 0.62) {
                ctx.fillStyle = 'rgba(26,72,86,0.45)';
                ctx.beginPath(); ctx.ellipse(x + size * 0.2, y + size * 0.02, size * 0.07, size * 0.045, 0.5, 0, 6.28); ctx.fill();
              }
            }
          } else if (dense || t.key === 'sea') {
            const alpha = t.key === 'sea' ? 0.42 : 0.3;
            const w = size * 0.2;
            if (a > 0.42) wave(x, y - size * 0.06, w, size * 0.09, `rgba(186,220,234,${alpha})`, Math.max(1, size * 0.05));
            if (dense && b > 0.6) wave(x + size * 0.12, y + size * 0.2, w * 0.7, size * 0.06, `rgba(186,220,234,${alpha * 0.8})`, Math.max(1, size * 0.045));
          }
        }
      }
    }
    ctx.restore();
  }

  /* ---------- Реки: плавные линии от гор к морю ---------- */
  function drawRivers(ctx, map, mode, size, margin) {
    if (!map.rivers || !map.rivers.length) return;
    const W = map.W;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    for (const path of map.rivers) {
      if (!path || path.length < 2) continue;
      const ctr = path.map(i => U.cellCenter(i % W, (i / W) | 0, mode, size, margin));
      // Сглаженная линия: квадратичные кривые через середины отрезков между центрами.
      const samples = [ctr[0]];
      for (let k = 1; k < ctr.length - 1; k++) {
        const p0 = ctr[k - 1], p1 = ctr[k], p2 = ctr[k + 1];
        const m0 = { x: (p0.x + p1.x) / 2, y: (p0.y + p1.y) / 2 };
        const m1 = { x: (p1.x + p2.x) / 2, y: (p1.y + p2.y) / 2 };
        for (let t = 1; t <= 4; t++) {
          const u = t / 4, v = 1 - u;
          samples.push({ x: v * v * m0.x + 2 * v * u * p1.x + u * u * m1.x, y: v * v * m0.y + 2 * v * u * p1.y + u * u * m1.y });
        }
      }
      samples.push(ctr[ctr.length - 1]);
      const n = samples.length;
      // Русло расширяется от истока к устью.
      const widthAt = (k) => Math.max(1.1, size * (0.09 + 0.13 * (k / Math.max(1, n - 1))));
      const strokeSamples = (grow, style) => {
        ctx.strokeStyle = style;
        for (let k = 1; k < n; k++) {
          ctx.lineWidth = widthAt(k) + grow;
          ctx.beginPath();
          ctx.moveTo(samples[k - 1].x, samples[k - 1].y);
          ctx.lineTo(samples[k].x, samples[k].y);
          ctx.stroke();
        }
      };
      strokeSamples(Math.max(1, size * 0.07), 'rgba(20,54,74,0.55)');
      strokeSamples(0, '#3f8fbd');
      if (size >= 18) strokeSamples(-widthAt(1) * 0.45, 'rgba(170,220,240,0.65)');
    }
    ctx.restore();
  }

  /* ---------- Береговая линия и сетка ---------- */
  function drawCoastline(ctx, map, mode, size, margin) {
    const W = map.W, H = map.H;
    ctx.strokeStyle = '#2d3a33';
    ctx.lineWidth = Math.max(1.4, size * 0.085);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const i = r * W + c;
        if (!map.land[i]) continue;
        const ctr = U.cellCenter(c, r, mode, size, margin);
        const pts = U.cellPolygon(c, r, mode, size, margin);
        const nbrs = U.neighbors(c, r, W, H, mode, false);
        for (let k = 0; k < pts.length; k++) {
          const p = pts[k], q = pts[(k + 1) % pts.length];
          const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
          let best = -1, bestD = Infinity;
          for (let n = 0; n < nbrs.length; n++) {
            const nc = U.cellCenter(nbrs[n][0], nbrs[n][1], mode, size, margin);
            const dd = (nc.x - mx) * (nc.x - mx) + (nc.y - my) * (nc.y - my);
            if (dd < bestD) { bestD = dd; best = n; }
          }
          let isWater = false;
          if (best === -1) isWater = true;
          else isWater = !map.land[nbrs[best][1] * W + nbrs[best][0]];
          if (isWater) { ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); }
        }
      }
    }
    ctx.stroke();
  }

  function drawGrid(ctx, map, mode, size, margin) {
    const W = map.W, H = map.H;
    ctx.lineWidth = Math.max(0.8, size * 0.035);
    ctx.lineJoin = 'round';
    if (mode === 'square') {
      ctx.strokeStyle = 'rgba(22,40,54,0.26)';
      ctx.beginPath();
      for (let r = 0; r <= H; r++) { const y = margin + r * size; ctx.moveTo(margin, y); ctx.lineTo(margin + W * size, y); }
      for (let c = 0; c <= W; c++) { const x = margin + c * size; ctx.moveTo(x, margin); ctx.lineTo(x, margin + H * size); }
      ctx.stroke();
      return;
    }
    ctx.strokeStyle = 'rgba(22,40,54,0.22)';
    ctx.beginPath();
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const pts = U.cellPolygon(c, r, mode, size, margin);
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k][0], pts[k][1]);
        ctx.closePath();
      }
    }
    ctx.stroke();
  }

  /* ---------- Крушения, клетки маршрута и след игроков ---------- */
  function drawWrecks(ctx, map, marks, mode, size, margin) {
    if (!marks || !marks.size) return;
    marks.forEach((tag, i) => {
      const c = i % map.W, r = (i / map.W) | 0;
      const ctr = U.cellCenter(c, r, mode, size, margin);
      drawWreckIcon(ctx, ctr.x, ctr.y, Math.max(8, size * 0.42));
    });
  }

  function drawWreckIcon(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    ctx.fillStyle = 'rgba(255,246,228,0.92)';
    ctx.strokeStyle = '#6d2a1c';
    ctx.lineWidth = Math.max(1.2, s * 0.16);
    ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.strokeStyle = '#6d2a1c';
    ctx.lineWidth = Math.max(1.2, s * 0.15);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.arc(0, -s * 0.1, s * 0.2, 0, Math.PI * 2);
    ctx.moveTo(0, s * 0.1); ctx.lineTo(0, s * 0.52);
    ctx.moveTo(-s * 0.25, s * 0.22); ctx.lineTo(s * 0.25, s * 0.22);
    ctx.stroke();
    ctx.restore();
  }

  /* Полупрозрачная маска на «чужих» островах не нужна, зато подсветим клетки маршрута. */
  function drawRouteCells(ctx, map, state, mode, size, margin) {
    const route = state.route || state.preview;
    if (!route || !route.path || !state.showRoute) return;
    const preview = !state.route && state.preview;
    ctx.save();
    ctx.lineWidth = Math.max(1.2, size * 0.075);
    ctx.strokeStyle = preview ? 'rgba(255,244,214,0.85)' : 'rgba(255,240,200,0.95)';
    const fill = preview ? 'rgba(255,236,170,0.16)' : 'rgba(255,214,110,0.30)';
    ctx.setLineDash(preview ? [size * 0.2, size * 0.2] : []);
    for (const i of route.path) {
      const c = i % map.W, r = (i / map.W) | 0;
      const pts = U.cellPolygon(c, r, mode, size, margin);
      ctx.fillStyle = fill;
      polyPath(ctx, pts); ctx.fill(); ctx.stroke();
    }
    ctx.restore();
  }

  function drawRouteLine(ctx, map, state, mode, size, margin) {
    const route = state.route || state.preview;
    if (!route || !route.path || route.path.length < 2 || !state.showRoute) return;
    const preview = !state.route && state.preview;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const trace = () => {
      ctx.beginPath();
      route.path.forEach((i, k) => {
        const ctr = U.cellCenter(i % map.W, (i / map.W) | 0, mode, size, margin);
        if (k === 0) ctx.moveTo(ctr.x, ctr.y); else ctx.lineTo(ctr.x, ctr.y);
      });
    };
    ctx.strokeStyle = 'rgba(30,42,54,0.55)';
    ctx.lineWidth = Math.max(3, size * 0.2);
    trace(); ctx.stroke();
    ctx.strokeStyle = preview ? '#ffe7a8' : '#ffd166';
    ctx.lineWidth = Math.max(1.6, size * 0.11);
    if (preview) ctx.setLineDash([size * 0.22, size * 0.18]);
    trace(); ctx.stroke();
    ctx.restore();
  }

  function drawPin(ctx, ctr, letter, color, s, pulsing) {
    const r = Math.max(11, s * 0.62);
    ctx.save();
    ctx.translate(ctr.x, ctr.y);
    // «Капля»-указатель с тенью
    ctx.fillStyle = 'rgba(10,20,30,0.35)';
    ctx.beginPath(); ctx.ellipse(0, r * 0.55, r * 0.55, r * 0.24, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = color;
    ctx.strokeStyle = '#fff8ea';
    ctx.lineWidth = Math.max(2, r * 0.18);
    ctx.beginPath();
    ctx.moveTo(0, r * 0.7);
    ctx.bezierCurveTo(-r * 0.2, r * 0.4, -r * 0.95, 0, -r * 0.95, -r * 0.4);
    ctx.arc(0, -r * 0.4, r * 0.95, Math.PI, 0, false);
    ctx.bezierCurveTo(r * 0.95, 0, r * 0.2, r * 0.4, 0, r * 0.7);
    ctx.closePath(); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#fff8ea';
    ctx.font = `800 ${Math.round(r * 1.25)}px ${FONT_SANS}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(letter, 0, -r * 0.42);
    ctx.restore();
  }

  function drawEndpoints(ctx, map, state, mode, size, margin) {
    const pinSize = Math.max(14, size * 0.9);
    if (state.start != null) {
      const c = state.start % map.W, r = (state.start / map.W) | 0;
      drawPin(ctx, U.cellCenter(c, r, mode, size, margin), 'A', '#2f7d7a', pinSize);
    }
    if (state.goal != null) {
      const c = state.goal % map.W, r = (state.goal / map.W) | 0;
      drawPin(ctx, U.cellCenter(c, r, mode, size, margin), 'B', '#b84a32', pinSize);
    }
  }

  /* ---------- Особые места ---------- */
  function drawFeatures(ctx, map, state, mode, size, margin) {
    if (!state.showFeatures || !map.features) return;
    for (const f of map.features) {
      const ctr = U.cellCenter(f.c, f.r, mode, size, margin);
      if (f.type === 'dungeon') { drawDungeonIcon(ctx, ctr.x, ctr.y, Math.max(10, size * 0.66)); continue; }
      const s = Math.max(9, size * 0.56);
      ctx.save();
      ctx.translate(ctr.x, ctr.y);
      ctx.fillStyle = 'rgba(255,248,232,0.95)';
      ctx.strokeStyle = '#3b2a1a';
      ctx.lineWidth = Math.max(1.2, s * 0.16);
      ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
      ctx.strokeStyle = '#3b2a1a';
      ctx.fillStyle = '#3b2a1a';
      ctx.lineCap = 'round';
      ctx.lineWidth = Math.max(1.3, s * 0.17);
      if (f.type === 'anchor') {
        ctx.beginPath();
        ctx.arc(0, -s * 0.42, s * 0.18, 0, Math.PI * 2); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -s * 0.24); ctx.lineTo(0, s * 0.5); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(-s * 0.34, s * 0.12); ctx.lineTo(s * 0.34, s * 0.12); ctx.stroke();
        ctx.beginPath(); ctx.arc(0, s * 0.16, s * 0.38, Math.PI * 0.15, Math.PI * 0.85); ctx.stroke();
      } else if (f.type === 'portal') {
        ctx.beginPath(); ctx.ellipse(0, 0, s * 0.3, s * 0.52, 0, 0, Math.PI * 2); ctx.stroke();
        ctx.fillStyle = '#7a4fb0';
        ctx.beginPath(); ctx.ellipse(0, 0, s * 0.15, s * 0.34, 0, 0, Math.PI * 2); ctx.fill();
      } else {
        // Лагерь: палатка
        ctx.beginPath();
        ctx.moveTo(0, -s * 0.48); ctx.lineTo(s * 0.5, s * 0.4); ctx.lineTo(-s * 0.5, s * 0.4); ctx.closePath();
        ctx.fillStyle = '#d99a3f'; ctx.fill(); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(0, -s * 0.48); ctx.lineTo(0, s * 0.4); ctx.stroke();
      }
      ctx.restore();
    }
  }

  /* Подземелье: каменный обод входа, тёмный зев и ступени, уходящие вниз. */
  function drawDungeonIcon(ctx, x, y, s) {
    ctx.save();
    ctx.translate(x, y);
    // тень под входом
    const sh = ctx.createRadialGradient(0, s * 0.3, 0, 0, s * 0.3, s);
    sh.addColorStop(0, 'rgba(28,20,10,0.36)'); sh.addColorStop(1, 'rgba(28,20,10,0)');
    ctx.fillStyle = sh;
    ctx.beginPath(); ctx.ellipse(0, s * 0.3, s, s * 0.5, 0, 0, Math.PI * 2); ctx.fill();
    // каменный обод
    const rim = ctx.createLinearGradient(-s * 0.8, -s * 0.4, s * 0.8, s * 0.5);
    rim.addColorStop(0, '#d2c9b6'); rim.addColorStop(0.5, '#a89f8c'); rim.addColorStop(1, '#6f6757');
    ctx.fillStyle = rim;
    ctx.beginPath(); ctx.ellipse(0, s * 0.04, s * 0.84, s * 0.56, 0, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = 'rgba(46,36,24,0.85)';
    ctx.lineWidth = Math.max(1, s * 0.09);
    ctx.stroke();
    // кладка на ободе
    ctx.fillStyle = '#b9b09c';
    ctx.strokeStyle = 'rgba(46,36,24,0.8)';
    ctx.lineWidth = Math.max(0.8, s * 0.055);
    for (const [cx, cy] of [[-0.42, -0.445], [0, -0.52], [0.42, -0.445], [-0.46, 0.42], [0.46, 0.42]]) {
      ctx.beginPath(); roundRect(ctx, cx * s - s * 0.14, cy * s - s * 0.075, s * 0.28, s * 0.15, s * 0.045);
      ctx.fill(); ctx.stroke();
    }
    // тёмный зев
    const hole = ctx.createRadialGradient(0, s * 0.16, s * 0.05, 0, s * 0.1, s * 0.66);
    hole.addColorStop(0, '#0d0906'); hole.addColorStop(0.6, '#1d150e'); hole.addColorStop(1, '#3a2e20');
    ctx.fillStyle = hole;
    ctx.beginPath(); ctx.ellipse(0, s * 0.08, s * 0.62, s * 0.4, 0, 0, Math.PI * 2); ctx.fill();
    // ступени, уходящие вниз
    ctx.strokeStyle = 'rgba(200,180,146,0.6)';
    ctx.lineWidth = Math.max(1, s * 0.085);
    ctx.lineCap = 'round';
    for (let k = 0; k < 3; k++) {
      const f = 0.36 - k * 0.1;
      const gy = s * (0.12 + k * 0.095);
      ctx.beginPath(); ctx.ellipse(0, gy, s * f, s * f * 0.55, 0, Math.PI * 0.1, Math.PI * 0.9); ctx.stroke();
    }
    ctx.restore();
  }

  /* ---------- Города и деревни ---------- */
  function edgePointToward(pts, ctr, target) {
    // Середина стороны клетки, ближайшая к направлению на соседнюю клетку.
    const bx = ctr.x + (target.x - ctr.x) * 0.5, by = ctr.y + (target.y - ctr.y) * 0.5;
    let best = null, bestD = Infinity;
    for (let k = 0; k < pts.length; k++) {
      const p = pts[k], q = pts[(k + 1) % pts.length];
      const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
      const dd = (mx - bx) * (mx - bx) + (my - by) * (my - by);
      if (dd < bestD) { bestD = dd; best = { x: mx, y: my }; }
    }
    return best;
  }

  /* Мягкая тень под объектом: придаёт застройке объём. */
  function groundShadow(ctx, x, y, w, h) {
    const g = ctx.createRadialGradient(x, y, 0, x, y, Math.max(w, h));
    g.addColorStop(0, 'rgba(28,20,10,0.34)');
    g.addColorStop(1, 'rgba(28,20,10,0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.ellipse(x, y, w, h, 0, 0, Math.PI * 2);
    ctx.fill();
  }

  /* Стена с боковым градиентом: слева светлее, справа темнее. */
  function wallFill(ctx, x, y, w, h, wall) {
    const g = ctx.createLinearGradient(x - w / 2, 0, x + w / 2, 0);
    g.addColorStop(0, shade(wall, 0.16));
    g.addColorStop(0.5, wall);
    g.addColorStop(1, shade(wall, -0.3));
    ctx.fillStyle = g;
    ctx.fillRect(x - w / 2, y, w, h);
  }

  /* Окошко: тёмный проём с тёплым бликом, если в нём «горит свет». */
  function windowPane(ctx, x, y, w, h, lit) {
    ctx.fillStyle = lit ? '#ffd98a' : 'rgba(38,28,20,0.78)';
    ctx.fillRect(x - w / 2, y - h / 2, w, h);
    ctx.strokeStyle = 'rgba(30,20,14,0.55)';
    ctx.lineWidth = Math.max(0.6, w * 0.16);
    ctx.strokeRect(x - w / 2, y - h / 2, w, h);
  }

  /* Крыша-двускат: два ската, светлый левый и теневой правый, с коньком. */
  function gableRoof(ctx, x, y, w, h, roof) {
    const l = x - w * 0.62, r = x + w * 0.62, top = y - h * 0.78;
    ctx.fillStyle = shade(roof, 0.2);
    ctx.beginPath(); ctx.moveTo(l, y); ctx.lineTo(x, top); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(roof, -0.24);
    ctx.beginPath(); ctx.moveTo(r, y); ctx.lineTo(x, top); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(30,20,14,0.5)';
    ctx.lineWidth = Math.max(0.7, w * 0.07);
    ctx.beginPath(); ctx.moveTo(l, y); ctx.lineTo(x, top); ctx.lineTo(r, y); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x, top); ctx.lineTo(x, y); ctx.stroke();
  }

  /* Вальмовая крыша: трапеция с гребнем. */
  function hipRoof(ctx, x, y, w, h, roof) {
    const l = x - w * 0.66, r = x + w * 0.66, top = y - h * 0.62;
    ctx.fillStyle = shade(roof, 0.18);
    ctx.beginPath(); ctx.moveTo(l, y); ctx.lineTo(x - w * 0.26, top); ctx.lineTo(x, top); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
    ctx.fillStyle = shade(roof, -0.26);
    ctx.beginPath(); ctx.moveTo(r, y); ctx.lineTo(x + w * 0.26, top); ctx.lineTo(x, top); ctx.lineTo(x, y); ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(30,20,14,0.5)';
    ctx.lineWidth = Math.max(0.7, w * 0.07);
    ctx.beginPath(); ctx.moveTo(l, y); ctx.lineTo(x - w * 0.26, top); ctx.lineTo(x + w * 0.26, top); ctx.lineTo(r, y); ctx.stroke();
  }

  /* Домик: variant 0 — изба с двускатной крышей, 1 — дом с вальмовой,
     2 — узкая башня, 3 — амбар, 4 — церковь со шпилем. */
  function drawHouse(ctx, x, y, w, h, roof, wall, variant, lit) {
    variant = variant | 0;
    groundShadow(ctx, x, y + h * 0.62, w * 0.9, h * 0.3);
    if (variant === 2) {
      // Башня: узкий корпус и коническая крыша.
      const bw = w * 0.72;
      wallFill(ctx, x, y - h * 0.1, bw, h * 1.05, wall);
      ctx.strokeStyle = 'rgba(30,20,14,0.55)';
      ctx.lineWidth = Math.max(0.7, w * 0.07);
      ctx.strokeRect(x - bw / 2, y - h * 0.1, bw, h * 1.05);
      windowPane(ctx, x, y + h * 0.12, bw * 0.3, h * 0.2, lit);
      ctx.fillStyle = shade(roof, 0.14);
      ctx.beginPath(); ctx.moveTo(x - bw * 0.72, y - h * 0.1); ctx.lineTo(x, y - h * 0.95); ctx.lineTo(x, y - h * 0.1); ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(roof, -0.26);
      ctx.beginPath(); ctx.moveTo(x + bw * 0.72, y - h * 0.1); ctx.lineTo(x, y - h * 0.95); ctx.lineTo(x, y - h * 0.1); ctx.closePath(); ctx.fill();
      return;
    }
    if (variant === 4) {
      // Церковь: корпус, высокий шпиль и крест.
      wallFill(ctx, x, y - h * 0.05, w * 1.05, h * 0.72, wall);
      ctx.strokeStyle = 'rgba(30,20,14,0.55)';
      ctx.lineWidth = Math.max(0.7, w * 0.07);
      ctx.strokeRect(x - w * 0.525, y - h * 0.05, w * 1.05, h * 0.72);
      windowPane(ctx, x - w * 0.26, y + h * 0.16, w * 0.16, h * 0.3, lit);
      windowPane(ctx, x + w * 0.26, y + h * 0.16, w * 0.16, h * 0.3, lit);
      ctx.fillStyle = shade(roof, 0.12);
      ctx.beginPath(); ctx.moveTo(x - w * 0.36, y - h * 0.05); ctx.lineTo(x, y - h * 0.7); ctx.lineTo(x + w * 0.36, y - h * 0.05); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(30,20,14,0.5)'; ctx.stroke();
      ctx.fillStyle = shade(roof, -0.2);
      ctx.beginPath(); ctx.moveTo(x - w * 0.14, y - h * 0.42); ctx.lineTo(x, y - h * 1.35); ctx.lineTo(x + w * 0.14, y - h * 0.42); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#3b2a1a';
      ctx.lineWidth = Math.max(0.8, w * 0.08);
      ctx.beginPath(); ctx.moveTo(x, y - h * 1.35); ctx.lineTo(x, y - h * 1.62); ctx.moveTo(x - w * 0.1, y - h * 1.5); ctx.lineTo(x + w * 0.1, y - h * 1.5); ctx.stroke();
      return;
    }
    // Обычный дом: стена с градиентом, окна, крыша по варианту.
    wallFill(ctx, x, y - h * 0.1, w, h * 0.75, wall);
    ctx.strokeStyle = 'rgba(30,20,14,0.55)';
    ctx.lineWidth = Math.max(0.7, w * 0.08);
    ctx.strokeRect(x - w / 2, y - h * 0.1, w, h * 0.75);
    windowPane(ctx, x - w * 0.22, y + h * 0.16, w * 0.2, h * 0.22, lit);
    windowPane(ctx, x + w * 0.22, y + h * 0.16, w * 0.2, h * 0.22, lit);
    if (variant === 3) hipRoof(ctx, x, y - h * 0.1, w * 1.08, h * 0.72, roof);
    else gableRoof(ctx, x, y - h * 0.1, w, h * 0.72, roof);
  }

  /* Замок: стена с зубцами, две башни с шатрами и ворота — иконка города.
     У главной клетки города сверху вырастает донжон с флагом. */
  function drawCastle(ctx, x, y, s, roof, wall, keep, flagColor) {
    const bw = s * 0.78;            // полуширина стены
    const base = y + s * 0.36;      // низ стены
    const top = y - s * 0.02;       // верх стены
    groundShadow(ctx, x, y + s * 0.42, s * 1.05, s * 0.28);
    // Каменная стена с градиентом: свет слева, тень справа.
    const g = ctx.createLinearGradient(x - bw, 0, x + bw, 0);
    g.addColorStop(0, shade(wall, 0.2));
    g.addColorStop(0.55, shade(wall, 0));
    g.addColorStop(1, shade(wall, -0.3));
    ctx.fillStyle = g;
    ctx.fillRect(x - bw, top, bw * 2, base - top);
    ctx.strokeStyle = 'rgba(38,26,16,0.7)';
    ctx.lineWidth = Math.max(0.8, s * 0.055);
    ctx.strokeRect(x - bw, top, bw * 2, base - top);
    // Зубцы по верху стены.
    const mer = s * 0.19, gap = mer * 0.9;
    ctx.fillStyle = shade(wall, 0.1);
    for (let mx = x - bw + gap * 0.3; mx + mer <= x + bw; mx += mer + gap) {
      ctx.fillRect(mx, top - s * 0.13, mer, s * 0.14);
      ctx.strokeRect(mx, top - s * 0.13, mer, s * 0.14);
    }
    // Ворота: тёмная арка.
    const gw = s * 0.3, gh = s * 0.34;
    ctx.fillStyle = 'rgba(48,32,20,0.92)';
    ctx.beginPath();
    ctx.moveTo(x - gw / 2, base);
    ctx.lineTo(x - gw / 2, base - gh * 0.62);
    ctx.arc(x, base - gh * 0.62, gw / 2, Math.PI, 0);
    ctx.lineTo(x + gw / 2, base);
    ctx.closePath(); ctx.fill();
    ctx.strokeStyle = 'rgba(30,20,12,0.8)';
    ctx.lineWidth = Math.max(0.6, s * 0.035);
    ctx.stroke();
    // Башни по бокам: корпус, окошко и шатровая крыша.
    for (const side of [-1, 1]) {
      const tx = x + side * bw * 0.82;
      const tw = s * 0.3;
      const ttop = top - s * 0.34;
      wallFill(ctx, tx, ttop, tw, base - ttop - s * 0.05, wall);
      ctx.strokeStyle = 'rgba(38,26,16,0.7)';
      ctx.lineWidth = Math.max(0.8, s * 0.05);
      ctx.strokeRect(tx - tw / 2, ttop, tw, base - ttop - s * 0.05);
      windowPane(ctx, tx, ttop + (base - ttop) * 0.3, tw * 0.3, s * 0.11, true);
      ctx.fillStyle = shade(roof, 0.16);
      ctx.beginPath(); ctx.moveTo(tx - tw * 0.74, ttop); ctx.lineTo(tx, ttop - s * 0.34); ctx.lineTo(tx, ttop); ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(roof, -0.28);
      ctx.beginPath(); ctx.moveTo(tx + tw * 0.74, ttop); ctx.lineTo(tx, ttop - s * 0.34); ctx.lineTo(tx, ttop); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(30,20,14,0.55)';
      ctx.beginPath(); ctx.moveTo(tx - tw * 0.74, ttop); ctx.lineTo(tx, ttop - s * 0.34); ctx.lineTo(tx + tw * 0.74, ttop); ctx.stroke();
    }
    // Донжон с флагом — только у главной клетки города.
    if (keep) {
      const kw = s * 0.42, ktop = y - s * 0.5;
      wallFill(ctx, x, ktop, kw, base - ktop - s * 0.02, wall);
      ctx.strokeStyle = 'rgba(38,26,16,0.7)';
      ctx.lineWidth = Math.max(0.8, s * 0.05);
      ctx.strokeRect(x - kw / 2, ktop, kw, base - ktop - s * 0.02);
      windowPane(ctx, x, ktop + s * 0.16, kw * 0.3, s * 0.14, true);
      ctx.fillStyle = shade(roof, 0.14);
      ctx.beginPath(); ctx.moveTo(x - kw * 0.7, ktop); ctx.lineTo(x, ktop - s * 0.44); ctx.lineTo(x, ktop); ctx.closePath(); ctx.fill();
      ctx.fillStyle = shade(roof, -0.28);
      ctx.beginPath(); ctx.moveTo(x + kw * 0.7, ktop); ctx.lineTo(x, ktop - s * 0.44); ctx.lineTo(x, ktop); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = 'rgba(30,20,14,0.55)';
      ctx.beginPath(); ctx.moveTo(x - kw * 0.7, ktop); ctx.lineTo(x, ktop - s * 0.44); ctx.lineTo(x + kw * 0.7, ktop); ctx.stroke();
      if (flagColor) {
        const fy = ktop - s * 0.44;
        ctx.strokeStyle = '#3b2a1a';
        ctx.lineWidth = Math.max(0.8, s * 0.035);
        ctx.beginPath(); ctx.moveTo(x, fy); ctx.lineTo(x, fy - s * 0.3); ctx.stroke();
        ctx.fillStyle = flagColor;
        ctx.beginPath(); ctx.moveTo(x, fy - s * 0.3); ctx.lineTo(x + s * 0.24, fy - s * 0.22); ctx.lineTo(x, fy - s * 0.14); ctx.closePath(); ctx.fill();
      }
    }
  }

  /* Ветряная мельница: башня и четыре крыла. */
  function drawWindmill(ctx, x, y, s, a) {
    groundShadow(ctx, x, y + s * 0.42, s * 0.6, s * 0.2);
    wallFill(ctx, x, y - s * 0.1, s * 0.42, s * 0.62, '#efe1c4');
    ctx.strokeStyle = 'rgba(30,20,14,0.55)';
    ctx.lineWidth = Math.max(0.7, s * 0.05);
    ctx.strokeRect(x - s * 0.21, y - s * 0.1, s * 0.42, s * 0.62);
    ctx.fillStyle = '#8e3523';
    ctx.beginPath(); ctx.moveTo(x - s * 0.3, y - s * 0.1); ctx.lineTo(x, y - s * 0.48); ctx.lineTo(x + s * 0.3, y - s * 0.1); ctx.closePath(); ctx.fill();
    const cx = x, cy = y - s * 0.2, r = s * 0.42;
    for (let k = 0; k < 4; k++) {
      const ang = a * 6.28 + k * Math.PI / 2;
      ctx.strokeStyle = '#3b2a1a';
      ctx.lineWidth = Math.max(0.9, s * 0.06);
      ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r); ctx.stroke();
      ctx.fillStyle = 'rgba(250,242,224,0.9)';
      ctx.beginPath();
      ctx.moveTo(cx + Math.cos(ang) * r * 0.45, cy + Math.sin(ang) * r * 0.45);
      ctx.lineTo(cx + Math.cos(ang + 0.5) * r * 0.8, cy + Math.sin(ang + 0.5) * r * 0.8);
      ctx.lineTo(cx + Math.cos(ang) * r, cy + Math.sin(ang) * r);
      ctx.closePath(); ctx.fill();
    }
  }

  /* Рисует поселения одного вида: 'city' (стены и ратуши) или 'village' (домики).
     Разделение нужно, чтобы дороги прошли между ними: тракты выходят из ворот
     городов, но не перечёркивают деревенские крыши. */
  function drawSettlements(ctx, map, state, mode, size, margin, onlyKind) {
    if (!state.showSettlements || !map.settlements) return;
    for (const s of map.settlements) {
      if (onlyKind && s.kind !== onlyKind) continue;
      ctx.save();
      const isCity = s.kind === 'city';
      // Подсветка плитки города и городская стена по периметру.
      if (isCity) {
        const set = new Set(s.cells);
        ctx.fillStyle = 'rgba(240,226,198,0.78)';
        for (const i of s.cells) {
          const c = i % map.W, r = (i / map.W) | 0;
          polyPath(ctx, U.cellPolygon(c, r, mode, size, margin)); ctx.fill();
        }
        ctx.strokeStyle = '#4a3524';
        ctx.lineWidth = Math.max(1.4, size * 0.1);
        ctx.lineJoin = 'round';
        for (const i of s.cells) {
          const c = i % map.W, r = (i / map.W) | 0;
          const pts = U.cellPolygon(c, r, mode, size, margin);
          const nbrs = U.neighbors(c, r, map.W, map.H, mode, false);
          for (let k = 0; k < pts.length; k++) {
            const p = pts[k], q = pts[(k + 1) % pts.length];
            const mx = (p[0] + q[0]) / 2, my = (p[1] + q[1]) / 2;
            let near = -1, nearD = Infinity;
            for (const n of nbrs) {
              const ni = n[1] * map.W + n[0];
              if (!set.has(ni)) continue;
              const nc = U.cellCenter(n[0], n[1], mode, size, margin);
              const dd = (nc.x - mx) * (nc.x - mx) + (nc.y - my) * (nc.y - my);
              if (dd < nearD) { nearD = dd; near = ni; }
            }
            if (near < 0) { ctx.beginPath(); ctx.moveTo(p[0], p[1]); ctx.lineTo(q[0], q[1]); ctx.stroke(); }
          }
        }
      }
      // Домики в каждой клетке поселения.
      s.cells.forEach((i, k) => {
        const c = i % map.W, r = (i / map.W) | 0;
        const ctr = U.cellCenter(c, r, mode, size, margin);
        const a = h(c, r, 404), b = h(c, r, 505), d = h(c, r, 606);
        const roofCity = ['#b5482f', '#8e3523', '#a35a2c', '#7d3a2a', '#9c4a36', '#6f4a3a'];
        const dead = !isCity && !!s.abandoned;
        // Заброшенная деревня: выцветшие серо-бурые крыши и стены.
        // У сожжённой/заброшенной деревни крыши и стены пепельно-серые — без тёплых охристых тонов.
        const roofVillage = dead
          ? ['#6e6a65', '#5f5b56', '#7b7772', '#565350', '#84807b']
          : ['#c79a3e', '#a8762f', '#b98b3a', '#8f6a2e', '#d0a94e', '#9c7a3c'];
        const wallCity = ['#efe0c4', '#e6d6ba', '#e9d8b8', '#f1e4cc', '#dccaa6'];
        const wallVillage = dead
          ? ['#a39e96', '#948f88', '#b0aba3', '#8a857e']
          : ['#f3e6cc', '#ecdcbc', '#e8d5b2', '#f5ead4'];
        if (isCity) {
          // Город — замок: стена с зубцами, две башни с шатрами и ворота.
          // В главной клетке — донжон с флагом.
          const roof = roofCity[(h(c + k * 3, r - k * 5, 707) * roofCity.length) | 0];
          const wall = wallCity[(h(c - k * 2, r + k * 4, 808) * wallCity.length) | 0];
          drawCastle(ctx, ctr.x, ctr.y + size * 0.05, size * (size >= 20 ? 0.92 : 0.86), roof, wall, k === 0, k === 0 ? '#c9a227' : null);
        } else {
          // Деревня: пара-тройка домиков с соломенными крышами; изредка мельница.
          // У заброшенной деревни мельницы нет, окна не горят, а поверх домов - трещины.
          const mill = !dead && k === 0 && d > 0.55;
          const n = size >= 20 ? 3 : 2;
          for (let t = 0; t < n; t++) {
            const ang = a * 6.28 + t * 2.3;
            const rad = size * 0.2;
            const px = ctr.x + Math.cos(ang) * rad - (mill ? size * 0.1 : 0);
            const py = ctr.y + Math.sin(ang) * rad * 0.85 + size * 0.08;
            const variant = t === 0 ? (b > 0.7 ? 2 : 0) : (b < 0.25 ? 3 : (b > 0.55 ? 1 : 0));
            const roof = roofVillage[(h(c + t * 5, r - t * 3, 717) * roofVillage.length) | 0];
            const wall = wallVillage[(h(c - t * 4, r + t * 2, 818) * wallVillage.length) | 0];
            drawHouse(ctx, px, py, size * (0.2 + d * 0.05), size * (0.24 + b * 0.05), roof, wall, variant, !dead && h(c + t, r - t, 919) > 0.5);
            if (dead) {
              // Трещина на доме: тёмная ломаная поперёк стены.
              ctx.strokeStyle = 'rgba(40,30,22,0.6)';
              ctx.lineWidth = Math.max(0.7, size * 0.03);
              ctx.beginPath();
              ctx.moveTo(px - size * 0.06, py - size * 0.02);
              ctx.lineTo(px + size * 0.01, py + size * 0.06);
              ctx.lineTo(px - size * 0.03, py + size * 0.14);
              ctx.stroke();
            }
          }
          if (mill) drawWindmill(ctx, ctr.x + size * 0.2, ctr.y - size * 0.02, size * 0.62, a);
          if (dead) {
            // Поваленное бревно и сухая трава у околицы.
            ctx.strokeStyle = 'rgba(70,52,34,0.75)';
            ctx.lineWidth = Math.max(1, size * 0.05);
            ctx.beginPath();
            ctx.moveTo(ctr.x - size * 0.26, ctr.y + size * 0.3);
            ctx.lineTo(ctr.x + size * 0.02, ctr.y + size * 0.24);
            ctx.stroke();
          }
        }
      });
      ctx.restore();
    }
  }

  /* ---------- Дороги (тракты между поселениями) ---------- */
  // Тракт рисуется по центрам клеток и обрывается на границе клетки поселения:
  // у города — упирается в городскую стену, у деревни — заканчивается у околицы.
  function drawRoads(ctx, map, state, mode, size, margin) {
    if (!state.showRoads || !map.roads || !map.roads.length) return;
    const W = map.W;
    ctx.save();
    ctx.lineJoin = 'round';
    ctx.lineCap = 'round';
    const traces = [];
    for (const road of map.roads) {
      const cs = road.cells;
      if (!cs || cs.length < 2) continue;
      const pts = [];
      const centers = [];
      for (const i of cs) centers.push(U.cellCenter(i % W, (i / W) | 0, mode, size, margin));
      for (let k = 0; k < centers.length; k++) {
        const ctr = centers[k];
        let p = ctr;
        if (k === 0 || k === centers.length - 1) {
          // Концы тракта: отступаем от центра крайней клетки к её стене/околице.
          // У города (или если путь длиннее одной клетки) — к середине грани,
          // а у короткого подъезда к деревне — не доходя до домика (0.42).
          const other = k === 0 ? centers[1] : centers[centers.length - 2];
          const poly = U.cellPolygon(cs[k] % W, (cs[k] / W) | 0, mode, size, margin);
          const edge = edgePointToward(poly, ctr, other);
          const cut = (road.kind === 'village' && cs.length <= 3) ? 0.42 : 0.6;
          p = { x: ctr.x + (edge.x - ctr.x) * cut, y: ctr.y + (edge.y - ctr.y) * cut };
        }
        pts.push(p);
      }
      traces.push(pts);
    }
    const stroke = (width, style) => {
      ctx.strokeStyle = style;
      ctx.lineWidth = width;
      for (const pts of traces) {
        ctx.beginPath();
        ctx.moveTo(pts[0].x, pts[0].y);
        for (let k = 1; k < pts.length; k++) ctx.lineTo(pts[k].x, pts[k].y);
        ctx.stroke();
      }
    };
    // Тёмная обводка + светлая «насыпь» + тонкая прерывистая колея.
    stroke(Math.max(2.4, size * 0.2), 'rgba(74,48,24,0.86)');
    stroke(Math.max(1.2, size * 0.11), '#f0d49a');
    if (size >= 20) {
      ctx.setLineDash([Math.max(1.5, size * 0.13), Math.max(1.5, size * 0.13)]);
      stroke(Math.max(0.9, size * 0.045), 'rgba(110,72,32,0.78)');
      ctx.setLineDash([]);
    }
    ctx.restore();
  }

  /* ---------- Названия земель, компас, масштаб ---------- */
  function drawLabels(ctx, map, state, mode, size, margin) {
    if (!state.showLabels || !map.islands) return;
    const fs = U.clamp(size * 0.95, 12, 24);
    ctx.save();
    ctx.font = `italic 700 ${Math.round(fs)}px ${FONT_SERIF}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const placed = [];
    // Крупные острова подписываем первыми: у них больше шансов найти свободное место.
    const order = map.islands.slice().sort((a, b) => b.count - a.count);
    for (const isl of order) {
      if (isl.count < 6) continue;
      const ctr = U.cellCenter(isl.center.c, isl.center.r, mode, size, margin);
      let x = ctr.x, y = ctr.y;
      // Ищем внутри острова клетку без гор и леса, ближе к центру.
      let best = null, bestScore = -Infinity;
      for (const i of isl.cells) {
        const c = i % map.W, r = (i / map.W) | 0;
        const t = T.BY_ID[map.terrain[i]];
        if (t.water || t.key === 'mountains' || t.key === 'forest' || t.key === 'jungle' || t.key === 'swamp') continue;
        const score = -Math.hypot(c - isl.center.c, r - isl.center.r);
        if (score > bestScore) { bestScore = score; best = [c, r]; }
      }
      if (best) { const p = U.cellCenter(best[0], best[1], mode, size, margin); x = p.x; y = p.y; }
      const w = ctx.measureText(isl.name).width;
      let box = null;
      for (let k = 0; k < 9; k++) {
        const off = k === 0 ? [0, 0] : [[0, -fs * 1.3], [0, fs * 1.3], [0, -fs * 2.6], [0, fs * 2.6]][k - 1] || [0, 0];
        const bx = x + off[0], by = y + off[1];
        const cand = { x: bx, y: by, x0: bx - w / 2 - 4, x1: bx + w / 2 + 4, y0: by - fs * 0.72, y1: by + fs * 0.72 };
        if (!placed.some(p => !(cand.x1 < p.x0 || cand.x0 > p.x1 || cand.y1 < p.y0 || cand.y0 > p.y1))) { box = cand; break; }
      }
      if (!box) box = { x, y, x0: x - w / 2 - 4, x1: x + w / 2 + 4, y0: y - fs * 0.72, y1: y + fs * 0.72 };
      placed.push(box);
      // Подложка-«свиток»
      const padX = 6, padY = fs * 0.22;
      ctx.fillStyle = 'rgba(250,241,222,0.86)';
      ctx.strokeStyle = 'rgba(60,44,24,0.55)';
      ctx.lineWidth = Math.max(1, fs * 0.07);
      roundRect(ctx, box.x0, box.y - fs * 0.62 - padY, box.x1 - box.x0, fs * 1.24 + padY * 2, fs * 0.42);
      ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#2a2018';
      ctx.fillText(isl.name, box.x, box.y + fs * 0.04);
    }
    ctx.restore();
  }

  /* Подписи городов и деревень: рисуются после названий земель.
     Города — тёмной плашкой с золотистым текстом, деревни — светлой
     «пергаментной» плашкой с тёмным текстом, чуть меньшего размера. */
  function drawSettlementLabels(ctx, map, state, mode, size, margin) {
    if (!state.showSettlements || !state.showLabels || !map.settlements || size < 16) return;
    const cs = U.clamp(size * 0.58, 11, 15);
    const vs = Math.round(U.clamp(size * 0.5, 10, 12.5));
    const placed = [];
    ctx.save();
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const overlaps = (cand) => placed.some(p => !(cand.x1 < p.x0 || cand.x0 > p.x1 || cand.y1 < p.y0 || cand.y0 > p.y1));
    const canvasH = U.canvasSize(map.W, map.H, mode, size, margin).height;
    const labelFor = (s, fs) => {
      let sx = 0, sy = 0;
      for (const i of s.cells) {
        const ctr = U.cellCenter(i % map.W, (i / map.W) | 0, mode, size, margin);
        sx += ctr.x; sy += ctr.y;
      }
      sx /= s.cells.length; sy /= s.cells.length;
      ctx.font = `700 ${fs}px ${FONT_SANS}`;
      const tw = ctx.measureText(s.name).width;
      const city = s.kind === 'city';
      // У деревни слева в плашке — место под «соломенную» точку.
      const padL = city ? 7 : 14, padR = city ? 7 : 7;
      const w = tw + padL + padR;
      const base = sy - size * (city ? 0.72 : 0.62) - fs * 0.5;
      // Сначала пробуем над поселением, затем под ним и по бокам — чтобы
      // подпись не наезжала на дома, дороги и соседние плашки.
      const steps = city
        ? [0, -fs * 1.6, fs * 1.5, -fs * 3.2, fs * 3]
        : [0, fs * 1.6, -fs * 1.6, fs * 3.2, -fs * 3.2, fs * 4.8, -fs * 4.8];
      for (let k = 0; k < steps.length; k++) {
        const y = base + steps[k];
        if (y - fs * 0.8 < margin * 0.5 || y + fs * 0.8 > canvasH - margin * 0.5) continue;
        const cand = { x0: sx - w / 2, x1: sx + w / 2, y0: y - fs * 0.78, y1: y + fs * 0.78, x: sx, padL, padR, y };
        if (!overlaps(cand)) return cand;
      }
      return null;
    };
    // Сначала города (самые крупные), затем деревни: у городов приоритет за лучшие места.
    const cities = map.settlements.filter(s => s.kind === 'city').sort((a, b) => b.size - a.size);
    const villages = map.settlements.filter(s => s.kind === 'village').sort((a, b) => a.r - b.r || a.c - b.c);
    for (const s of cities) {
      const box = labelFor(s, cs);
      if (!box) continue;
      placed.push({ x0: box.x0 - 2, x1: box.x1 + 2, y0: box.y0 - 2, y1: box.y1 + 2 });
      ctx.font = `700 ${cs}px ${FONT_SANS}`;
      roundRect(ctx, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0, 5);
      ctx.fillStyle = 'rgba(60,36,22,0.9)';
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,224,170,0.55)';
      ctx.lineWidth = 1;
      ctx.stroke();
      ctx.fillStyle = '#ffe9c4';
      ctx.fillText(s.name, box.x, box.y + cs * 0.04);
    }
    for (const s of villages) {
      const box = labelFor(s, vs);
      if (!box) continue;
      placed.push({ x0: box.x0 - 2, x1: box.x1 + 2, y0: box.y0 - 2, y1: box.y1 + 2 });
      ctx.font = `700 ${vs}px ${FONT_SANS}`;
      roundRect(ctx, box.x0, box.y0, box.x1 - box.x0, box.y1 - box.y0, 4);
      const deadV = !!s.abandoned;
      ctx.fillStyle = deadV ? 'rgba(214,206,192,0.93)' : 'rgba(252,243,222,0.93)';
      ctx.fill();
      ctx.strokeStyle = deadV ? 'rgba(92,84,74,0.9)' : 'rgba(122,82,38,0.8)';
      ctx.lineWidth = 1;
      ctx.stroke();
      // Маленькая «соломенная» метка слева от названия — отличает деревню от города.
      // У заброшенной метка серая, а название приглушённое.
      ctx.fillStyle = deadV ? '#7d7468' : '#c08a2e';
      ctx.beginPath();
      ctx.arc(box.x0 + 7.5, box.y, 2.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = deadV ? '#4a4238' : '#3d2a14';
      ctx.fillText(s.name, box.x + (box.padL - box.padR) / 2, box.y + vs * 0.04);
    }
    ctx.restore();
  }

  /* ---------- Имена городов и деревень (список под легендой) ---------- */
  R.listSettlements = function (map) {
    if (!map || !map.settlements || !map.settlements.length) return '<p class="hint">На этой карте поселений нет.</p>';
    const rows = map.settlements.map(s => {
      const isl = s.island >= 0 && map.islands ? map.islands[s.island] : null;
      const note = s.kind === 'city' ? `Город · ${s.size} кл.` : (s.abandoned ? 'Заброшенная деревня' : 'Деревня');
      const cls = s.abandoned ? 'st-abandoned' : `st-${s.kind}`;
      return `<li class="${cls}" title="${escapeHtml(note + (isl ? ' · ' + isl.name : ''))}"><span class="st-mark" aria-hidden="true"></span><b>${escapeHtml(s.name)}</b><small>${note}${isl ? ' · ' + escapeHtml(isl.name) : ''}</small></li>`;
    }).join('');
    return `<ul class="settle-list">${rows}</ul>`;
  };

  function escapeHtml(s) {
    return String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  }

  function roundRect(ctx, x, y, w, h, r) {
    r = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.arcTo(x + w, y, x + w, y + h, r);
    ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r);
    ctx.arcTo(x, y, x + w, y, r);
    ctx.closePath();
  }

  function drawCompass(ctx, W, H, size, margin) {
    const r = U.clamp(size * 1.7, 26, 52);
    const cx = W - margin - r - 10, cy = margin + r + 10;
    ctx.save();
    ctx.translate(cx, cy);
    ctx.fillStyle = 'rgba(250,243,228,0.88)';
    ctx.strokeStyle = 'rgba(40,30,18,0.7)';
    ctx.lineWidth = Math.max(1.2, r * 0.05);
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, 0, r * 0.78, 0, Math.PI * 2); ctx.stroke();
    for (let k = 0; k < 16; k++) {
      const a = k * Math.PI / 8;
      const r0 = k % 4 === 0 ? r * 0.78 : r * 0.88;
      ctx.beginPath();
      ctx.moveTo(Math.cos(a) * r0, Math.sin(a) * r0);
      ctx.lineTo(Math.cos(a) * r, Math.sin(a) * r);
      ctx.stroke();
    }
    // Стрелка севера (чуть повёрнута — «старинный» вид)
    const rot = -0.12;
    ctx.rotate(rot);
    ctx.fillStyle = '#b84a32';
    ctx.beginPath(); ctx.moveTo(0, -r * 0.7); ctx.lineTo(r * 0.2, 0); ctx.lineTo(-r * 0.2, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#2b3a48';
    ctx.beginPath(); ctx.moveTo(0, r * 0.7); ctx.lineTo(r * 0.2, 0); ctx.lineTo(-r * 0.2, 0); ctx.closePath(); ctx.fill();
    ctx.fillStyle = '#fff8ea';
    ctx.beginPath(); ctx.arc(0, 0, r * 0.07, 0, Math.PI * 2); ctx.fill();
    ctx.rotate(-rot);
    ctx.fillStyle = '#2a2018';
    ctx.font = `800 ${Math.round(r * 0.36)}px ${FONT_SERIF}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('С', 0, -r * 1.22);
    ctx.restore();
  }

  function drawScale(ctx, map, state, size, margin, W, H) {
    const px = size;
    const cm = state.cellMeters || 1;
    const target = Math.min(px * 6, Math.max(60, W * 0.2));
    const cells = Math.max(1, Math.round(target / px));
    const len = cells * px;
    const x = margin + 12, y = H - margin - 16;
    const label = cells === 1 ? `1 клетка = ${U.formatNumber(cm, cm % 1 ? 1 : 0)} км` :
      `${cells} кл. = ${U.formatNumber(cells * cm, (cells * cm) % 1 ? 1 : 0)} км`;
    ctx.save();
    ctx.font = `700 ${Math.round(U.clamp(size * 0.55, 10, 13))}px ${FONT_SANS}`;
    const tw = ctx.measureText(label).width + 14;
    const bh = 26;
    ctx.fillStyle = 'rgba(250,243,228,0.88)';
    ctx.strokeStyle = 'rgba(40,30,18,0.6)';
    ctx.lineWidth = 1;
    roundRect(ctx, x - 8, y - bh / 2, Math.max(len, tw) + 18, bh + 10, 8);
    ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#2a2018';
    ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
    ctx.fillText(label, x, y - 4);
    ctx.fillStyle = '#2a2018';
    ctx.fillRect(x, y + 8, len, 3);
    ctx.fillRect(x, y + 4, 2, 11);
    ctx.fillRect(x + len - 2, y + 4, 2, 11);
    ctx.restore();
  }

  function drawFrame(ctx, W, H, margin) {
    ctx.save();
    // Внутренняя рамка карты, отступающая от края клеток
    const inset = Math.max(5, margin * 0.34);
    ctx.strokeStyle = 'rgba(60,44,24,0.75)';
    ctx.lineWidth = 2;
    ctx.strokeRect(inset, inset, W - inset * 2, H - inset * 2);
    ctx.strokeStyle = 'rgba(250,241,222,0.65)';
    ctx.lineWidth = 1;
    ctx.strokeRect(inset + 3, inset + 3, W - inset * 2 - 6, H - inset * 2 - 6);
    ctx.restore();
  }

  /* ---------- Главная функция отрисовки ---------- */
  R.draw = function (ctx, map, state) {
    const mode = state.gridMode;
    const size = state.cellSize;
    const dims = U.canvasSize(map.W, map.H, mode, size, 24);
    const { width: W, height: H, margin } = dims;
    const seed = map.seed;

    ctx.save();
    ctx.clearRect(0, 0, W, H);
    // Фон-пергамент
    const bg = ctx.createLinearGradient(0, 0, W, H);
    bg.addColorStop(0, '#e9dcc2'); bg.addColorStop(0.5, '#f1e6d0'); bg.addColorStop(1, '#e2d3b6');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(120,90,50,0.05)';
    for (let k = 0; k < 26; k++) {
      const x = U.hash2(k, 3, seed) * W, y = U.hash2(k, 9, seed) * H;
      const rr = 20 + U.hash2(k, 17, seed) * 90;
      ctx.beginPath(); ctx.arc(x, y, rr, 0, Math.PI * 2); ctx.fill();
    }

    fillCells(ctx, map, mode, size, margin, seed);
    drawSpeckle(ctx, map, mode, size, margin, seed, W, H);
    drawDetails(ctx, map, mode, size, margin);
    drawRivers(ctx, map, mode, size, margin);
    drawCoastline(ctx, map, mode, size, margin);
    if (state.showGrid) drawGrid(ctx, map, mode, size, margin);
    if (state.showWrecks) drawWrecks(ctx, map, state.marks, mode, size, margin);
    drawFeatures(ctx, map, state, mode, size, margin);
    drawSettlements(ctx, map, state, mode, size, margin, 'city');
    drawRoads(ctx, map, state, mode, size, margin);
    drawSettlements(ctx, map, state, mode, size, margin, 'village');
    drawRouteCells(ctx, map, state, mode, size, margin);
    drawRouteLine(ctx, map, state, mode, size, margin);
    if (state.showNumbers) drawNumbers(ctx, map, state, mode, size, margin);
    if (state.showCoords) drawCoords(ctx, map, state, mode, size, margin);
    drawEndpoints(ctx, map, state, mode, size, margin);
    drawLabels(ctx, map, state, mode, size, margin);
    drawSettlementLabels(ctx, map, state, mode, size, margin);
    drawFrame(ctx, W, H, margin);
    if (state.showCompass) {
      drawCompass(ctx, W, H, size, margin);
      if (state.showScale) drawScale(ctx, map, state, size, margin, W, H);
    }
    ctx.restore();
    return dims;
  };

  /* Стоимость входа в клетку: цифра с обводкой, чтобы читалась на любом фоне. */
  function drawNumbers(ctx, map, state, mode, size, margin) {
    const fs = Math.max(9, Math.min(16, size * 0.44));
    ctx.save();
    ctx.font = `800 ${Math.round(fs)}px ${FONT_SANS}`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const W = map.W, H = map.H;
    for (let r = 0; r < H; r++) {
      for (let c = 0; c < W; c++) {
        const i = r * W + c;
        if (map.settlementOf && map.settlementOf[i] >= 0) continue; // клетки городов и деревень заняты застройкой
        const t = T.BY_ID[map.terrain[i]];
        const ctr = U.cellCenter(c, r, mode, size, margin);
        const val = t.cost;
        // На воде цифры чуть приглушены, чтобы не рябило, но цена входа видна везде.
        ctx.globalAlpha = t.water ? 0.78 : 1;
        ctx.lineWidth = Math.max(2, fs * 0.32);
        ctx.strokeStyle = 'rgba(20,30,38,0.72)';
        ctx.strokeText(String(val), ctr.x, ctr.y + fs * 0.04);
        ctx.fillStyle = '#fff8e6';
        ctx.fillText(String(val), ctr.x, ctr.y + fs * 0.04);
      }
    }
    ctx.restore();
  }

  function drawCoords(ctx, map, state, mode, size, margin) {
    if (size < 22) return;
    const fs = Math.max(8, size * 0.26);
    ctx.save();
    ctx.font = `600 ${Math.round(fs)}px ${FONT_SANS}`;
    ctx.textAlign = 'left'; ctx.textBaseline = 'top';
    ctx.lineWidth = 2.4;
    ctx.strokeStyle = 'rgba(20,30,38,0.55)';
    ctx.fillStyle = 'rgba(255,248,230,0.92)';
    for (let r = 0; r < map.H; r++) for (let c = 0; c < map.W; c++) {
      const ctr = U.cellCenter(c, r, mode, size, margin);
      const label = `${String.fromCharCode(65 + (c % 26))}${c >= 26 ? Math.floor(c / 26) + 1 : ''}${r + 1}`;
      const x = ctr.x - size * 0.42, y = ctr.y - size * 0.44;
      ctx.strokeText(label, x, y);
      ctx.fillText(label, x, y);
    }
    ctx.restore();
  }

  /* ---------- Экспорт PNG и CSV ---------- */
  R.toPNG = function (map, state) {
    // Для печати: без пинов маршрута и предпросмотра; номера стоимости и координаты — как включено в слоях.
    const exportState = Object.assign({}, state, { start: null, goal: null, route: null, preview: null });
    const dims = U.canvasSize(map.W, map.H, state.gridMode, state.cellSize, 24);
    const cv = document.createElement('canvas');
    cv.width = dims.width; cv.height = dims.height;
    const ctx = cv.getContext('2d');
    R.draw(ctx, map, exportState);
    return cv.toDataURL('image/png');
  };

  R.toCSV = function (map, state) {
    const rows = ['col,row,x,y,terrain,terrain_ru,cost,water,island_id,island_name,elevation,special,settlement_kind,settlement_name,road'];
    const special = new Map();
    (map.features || []).forEach(f => special.set(f.r * map.W + f.c, f.type));
    const roadOf = map.roadOf || null;
    for (let r = 0; r < map.H; r++) for (let c = 0; c < map.W; c++) {
      const i = r * map.W + c;
      const t = T.BY_ID[map.terrain[i]];
      const iid = map.islandOf[i];
      const name = iid >= 0 ? map.islands[iid].name : '';
      const sid = map.settlementOf ? map.settlementOf[i] : -1;
      const st = sid >= 0 && map.settlements ? map.settlements[sid] : null;
      rows.push([c + 1, r + 1, c, r, t.key, t.name, t.cost, t.water ? 1 : 0, iid, `"${name.replace(/"/g, '""')}"`, map.elev[i].toFixed(2), special.get(i) || '',
        st ? (st.abandoned ? 'abandoned' : st.kind) : '', st ? `"${String(st.name).replace(/"/g, '""')}"` : '', roadOf && roadOf[i] ? 1 : 0].join(','));
    }
    return '\uFEFF' + rows.join('\r\n');
  };

})(typeof window !== 'undefined' ? window : globalThis);
