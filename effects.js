// Распознавание бонусов и оружия в тексте навыков, профессий, предметов, способностей и аспекта.
//
// Как это работает: в тексте ищутся «якоря» (число со знаком, «преимущество», «помеха»,
// «объединение»), а затем список целей после якоря («+2 к силе и ловкости») или перед ним («Сила +2»).
(() => {
'use strict';
const { STATS, sign } = globalThis.Rules || require('./rules.js');

const END = '(?![а-яa-z])';
// «баз. и кол. урон»: первое слово без «урона», если следом идёт второй вид урона
const beforeDamage = (other) => `(?=\\s*(?:,|/|и)\\s*(?:к\\s+)?(?:${other})[а-я.-]*\\s*урон)`;

// цели бонусов: [тип, варианты написания, чего не должно быть дальше]
const TARGETS = [
  ['all', '(?:всем|всех|все|каждой|каждому|каждую)\\s+(?:стат(?:ам|ы|ов|ах)?|характеристик(?:ам|и|ах)?|хар-[а-я]+)'],
  ['dmgDice', `куб(?:ам|ы|ов|у)?${beforeDamage('баз|кол')}`],
  ['dmgBase', `(?:базов[а-я]*|базе|база|базу|баз\\.?)${beforeDamage('кол|куб')}`],
  ['dmgFlat', `(?:количественн[а-я]*|кол-?в[оу]|кол\\.?)${beforeDamage('баз|куб')}`],
  ['dmgDice', '(?:(?:количеств(?:о|у|а|е)|кол-(?:во|ву|ва)|кол\\.?)\\s*)?(?:куб(?:ик(?:ам|ами|ах|а|ов|и|у|е)?|ам|ами|ах|ов|а|у|ы|е)?|кост(?:ь|и|ей)|дайс(?:ов|а|ы)?)\\s+(?:к\\s+)?урон(?:а|у)?'],
  ['dmgBase', '(?:базов(?:ый|ому|ого|ым)|базе|база|базу|баз\\.?)\\s*урон(?:а|у|ом)?|урон(?:а|у)?\\s+базов(?:ый|ому|ого)'],
  ['dmgFlat', '(?:(?:количественн(?:ый|ому|ого|ым)|количеств(?:о|у|а)|кол-(?:во|ву|ва)|кол\\.?)\\s*)?урон(?:а|у|ом)?',
    '(?!\\s*(?:от\\s+)?(?:заклинан|маги))'],
  ['armor', 'брон(?:ей|я|е|и|ю)?|защит(?:ой|а|е|ы|у)|доспех(?:у|а)?|армор', '(?!\\s+от\\s+(?:маги|заклинан|огн|холод|яд))'],
  ['attack', 'атак(?:ам|ах|ой|а|е|и|у)?|попадани(?:ям|е|ю|я)'],
  ['hp', 'hp|хп|здоровь(?:е|ю|я)|хит(?:ам|ов|ы|у|а)?'],
  ['mana', 'mana|ман(?:ой|а|ы|е|у)|мп'],
  ['hex', 'хекс(?:ов|ам|а|у|ы)?'],
  ['Сила', 'сил(?:ой|ою|а|ы|е|у)?'],
  ['Ловкость', 'ловкост(?:ью|ь|и)|лов'],
  ['Интеллект', 'интеллект(?:ом|а|у|е)?|инт'],
  ['Мудрость', 'мудрост(?:ью|ь|и)|мдр|муд'],
  ['Харизма', 'харизм(?:ой|ою|а|ы|е|у)|хар(?!-)'],
  ['Телосложение', 'телосложени(?:ем|ями|е|я|ю|и)|телосложен|тел(?:а|у)?'],
].map(([type, source, after = '']) => [type, new RegExp(`(?:${source})${END}${after}`, 'y')]);

// слова, которые могут стоять между числом и целью
const FILLERS = [
  ['', '\\s+'],
  ['', '(?:ко|к|на|во|в|по|при|для)(?![а-я])'],
  ['points', '(?:ох|очк(?:ов|ам|а|о|у|и)|пункт(?:ов|ам|а|у|ы)?|единиц(?:а|ы|у|е)?|ед\\.?)(?![а-я])'],
  ['', '(?:характеристик(?:ами|ам|ах|а|и|е|у)?|стат(?:ам|ов|а|у|ы|е)?|хар-[а-я]+|значени(?:ю|е|я)|показател(?:ям|ь|ю|я))(?![а-я])'],
  ['', '(?:макс(?:имальн[а-я]*)?\\.?|класс(?:у|а)?|физическ(?:ой|ому|ую|ая)|ваш(?:ей|ему|у)?|сво(?:ей|ему|ю))(?![а-я])'],
  ['all', '(?:всем|всех|всему|все)(?![а-я])'],
  ['roll', '(?:брос(?:ок|ку|ках|кам|ков|ке|ка|ки)|проверк(?:ам|ах|а|и|е|у)|проверок|спасброс(?:ок|ку|ках|кам|ков|ке|ка|ки)|модификатор(?:ам|а|у|ы)?|мод\\.?|куб(?:икам|ику|ика|ик|у)?)(?![а-я])'],
  ['', '[./:(]'],
].map(([kind, source]) => [kind, new RegExp(source, 'y')]);

const separator = (extra) => new RegExp(`\\s*(,|/|&|\\+(?!\\s*\\d)|и${END}|а также${END}|плюс${END}(?!\\s*\\d)${extra})\\s*`, 'y');
const SEPARATOR = separator('');
const MERGE_SEPARATOR = separator(`|со${END}|с${END}`);
const OWN_NUMBER = /^\s*[:=]?\s*(?:\+\s*\d|-\d)/;

const groupOf = (type) => (STATS.includes(type) || type === 'all' ? 'stat'
  : type === 'hp' || type === 'mana' ? 'pool'
    : type.startsWith('dmg') ? 'damage' : type);

function match(re, text, at, limit) {
  re.lastIndex = at;
  const m = re.exec(text);
  return m && re.lastIndex <= limit && re.lastIndex > at ? { text: m[0], sep: m[1], end: re.lastIndex } : null;
}

// одна цель вместе со словами перед ней
function readItem(t, pos, limit) {
  let p = pos;
  let hint = null;
  let all = false;
  let preposition = false;
  for (;;) {
    for (const [type, re] of TARGETS) {
      const found = match(re, t, p, limit);
      if (found) return { type, end: found.end, hint, preposition };
    }
    let moved = false;
    for (const [kind, re] of FILLERS) {
      const found = match(re, t, p, limit);
      if (!found) continue;
      p = found.end;
      if (kind === 'roll' || kind === 'points') hint = kind;
      if (kind === 'all') all = true;
      if (/^(?:к|ко|на)$/.test(found.text)) preposition = true;
      moved = true;
      break;
    }
    if (!moved) break;
  }
  // «ко всем броскам» без названия характеристики
  return all && hint === 'roll' ? { type: 'all', end: p, hint, preposition } : null;
}

function readList(t, pos, { limit = t.length, backward = false, merge = false } = {}) {
  const items = [];
  let item = readItem(t, pos, limit);
  let roll = false;
  let end = pos;
  while (item) {
    if (item.hint) roll = item.hint === 'roll';
    items.push({ type: item.type, roll });
    end = item.end;
    const sep = match(merge ? MERGE_SEPARATOR : SEPARATOR, t, end, limit);
    if (!sep) break;
    const next = readItem(t, sep.end, limit);
    if (!next) break;
    // запятая связывает только однородные цели: «к атаке, урон режущий» - это не бонус к урону
    if (sep.sep === ',' && groupOf(next.type) !== groupOf(item.type) && (backward || !next.preposition)) break;
    // цель, за которой идёт своё число, относится к этому числу
    if (!backward && OWN_NUMBER.test(t.slice(next.end))) break;
    item = next;
  }
  return items.length ? { items, start: pos, end } : null;
}

// список целей, который заканчивается прямо перед якорем
function readBackward(t, anchor, from, tail, merge) {
  for (let s = Math.max(from, anchor - 100); s < anchor; s++) {
    if (s > 0 && /[а-яa-z-]/.test(t[s - 1]) && /[а-яa-z]/.test(t[s])) continue; // только с начала слова
    const list = readList(t, s, { limit: anchor, backward: true, merge });
    if (list && tail.test(t.slice(list.end, anchor))) return list;
  }
  return null;
}

const ANCHOR = new RegExp(
  '((?<![а-яa-z0-9])(?<![dдк]\\d{1,3}\\s{0,2})(?:\\+\\s*|-)\\d+(?:[.,]\\d+)?(?![\\d%])(?![dдк]\\d)(?!\\s*кг))'
  + '|(?<![а-я])(?:(преимуществ[а-я]*|премк[а-я]*|преим|прем|адвантаж[а-я]*)|(помех[а-я]*|дизадвантаж[а-я]*)'
  + '|(объедин[а-я]*|слияни[а-я]*|сливаютс[а-я]*|слиты))(?![а-я])', 'g');
// «броня 3» или «защита: 2» без плюса - только в конце фразы
const PLAIN_ARMOR = /(?<![а-я])(?:броня|защита)\s*[:=]?\s*(\d+)(?=\s*(?:$|[;,)\n]|\.(?!\d)))/g;

const NUMBERS = ['armor', 'attack', 'hp', 'mana', 'hex', 'dmgBase', 'dmgFlat', 'dmgDice'];
const zeros = () => Object.fromEntries(STATS.map((s) => [s, 0]));
const empty = () => ({
  points: zeros(), roll: zeros(), adv: new Set(), dis: new Set(), merge: [],
  ...Object.fromEntries(NUMBERS.map((key) => [key, 0])),
});
const statsOf = (type) => (type === 'all' ? STATS : STATS.includes(type) ? [type] : []);

function parse(text) {
  const res = empty();
  const t = String(text).toLowerCase().replace(/ё/g, 'е').replace(/[−–—]/g, '-');
  let used = 0; // до этого места цели уже разобраны

  for (const anchor of t.matchAll(ANCHOR)) {
    const [whole, number, adv, dis, merge] = anchor;
    const at = anchor.index;
    const tail = number ? /^\s*(?:на|[:=])?\s*$/ : /^\s*(?:со|с|[:=-])?\s*$/;
    let list = readList(t, at + whole.length, { merge: Boolean(merge) });
    // «Сила +2 ловкость +1»: если цель есть и до числа, и после со своим числом, берём ту, что до
    if (!list || (number && OWN_NUMBER.test(t.slice(list.end)))) {
      list = readBackward(t, at, used, tail, Boolean(merge)) || list;
    }
    if (!list) continue;
    used = Math.max(used, list.end);

    if (number) {
      const value = Number(number.replace(/\s/g, '').replace(',', '.'));
      const done = new Set(); // «+3 к броне/защите» - это +3, а не +6
      for (const item of list.items) {
        const stats = statsOf(item.type);
        if (stats.length) {
          const bucket = item.roll ? 'roll' : 'points';
          for (const s of stats) {
            if (!done.has(bucket + s)) res[bucket][s] += Math.trunc(value);
            done.add(bucket + s);
          }
        } else if (!done.has(item.type)) {
          res[item.type] += item.type === 'hp' || item.type === 'mana' ? value : Math.trunc(value);
          done.add(item.type);
        }
      }
    } else if (merge) {
      const stats = [...new Set(list.items.flatMap((item) => statsOf(item.type)))];
      if (stats.length > 1) res.merge.push(stats);
    } else {
      const set = adv ? res.adv : res.dis;
      for (const item of list.items) {
        statsOf(item.type).forEach((s) => set.add(s));
        if (item.type === 'attack') set.add('Атака');
      }
    }
  }
  for (const m of t.matchAll(PLAIN_ARMOR)) res.armor += Number(m[1]);
  return res;
}

function combine(list) {
  const total = empty();
  for (const p of list) {
    for (const s of STATS) { total.points[s] += p.points[s]; total.roll[s] += p.roll[s]; }
    for (const key of ['adv', 'dis']) p[key].forEach((x) => total[key].add(x));
    total.merge.push(...p.merge);
    for (const key of NUMBERS) total[key] += p[key];
  }
  return total;
}

// пересекающиеся объединения складываются в одно
function mergedGroups(lists) {
  const groups = [];
  for (const list of lists) {
    const set = new Set(list);
    for (let i = groups.length - 1; i >= 0; i--) {
      if ([...groups[i]].some((s) => set.has(s))) { groups[i].forEach((s) => set.add(s)); groups.splice(i, 1); }
    }
    groups.push(set);
  }
  return groups.map((g) => STATS.filter((s) => g.has(s)));
}

function describe(p) {
  const parts = [];
  for (const s of STATS) if (p.points[s]) parts.push(`${s} ${sign(p.points[s])} ОХ`);
  for (const s of STATS) if (p.roll[s]) parts.push(`бросок (${s}) ${sign(p.roll[s])}`);
  if (p.adv.size) parts.push(`преимущество: ${[...p.adv].sort().join(', ')}`);
  if (p.dis.size) parts.push(`помеха: ${[...p.dis].sort().join(', ')}`);
  for (const group of mergedGroups(p.merge)) parts.push(`объединение: ${group.join(' + ')}`);
  for (const [key, name] of [['armor', 'защита'], ['attack', 'бросок атаки'], ['dmgBase', 'баз. урон'],
    ['dmgFlat', 'кол. урон'], ['dmgDice', 'кубы урона'], ['hp', 'HP'], ['mana', 'Mana'], ['hex', 'хексы']]) {
    if (p[key]) parts.push(`${name} ${sign(p[key])}`);
  }
  return parts.join(', ');
}

// ---------- вес ----------
// «3 кг», «500 г», «вес 3» - вес предмета; «+10 кг» - прибавка к переносимому весу
function weights(text) {
  const t = String(text).toLowerCase().replace(/ё/g, 'е').replace(/[−–—]/g, '-');
  let weight = 0;
  let capacity = 0;
  const withUnit = /(\+\s*|(?<![а-яa-z0-9])-)?(?<![0-9.,])(\d+(?:[.,]\d+)?)\s*(кг|килограмм[а-я]*|грамм[а-я]*|гр|г)(?![а-яa-z])/g;
  for (const [, sign, number, unit] of t.matchAll(withUnit)) {
    const kg = Number(number.replace(',', '.')) / (unit.startsWith('к') ? 1 : 1000);
    if (!sign) weight += kg;
    else capacity += sign.startsWith('-') ? -kg : kg;
  }
  for (const [, number] of t.matchAll(/(?<![а-я])вес\s*[:=]?\s*(\d+(?:[.,]\d+)?)(?![\d.,]|\s*(?:кг|килограмм|грамм|гр|г(?![а-я])))/g)) {
    weight += Number(number.replace(',', '.'));
  }
  return { weight, capacity };
}

// ---------- оружие в тексте ----------
const M = '(?:а|у|ом|е|ы|ов|ами|ах)?';                 // окончания: меч, серп, кинжал
const F = '(?:а|ы|у|е|ой|ою|ами|ах)';                  // булава, катана
const A = '(?:ий|ый|ой|ая|ое|ого|ому|ым|им|ом|ую|ей|ые|ых|ыми|ие|их|ими)'; // прилагательные
const N = '(?:е|я|ю|ем|и|ями|ях|ей)';                  // копьё

const WEAPON_PATTERNS = [ // длинные названия раньше коротких
  ['Снайперская винтовка', `(?:снайперск${A}\\s+)?винтовк${F}`],
  ['Сверхбольшой щит', `сверх\\s*-?\\s*больш${A}\\s+щит${M}`],
  ['Большой щит', `больш${A}\\s+щит${M}`],
  ['Маленький щит', `(?:маленьк${A}|мал${A})\\s+щит${M}`],
  ['Метательное копьё', `метательн${A}\\s+копь${N}`],
  ['Длинное копьё', `длинн${A}\\s+копь${N}`],
  ['Двуручный молот', `двуручн${A}\\s+молот${M}`],
  ['Двуручный топор', `двуручн${A}\\s+топор${M}`],
  ['Двуручный меч', `двуручн${A}\\s+меч${M}`],
  ['Двуручная палица', `(?:двуручн${A}\\s+)?палиц${F}`],
  ['Короткий меч', `коротк${A}\\s+меч${M}`],
  ['Длинный меч', `длинн${A}\\s+меч${M}`],
  ['Лёгкий молот', `легк${A}\\s+молот${M}`],
  ['Лёгкий арбалет', `легк${A}\\s+арбалет${M}`],
  ['Арбалет', `арбалет${M}`],
  ['Длинный лук', `(?:длинн${A}\\s+)?лук${M}`],
  ['Пистолет', `пистолет${M}`],
  ['Боевой посох', `боев${A}\\s+посох${M}`],
  ['Ручной топор', `ручн${A}\\s+топор${M}`],
  ['Сушильный шест', `сушильн${A}\\s+шест${M}`],
  ['Булава', `булав${F}`],
  ['Дубинка', 'дубинк(?:а|и|у|е|ой|ами)'],
  ['Моргенштерн', `моргенштерн${M}`],
  ['Дзюттэ', 'дзютт?[эе]'],
  ['Кнут', `кнут${M}`],
  ['Цеп', 'цеп(?:а|у|ом|ы|ов|ами)?'],
  ['Рапира', `рапир${F}`],
  ['Скимитар', `скимитар${M}`],
  ['Лейомано', 'лейомано'],
  ['Гладиус', `гладиус${M}`],
  ['Кинжал', `кинжал${M}`],
  ['Серп', `серп${M}`],
  ['Алебарда', `алебард${F}`],
  ['Секира', `секир${F}`],
  ['Бердыш', 'бердыш(?:а|у|ом|ем|и|ей|ами)?'],
  ['Трезубец', 'трезуб(?:ец|ца|цу|цем|цы)'],
  ['Глефа', `глеф${F}`],
  ['Годендаг', `годендаг${M}`],
  ['Нагината', `нагинат${F}`],
  ['Катана', `катан${F}`],
  ['Танто', 'танто'],
  ['Вакидзаси', 'вакидза[сш]и'],
];

function findWeapons(text) {
  let t = text.toLowerCase().replace(/ё/g, 'е');
  const found = [];
  for (const [name, pattern] of WEAPON_PATTERNS) {
    let hit = false;
    t = t.replace(new RegExp(`(?<![а-я])(?:${pattern})(?![а-я])`, 'g'), () => { hit = true; return ' ; '; });
    if (hit) found.push(name);
  }
  return found;
}

const Effects = { parse, combine, describe, mergedGroups, weights, findWeapons, WEAPON_PATTERNS };
globalThis.Effects = Effects;
if (typeof module !== 'undefined') module.exports = Effects;
})();
