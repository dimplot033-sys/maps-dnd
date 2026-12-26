/* Типы местности, их стоимость и оформление. */
(function (root) {
  'use strict';

  const TERRAIN = [
    { id: 0,  key: 'deep',      name: 'Глубина',  cost: 4, water: true,  color: '#123a58', ink: '#d7e6ee' },
    { id: 1,  key: 'sea',       name: 'Море',     cost: 3, water: true,  color: '#236a92', ink: '#d7e6ee' },
    { id: 2,  key: 'shoal',     name: 'Отмель',   cost: 2, water: true,  color: '#48a9bd', ink: '#f2fbfa' },
    { id: 3,  key: 'beach',     name: 'Пляж',     cost: 1, water: false, color: '#f6dc98', ink: '#4b3a1c' },
    { id: 4,  key: 'plains',    name: 'Равнины',  cost: 1, water: false, color: '#9fcc66', ink: '#26381a' },
    { id: 5,  key: 'steppe',    name: 'Степь',    cost: 1, water: false, color: '#e3c56b', ink: '#4a3d15' },
    { id: 6,  key: 'forest',    name: 'Лес',      cost: 2, water: false, color: '#4f9a57', ink: '#10240f' },
    { id: 7,  key: 'hills',     name: 'Холмы',    cost: 2, water: false, color: '#c3a35e', ink: '#33290f' },
    { id: 8,  key: 'mountains', name: 'Горы',     cost: 4, water: false, color: '#a5978b', ink: '#ffffff' },
    { id: 9,  key: 'swamp',     name: 'Болото',   cost: 3, water: false, color: '#6f9a76', ink: '#10240f' },
    { id: 10, key: 'jungle',    name: 'Джунгли',  cost: 3, water: false, color: '#2a8a5a', ink: '#f0fff5' }
  ];

  const BY_KEY = {};
  const BY_ID = [];
  TERRAIN.forEach((t, i) => { BY_KEY[t.key] = t; BY_ID[t.id] = t; });

  /* Названия земель: слоговая генерация на основе seed */
  const SYL_A = ['Аль', 'Бел', 'Вал', 'Верх', 'Вол', 'Гор', 'Дол', 'Дра', 'Жар', 'Зор', 'Ир', 'Кор', 'Лан', 'Лес', 'Луг', 'Мор', 'Нор', 'Ост', 'Пел', 'Рон', 'Сар', 'Тир', 'Фал', 'Хал', 'Эль', 'Яр', 'Вин', 'Гри', 'Кер', 'Мир', 'Сол', 'Тан', 'Ур'];
  const SYL_B = ['до', 'го', 'ма', 'ни', 'ра', 'са', 'та', 'ва', 'ли', 'ре', 'ми', 'но', 'ка', 'ри', 'те', 'лу', 'зе', 'фе'];
  const SYL_C = ['рия', 'ния', 'лия', 'рия', 'сия', 'дия', 'мия', 'рия', 'нь', 'р', 'ст', 'гард', 'хейм', 'ленд', 'мар', 'вар', 'тор', 'рис'];
  const ADJ = ['Великий', 'Забытый', 'Тихий', 'Грозовой', 'Дальний', 'Древний', 'Светлый', 'Тёмный', 'Солёный', 'Туманный', 'Свободный', 'Последний', 'Северный', 'Южный', 'Западный', 'Восточный'];
  const LAND = ['берег', 'мыс', 'предел', 'рубеж', 'край', 'форпост'];

  function makeName(rng, used) {
    for (let attempt = 0; attempt < 30; attempt++) {
      let name;
      const roll = rng();
      if (roll < 0.55) name = rng.pick(SYL_A) + rng.pick(SYL_B) + rng.pick(SYL_C);
      else if (roll < 0.85) name = rng.pick(ADJ) + ' ' + rng.pick(LAND);
      else name = rng.pick(SYL_A) + rng.pick(SYL_C);
      name = name.charAt(0).toUpperCase() + name.slice(1);
      if (!used.has(name)) { used.add(name); return name; }
    }
    let n = 1, base = rng.pick(SYL_A) + rng.pick(SYL_C);
    while (used.has(base + ' ' + n)) n++;
    name = base + ' ' + n;
    used.add(name);
    return name;
  }

  /* Названия деревень: короткие «народные» имена по местности —
     Дубрава, Камнегорка, Топь, Прибрежка, Полянка, Заречка — иногда с
     уточняющим прилагательным (Верхняя, Старая, Тихая…). */
  const VILLAGE_BY_TERRAIN = {
    forest:  ['Дубрава', 'Березовка', 'Боровица', 'Лесногорка', 'Чащобка', 'Зеленодолка', 'Ольховка', 'Малиновка'],
    jungle:  ['Лиановка', 'Терновница', 'Гущеборка', 'Пальмовка', 'Бамбуковка', 'Ягодница', 'Тенистая'],
    hills:   ['Крутоярка', 'Ветрогорка', 'Каменка', 'Курганка', 'Ярок', 'Холмогорка', 'Кремневица'],
    mountains: ['Камнегорка', 'Скалица', 'Кремневка', 'Крутоярка', 'Каменка', 'Горностайка'],
    swamp:   ['Топь', 'Трясина', 'Кочкарка', 'Моховица', 'Рогозовка', 'Тихоболотка', 'Кувшинка'],
    beach:   ['Прибрежка', 'Песошня', 'Солянка', 'Чайкина', 'Волнорезка', 'Ракушечница'],
    plains:  ['Полянка', 'Луговица', 'Хлебородка', 'Ржаница', 'Клеверка', 'Васильковка', 'Ромашкина', 'Колосовка'],
    steppe:  ['Ковыльница', 'Ветродуйка', 'Полынка', 'Курганка', 'Степнянка', 'Тюльпановка', 'Зерновка']
  };
  const VILLAGE_BEACH = ['Прибрежка', 'Песошня', 'Солянка', 'Чайкина', 'Волнорезка', 'Ракушечница', 'Затоновка', 'Перевозка'];
  const VILLAGE_COMMON = ['Заречка', 'Бродовка', 'Ключевица', 'Ручьевка', 'Тиховодка', 'Светлая', 'Дальняя', 'Родниковая', 'Медовая', 'Сосновка'];
  const VILLAGE_RIVER = ['Заречка', 'Бродовка', 'Ключевица', 'Ручьевка', 'Тиховодка', 'Затоновка', 'Перевозка'];
  const VILLAGE_PREFIX = ['Верхняя', 'Нижняя', 'Старая', 'Новая', 'Дальняя', 'Тихая', 'Красная', 'Большая', 'Малая', 'Светлая', 'Лесная', 'Заречная'];

  function makeVillageName(rng, used, opts) {
    opts = opts || {};
    const pool = [];
    const push = (arr) => { if (arr) for (const n of arr) pool.push(n); };
    // Сначала самое характерное для места: река → биом → близость воды → общие.
    if (opts.river) push(VILLAGE_RIVER);
    if (opts.terrain && VILLAGE_BY_TERRAIN[opts.terrain]) push(VILLAGE_BY_TERRAIN[opts.terrain]);
    if (opts.nearWater) push(VILLAGE_BEACH);
    const nCommon = Math.max(2, Math.round(pool.length * 0.25));
    for (let k = 0; k < nCommon; k++) pool.push(VILLAGE_COMMON[Math.floor(rng() * VILLAGE_COMMON.length)]);
    // Взвешенный выбор: первые (самые подходящие) имена выпадают чаще.
    const pickName = () => {
      const roll = rng();
      const idx = Math.min(pool.length - 1, Math.floor(Math.pow(roll, 1.7) * pool.length));
      return pool[idx];
    };
    const variant = (name) => {
      // Прилагательное уже согласовано с существительным, поэтому просто добавляем уточнение.
      if (rng() < 0.42) return rng.pick(VILLAGE_PREFIX) + ' ' + name;
      return name;
    };
    for (let attempt = 0; attempt < 40; attempt++) {
      const name = variant(pickName());
      if (!used.has(name)) { used.add(name); return name; }
    }
    // Все варианты заняты — добавляем римскую цифру, чтобы имя осталось уникальным.
    const base = rng.pick(pool);
    const numerals = ['II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X'];
    for (const n of numerals) {
      const name = base + ' ' + n;
      if (!used.has(name)) { used.add(name); return name; }
    }
    let k = 2;
    while (used.has(base + ' ' + k)) k++;
    used.add(base + ' ' + k);
    return base + ' ' + k;
  }

  root.MapTerrain = { TERRAIN, BY_KEY, BY_ID, makeName, makeVillageName };
  if (typeof module !== 'undefined' && module.exports) module.exports = root.MapTerrain;
})(typeof window !== 'undefined' ? window : globalThis);
