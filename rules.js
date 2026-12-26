// Все игровые расчёты. Формулы и таблицы меняются здесь.
(() => {
'use strict';

const STATS = ['Сила', 'Ловкость', 'Интеллект', 'Мудрость', 'Харизма', 'Телосложение'];
const SHORT = { 'Сила': 'СИЛ', 'Ловкость': 'ЛОВ', 'Интеллект': 'ИНТ', 'Мудрость': 'МДР', 'Харизма': 'ХАР', 'Телосложение': 'ТЕЛ' };

// название: [очки характеристик, монеты судьбы]
const DIFFICULTY = {
  'Казуальный': [25, 3],
  'Лёгкий': [20, 2],
  'Нормальный': [15, 2],
  'Сложный': [10, 2],
  'Кошмарный': [8, 1],
};

const ALIGNMENTS = {
  'Законно-добрый (The Knight)': 'Совершает поступки, считающиеся в обществе правильными.',
  'Нейтрально-добрый (The Hero)': 'Делает всё, что может, чтобы помочь другим.',
  'Хаотично-добрый (The Rebel)': 'Действует по совести, что бы ни думали другие.',
  'Законно-нейтральный (The Judge)': 'Действует по закону, традиции или личному кодексу.',
  'Нейтральный (The Outsider)': 'Не принимает ничью сторону, делает то, что кажется лучшим.',
  'Хаотично-нейтральный (The Nomad)': 'Следует прихотям, личная свобода превыше всего.',
  'Законно-злой (The Overlord)': 'Методично берёт, что хочет, в рамках кодекса или порядка.',
  'Нейтрально-злой (The Villain)': 'Делает всё, что сойдёт с рук, без сострадания.',
  'Хаотично-злой (The Psychopath)': 'Спонтанная жестокость из жадности, ненависти или жажды крови.',
};

const MAX_LEVEL = 20;
const sign = (v) => (v >= 0 ? `+${v}` : `${v}`);
const fmt = (v) => String(Math.round(v * 100) / 100);

// Бонус к кубику. Предела нет: после 65 очков (+10) каждые следующие 10 дают ещё +1.
function modifier(points) {
  if (points < 0) return points - 2;
  if (points >= 65) return 10 + Math.floor((points - 65) / 10);
  let bonus = -2;
  for (const [need, value] of [[3, -1], [5, 0], [6, 1], [9, 2], [13, 3], [17, 4], [21, 5], [27, 6], [35, 7], [45, 8], [55, 9]]) {
    if (points >= need) bonus = value;
  }
  return bonus;
}

// 0: 0-4, 1: 5-12, 2: 13-20, 3: 21-34, 4: 35-44, 5: 45-64, 6: 65+
const tier = (points) => [5, 13, 21, 35, 45, 65].filter((x) => points >= x).length;

// 12 + прибавка за каждое очко по диапазонам (одинаково для HP и Mana)
function poolFromPoints(points) {
  if (points < 0) return Math.max(12 + points, 1);
  let total = 12;
  for (const [from, to, rate] of [[1, 4, 1], [5, 12, 1.5], [13, 20, 2], [21, 34, 3], [35, 44, 5], [45, 64, 6], [65, Infinity, 8]]) {
    total += Math.max(0, Math.min(points, to) - from + 1) * rate;
  }
  return total;
}

const levelBase = (level) => (level >= 15 ? 4 : level >= 10 ? 3 : level >= 5 ? 2.5 : 2);

// mods[0] - модификатор при получении 2 уровня, mods[1] - 3 уровня и т.д.
const poolFromLevels = (mods) => mods.reduce((sum, m, i) => sum + levelBase(i + 2) + Math.max(m, 0), 0);

// суммарные награды с 1 по указанный уровень
function levelRewards(level) {
  let points = 0;
  for (let l = 2; l <= level; l++) points += l <= 4 ? 2 : l <= 9 ? 3 : l <= 14 ? 6 : 8;
  return {
    points,
    skills: 1 + [1, 3, 5, 7, 9, 11, 13, 15, 17, 19, 20].filter((x) => x <= level).length,
    professions: [5, 10, 14, 18, 20].filter((x) => x <= level).length,
  };
}

const HEX_THRESHOLDS = {
  'Ловкость': [9, 17, 27, 45, 65],
  'Сила': [13, 27, 55, 65],
  'Телосложение': [17, 45, 65],
};

// главная характеристика даёт бонус полностью, вторичные - половину (вниз)
function hexBonuses(stats, mainStat) {
  const result = {};
  for (const [name, limits] of Object.entries(HEX_THRESHOLDS)) {
    const count = limits.filter((x) => stats[name] >= x).length;
    result[name] = name === mainStat ? count : Math.floor(count / 2);
  }
  return result;
}

const flightHexes = (baseHexes) => (baseHexes >= 5 ? 3 : 2);

const AGI_DAMAGE = [-2, 0, 1, 2, 6, 12, 18];
const STR_DAMAGE = [-2, 0, 3, 6, 12, 24, 36];
const SPELL_DAMAGE = [-2, 0, 1, 2, 4, 6, 10];
const PERCEPTION = [-2, 0, 1, 2, 3, 4, 6];
const PRICE = [1.5, 1, 0.75, 0.6, 0.4, 0.3, 0.1];

// пассивные эффекты каждой характеристики
function statEffects(stats) {
  const [s, a, i, w, c, t] = STATS.map((n) => tier(stats[n]));
  const res = {
    'Сила': [`Бросок на количество урона: ${sign(STR_DAMAGE[s])}`],
    'Ловкость': [`Базовый урон: ${sign(AGI_DAMAGE[a])}`],
    'Интеллект': [`Базовый урон заклинаний: ${sign(SPELL_DAMAGE[i])}`],
    'Мудрость': [`Осмотр и поиск ловушек: ${sign(PERCEPTION[w])}`],
    'Харизма': [`Изменение цены от броска: x${PRICE[c]}`],
    'Телосложение': [],
  };
  if (s === 4) res['Сила'].push('15% шанс оглушить цель при атаке');
  if (s === 6) res['Сила'].push('20% шанс оглушения, преимущество на бросок атаки');
  if (a === 4) res['Ловкость'].push('Пассивная незаметность');
  if (a === 6) res['Ловкость'].push('Два действия за ход');
  if (i >= 3) res['Интеллект'].push(`Контроль: ${i === 6 ? 'сверхбольшие' : i >= 4 ? 'большие' : 'средние'} заклинания`);
  if (w === 4) res['Мудрость'].push('Базовые 2-6 на осмотре/поиске можно считать за 8 (не крит. провал)');
  if (w === 6) res['Мудрость'].push('Тёмное зрение');
  if (c === 4) res['Харизма'].push('Преодоление языкового барьера');
  if (c === 6) res['Харизма'].push('Понимание животных, +2 к удаче и молитве');
  if (t === 4) res['Телосложение'].push('30% сопротивление магии');
  if (t === 6) res['Телосложение'].push('Иммунитет к большинству эффектов');
  return res;
}

function sizeName(heightCm) {
  if (heightCm <= 0) return '—';
  if (heightCm <= 50) return 'Крошечный';
  if (heightCm <= 140) return 'Маленький';
  if (heightCm <= 185) return 'Средний';
  if (heightCm <= 220) return 'Большой';
  return 'Гигантский';
}

// какими характеристиками можно атаковать этим оружием
function attackStats(weapon) {
  if (weapon.category === 'Без оружия') return ['Сила', 'Ловкость', 'Телосложение'];
  if (weapon.category === 'Щиты' || weapon.props.includes('Фехтовальное')) return ['Сила', 'Ловкость'];
  if (weapon.props.includes('Силовое')) return ['Сила'];
  return ['Ловкость'];
}

function weaponDamage(stats, weapon, stat, twoHands, freeHands) {
  const mod = modifier(stats[stat]);
  const base = stat === 'Ловкость' ? AGI_DAMAGE[tier(stats[stat])] : 0;
  let amount = stat === 'Сила' ? STR_DAMAGE[tier(stats[stat])] : 0;
  const notes = [];
  if (twoHands && weapon.props.includes('Универсальное')) {
    amount += 6;
    notes.push('+6 количественного урона за хват двумя руками');
  }
  if (weapon.category === 'Без оружия') {
    const positive = Math.max(mod, 0);
    const bonus = 1 + positive + (freeHands ? Math.ceil(positive / 2) : 0);
    amount += bonus;
    notes.push(`+${bonus} количественного урона (${freeHands ? 'руки свободны' : 'в руках оружие/щит'})`);
  }
  return { mod, base, amount, notes };
}

// урон самого персонажа кулаками в виде 2d3+4: кубы, кость («базовый урон») и бонус («количественный»)
function fistDamage(stats, stat, freeHands, fx) {
  const positive = Math.max(modifier(stats[stat]), 0);
  const base = stat === 'Ловкость' ? AGI_DAMAGE[tier(stats[stat])] : 0;
  const strength = stat === 'Сила' ? STR_DAMAGE[tier(stats[stat])] : 0;
  const unarmed = 1 + positive + (freeHands ? Math.ceil(positive / 2) : 0);
  const dice = Math.max(1 + fx.dmgDice, 1);
  const size = Math.max(3 + base + fx.dmgBase, 1);
  const bonus = strength + unarmed + fx.dmgFlat;
  const formula = `${dice > 1 ? dice : ''}d${size}${bonus ? sign(bonus) : ''}`;
  return { dice, size, bonus, formula, base, strength, unarmed };
}

function rollDamage({ dice, size, bonus }, random = Math.random) {
  const rolls = Array.from({ length: Math.min(dice, 100) }, () => 1 + Math.floor(random() * size));
  return { rolls, total: Math.max(rolls.reduce((x, y) => x + y, 0) + bonus, 0) };
}

// «база + per за каждые every ОХ характеристики» (свои шкалы и переносимый вес)
const ruleMax = ({ base, per, every, stat }, stats) => Math.max(base + Math.floor(stats[stat] / every) * per, 0);

// подставляет положительный модификатор атакующей характеристики в описание навыка
const fillAbility = (text, mod) => text.replace(
  /положительный модификатор(?: вашей)?(?: атакующей характеристики| ловкости)?/g, String(Math.max(mod, 0)));

const Rules = {
  STATS, SHORT, DIFFICULTY, ALIGNMENTS, MAX_LEVEL, HEX_THRESHOLDS,
  sign, fmt, modifier, tier, poolFromPoints, poolFromLevels, levelRewards, hexBonuses, flightHexes,
  statEffects, sizeName, attackStats, weaponDamage, fistDamage, rollDamage, ruleMax, fillAbility,
};
globalThis.Rules = Rules;
if (typeof module !== 'undefined') module.exports = Rules;
})();
