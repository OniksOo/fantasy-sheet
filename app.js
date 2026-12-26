// Интерфейс: состояние персонажа, отрисовка и сохранения.
(() => {
'use strict';
const R = Rules;
const E = Effects;

const SAVE_PREFIX = 'fantasy.char.'; // сохранённые персонажи в памяти браузера
const DRAFT_KEY = 'fantasy.draft';   // автосохранение открытого листа
const SLOTS = ['skills', 'professions'];  // число полей задаётся уровнем
const EFFECT_LISTS = ['skills', 'professions', 'racial', 'aspect', 'inventory']; // их текст даёт бонусы
const GENITIVE = { 'Сила': 'силы', 'Ловкость': 'ловкости', 'Интеллект': 'интеллекта', 'Мудрость': 'мудрости', 'Харизма': 'харизмы', 'Телосложение': 'телосложения' };

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

// весь пользовательский текст попадает на страницу только через textContent / value
function el(tag, props = {}, ...children) {
  const node = document.createElement(tag);
  const { value, ...rest } = props;
  for (const [key, v] of Object.entries(rest)) {
    if (key.startsWith('on')) node.addEventListener(key.slice(2), v);
    else if (key in node) node[key] = v;
    else node.setAttribute(key, v);
  }
  node.append(...children.filter(Boolean));
  if (value !== undefined) node.value = value;
  return node;
}

const byStat = (value) => Object.fromEntries(R.STATS.map((s) => [s, value]));

function newCharacter() {
  return {
    name: '', class: '', race: '', alignment: null, height: 0,
    level: 1, level_mods: [], // [мод. ТЕЛ, мод. ИНТ] для уровней 2+
    difficulty: 'Нормальный',
    points: byStat(0),
    hp_lost: 0, mana_spent: 0,
    hex_base: 4, hex_main: 'Ловкость', hex_spent: 0, dashed: false, free_hands: true,
    coins: 2,
    skills: [], professions: [], racial: [], deity: [], aspect: [], inventory: [],
    fist_stat: 'Сила', armor_mod: 0, use_armor: true,
    weapons: [], hidden_weapons: [], weapon_settings: {}, had_weapons: false,
  };
}

// проверяет загруженные данные; понимает и сохранения прошлых версий
function normalize(data) {
  if (!data || typeof data !== 'object' || !data.points || typeof data.points !== 'object') {
    throw new Error('это не лист персонажа');
  }
  const c = newCharacter();
  const int = (v, fallback = 0) => (Number.isFinite(v) ? Math.trunc(v) : fallback);
  const num = (v) => (Number.isFinite(v) ? Math.max(v, 0) : 0);
  const known = (list) => (Array.isArray(list) ? list : []).filter((n) => Object.hasOwn(WEAPONS, n));
  // раньше у записи были отдельные название и описание
  const entries = (v) => {
    if (typeof v === 'string') return v ? [{ text: v, active: true }] : [];
    return (Array.isArray(v) ? v : []).filter((e) => e && typeof e === 'object').map((e) => ({
      text: [e.title, e.text].filter(Boolean).map(String).join(' - '), active: e.active !== false,
    }));
  };

  for (const key of ['name', 'class', 'race']) if (typeof data[key] === 'string') c[key] = data[key];
  if (Object.hasOwn(R.ALIGNMENTS, data.alignment)) c.alignment = data.alignment;
  if (Object.hasOwn(R.DIFFICULTY, data.difficulty)) c.difficulty = data.difficulty;
  if (Object.hasOwn(R.HEX_THRESHOLDS, data.hex_main)) c.hex_main = data.hex_main;
  c.height = Math.max(int(data.height), 0);
  c.level = Math.min(Math.max(int(data.level, 1), 1), R.MAX_LEVEL);
  c.level_mods = Array.from({ length: c.level - 1 }, (_, i) => {
    const pair = Array.isArray(data.level_mods) ? data.level_mods[i] : null;
    return [int(pair?.[0]), int(pair?.[1])];
  });
  for (const s of R.STATS) c.points[s] = int(data.points[s]);
  c.hp_lost = num(data.hp_lost);
  c.mana_spent = num(data.mana_spent);
  c.hex_spent = num(data.hex_spent);
  c.hex_base = data.hex_base === 5 ? 5 : 4;
  c.coins = Math.max(int(data.coins, 2), 0);
  c.dashed = data.dashed === true;
  c.free_hands = data.free_hands !== false;
  c.had_weapons = data.had_weapons === true;
  for (const key of ['skills', 'professions', 'racial', 'deity', 'aspect', 'inventory']) c[key] = entries(data[key]);
  // очки от стартовых предметов из прошлой версии становятся записью в инвентаре
  const fromItems = R.STATS.map((s) => [s, int(data.items?.[s])]).filter(([, v]) => v)
    .map(([s, v]) => `${R.sign(v)} к ОХ ${GENITIVE[s]}`);
  if (fromItems.length) c.inventory.push({ text: `Стартовые предметы: ${fromItems.join(', ')}`, active: true });
  if (R.STATS.includes(data.fist_stat)) c.fist_stat = data.fist_stat;
  c.armor_mod = int(data.armor_mod);
  c.use_armor = data.use_armor !== false;

  const settings = { ...(data.weapon_settings || {}) };
  c.weapons = known((Array.isArray(data.weapons) ? data.weapons : []).map((item) => {
    if (item && typeof item === 'object') { settings[item.name] = item; return item.name; }
    return item;
  }));
  c.hidden_weapons = known(data.hidden_weapons);
  for (const name of known(Object.keys(settings))) {
    c.weapon_settings[name] = { stat: settings[name]?.stat, two_hands: settings[name]?.two_hands === true };
  }
  return c;
}

// ---------- память браузера ----------
const store = {
  get(key) { try { return localStorage.getItem(key); } catch { return null; } },
  set(key, value) { try { localStorage.setItem(key, value); return true; } catch { return false; } },
  remove(key) { try { localStorage.removeItem(key); } catch { /* память недоступна */ } },
  names() {
    try {
      return Object.keys(localStorage).filter((k) => k.startsWith(SAVE_PREFIX))
        .map((k) => k.slice(SAVE_PREFIX.length)).sort((a, b) => a.localeCompare(b, 'ru'));
    } catch { return []; }
  },
};

let ch = newCharacter();
try { ch = normalize(JSON.parse(store.get(DRAFT_KEY))); } catch { /* черновика нет */ }

// ---------- расчёты по текущему персонажу ----------
const slotCount = (key) => R.levelRewards(ch.level)[key];

// поля навыков и профессий: столько, сколько положено по уровню (лишние хранятся, но не действуют)
function slots(key) {
  const count = slotCount(key);
  while (ch[key].length < count) ch[key].push({ text: '', active: true });
  return ch[key].slice(0, count);
}

const listEntries = (key) => (SLOTS.includes(key) ? slots(key) : ch[key]);

const bonuses = () => E.combine(EFFECT_LISTS.flatMap(listEntries)
  .filter((e) => e.active !== false && e.text.trim()).map((e) => E.parse(e.text)));

function totalStats(b = bonuses()) {
  const total = Object.fromEntries(R.STATS.map((s) => [s, ch.points[s] + b.points[s]]));
  for (const group of E.mergedGroups(b.merge)) {
    const sum = group.reduce((acc, s) => acc + total[s], 0);
    group.forEach((s) => { total[s] = sum; });
  }
  return total;
}

const armorTotal = (b = bonuses()) => Math.max(b.armor + ch.armor_mod, 0);
const fist = (b = bonuses()) => R.fistDamage(totalStats(b), ch.fist_stat, ch.free_hands, b);

function maximums() {
  const b = bonuses();
  const st = totalStats(b);
  return {
    hp: Math.max(R.poolFromPoints(st['Телосложение']) + R.poolFromLevels(ch.level_mods.map((m) => m[0])) + b.hp, 0),
    mana: Math.max(R.poolFromPoints(st['Интеллект']) + R.poolFromLevels(ch.level_mods.map((m) => m[1])) + b.mana, 0),
  };
}

function maxHexes() {
  const b = bonuses();
  const fromStats = Object.values(R.hexBonuses(totalStats(b), ch.hex_main)).reduce((x, y) => x + y, 0);
  return Math.max(ch.hex_base + fromStats + (ch.free_hands ? 1 : 0) + b.hex, 0);
}

const rushHexes = () => (ch.dashed ? Math.floor(maxHexes() / 2) : 0);

function currentMods() {
  const st = totalStats();
  return [R.modifier(st['Телосложение']), R.modifier(st['Интеллект'])];
}

const carriedWeapons = () => [...ch.inventory, ...ch.aspect].flatMap((e) => E.findWeapons(e.text));

// оружие из инвентаря и аспекта плюс добавленное вручную; без оружия и щита - «Без оружия»
function weaponNames() {
  const carried = carriedWeapons();
  const list = [...new Set([...carried.filter((n) => !ch.hidden_weapons.includes(n)), ...ch.weapons])];
  if (!carried.length && !list.includes('Без оружия')) list.unshift('Без оружия');
  return list;
}

// ---------- отрисовка ----------
const effectHints = []; // [запись, элемент «Учтено: ...», название списка]
const openWeapons = new Set();
const statNodes = {};

function toast(text) {
  const node = $('#toast');
  node.textContent = text;
  node.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => node.classList.remove('show'), 3000);
}

function buildStats() {
  for (const s of R.STATS) {
    const nodes = {
      mod: el('b', { className: 'mod' }), total: el('b', { className: 'total' }),
      notes: el('p', { className: 'note' }),
      points: el('input', {
        type: 'number', ariaLabel: `${s}: ОХ`,
        oninput: (e) => { ch.points[s] = toInt(e.target.value); refresh(); },
      }),
    };
    statNodes[s] = nodes;
    $('#stats').append(el('div', { className: 'stat' },
      nodes.mod, el('span', { className: 'stat-name', textContent: s }), nodes.total,
      el('label', { className: 'field-points' }, el('small', { textContent: 'ОХ' }), nodes.points),
      nodes.notes));
  }
}

function toInt(text) {
  const n = Number(text.trim());
  return Number.isInteger(n) ? n : 0;
}

// высота поля подстраивается под текст
function grow(area) {
  if (!area.offsetParent) return; // вкладка скрыта
  area.style.height = 'auto';
  area.style.height = `${area.scrollHeight + 2}px`;
}

function buildList(key) {
  const box = $(`[data-list="${key}"]`);
  const fixed = SLOTS.includes(key);
  const label = box.dataset.label || 'Название - описание';
  for (let i = effectHints.length - 1; i >= 0; i--) if (effectHints[i][2] === key) effectHints.splice(i, 1);
  box.replaceChildren();
  const list = listEntries(key);
  list.forEach((entry, index) => {
    const name = fixed ? `${key === 'skills' ? 'Навык' : 'Профессия'} ${index + 1}` : label;
    const area = el('textarea', {
      value: entry.text, placeholder: name, ariaLabel: name, rows: 1,
      oninput: (e) => { entry.text = e.target.value; grow(e.target); refresh(); },
    });
    box.append(el('div', { className: 'entry' }, area, !fixed && el('button', {
      textContent: '✕', className: 'round', title: 'Удалить', ariaLabel: 'Удалить',
      onclick: () => { ch[key].splice(ch[key].indexOf(entry), 1); buildList(key); refresh(); },
    })));
    grow(area);
    if (EFFECT_LISTS.includes(key)) {
      const hint = el('span', { className: 'hint' });
      effectHints.push([entry, hint, key]);
      box.append(el('div', { className: 'line' },
        el('label', { className: 'check' },
          el('input', { type: 'checkbox', checked: entry.active !== false, onchange: (e) => { entry.active = e.target.checked; refresh(); } }),
          'действует'),
        hint));
    }
  });
  if (!fixed) {
    box.append(el('button', {
      textContent: '+ Добавить', className: 'link add',
      onclick: () => { ch[key].push({ text: '', active: true }); buildList(key); refresh(); },
    }));
    return;
  }
  const extra = ch[key].slice(list.length).filter((e) => e.text.trim()).length;
  const notes = [];
  if (!list.length) notes.push('Первая профессия появится на 5 уровне.');
  if (extra) notes.push(`Ещё записей сохранено: ${extra}. Они появятся на следующих уровнях.`);
  if (notes.length) box.append(el('p', { className: 'note', textContent: notes.join(' ') }));
}

function buildWeapons(st, b) {
  $('#weapons').replaceChildren(...weaponNames().map((name) => {
    const w = WEAPONS[name];
    const allowed = R.attackStats(w);
    const item = ch.weapon_settings[name] ||= { stat: allowed[0], two_hands: false };
    if (!allowed.includes(item.stat)) item.stat = allowed[0];
    const d = R.weaponDamage(st, w, item.stat, item.two_hands, ch.free_hands);
    d.base += b.dmgBase;
    d.amount += b.dmgFlat;
    if (b.dmgDice) d.notes.push(`Кубы урона: ${R.sign(b.dmgDice)}`);
    const unarmed = name === 'Без оружия';
    const attack = d.mod + b.roll[item.stat] + b.attack;
    const has = (set) => set.has(item.stat) || set.has('Атака');
    if (has(b.adv) || (item.stat === 'Сила' && R.tier(st['Сила']) === 6)) d.notes.push('Атака с преимуществом');
    if (has(b.dis)) d.notes.push('Атака с помехой');

    let distance = w.category === 'Дальнобойное' ? `Дистанция ${w.range[0]}/${w.range[1]}` : `Дальность атаки ${w.reach}`;
    if (w.category !== 'Дальнобойное' && w.range[1]) distance += `, метание ${w.range[0]}/${w.range[1]}`;

    const options = el('div', { className: 'line' });
    if (allowed.length > 1) {
      options.append(el('label', { className: 'inline' }, 'Атакующая характеристика',
        el('select', { value: item.stat, onchange: (e) => { item.stat = e.target.value; refresh(); } },
          ...allowed.map((s) => el('option', { textContent: s })))));
    }
    if (w.props.includes('Универсальное')) {
      options.append(el('label', { className: 'check' },
        el('input', { type: 'checkbox', checked: item.two_hands, onchange: (e) => { item.two_hands = e.target.checked; refresh(); } }),
        'Двумя руками'));
    }

    return el('div', { className: 'card weapon' },
      el('h2', { textContent: name }),
      el('p', { className: 'note', textContent: w.props.join(', ') || w.category }),
      el('p', { textContent: distance }),
      el('p', {
        className: 'numbers',
        textContent: unarmed
          ? `Атака: ${R.sign(attack)}   Урон: ${R.fistDamage(st, item.stat, ch.free_hands, b).formula}`
          : `Атака: ${R.sign(attack)}   Базовый урон: ${R.sign(d.base)}   Количественный урон: ${R.sign(d.amount)}`,
      }),
      ...(unarmed ? d.notes.filter((n) => n.startsWith('Атака')) : d.notes).map((n) => el('p', { className: 'note', textContent: n })),
      options,
      el('details', {
        open: openWeapons.has(name),
        ontoggle: (e) => { if (e.target.open) openWeapons.add(name); else openWeapons.delete(name); },
      },
      el('summary', { textContent: 'Свойство и навыки' }),
      el('p', { className: 'note', textContent: w.trait }),
      ...w.abilities.map((a) => el('p', { textContent: R.fillAbility(a, d.mod) }))),
      (ch.weapons.includes(name) || !unarmed) && el('button', {
        textContent: 'Убрать', className: 'link',
        onclick: () => {
          ch.weapons = ch.weapons.filter((n) => n !== name);
          if (!unarmed && !ch.hidden_weapons.includes(name)) ch.hidden_weapons.push(name);
          refresh();
        },
      }));
  }));
}

// лист персонажа текстом по шаблону, чтобы скопировать и отправить
function finalSheet() {
  const b = bonuses();
  const st = totalStats(b);
  const max = maximums();
  const mh = maxHexes();
  const left = Math.max(mh + rushHexes() - ch.hex_spent, 0);
  const box = (value) => `[${value}]`;
  const line = '█'.repeat(32);
  const pool = (total, lost) => box(`${R.fmt(Math.max(total - lost, 0))}/${R.fmt(total)}`);
  // пустые поля навыков и профессий остаются, в остальных списках пустые записи пропускаются
  const written = (key) => {
    const all = listEntries(key).map((e) => e.text.trim());
    const shown = SLOTS.includes(key) ? all : all.filter(Boolean);
    return (shown.length ? shown : ['']).map(box);
  };
  return [
    'Имя:', box(ch.name),
    'Класс: ', box(ch.class),
    'Раса:', box(ch.race),
    'Мировоззрение:', box(ch.alignment || ''),
    'Размер персонажа:', ch.height ? box(R.sizeName(ch.height)) + box(`${ch.height} см`) : '[][]',
    'Уровень:', box(ch.level),
    line,
    'HP:', pool(max.hp, ch.hp_lost),
    'Mana:', pool(max.mana, ch.mana_spent),
    'Хексы передвижения:', `[${mh}/${left}] [${ch.hex_main}]`,
    line,
    ...R.STATS.map((s) => `{${R.sign(R.modifier(st[s]) + b.roll[s])}} ${s} [${st[s]}]`),
    line,
    'Навыки:', ...written('skills'),
    line,
    'Расовые способности:', ...written('racial'),
    line,
    'Божество:', ...written('deity'),
    line,
    'Аспект: ', ...written('aspect'),
    line,
    'Профессии:', ...written('professions'),
    line,
    'Инвентарь:', ...written('inventory'),
    line,
    'Монеты судьбы:', box(ch.coins),
  ].join('\n');
}

// пересчитывает всё вычисляемое; поля ввода не трогает
function refresh() {
  const b = bonuses();
  const st = totalStats(b);
  const eff = R.statEffects(st);
  const groups = E.mergedGroups(b.merge);

  for (const s of R.STATS) {
    const nodes = statNodes[s];
    nodes.mod.textContent = `{${R.sign(R.modifier(st[s]) + b.roll[s])}}`;
    nodes.total.textContent = `[${st[s]}]`;
    const notes = [...eff[s]];
    const group = groups.find((g) => g.includes(s));
    if (group) notes.push(`Объединено: ${group.join(' + ')}`);
    if (b.points[s]) notes.push(`ОХ: своих ${ch.points[s]}, от эффектов ${R.sign(b.points[s])}`);
    if (b.roll[s]) notes.push(`Бросок от эффектов: ${R.sign(b.roll[s])}`);
    if (b.adv.has(s)) notes.push('ПРЕИМУЩЕСТВО');
    if (b.dis.has(s)) notes.push('ПОМЕХА');
    nodes.notes.textContent = notes.join(' · ');
  }

  for (const [entry, hint] of effectHints) {
    const found = E.describe(E.parse(entry.text));
    hint.textContent = !found ? '' : entry.active !== false ? `Учтено: ${found}` : 'Выключено';
  }

  const hasWeapons = weaponNames().some((n) => n !== 'Без оружия');
  if (hasWeapons !== ch.had_weapons) {
    ch.had_weapons = hasWeapons;
    ch.free_hands = !hasWeapons;
  }
  $('#free-hands').checked = ch.free_hands;

  const max = maximums();
  const hpNow = R.fmt(Math.max(max.hp - ch.hp_lost, 0));
  const manaNow = R.fmt(Math.max(max.mana - ch.mana_spent, 0));
  $('#hp').textContent = `[${hpNow}/${R.fmt(max.hp)}]`;
  $('#mana').textContent = `[${manaNow}/${R.fmt(max.mana)}]`;
  $('#top-hp').textContent = `HP ${hpNow}/${R.fmt(max.hp)}`;
  $('#top-mana').textContent = `Mana ${manaNow}/${R.fmt(max.mana)}`;

  const mh = maxHexes();
  const rush = rushHexes();
  const left = Math.max(mh + rush - ch.hex_spent, 0);
  $('#hex').textContent = `[${mh}/${left}]`;
  $('#top-hex').textContent = `Хексы ${left}/${mh}${rush ? ` (+${rush} рывок)` : ''}`;
  $('#coins').textContent = `[${ch.coins}]`;
  $('#top-coins').textContent = `Монеты судьбы ${ch.coins}`;
  const armor = armorTotal(b);
  $('#armor').textContent = armor ? `Броня/защита: ${armor}` : '';
  $('#armor-total').textContent = `[${armor}]`;
  $('#armor-hint').textContent = `От эффектов ${R.sign(b.armor)}, вручную ${R.sign(ch.armor_mod)}.`;

  const punch = fist(b);
  $('#fist').textContent = punch.formula;
  $('#fist-hint').textContent = `Кубов: ${punch.dice} (эффекты ${R.sign(b.dmgDice)}). `
    + `Кость d${punch.size}: кулаки 3, Ловкость ${R.sign(punch.base)}, эффекты ${R.sign(b.dmgBase)}. `
    + `Бонус ${R.sign(punch.bonus)}: без оружия ${R.sign(punch.unarmed)}, Сила ${R.sign(punch.strength)}, эффекты ${R.sign(b.dmgFlat)}.`;

  const hexParts = Object.entries(R.hexBonuses(st, ch.hex_main)).map(([k, v]) => `${R.SHORT[k]} ${v}`);
  $('#hex-hint').textContent = `Максимум = база ${ch.hex_base} + ${hexParts.join(' + ')}`
    + (ch.free_hands ? ' + без оружия 1' : '') + (b.hex ? ` + эффекты ${b.hex}` : '')
    + `. Рывок: +${Math.floor(mh / 2)}. Полёт: до ${R.flightHexes(ch.hex_base)} хексов (тратит половину).`;

  $('#size-name').textContent = `[${R.sizeName(ch.height)}] [${ch.height || '—'} см]`;
  $('#align-text').textContent = R.ALIGNMENTS[ch.alignment] || '';
  $('#level').textContent = `[${ch.level}]`;
  $$('.hex-main').forEach((s) => { s.value = ch.hex_main; });

  const rw = R.levelRewards(ch.level);
  const [pool] = R.DIFFICULTY[ch.difficulty];
  const sum = (o) => Object.values(o).reduce((x, y) => x + y, 0);
  const free = pool + rw.points - sum(ch.points);
  $('#points-text').textContent = `Свободно ОХ: ${free} из ${pool + rw.points}.`;
  $('#points-text').classList.toggle('bad', free < 0);
  $('#reward-text').textContent = `ОХ за уровни: ${rw.points}. Профессий по уровню: ${rw.professions}. `
    + `HP за уровни: +${R.fmt(R.poolFromLevels(ch.level_mods.map((m) => m[0])))}, `
    + `Mana: +${R.fmt(R.poolFromLevels(ch.level_mods.map((m) => m[1])))}.`;

  buildWeapons(st, b);
  $('#final-text').value = finalSheet();
  grow($('#final-text'));
  store.set(DRAFT_KEY, JSON.stringify(ch));
}

// переносит данные персонажа в поля (после загрузки или сброса)
function bind() {
  $$('[data-field]').forEach((input) => { input.value = ch[input.dataset.field]; });
  $('#alignment').value = ch.alignment || '';
  $('#height').value = ch.height;
  $('#difficulty').value = ch.difficulty;
  $('#hex-base').value = ch.hex_base;
  for (const s of R.STATS) statNodes[s].points.value = ch.points[s];
  $('#fist-stat').value = ch.fist_stat;
  $('#use-armor').checked = ch.use_armor;
  $('#roll-result').textContent = '';
  $$('[data-list]').forEach((box) => buildList(box.dataset.list));
  openWeapons.clear();
  refresh();
}

// ---------- сохранения ----------
function listSaved(selected = '') {
  $('#saved').replaceChildren(
    el('option', { value: '', textContent: 'Сохранённые…' }),
    ...store.names().map((n) => el('option', { value: n, textContent: n })));
  $('#saved').value = selected;
}

const safeName = () => ch.name.trim().replace(/[\\/:*?"<>|.]/g, '_');

function open(text) {
  try {
    ch = normalize(JSON.parse(text));
  } catch {
    return false;
  }
  bind();
  return true;
}

// ---------- события ----------
function on(selector, handler, type = 'click') {
  $(selector).addEventListener(type, handler);
}

function setup() {
  buildStats();
  $('#alignment').append(el('option', { value: '', textContent: '—' }),
    ...Object.keys(R.ALIGNMENTS).map((a) => el('option', { textContent: a })));
  $('#difficulty').append(...Object.keys(R.DIFFICULTY).map((d) => el('option', { textContent: d })));
  $$('.hex-main').forEach((select) => {
    select.append(...Object.keys(R.HEX_THRESHOLDS).map((s) => el('option', { textContent: s })));
    select.addEventListener('change', () => { ch.hex_main = select.value; refresh(); });
  });
  const categories = [...new Set(Object.values(WEAPONS).map((w) => w.category))];
  $('#weapon-choice').append(...categories.map((c) => el('optgroup', { label: c },
    ...Object.keys(WEAPONS).filter((n) => WEAPONS[n].category === c).map((n) => el('option', { textContent: n })))));
  $('#fist-stat').append(...['Сила', 'Ловкость', 'Телосложение'].map((s) => el('option', { textContent: s })));

  $$('nav button').forEach((button) => button.addEventListener('click', () => {
    $$('nav button').forEach((x) => x.classList.toggle('active', x === button));
    $$('main > section').forEach((s) => { s.hidden = s.id !== `tab-${button.dataset.tab}`; });
    $$('textarea').forEach(grow);
  }));
  $$('[data-field]').forEach((input) => input.addEventListener('input', () => {
    ch[input.dataset.field] = input.value;
    refresh();
  }));
  on('#alignment', (e) => { ch.alignment = e.target.value || null; refresh(); }, 'change');
  on('#height', (e) => { ch.height = Math.max(toInt(e.target.value), 0); refresh(); }, 'input');
  on('#difficulty', (e) => {
    ch.difficulty = e.target.value;
    ch.coins = R.DIFFICULTY[ch.difficulty][1];
    refresh();
  }, 'change');

  const changeLevel = (delta) => {
    ch.level = Math.min(Math.max(ch.level + delta, 1), R.MAX_LEVEL);
    while (ch.level_mods.length < ch.level - 1) ch.level_mods.push(currentMods());
    ch.level_mods.length = ch.level - 1;
    SLOTS.forEach(buildList);
    refresh();
  };
  on('#level-down', () => changeLevel(-1));
  on('#level-up', () => changeLevel(1));
  on('#coin-down', () => { ch.coins = Math.max(ch.coins - 1, 0); refresh(); });
  on('#coin-up', () => { ch.coins += 1; refresh(); });

  const toAmount = (input) => Math.abs(Number($(input).value)) || 0;
  const adjust = (key, limit, direction, value) => {
    const next = Math.min(Math.max(Math.min(ch[key], limit) + direction * value, 0), limit);
    ch[key] = Math.round(next * 100) / 100;
    refresh();
  };
  // урон, лечение и мана: в единицах или в процентах от максимума
  const changePool = (pool, key, direction) => {
    const max = maximums()[pool];
    const percent = $('#unit').value === 'percent';
    let value = percent ? (max * toAmount('#amount')) / 100 : toAmount('#amount');
    value = Math.round(value * 100) / 100;
    const steps = percent ? [`${toAmount('#amount')}% от ${R.fmt(max)} = ${R.fmt(value)}`] : [];
    if (pool === 'hp' && direction > 0) {
      const armor = ch.use_armor ? armorTotal() : 0;
      if (armor) steps.push(`броня −${armor}`);
      value = Math.max(value - armor, 0);
      steps.push(`получено урона: ${R.fmt(value)}`);
    }
    adjust(key, max, direction, value);
    if (steps.length) toast(steps.join(', '));
  };
  on('#hp-damage', () => changePool('hp', 'hp_lost', 1));
  on('#hp-heal', () => changePool('hp', 'hp_lost', -1));
  on('#mana-spend', () => changePool('mana', 'mana_spent', 1));
  on('#mana-restore', () => changePool('mana', 'mana_spent', -1));
  on('#use-armor', (e) => { ch.use_armor = e.target.checked; refresh(); }, 'change');
  on('#armor-down', () => { if (armorTotal() > 0) ch.armor_mod -= 1; refresh(); });
  on('#armor-up', () => { ch.armor_mod += 1; refresh(); });
  on('#fist-stat', (e) => { ch.fist_stat = e.target.value; $('#roll-result').textContent = ''; refresh(); }, 'change');
  on('#btn-roll', () => {
    const punch = fist();
    const { rolls, total } = R.rollDamage(punch);
    const bonus = punch.bonus ? ` ${punch.bonus > 0 ? '+' : '−'} ${Math.abs(punch.bonus)}` : '';
    $('#roll-result').textContent = `${punch.formula} → [${rolls.join(', ')}]${bonus} = ${total}`;
  });
  on('#hex-go', () => {
    const limit = maxHexes() + rushHexes();
    if (Math.abs(toInt($('#hex-amount').value)) > limit - ch.hex_spent) return toast('Не хватает хексов передвижения');
    adjust('hex_spent', limit, 1, toAmount('#hex-amount'));
  });
  on('#hex-back', () => adjust('hex_spent', maxHexes() + rushHexes(), -1, toAmount('#hex-amount')));
  on('#btn-dash', () => {
    if (ch.dashed) return toast('Рывок можно совершить только один раз за круг');
    ch.dashed = true;
    refresh();
  });
  const newTurn = () => { ch.hex_spent = 0; ch.dashed = false; refresh(); };
  on('#btn-turn', newTurn);
  on('#btn-rest', () => { ch.hp_lost = 0; ch.mana_spent = 0; ch.armor_mod = 0; newTurn(); });
  on('#free-hands', (e) => { ch.free_hands = e.target.checked; refresh(); }, 'change');
  on('#hex-base', (e) => { ch.hex_base = Number(e.target.value); refresh(); }, 'change');

  on('#btn-copy', async () => {
    const area = $('#final-text');
    try {
      await navigator.clipboard.writeText(area.value);
    } catch {
      // старые браузеры и открытие файла с диска
      area.select();
      if (!document.execCommand('copy')) return toast('Не получилось скопировать. Выделите текст и нажмите Ctrl+C');
    }
    toast('Лист скопирован');
  });

  on('#btn-add-weapon', () => {
    const name = $('#weapon-choice').value;
    ch.hidden_weapons = ch.hidden_weapons.filter((n) => n !== name);
    if (!weaponNames().includes(name)) ch.weapons.push(name);
    refresh();
  });

  on('#btn-save', () => {
    const name = safeName();
    if (!name) return toast('Сначала впишите имя персонажа');
    if (!store.set(SAVE_PREFIX + name, JSON.stringify(ch))) return toast('Браузер не даёт сохранить. Используйте «Скачать файл»');
    listSaved(name);
    toast('Персонаж сохранён в этом браузере');
  });
  on('#btn-load', () => {
    const name = $('#saved').value;
    if (!name) return toast('Выберите персонажа из списка');
    if (!open(store.get(SAVE_PREFIX + name))) toast('Не удалось загрузить персонажа');
  });
  on('#btn-delete', () => {
    const name = $('#saved').value;
    if (!name) return toast('Выберите персонажа из списка');
    if (!confirm(`Удалить «${name}» из этого браузера?`)) return;
    store.remove(SAVE_PREFIX + name);
    listSaved();
  });
  on('#btn-new', () => {
    if (!confirm('Очистить лист? Несохранённые изменения пропадут.')) return;
    ch = newCharacter();
    listSaved();
    bind();
  });
  on('#btn-export', () => {
    const url = URL.createObjectURL(new Blob([JSON.stringify(ch, null, 2)], { type: 'application/json' }));
    const link = el('a', { href: url, download: `${safeName() || 'character'}.json` });
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
  on('#btn-import', () => $('#file').click());
  on('#file', async (e) => {
    const [file] = e.target.files;
    if (!file) return;
    const ok = open(await file.text());
    e.target.value = '';
    toast(ok ? 'Персонаж открыт. Нажмите «Сохранить», чтобы оставить его в браузере' : 'Не удалось прочитать файл');
  }, 'change');

  listSaved();
  bind();
}

setup();
})();
