// Интерфейс: состояние персонажа, отрисовка и сохранения.
(() => {
'use strict';
const R = Rules;
const E = Effects;

const SAVE_PREFIX = 'fantasy.char.'; // сохранённые персонажи в памяти браузера
const DRAFT_KEY = 'fantasy.draft';   // автосохранение открытого листа
const EFFECT_LISTS = ['skills', 'racial', 'aspect', 'inventory']; // их текст даёт бонусы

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
    points: byStat(0), items: byStat(0),
    hp_lost: 0, mana_spent: 0,
    hex_base: 4, hex_main: 'Ловкость', hex_spent: 0, dashed: false, free_hands: true,
    coins: 2,
    skills: [], racial: [], deity: [], aspect: [], inventory: [],
    weapons: [], hidden_weapons: [], weapon_settings: {}, had_weapons: false,
  };
}

// проверяет загруженные данные; понимает и файлы из прошлых (Flet) версий
function normalize(data) {
  if (!data || typeof data !== 'object' || !data.points || typeof data.points !== 'object') {
    throw new Error('это не лист персонажа');
  }
  const c = newCharacter();
  const int = (v, fallback = 0) => (Number.isFinite(v) ? Math.trunc(v) : fallback);
  const num = (v) => (Number.isFinite(v) ? Math.max(v, 0) : 0);
  const known = (list) => (Array.isArray(list) ? list : []).filter((n) => Object.hasOwn(WEAPONS, n));
  const entries = (v) => {
    if (typeof v === 'string') return v ? [{ title: '', text: v, active: true }] : [];
    return (Array.isArray(v) ? v : []).filter((e) => e && typeof e === 'object')
      .map((e) => ({ title: String(e.title ?? ''), text: String(e.text ?? ''), active: e.active !== false }));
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
  for (const s of R.STATS) {
    c.points[s] = int(data.points[s]);
    c.items[s] = int(data.items?.[s]);
  }
  c.hp_lost = num(data.hp_lost);
  c.mana_spent = num(data.mana_spent);
  c.hex_spent = num(data.hex_spent);
  c.hex_base = data.hex_base === 5 ? 5 : 4;
  c.coins = Math.max(int(data.coins, 2), 0);
  c.dashed = data.dashed === true;
  c.free_hands = data.free_hands !== false;
  c.had_weapons = data.had_weapons === true;
  for (const key of ['skills', 'racial', 'deity', 'aspect', 'inventory']) c[key] = entries(data[key]);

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
const bonuses = () => E.combine(EFFECT_LISTS.flatMap((key) => ch[key])
  .filter((e) => e.active !== false).map((e) => E.parse(`${e.title}; ${e.text}`)));

function totalStats(extra = bonuses().points) {
  return Object.fromEntries(R.STATS.map((s) => [s, ch.points[s] + ch.items[s] + extra[s]]));
}

function maximums() {
  const b = bonuses();
  const st = totalStats(b.points);
  return {
    hp: Math.max(R.poolFromPoints(st['Телосложение']) + R.poolFromLevels(ch.level_mods.map((m) => m[0])) + b.hp, 0),
    mana: Math.max(R.poolFromPoints(st['Интеллект']) + R.poolFromLevels(ch.level_mods.map((m) => m[1])) + b.mana, 0),
  };
}

function maxHexes() {
  const b = bonuses();
  const fromStats = Object.values(R.hexBonuses(totalStats(b.points), ch.hex_main)).reduce((x, y) => x + y, 0);
  return Math.max(ch.hex_base + fromStats + (ch.free_hands ? 1 : 0) + b.hex, 0);
}

const rushHexes = () => (ch.dashed ? Math.floor(maxHexes() / 2) : 0);

function currentMods() {
  const st = totalStats();
  return [R.modifier(st['Телосложение']), R.modifier(st['Интеллект'])];
}

// оружие из инвентаря и аспекта плюс добавленное вручную
function weaponNames() {
  const found = ['inventory', 'aspect'].flatMap((key) => ch[key])
    .flatMap((e) => E.findWeapons(`${e.title}; ${e.text}`))
    .filter((n) => !ch.hidden_weapons.includes(n));
  return [...new Set([...found, ...ch.weapons])];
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
    const input = (label, key) => el('input', {
      type: 'number', ariaLabel: `${s}: ${label}`,
      oninput: (e) => { ch[key][s] = toInt(e.target.value); refresh(); },
    });
    const nodes = {
      mod: el('b', { className: 'mod' }), total: el('b', { className: 'total' }),
      notes: el('p', { className: 'note' }), points: input('ОХ', 'points'), items: input('старт. предметы', 'items'),
    };
    statNodes[s] = nodes;
    $('#stats').append(el('div', { className: 'stat' },
      nodes.mod, el('span', { className: 'stat-name', textContent: s }), nodes.total,
      el('label', { className: 'field-points' }, el('small', { textContent: 'ОХ' }), nodes.points),
      el('label', { className: 'field-items' }, el('small', { textContent: 'Старт. предм.' }), nodes.items),
      nodes.notes));
  }
}

function toInt(text) {
  const n = Number(text.trim());
  return Number.isInteger(n) ? n : 0;
}

function buildList(key) {
  const box = $(`[data-list="${key}"]`);
  const label = box.dataset.label || 'Описание';
  for (let i = effectHints.length - 1; i >= 0; i--) if (effectHints[i][2] === key) effectHints.splice(i, 1);
  box.replaceChildren();
  for (const entry of ch[key]) {
    const edit = (field) => (e) => { entry[field] = e.target.value; refresh(); };
    box.append(el('div', { className: 'entry' },
      el('input', { value: entry.title, placeholder: 'Название', ariaLabel: 'Название', oninput: edit('title') }),
      el('textarea', { value: entry.text, placeholder: label, ariaLabel: label, rows: 2, oninput: edit('text') }),
      el('button', {
        textContent: '✕', className: 'round', title: 'Удалить', ariaLabel: 'Удалить',
        onclick: () => { ch[key].splice(ch[key].indexOf(entry), 1); buildList(key); refresh(); },
      })));
    if (EFFECT_LISTS.includes(key)) {
      const hint = el('span', { className: 'hint' });
      effectHints.push([entry, hint, key]);
      box.append(el('div', { className: 'line' },
        el('label', { className: 'check' },
          el('input', { type: 'checkbox', checked: entry.active !== false, onchange: (e) => { entry.active = e.target.checked; refresh(); } }),
          'действует'),
        hint));
    }
  }
  box.append(el('button', {
    textContent: '+ Добавить', className: 'link add',
    onclick: () => { ch[key].push({ title: '', text: '', active: true }); buildList(key); refresh(); },
  }));
}

function buildWeapons(st, b) {
  $('#weapons').replaceChildren(...weaponNames().map((name) => {
    const w = WEAPONS[name];
    const allowed = R.attackStats(w);
    const item = ch.weapon_settings[name] ||= { stat: allowed[0], two_hands: false };
    if (!allowed.includes(item.stat)) item.stat = allowed[0];
    const d = R.weaponDamage(st, w, item.stat, item.two_hands, ch.free_hands);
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
      el('p', { className: 'numbers', textContent: `Атака: ${R.sign(attack)}   Базовый урон: ${R.sign(d.base)}   Количественный урон: ${R.sign(d.amount)}` }),
      ...d.notes.map((n) => el('p', { className: 'note', textContent: n })),
      options,
      el('details', {
        open: openWeapons.has(name),
        ontoggle: (e) => { if (e.target.open) openWeapons.add(name); else openWeapons.delete(name); },
      },
      el('summary', { textContent: 'Свойство и навыки' }),
      el('p', { className: 'note', textContent: w.trait }),
      ...w.abilities.map((a) => el('p', { textContent: R.fillAbility(a, d.mod) }))),
      el('button', {
        textContent: 'Убрать', className: 'link',
        onclick: () => {
          ch.weapons = ch.weapons.filter((n) => n !== name);
          if (!ch.hidden_weapons.includes(name)) ch.hidden_weapons.push(name);
          refresh();
        },
      }));
  }));
}

