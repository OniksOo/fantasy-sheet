// Проверка расчётов: node tests.js
const assert = require('assert');
require('./data.js');
const R = require('./rules.js');
const E = require('./effects.js');

for (const [p, v] of [[0, 12], [4, 16], [5, 17.5], [12, 28], [13, 30], [20, 44], [21, 47], [34, 86], [35, 91], [44, 136], [45, 142], [48, 160]]) {
  assert.strictEqual(R.poolFromPoints(p), v, `HP при ${p}`);
}
for (const [p, v] of [[-1, -3], [0, -2], [3, -1], [5, 0], [6, 1], [9, 2], [13, 3], [17, 4], [21, 5], [27, 6], [35, 7], [45, 8], [55, 9], [65, 10], [75, 11], [105, 14]]) {
  assert.strictEqual(R.modifier(p), v, `модификатор при ${p}`);
}
assert.deepStrictEqual([50, 51, 140, 141, 185, 186, 220, 221].map(R.sizeName),
  ['Крошечный', 'Маленький', 'Маленький', 'Средний', 'Средний', 'Большой', 'Большой', 'Гигантский']);
assert.deepStrictEqual([1, 2, 3, 5, 20].map((l) => R.levelRewards(l).skills), [2, 2, 3, 4, 12]);
for (const t of ['+4 к ОХ силы', '+4 ОХ к силе', '+4 к силе', 'Сила +4', 'ОХ силы +4']) assert.strictEqual(E.parse(t).points['Сила'], 4, t);
for (const t of ['+2 к броску силы', 'бросок силы +2']) assert.strictEqual(E.parse(t).roll['Сила'], 2, t);
assert.ok(E.parse('Преимущество на силу').adv.has('Сила'));
for (const t of ['+3 к броне', '+3 к защите', 'Броня +3']) assert.strictEqual(E.parse(t).armor, 3, t);
for (const n of Object.keys(WEAPONS)) if (n !== 'Без оружия') assert.deepStrictEqual(E.findWeapons(n), [n], n);
assert.deepStrictEqual(E.findWeapons('Железная цепь, меч-трава, лукошко'), []);
console.log('Все проверки пройдены');
