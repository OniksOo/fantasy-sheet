// Распознавание бонусов и оружия в тексте навыков, предметов, способностей и аспекта.
(() => {
'use strict';
const { STATS, sign } = globalThis.Rules || require('./rules.js');

// \w в JavaScript не понимает кириллицу, поэтому свой набор букв
const W = '[а-яa-z0-9_]';
const STAT = '(?:сил(?:а|ы|е|у|ой)|ловкост(?:ь|и|ью)|интеллект(?:а|у|ом)?|мудрост(?:ь|и|ью)'
  + '|харизм(?:а|ы|е|у|ой)|телосложени(?:е|я|ю|ем|и)|сил|лов|инт|мдр|хар|тел)(?![а-я])';
const STATS_LIST = `${STAT}(?:\\s*(?:,|и)\\s*(?:к\\s+)?${STAT})*`;
const PREFIX = { 'сил': 'Сила', 'лов': 'Ловкость', 'инт': 'Интеллект', 'мдр': 'Мудрость', 'муд': 'Мудрость', 'хар': 'Харизма', 'тел': 'Телосложение' };
const NUM = '(?<![а-яa-z0-9])([+-])\\s*(\\d+)';
const ROLL = `(?:брос(?:ок|ку|ка|ки|кам|ков)|проверк${W}*|спасброс${W}*|модификатор${W}*)`;

const statsIn = (text) => (text.match(new RegExp(STAT, 'g')) || []).map((m) => PREFIX[m.slice(0, 3)]);
const zeros = () => Object.fromEntries(STATS.map((s) => [s, 0]));
const empty = () => ({ points: zeros(), roll: zeros(), adv: new Set(), dis: new Set(), armor: 0, attack: 0, hp: 0, mana: 0, hex: 0 });

// каждый найденный кусок текста учитывается только один раз
function parse(text) {
  const res = empty();
  let t = text.toLowerCase().replace(/ё/g, 'е').replace(/[−–]/g, '-');
  const take = (pattern, handler) => {
    t = t.replace(new RegExp(pattern, 'g'), (...m) => { handler(m); return ' ; '; });
  };
  const add = (bucket, statsText, value) => { for (const s of statsIn(statsText)) res[bucket][s] += value; };
  const signed = (m, s = 1, n = 2) => parseInt(m[s] + m[n], 10);

  // преимущество / помеха
  for (const [word, key] of [['преимуществ', 'adv'], ['помех', 'dis']]) {
    take(`(?<![а-я])${word}${W}*\\s+(?:на|к|в|при)\\s+(?:${ROLL}\\s+)?(?:(?:на|к)\\s+)?(атак${W}*|${STATS_LIST})`,
      (m) => (m[1].startsWith('атак') ? ['Атака'] : statsIn(m[1])).forEach((s) => res[key].add(s)));
    take(`(?<![а-я])${word}${W}*\\s+на\\s+${ROLL}\\s+атак${W}*`, () => res[key].add('Атака'));
  }
  // бросок атаки
  take(`${NUM}\\s*(?:к\\s+)?(?:${ROLL}\\s+(?:на\\s+)?атак${W}*|атаке|попаданию)`, (m) => { res.attack += signed(m); });
  // бросок характеристики: «+2 к броску силы», «бросок силы +2»
  take(`${NUM}\\s*(?:к\\s+)?${ROLL}\\s+(?:на\\s+)?(${STATS_LIST})`, (m) => add('roll', m[3], signed(m)));
  take(`${ROLL}\\s+(?:на\\s+)?(${STATS_LIST})\\s*:?\\s*${NUM}`, (m) => add('roll', m[1], signed(m, 2, 3)));
  // очки характеристик: «+4 к ОХ силы», «+4 ОХ к силе», «+4 к силе», «сила +4»
  take(`${NUM}\\s*(?:к\\s+)?(?:ох\\s+)?(?:к\\s+)?(${STATS_LIST})`, (m) => add('points', m[3], signed(m)));
  take(`(?<![а-я])(?:ох\\s+)?(${STATS_LIST})\\s*:?\\s*${NUM}(?!\\s*(?:к\\s|брон|защит|хекс|[dд]\\d))`,
    (m) => add('points', m[1], signed(m, 2, 3)));
  // остальное
  for (const [key, words] of [['armor', `(?:брон|защит)${W}*`], ['hp', `(?:hp|хп|здоров${W}*)`],
    ['mana', '(?:mana|ман[аеуы])'], ['hex', `хекс${W}*`]]) {
    const handler = (m) => { res[key] += signed(m); };
    take(`${NUM}\\s*(?:ед\\.?\\s*)?(?:к\\s+)?(?:макс${W}*\\s+)?${words}`, handler);
    take(`(?<![а-я])${words}\\s*:?\\s*${NUM}`, handler);
  }
  return res;
}

function combine(list) {
  const total = empty();
  for (const p of list) {
    for (const s of STATS) { total.points[s] += p.points[s]; total.roll[s] += p.roll[s]; }
    for (const key of ['adv', 'dis']) p[key].forEach((x) => total[key].add(x));
    for (const key of ['armor', 'attack', 'hp', 'mana', 'hex']) total[key] += p[key];
  }
  return total;
}

function describe(p) {
  const parts = [];
  for (const s of STATS) if (p.points[s]) parts.push(`${s} ${sign(p.points[s])} ОХ`);
  for (const s of STATS) if (p.roll[s]) parts.push(`бросок (${s}) ${sign(p.roll[s])}`);
  for (const s of [...p.adv].sort()) parts.push(`преимущество: ${s}`);
  for (const s of [...p.dis].sort()) parts.push(`помеха: ${s}`);
  for (const [key, name] of [['armor', 'защита'], ['attack', 'бросок атаки'], ['hp', 'HP'], ['mana', 'Mana'], ['hex', 'хексы']]) {
    if (p[key]) parts.push(`${name} ${sign(p[key])}`);
  }
  return parts.join(', ');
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

const Effects = { parse, combine, describe, findWeapons, WEAPON_PATTERNS };
globalThis.Effects = Effects;
if (typeof module !== 'undefined') module.exports = Effects;
})();