// пересчитывает всё вычисляемое; поля ввода не трогает
function refresh() {
  const b = bonuses();
  const st = totalStats(b.points);
  const eff = R.statEffects(st);

  for (const s of R.STATS) {
    const nodes = statNodes[s];
    nodes.mod.textContent = `{${R.sign(R.modifier(st[s]) + b.roll[s])}}`;
    nodes.total.textContent = `[${st[s]}]`;
    const notes = [...eff[s]];
    if (b.points[s]) notes.push(`ОХ от эффектов: ${R.sign(b.points[s])}`);
    if (b.roll[s]) notes.push(`Бросок от эффектов: ${R.sign(b.roll[s])}`);
    if (b.adv.has(s)) notes.push('ПРЕИМУЩЕСТВО');
    if (b.dis.has(s)) notes.push('ПОМЕХА');
    nodes.notes.textContent = notes.join(' · ');
  }

  for (const [entry, hint] of effectHints) {
    const found = E.describe(E.parse(`${entry.title}; ${entry.text}`));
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
  $('#armor').textContent = b.armor ? `Броня/защита: ${R.sign(b.armor)}` : '';

  const hexParts = Object.entries(R.hexBonuses(st, ch.hex_main)).map(([k, v]) => `${R.SHORT[k]} ${v}`);
  $('#hex-hint').textContent = `Максимум = база ${ch.hex_base} + ${hexParts.join(' + ')}`
    + (ch.free_hands ? ' + без оружия 1' : '') + (b.hex ? ` + эффекты ${b.hex}` : '')
    + `. Рывок: +${Math.floor(mh / 2)}. Полёт: до ${R.flightHexes(ch.hex_base)} хексов (тратит половину).`;

  $('#size-name').textContent = `[${R.sizeName(ch.height)}] [${ch.height || '—'} см]`;
  $('#align-text').textContent = R.ALIGNMENTS[ch.alignment] || '';
  $('#level').textContent = `[${ch.level}]`;
  $$('.hex-main').forEach((s) => { s.value = ch.hex_main; });

  const rw = R.levelRewards(ch.level);
  const [pool, itemPool] = R.DIFFICULTY[ch.difficulty];
  const sum = (o) => Object.values(o).reduce((x, y) => x + y, 0);
  const free = pool + rw.points - sum(ch.points);
  const freeItems = itemPool - sum(ch.items);
  $('#points-text').textContent = `Свободно ОХ: ${free} из ${pool + rw.points}. От стартовых предметов: ${freeItems} из ${itemPool}.`;
  $('#points-text').classList.toggle('bad', free < 0 || freeItems < 0);
  $('#skills-text').textContent = `Навыков: ${ch.skills.length} из ${rw.skills}`;
  $('#skills-text').classList.toggle('bad', ch.skills.length > rw.skills);
  $('#reward-text').textContent = `ОХ за уровни: ${rw.points}. Профессий по уровню: ${rw.professions}. `
    + `HP за уровни: +${R.fmt(R.poolFromLevels(ch.level_mods.map((m) => m[0])))}, `
    + `Mana: +${R.fmt(R.poolFromLevels(ch.level_mods.map((m) => m[1])))}.`;

  buildWeapons(st, b);
  store.set(DRAFT_KEY, JSON.stringify(ch));
}

// переносит данные персонажа в поля (после загрузки или сброса)
function bind() {
  $$('[data-field]').forEach((input) => { input.value = ch[input.dataset.field]; });
  $('#alignment').value = ch.alignment || '';
  $('#height').value = ch.height;
  $('#difficulty').value = ch.difficulty;
  $('#hex-base').value = ch.hex_base;
  for (const s of R.STATS) {
    statNodes[s].points.value = ch.points[s];
    statNodes[s].items.value = ch.items[s];
  }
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
  $('#tab-rules').append(...Object.entries(RULES_TEXT).map(([title, body]) => el('details', { className: 'card' },
    el('summary', { textContent: title }), el('pre', { textContent: body }))));

  $$('nav button').forEach((button) => button.addEventListener('click', () => {
    $$('nav button').forEach((x) => x.classList.toggle('active', x === button));
    $$('main > section').forEach((s) => { s.hidden = s.id !== `tab-${button.dataset.tab}`; });
  }));
  $$('[data-field]').forEach((input) => input.addEventListener('input', () => {
    ch[input.dataset.field] = input.value;
    refresh();
  }));
  on('#alignment', (e) => { ch.alignment = e.target.value || null; refresh(); }, 'change');
  on('#height', (e) => { ch.height = Math.max(toInt(e.target.value), 0); refresh(); }, 'input');
  on('#difficulty', (e) => {
    ch.difficulty = e.target.value;
    ch.coins = R.DIFFICULTY[ch.difficulty][2];
    refresh();
  }, 'change');

  const changeLevel = (delta) => {
    ch.level = Math.min(Math.max(ch.level + delta, 1), R.MAX_LEVEL);
    while (ch.level_mods.length < ch.level - 1) ch.level_mods.push(currentMods());
    ch.level_mods.length = ch.level - 1;
    refresh();
  };
  on('#level-down', () => changeLevel(-1));
  on('#level-up', () => changeLevel(1));
  on('#btn-recalc', () => {
    ch.level_mods = Array.from({ length: ch.level - 1 }, currentMods);
    refresh();
    toast('Прибавки за уровни пересчитаны по текущим модификаторам');
  });

  on('#coin-down', () => { ch.coins = Math.max(ch.coins - 1, 0); refresh(); });
  on('#coin-up', () => { ch.coins += 1; refresh(); });

  const adjust = (key, limit, direction, input) => {
    const value = Math.abs(toInt($(input).value));
    ch[key] = Math.min(Math.max(Math.min(ch[key], limit) + direction * value, 0), limit);
    refresh();
  };
  on('#hp-damage', () => adjust('hp_lost', maximums().hp, 1, '#amount'));
  on('#hp-heal', () => adjust('hp_lost', maximums().hp, -1, '#amount'));
  on('#mana-spend', () => adjust('mana_spent', maximums().mana, 1, '#amount'));
  on('#mana-restore', () => adjust('mana_spent', maximums().mana, -1, '#amount'));
  on('#hex-go', () => {
    const limit = maxHexes() + rushHexes();
    if (Math.abs(toInt($('#hex-amount').value)) > limit - ch.hex_spent) return toast('Не хватает хексов передвижения');
    adjust('hex_spent', limit, 1, '#hex-amount');
  });
  on('#hex-back', () => adjust('hex_spent', maxHexes() + rushHexes(), -1, '#hex-amount'));
  on('#btn-dash', () => {
    if (ch.dashed) return toast('Рывок можно совершить только один раз за круг');
    ch.dashed = true;
    refresh();
  });
  const newTurn = () => { ch.hex_spent = 0; ch.dashed = false; refresh(); };
  on('#btn-turn', newTurn);
  on('#btn-rest', () => { ch.hp_lost = 0; ch.mana_spent = 0; newTurn(); });
  on('#free-hands', (e) => { ch.free_hands = e.target.checked; refresh(); }, 'change');
  on('#hex-base', (e) => { ch.hex_base = Number(e.target.value); refresh(); }, 'change');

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
