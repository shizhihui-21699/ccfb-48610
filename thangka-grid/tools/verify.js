/* 数据与布局自检：node tools/verify.js
 * 校验：格网坐标闭合、光轮格点、所有类别/姿式/画心组合下
 *       主格不越界、胁侍不压身光且在画心内。 */
const assert = require('assert');
const T = require('../app.js');

let pass = 0;
const ok = (cond, msg) => { assert.ok(cond, msg); pass++; };

// 1. 主尊剖面完整性
for (const cat of T.CATEGORIES) {
  for (const posture of ['stand', 'seat']) {
    const p = T.PROFILES[`${cat.id}-${posture}`];
    assert.ok(p, `缺少剖面 ${cat.id}-${posture}`);
    const ys = p.rows.map((r) => r.y);
    for (let i = 1; i < ys.length; i++) ok(ys[i] > ys[i - 1], `${cat.id}-${posture} 行线单调递增`);
    ok(ys[0] === 0, `${cat.id}-${posture} 顶线 y=0`);
    ok(ys[ys.length - 1] === p.total, `${cat.id}-${posture} 底线 ${ys.at(-1)} === 定数 ${p.total}`);
    for (const hk of ['head', 'body']) {
      const h = p.halos[hk];
      ok(h && [h.cx, h.cy, h.r].every(Number.isFinite), `${cat.id}-${posture} ${hk} 光轮数值完整`);
      ok(Number.isInteger(h.cx) && Number.isInteger(h.cy) && Number.isInteger(h.r),
        `${cat.id}-${posture} ${hk} 圆心半径均为整指格点 (${h.cx},${h.cy},R${h.r})`);
    }
    ok(p.fig && p.fig.head && p.fig.torso, `${cat.id}-${posture} 骨架数据存在`);
  }
}

// 2. 四类定数与史料一致
const totals = Object.fromEntries(T.CATEGORIES.map((c) => [c.id, [c.totalStand, c.totalSeat]]));
assert.deepStrictEqual(totals.buddha, [125, 68]);
assert.deepStrictEqual(totals.bodhisattva, [120, 68]);
assert.deepStrictEqual(totals.tara, [108, 62]);
assert.deepStrictEqual(totals.wrathful, [96, 60]);
pass += 4;

// 3. 布局组合矩阵
const sizes = [
  [300, 450], [400, 600], [500, 750], [600, 900], [700, 1050], [800, 1200],
  [260, 520], [400, 800], [350, 350],
];
for (const cat of T.CATEGORIES) {
  for (const posture of ['stand', 'seat']) {
    for (const [w, h] of sizes) {
      for (const attOn of [true, false]) {
        const s = Object.assign({}, T.DEFAULT_STATE, { cat: cat.id, posture, w, h, attOn, marginMode: 'auto' });
        const L = T.computeLayout(s);
        const tag = `${cat.id}/${posture}/${w}x${h}/att${attOn}`;
        ok(L.kM > 0.2, `${tag} 缩尺为正`);
        // 主格框映射后在画心内
        const F = L.main.frame;
        const x0 = L.MX(F.xmin), x1 = L.MX(F.xmax), y0 = L.MY(F.ymin), y1 = L.MY(F.ymax);
        ok(x0 >= -0.01 && x1 <= w + 0.01 && y0 >= -0.01 && y1 <= h + 0.01,
          `${tag} 主格越界: x[${x0.toFixed(1)},${x1.toFixed(1)}] y[${y0.toFixed(1)},${y1.toFixed(1)}] 画心 ${w}x${h}`);
        ok(L.margins.l >= 5.9 && L.margins.r >= 5.9 && L.margins.t >= 5.9 && L.margins.b >= 5.9,
          `${tag} 边距不小于安全值: ${JSON.stringify(L.margins)}`);
        if (attOn) {
          ok(L.atts.length === 2, `${tag} 两个胁侍`);
          for (const t of L.atts) {
            const b = t.box;
            ok(b.ax >= -0.01 && b.ay >= -0.01 && b.ax + b.aw <= w + 0.01 && b.ay + b.ah <= h + 0.01,
              `${tag} 胁侍 ${t.meta.name} 越界 ${JSON.stringify({ ax: b.ax, ay: b.ay, aw: b.aw, ah: b.ah })}`);
            ok(t.ok, `${tag} 胁侍 ${t.meta.name} 压身光或净距不足: clear=${t.clear}mm`);
            ok(t.heightMm > 20, `${tag} 胁侍落纸高合理: ${t.heightMm}mm`);
          }
        }
      }
    }
  }
}

// 4. 几何函数：矩形 [10,20]×[10,20]，圆心(100,15) r=5；最近点(20,15)，距离 80，净距 75
assert.strictEqual(T.rectCircleClearance(10, 10, 10, 10, 100, 15, 5), 75);
pass++;

console.log(`✓ 全部通过：${pass} 项断言`);
console.log('四类定数：佛125(立)/68(坐格)、菩萨120/68、度母108/62、忿怒96/60');
