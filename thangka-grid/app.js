/*
 * 唐卡起稿 · 度量经格网
 * 原生 JavaScript（无框架、无依赖），SVG 渲染。
 *
 * 数据依据：
 *  - 《造像量度经》十/九/八/六卡（怍）量度体系（康·格桑益希《藏传佛教造像量度经》，《宗教学研究》2007-2）
 *  - 丹巴绕登（西藏大学教授、唐卡大师）2008 西藏传统文化艺术高层论坛传本：
 *      佛 125 指（十二指半为一面，十面）、慈悲菩萨 120 指（十二指为一怍，十怍）、
 *      度母/母续女神 108 指（九怍）、忿怒护法 96 指（八怍）、矮鬼 72 指、阿罗汉 96 指
 *  - 中国唐卡网《佛化身和报身像唐卡绘制的度量》（佛 125 指分段、坐佛五掌半、膝宽四面加四）
 *  - 中国唐卡网《佛像座椅唐卡绘画的度量》（莲座、靠背圆圈与同心圆格点做法）
 *  - 故宫博物院《宫廷唐卡绘画技法研究——以养心殿〈文殊菩萨画像〉轴唐卡为例》（米字辅助线、圆规画圆）
 *
 * 坐标约定：所有格网数据以“指”为单位；主尊中轴为 x=0，y 自顶线（顶髻/发顶）向下为正。
 * 渲染时由 computeLayout() 把指坐标等比映射到画心毫米坐标（SVG viewBox 单位即 mm）。
 */
(function (root, factory) {
  const api = factory();
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  root.ThangkaGrid = api;
  if (typeof document !== 'undefined') {
    if (document.readyState === 'loading') {
      document.addEventListener('DOMContentLoaded', () => api.mount());
    } else {
      api.mount();
    }
  }
})(typeof window !== 'undefined' ? window : globalThis, function () {
  'use strict';

  /* ---------------- 常量与工具 ---------------- */

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const r1 = (v) => Math.round(v * 10) / 10;
  const r2 = (v) => Math.round(v * 100) / 100;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) =>
    ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** 矩形与圆“盘”的间距：>0 表示矩形整体在圆外（返回值为到圆周的净距 mm） */
  function rectCircleClearance(rx, ry, rw, rh, cx, cy, r) {
    const nx = clamp(cx, rx, rx + rw);
    const ny = clamp(cy, ry, ry + rh);
    return Math.hypot(cx - nx, cy - ny) - r;
  }

  const CANVAS_PRESETS = [
    { id: 'p3045', label: '30 × 45 cm', w: 300, h: 450 },
    { id: 'p4060', label: '40 × 60 cm', w: 400, h: 600 },
    { id: 'p5075', label: '50 × 75 cm', w: 500, h: 750 },
    { id: 'p6090', label: '60 × 90 cm', w: 600, h: 900 },
    { id: 'p70105', label: '70 × 105 cm', w: 700, h: 1050 },
    { id: 'p80120', label: '80 × 120 cm', w: 800, h: 1200 },
  ];

  const CATEGORIES = [
    {
      id: 'buddha', name: '佛', glyph: '佛',
      sub: '释迦牟尼 · 寂静相',
      totalStand: 125, totalSeat: 68,
      cardStand: '十面部 · 一百二十五指', cardSeat: '坐格五掌半 · 六十八指',
      atts: [
        { name: '迦叶尊者', role: '左胁侍 · 弟子', kind: 'disciple', side: -1 },
        { name: '阿难尊者', role: '右胁侍 · 弟子', kind: 'disciple', side: 1 },
      ],
    },
    {
      id: 'bodhisattva', name: '菩萨', glyph: '萨',
      sub: '文殊 / 慈氏类 · 报身相',
      totalStand: 120, totalSeat: 68,
      cardStand: '十怍 · 一百二十指', cardSeat: '坐格五掌半 · 六十八指',
      atts: [
        { name: '左胁侍菩萨', role: '左胁侍 · 菩萨', kind: 'bodhisattva', side: -1 },
        { name: '右胁侍菩萨', role: '右胁侍 · 菩萨', kind: 'bodhisattva', side: 1 },
      ],
    },
    {
      id: 'tara', name: '度母', glyph: '母',
      sub: '救度母 · 天女相',
      totalStand: 108, totalSeat: 62,
      cardStand: '九怍 · 一百零八指', cardSeat: '坐格 · 六十二指',
      atts: [
        { name: '左胁侍天女', role: '左胁侍 · 天女', kind: 'devi', side: -1 },
        { name: '右胁侍天女', role: '右胁侍 · 天女', kind: 'devi', side: 1 },
      ],
    },
    {
      id: 'wrathful', name: '忿怒尊', glyph: '怒',
      sub: '明王 / 护法 · 威怒相',
      totalStand: 96, totalSeat: 60,
      cardStand: '八怍 · 九十六指', cardSeat: '坐格 · 六十指',
      atts: [
        { name: '左胁侍护法', role: '左胁侍 · 护法', kind: 'wrathAtt', side: -1 },
        { name: '右胁侍护法', role: '右胁侍 · 护法', kind: 'wrathAtt', side: 1 },
      ],
    },
  ];

  /* ---------------- 主尊格网数据（坐标单位：指） ----------------
   * rows  : 横向定数线（y 为距顶线的指坐标，n 为部位名，k 为关键线）
   * cols  : 关键竖向宽度线
   * pts   : 额外定位点（成对宽度点 / 光轮点等）
   * halos : 头光 / 身光（圆心、半径均为整指或经制坐标，四正点落格）
   * fig   : 起稿骨架（头椭圆、躯干、四肢折线、膝圆、座）
   * canon : 经文分段原文数据（度量表面板引用）
   */

  const PROFILES = {
    /* ===== 佛 · 立姿（丹巴绕登传本：十二指半为一面，十面 = 125 指） ===== */
    'buddha-stand': {
      total: 125, postureLabel: '立姿',
      frame: { xmin: -58, xmax: 58, ymin: -16, ymax: 140 },
      rows: [
        { y: 0, n: '顶髻顶（总高起线）', k: true },
        { y: 4, n: '肉髻根 · 肉髻高四指' },
        { y: 8, n: '发际 · 肉髻根至发际四指半' },
        { y: 12, n: '眉间白毫（头光心线）', k: true },
        { y: 14, n: '眼平线 · 白毫下二指画眼' },
        { y: 17, n: '鼻尖 · 白毫至鼻四指' },
        { y: 21, n: '唇 · 口宽四指' },
        { y: 25, n: '颏下 · 面长十二指余' },
        { y: 29, n: '颈根 · 颈长四指、颈宽八指' },
        { y: 41, n: '心窝（身光心线）· 颈至心一面', k: true },
        { y: 53, n: '肚脐 · 心至脐一面（十二指半）', k: true },
        { y: 65, n: '会阴 / 阴藏 · 脐至阴一面', k: true },
        { y: 69, n: '胯骨底 · 髋高四指、髋宽十八指' },
        { y: 93, n: '膝 · 大腿长二十四指（身光下正点）', k: true },
        { y: 97, n: '膝下 · 膝骨高四指' },
        { y: 121, n: '踝 · 小腿长二十四指' },
        { y: 125, n: '足底 · 总高一百二十五指', k: true },
      ],
      cols: [
        { x: -9, n: '耳线（两耳相去十八指）' }, { x: 9, n: '耳线' },
        { x: -12, n: '胸侧线（胸宽二十五指）' }, { x: 12, n: '胸侧线' },
        { x: -7, n: '膝线' }, { x: 7, n: '膝线' },
      ],
      pts: [
        { x: -9, y: 14, n: '左耳梢', tip: '左耳 · 与眼梢齐平，两耳间距 18 指' },
        { x: 9, y: 14, n: '右耳梢', tip: '右耳 · 耳长四指' },
        { x: -13, y: 31, n: '左肩端', tip: '肩端 · 肩圆满；颈至肩脖十二指' },
        { x: 13, y: 31, n: '右肩端', tip: '肩端' },
        { x: -12, y: 41, n: '左胸', tip: '胸膛宽 25 指、胸围 56 指' },
        { x: 12, y: 41, n: '右胸', tip: '两乳之间十二指半' },
        { x: -15, y: 66, n: '左肘', tip: '肘 · 前臂十六指' },
        { x: 15, y: 66, n: '右肘', tip: '肘' },
        { x: -13, y: 92, n: '左腕', tip: '腕至手尖十二指、掌长七指宽五指' },
        { x: 13, y: 92, n: '右腕', tip: '手 · 中指长五指' },
        { x: -7, y: 93, n: '左膝', tip: '膝骨圆好' },
        { x: 7, y: 93, n: '右膝', tip: '膝' },
        { x: -6, y: 125, n: '左足', tip: '足 · 足踵四指，足面如龟背' },
        { x: 6, y: 125, n: '右足', tip: '双足平立' },
      ],
      halos: {
        head: { cx: 0, cy: 12, r: 16, label: '头光 · 心在白毫格点 · R16 指', basis: '圆心＝中轴×眉间白毫线；半径十六指，上正点距顶髻四指，合“顶髻与圆圈间留一点空隙”。' },
        body: { cx: 0, cy: 41, r: 52, label: '身光 · 心在心窝格点 · R52 指', basis: '圆心＝中轴×心窝线（圆规第一支点，传统多取心轮）；半径取心窝至膝线之距 52 指，下正点落在双膝中点 (0,93)，四正点皆在格线上。' },
      },
      flame: false,
      fig: {
        head: [0, 12.5, 9.5, 12.5],
        torso: [[-13, 30], [-12, 41], [-9, 53], [-9, 65], [9, 65], [9, 53], [12, 41], [13, 30]],
        arms: [
          [[-13, 31], [-16, 62], [-13, 92]],
          [[13, 31], [16, 62], [13, 92]],
        ],
        legs: [
          [[-9, 65], [-7, 93], [-5, 118], [-6, 125]],
          [[9, 65], [7, 93], [5, 118], [6, 125]],
        ],
        kneeR: 4.5,
        base: { y: 125, h: 14, halfW: 26, kind: 'lotusStand' },
      },
      canon: [
        { len: '4', label: '肉髻高（高宽各四指）' }, { len: '4.5', label: '肉髻至额头' },
        { len: '4', label: '发际至眉间白毫' }, { len: '4', label: '白毫至鼻尖' },
        { len: '4.5', label: '鼻尖至嘴唇' }, { len: '4', label: '脖颈长（颈宽八指）' },
        { len: '12.5', label: '颈至心口（一个面部宽）' }, { len: '12.5', label: '心口至脐' },
        { len: '12.5', label: '脐至会阴（会阴至肉髻合六十二指）' },
        { len: '4', label: '髋部高' }, { len: '24', label: '大腿长' }, { len: '4', label: '膝盖高' },
        { len: '24', label: '小腿长' }, { len: '4.5', label: '脚厚' },
      ],
    },

    /* ===== 菩萨 · 立姿（《续补》：十搩百二十指，与佛无异；面手足有异） ===== */
    'bodhisattva-stand': {
      total: 120, postureLabel: '立姿',
      frame: { xmin: -58, xmax: 58, ymin: -20, ymax: 134 },
      rows: [
        { y: 0, n: '宝顶（顶尖宝严二指）', k: true },
        { y: 2, n: '宝珠 / 宝冠顶' },
        { y: 8, n: '发际 · 发攒高八指向后倾' },
        { y: 12, n: '眉间白毫（头光心线）', k: true },
        { y: 14, n: '眼 · 目长三指、宽一指如莲瓣' },
        { y: 20, n: '颏 · 面如鸟卵、喜悦慈爱' },
        { y: 24, n: '颈根 · 颈三道纹' },
        { y: 36, n: '心窝（身光心线）· 颈下至心十二指', k: true },
        { y: 48, n: '肚脐 · 心至脐十二指', k: true },
        { y: 60, n: '阴藏 · 脐至阴十二指', k: true },
        { y: 64, n: '胯 · 两脾枢外边相去十九指' },
        { y: 88, n: '膝 · 大腿二十四指（身光下正点）', k: true },
        { y: 92, n: '膝下 · 膝骨四指' },
        { y: 116, n: '踝 · 小腿二十四指' },
        { y: 120, n: '足底 · 总高一百二十指（十怍）', k: true },
      ],
      cols: [
        { x: -8, n: '面宽线' }, { x: 8, n: '面宽线' },
        { x: -11, n: '肩线（天男相、轻健）' }, { x: 11, n: '肩线' },
        { x: -7, n: '腰线（比佛略细）' }, { x: 7, n: '腰线' },
        { x: -9.5, n: '脾枢线（相去十九指）' }, { x: 9.5, n: '脾枢线' },
      ],
      pts: [
        { x: 0, y: -2, n: '顶严宝珠', tip: '顶髻上宝珠高两指、周长六指' },
        { x: -8, y: 14, n: '左眼', tip: '菩萨目长三指、宽半至一指，似莲华瓣' },
        { x: 8, y: 14, n: '右眼', tip: '眼形修长' },
        { x: -11, y: 30, n: '左肩', tip: '宝冠璎珞、华鬘络腋' },
        { x: 11, y: 30, n: '右肩', tip: '天男相，如十六岁童相，无髭' },
        { x: -7, y: 52, n: '左腰', tip: '腰肢比男相略细，成窈窕之相' },
        { x: 7, y: 52, n: '右腰', tip: '' },
        { x: -9.5, y: 64, n: '左脾枢', tip: '两脾枢外边相去十九指' },
        { x: 9.5, y: 64, n: '右脾枢', tip: '' },
        { x: -7, y: 88, n: '左膝', tip: '' }, { x: 7, y: 88, n: '右膝', tip: '' },
        { x: -6, y: 120, n: '左足', tip: '菩萨足式多变化，可绘庄严鞋履' },
        { x: 6, y: 120, n: '右足', tip: '' },
      ],
      halos: {
        head: { cx: 0, cy: 13, r: 18, label: '头光 · 心在白毫附近格点 · R18 指', basis: '圆心取中轴×面心格点 (0,13)；宝冠较高，半径取十八指以包住宝顶并留空隙。' },
        body: { cx: 0, cy: 36, r: 52, label: '身光 · 心在心窝格点 · R52 指', basis: '半径＝心窝 (0,36) 至膝线 (0,88) 之距 52 指，下正点落双膝中点。' },
      },
      flame: false,
      fig: {
        head: [0, 11, 8.5, 11],
        crown: [[0, -2], [-6, 2], [-7, 8], [7, 8], [6, 2]],
        torso: [[-11, 29], [-10, 40], [-7, 52], [-9.5, 64], [9.5, 64], [7, 52], [10, 40], [11, 29]],
        arms: [
          [[-11, 30], [-14, 60], [-11, 88]],
          [[11, 30], [14, 60], [11, 88]],
        ],
        legs: [
          [[-9.5, 64], [-7, 88], [-5, 116], [-6, 120]],
          [[9.5, 64], [7, 88], [5, 116], [6, 120]],
        ],
        kneeR: 4,
        base: { y: 120, h: 12, halfW: 24, kind: 'lotusStand' },
      },
      canon: [
        { len: '10搩×12', label: '菩萨身纵广约等十搩，共一百二十指（《续补》）' },
        { len: '8', label: '发攒高（向后倾）' }, { len: '2', label: '顶尖宝严高' },
        { len: '3 / 1', label: '目长三指、宽一指' },
        { len: '19', label: '两脾枢外边相去' },
        { len: '半指', label: '鼻准及颏下可比佛各加半指' },
      ],
    },

    /* ===== 度母 · 立姿（九怍 108 指分段，康·格桑益希传本） ===== */
    'tara-stand': {
      total: 108, postureLabel: '立姿',
      frame: { xmin: -54, xmax: 54, ymin: -22, ymax: 123 },
      rows: [
        { y: 0, n: '发顶 / 冠顶（发高六指后倾）', k: true },
        { y: 3, n: '发际 · 发际三指' },
        { y: 7, n: '眉间白毫（头光心线）', k: true },
        { y: 10, n: '眼 · 眼长三指宽半指' },
        { y: 15, n: '喉 / 颏 · 面轮至喉十二指（卵形面）' },
        { y: 18, n: '颈根 · 颈三指', k: true },
        { y: 30, n: '心窝（身光心线）· 喉至心十二指', k: true },
        { y: 42, n: '肚脐 · 心至脐十二指', k: true },
        { y: 54, n: '阴藏 · 脐至阴十二指（横广半程）', k: true },
        { y: 78, n: '膝 · 股长二十四指（身光下正点）', k: true },
        { y: 81, n: '膝下 · 膝盖三指' },
        { y: 105, n: '踝 · 胫长二十四指' },
        { y: 108, n: '足趺 / 足底 · 总高一百零八指（九怍）', k: true },
      ],
      cols: [
        { x: -10, n: '腋线（心至两腋各十指）' }, { x: 10, n: '腋线' },
        { x: -24, n: '臂端线（两臂各十四指）' }, { x: 24, n: '臂端线' },
        { x: -42, n: '腕线（前臂各十八指）' }, { x: 42, n: '腕线' },
        { x: -54, n: '手尖 / 横广界（手各十二指，半广五十四）' }, { x: 54, n: '横广界' },
      ],
      pts: [
        { x: -7, y: 10, n: '左眼', tip: '度母眼似伏波罗华瓣，长三指' },
        { x: 7, y: 10, n: '右眼', tip: '' },
        { x: -10, y: 30, n: '左腋', tip: '心窝平量至两腋各 10 指（共 20）' },
        { x: 10, y: 30, n: '右腋', tip: '' },
        { x: -24, y: 46, n: '左肘', tip: '两臂各十四指（共二十八）' },
        { x: 24, y: 46, n: '右肘', tip: '' },
        { x: -42, y: 60, n: '左腕', tip: '两前臂各十八指（共三十六）' },
        { x: 42, y: 60, n: '右腕', tip: '' },
        { x: -54, y: 72, n: '左手尖', tip: '手各十二指（共二十四）；横广合一百零八，与长相等' },
        { x: 54, y: 72, n: '右手尖', tip: '纵广相称' },
        { x: -6, y: 78, n: '左膝', tip: '膝盖三指' }, { x: 6, y: 78, n: '右膝', tip: '' },
        { x: -5, y: 108, n: '左足', tip: '足趺（脚踵）三指，手足胫梢皆细' },
        { x: 5, y: 108, n: '右足', tip: '' },
      ],
      halos: {
        head: { cx: 0, cy: 8, r: 14, label: '头光 · 心在白毫格点 · R14 指', basis: '圆心 (0,8) 白毫线；半径十四指，四正点落整指格。' },
        body: { cx: 0, cy: 30, r: 48, label: '身光 · 心在心窝格点 · R48 指', basis: '半径＝心窝 (0,30) 至膝线 (0,78) 之距 48 指；横广链半程亦为 54，光轮收至膝线。' },
      },
      flame: false,
      fig: {
        head: [0, 9, 7.5, 10],
        crown: [[0, 0], [-5, 3], [-6, 8], [6, 8], [5, 3]],
        torso: [[-10, 28], [-9, 38], [-7, 48], [-6, 54], [6, 54], [7, 48], [9, 38], [10, 28]],
        arms: [
          [[-10, 30], [-24, 46], [-42, 60]],
          [[10, 30], [24, 46], [42, 60]],
        ],
        legs: [
          [[-6, 54], [-6, 78], [-5, 105], [-5, 108]],
          [[6, 54], [6, 78], [5, 105], [5, 108]],
        ],
        kneeR: 3,
        base: { y: 108, h: 12, halfW: 22, kind: 'lotusStand' },
      },
      canon: [
        { len: '3', label: '发际' }, { len: '12', label: '面轮至喉' }, { len: '3', label: '颈部' },
        { len: '12', label: '喉至心窝' }, { len: '12', label: '心窝至肚脐' }, { len: '12', label: '肚脐至阴藏' },
        { len: '24', label: '股长' }, { len: '24', label: '胫长' }, { len: '3', label: '膝盖' }, { len: '3', label: '足趺' },
        { len: '10×2', label: '心窝至两腋各十指' }, { len: '18×2', label: '两前臂各十八指' },
        { len: '14×2', label: '两臂各十四指' }, { len: '12×2', label: '手各十二指' },
      ],
    },

    /* ===== 忿怒尊 · 立姿（八怍 96 指；右屈左伸，足距三怍 36 指） ===== */
    'wrathful-stand': {
      total: 96, postureLabel: '立姿',
      frame: { xmin: -50, xmax: 50, ymin: -20, ymax: 113 },
      rows: [
        { y: 0, n: '焰发顶 / 宝冠', k: true },
        { y: 4, n: '发际 · 发际四指（红发上竖）' },
        { y: 10, n: '怒目 / 白毫处（头光心线）', k: true },
        { y: 16, n: '面轮至颈 · 十二指（方面四方形）' },
        { y: 28, n: '心窝（身光心线）· 颈至心十二指', k: true },
        { y: 40, n: '肚脐 · 心至脐十二指', k: true },
        { y: 52, n: '阴藏 · 脐至阴十二指', k: true },
        { y: 70, n: '膝 · 股长十八指（身光下正点）', k: true },
        { y: 74, n: '膝下 · 膝盖四指' },
        { y: 92, n: '踝 · 胫长十八指' },
        { y: 96, n: '足 / 趾 · 总高九十六指（八怍）', k: true },
      ],
      cols: [
        { x: -10, n: '腋线（心至两腋各十）' }, { x: 10, n: '腋线' },
        { x: -22, n: '臂线（两臂各十二）' }, { x: 22, n: '臂线' },
        { x: -36, n: '腕线（前臂各十四）' }, { x: 36, n: '腕线' },
        { x: -18, n: '足距线（两脚相去三怍三十六指）' }, { x: 18, n: '足距线' },
      ],
      pts: [
        { x: 0, y: 10, n: '怒目中心', tip: '忿怒神眼形圆，盛怒相' },
        { x: -10, y: 10, n: '左目', tip: '方面四方形，忿怒相' },
        { x: 10, y: 10, n: '右目', tip: '三目常见' },
        { x: -10, y: 28, n: '左腋', tip: '心窝至两腋各 10 指（共 20）' },
        { x: 10, y: 28, n: '右腋', tip: '' },
        { x: -22, y: 42, n: '左肘', tip: '两臂各十二指' },
        { x: 22, y: 42, n: '右肘', tip: '' },
        { x: -36, y: 56, n: '左腕', tip: '两前臂各十四指' },
        { x: 36, y: 56, n: '右腕', tip: '手各十二指' },
        { x: -20, y: 78, n: '屈腿膝（右曲）', tip: '一般姿势右曲弯、左伸展，山临岳发之势' },
        { x: 12, y: 70, n: '伸腿膝（左伸）', tip: '' },
        { x: -18, y: 96, n: '右足', tip: '两脚间距 36 指（三怍）' },
        { x: 18, y: 96, n: '左足', tip: '足下莲座一怍十二指（伏魔生灵八、明轮一、莲花三）' },
      ],
      halos: {
        head: { cx: 0, cy: 10, r: 15, label: '头光 · 心在怒目格点 · R15 指', basis: '圆心 (0,10)；忿怒尊头光外常加火焰纹，圆周一仍落格。' },
        body: { cx: 0, cy: 28, r: 42, label: '身光（火焰背光）· 心在心窝 · R42 指', basis: '半径＝心窝 (0,28) 至膝线 (0,70) 之距 42 指；外圈可按等距格点加火焰。' },
      },
      flame: true,
      fig: {
        head: [0, 10, 10, 11],
        crown: [[0, -2], [-8, 2], [-10, 6], [-6, 4], [-4, 9], [0, 5], [4, 9], [6, 4], [10, 6], [8, 2]],
        torso: [[-11, 26], [-12, 38], [-10, 48], [-8, 52], [8, 52], [10, 48], [12, 38], [11, 26]],
        arms: [
          [[-10, 28], [-22, 42], [-36, 56]],
          [[10, 28], [22, 42], [36, 56]],
        ],
        legs: [
          [[-8, 52], [-20, 78], [-16, 90], [-18, 96]],
          [[8, 52], [12, 70], [15, 90], [18, 96]],
        ],
        kneeR: 5,
        base: { y: 96, h: 16, halfW: 30, kind: 'wrathSeat' },
      },
      canon: [
        { len: '4', label: '发际' }, { len: '12', label: '面轮至颈部' }, { len: '12', label: '颈部至心窝' },
        { len: '12', label: '心窝至肚脐' }, { len: '12', label: '肚脐至阴藏' },
        { len: '18', label: '股长' }, { len: '18', label: '胫长' }, { len: '4', label: '膝盖' }, { len: '4', label: '足趾' },
        { len: '36', label: '两脚间距（三怍，右曲左伸）' }, { len: '12', label: '脚下莲座（生灵八·明轮一·莲花三）' },
      ],
    },

    /* ===== 佛 · 坐姿（盘腿换坐格：交叉→白毫 = 四面加四 = 52；膝宽同） ===== */
    'buddha-seat': {
      total: 68, postureLabel: '坐姿 · 金刚跏趺',
      frame: { xmin: -46, xmax: 46, ymin: -8, ymax: 92 },
      rows: [
        { y: 0, n: '顶髻顶（坐格起线）', k: true },
        { y: 4, n: '肉髻根 · 肉髻高四指' },
        { y: 8, n: '发际' },
        { y: 12, n: '眉间白毫（头光心线）', k: true },
        { y: 14, n: '眼平线' },
        { y: 20, n: '颏下 · 面十二指' },
        { y: 24, n: '颈根 · 颈四指' },
        { y: 36, n: '心窝（身光心线）· 以上同立佛', k: true },
        { y: 48, n: '肚脐 · 心至脐十二指', k: true },
        { y: 52, n: '胯 · 脐至胯四指' },
        { y: 60, n: '会阴 · 胯至阴藏八指', k: true },
        { y: 62, n: '膝线 · 两膝宽距四面加四＝52 指', k: true },
        { y: 64, n: '跏趺交会点 · 交会至白毫 52 指', k: true },
        { y: 68, n: '宝座台面线 · 交会至宝坐四指', k: true },
      ],
      cols: [
        { x: -26, n: '左膝线（膝宽 52）' }, { x: 26, n: '右膝线（膝宽 52）' },
        { x: -2, n: '足跟线（两足跟相去四指）' }, { x: 2, n: '足跟线' },
        { x: -30, n: '莲座边线（莲座高十六指）' }, { x: 30, n: '莲座边线' },
      ],
      pts: [
        { x: 0, y: 12, n: '白毫', tip: '双足交叉处至白毫＝四个面部加四指（怍制 4×12+4＝52）' },
        { x: -26, y: 62, n: '左膝', tip: '两膝间宽距＝四个面部加四指＝52 指' },
        { x: 26, y: 62, n: '右膝', tip: '盘腿后最宽处，坐格横广主尺' },
        { x: -2, y: 58, n: '左足跟', tip: '两足跟间宽距四指（125 面制）' },
        { x: 2, y: 58, n: '右足跟', tip: '双足收于股上' },
        { x: 0, y: 64, n: '跏趺交会', tip: '双腿盘交中心，圆规支点之一' },
        { x: -14, y: 74, n: '左莲瓣', tip: '莲座高十六指，瓣层递减' },
        { x: 14, y: 74, n: '右莲瓣', tip: '莲座面积比下层小两指' },
      ],
      halos: {
        head: { cx: 0, cy: 12, r: 16, label: '头光 · 同立佛格点 · R16 指', basis: '坐像头部度量与立佛一致，圆心仍在白毫格点 (0,12)。' },
        body: { cx: 0, cy: 36, r: 40, label: '身光 / 靠背圆 · 心在心窝 · R40 指', basis: '坐格专用大圆：圆心 (0,36)，半径四十指，四正点 (0,-4)/(0,76)/(±40,36) 皆落格；圆包容双膝 (±26,62)，下沿入莲座。座椅经云“定基线、中线、顶线后绘圆圈，与肩平齐两边各加一面”。' },
      },
      flame: false,
      fig: {
        head: [0, 12.5, 9.5, 12.5],
        torso: [[-12, 28], [-11, 38], [-9, 48], [-8, 58], [8, 58], [9, 48], [11, 38], [12, 28]],
        arms: [
          [[-12, 30], [-18, 48], [-10, 60]],
          [[12, 30], [18, 48], [10, 60]],
        ],
        legs: [
          [[-8, 58], [-26, 62], [-12, 66], [0, 64]],
          [[8, 58], [26, 62], [12, 66], [0, 64]],
        ],
        kneeR: 6,
        seat: { y: 68, baseY: 86, halfW: 32, kind: 'lotus' },
      },
      canon: [
        { len: '五掌', label: '坐佛高度为五掌；加会阴部共五个半掌（约 60–68 指）' },
        { len: '同上', label: '心窝以上比例同直立佛' },
        { len: '12', label: '心窝到肚脐' }, { len: '4', label: '肚脐到胯骨' },
        { len: '8', label: '胯骨至阴藏' }, { len: '4', label: '阴藏至跏趺交会（传本残文，按格点补足）' },
        { len: '4', label: '跏趺交会至宝坐' },
        { len: '4面+4', label: '交叉处至白毫、两膝宽距各四个面部加四指（＝52）' },
        { len: '16', label: '莲座高十六指' },
      ],
    },

    /* ===== 菩萨 · 坐姿（《续补》：菩萨正坐与佛像无异） ===== */
    'bodhisattva-seat': {
      total: 68, postureLabel: '坐姿 · 菩萨跏趺',
      frame: { xmin: -46, xmax: 46, ymin: -10, ymax: 92 },
      rows: [
        { y: 0, n: '宝顶（冠顶）', k: true },
        { y: 8, n: '发际 · 发攒高八指' },
        { y: 12, n: '白毫（头光心线）', k: true },
        { y: 20, n: '颏 · 鸟卵面' },
        { y: 24, n: '颈根' },
        { y: 36, n: '心窝（身光心线）', k: true },
        { y: 48, n: '脐', k: true },
        { y: 52, n: '胯' },
        { y: 60, n: '会阴', k: true },
        { y: 62, n: '膝线 · 膝宽 52 指', k: true },
        { y: 64, n: '跏趺交会', k: true },
        { y: 68, n: '座面线', k: true },
      ],
      cols: [
        { x: -26, n: '左膝线' }, { x: 26, n: '右膝线' },
        { x: -30, n: '莲座边' }, { x: 30, n: '莲座边' },
      ],
      pts: [
        { x: 0, y: -2, n: '顶严', tip: '宝冠五髻 / 顶严' },
        { x: -26, y: 62, n: '左膝', tip: '菩萨坐式与佛同格，服饰璎珞不同' },
        { x: 26, y: 62, n: '右膝', tip: '' },
        { x: 0, y: 64, n: '交会点', tip: '中轴盘坐支点' },
      ],
      halos: {
        head: { cx: 0, cy: 13, r: 18, label: '头光 · R18 指', basis: '宝冠较高，头光圆心 (0,13)、半径十八指包住冠顶。' },
        body: { cx: 0, cy: 36, r: 40, label: '身光 · R40 指', basis: '与坐佛同坐格大圆，心在心窝、四正点落格。' },
      },
      flame: false,
      fig: {
        head: [0, 12, 8.5, 11],
        crown: [[0, -2], [-6, 2], [-7, 8], [7, 8], [6, 2]],
        torso: [[-11, 28], [-10, 38], [-8, 48], [-8, 58], [8, 58], [9, 48], [10, 38], [11, 28]],
        arms: [
          [[-11, 30], [-17, 48], [-9, 60]],
          [[11, 30], [17, 48], [9, 60]],
        ],
        legs: [
          [[-8, 58], [-26, 62], [-12, 66], [0, 64]],
          [[8, 58], [26, 62], [12, 66], [0, 64]],
        ],
        kneeR: 5.5,
        seat: { y: 68, baseY: 86, halfW: 32, kind: 'lotus' },
      },
      canon: [
        { len: '120', label: '菩萨身纵广十搩百二十指；南面正坐，与佛像无异（《造像量度经续补》）' },
        { len: '8 / 2', label: '发攒高八指、顶尖宝严二指' },
      ],
    },

    /* ===== 度母 · 坐姿（盘坐压缩格；天女身形略窄） ===== */
    'tara-seat': {
      total: 62, postureLabel: '坐姿 · 盘坐',
      frame: { xmin: -40, xmax: 40, ymin: -10, ymax: 84 },
      rows: [
        { y: 0, n: '冠顶（发高六指）', k: true },
        { y: 3, n: '发际' },
        { y: 7, n: '白毫（头光心线）', k: true },
        { y: 15, n: '颏 / 喉 · 卵形面' },
        { y: 18, n: '颈根 · 颈三指' },
        { y: 30, n: '心窝（身光心线）', k: true },
        { y: 42, n: '脐', k: true },
        { y: 48, n: '胯' },
        { y: 52, n: '会阴', k: true },
        { y: 54, n: '膝线 · 膝宽四十四指（女相略收）', k: true },
        { y: 56, n: '跏趺交会', k: true },
        { y: 62, n: '座面线', k: true },
      ],
      cols: [
        { x: -22, n: '左膝线' }, { x: 22, n: '右膝线' },
        { x: -28, n: '莲座边' }, { x: 28, n: '莲座边' },
      ],
      pts: [
        { x: 0, y: 7, n: '白毫', tip: '度母本典多游戏坐（右足展踏小莲）；本格按通制盘坐起稿，可于膝格上改半跏。' },
        { x: -22, y: 54, n: '左膝', tip: '天女肩腰胫梢皆细' },
        { x: 22, y: 54, n: '右膝', tip: '' },
        { x: 0, y: 56, n: '交会点', tip: '' },
      ],
      halos: {
        head: { cx: 0, cy: 7, r: 13, label: '头光 · R13 指', basis: '圆心 (0,7) 白毫格点，半径十三指。' },
        body: { cx: 0, cy: 30, r: 34, label: '身光 · R34 指', basis: '圆心 (0,30) 心窝；半径三十四指，下正点 (0,64) 入座，包容双膝 (±22,54)。' },
      },
      flame: false,
      fig: {
        head: [0, 9, 7.5, 10],
        crown: [[0, 0], [-5, 3], [-6, 8], [6, 8], [5, 3]],
        torso: [[-9, 28], [-8, 38], [-6, 46], [-6, 52], [6, 52], [6, 46], [8, 38], [9, 28]],
        arms: [
          [[-9, 30], [-15, 46], [-8, 56]],
          [[9, 30], [15, 46], [8, 56]],
        ],
        legs: [
          [[-6, 52], [-22, 54], [-10, 59], [0, 56]],
          [[6, 52], [22, 54], [10, 59], [0, 56]],
        ],
        kneeR: 4.5,
        seat: { y: 62, baseY: 78, halfW: 28, kind: 'lotus' },
      },
      canon: [
        { len: '108', label: '度母 / 天母通身九怍一百零八指（立格分段）' },
        { len: '坐格', label: '盘坐后高度换压缩坐格，膝宽与交会点按坐像法另排' },
        { len: '六指', label: '头发高六指向后倾；面部卵形' },
      ],
    },

    /* ===== 忿怒尊 · 坐姿（压缩坐格 + 火焰背光 + 伏魔座） ===== */
    'wrathful-seat': {
      total: 60, postureLabel: '坐姿 · 威坐',
      frame: { xmin: -42, xmax: 42, ymin: -10, ymax: 80 },
      rows: [
        { y: 0, n: '焰发顶', k: true },
        { y: 4, n: '发际 · 焰发上竖' },
        { y: 10, n: '怒目（头光心线）', k: true },
        { y: 16, n: '面轮至颈 · 方面' },
        { y: 28, n: '心窝（身光心线）', k: true },
        { y: 40, n: '脐', k: true },
        { y: 46, n: '胯' },
        { y: 50, n: '阴藏', k: true },
        { y: 52, n: '膝线 · 膝宽四十八指', k: true },
        { y: 54, n: '交会点' },
        { y: 60, n: '座面线（伏魔座）', k: true },
      ],
      cols: [
        { x: -24, n: '左膝线' }, { x: 24, n: '右膝线' },
        { x: -32, n: '座边线' }, { x: 32, n: '座边线' },
      ],
      pts: [
        { x: 0, y: 10, n: '怒目', tip: '忿怒神九势：轩举、壮勇、威武；大笑、叱咤、可畏' },
        { x: -24, y: 52, n: '左膝', tip: '威坐膝张，山临岳发' },
        { x: 24, y: 52, n: '右膝', tip: '' },
        { x: 0, y: 54, n: '交会点', tip: '' },
        { x: 0, y: 68, n: '伏魔座', tip: '座一怍十二指：阴毒生灵八指、明轮一指、莲花三指' },
      ],
      halos: {
        head: { cx: 0, cy: 10, r: 14, label: '头光 · R14 指', basis: '圆心 (0,10) 怒目格点，半径十四指，外绘火焰。' },
        body: { cx: 0, cy: 28, r: 34, label: '身光（火焰背光）· R34 指', basis: '圆心 (0,28) 心窝；半径三十四指，下正点 (0,62) 越座面，包容张膝 (±24,52)。' },
      },
      flame: true,
      fig: {
        head: [0, 10, 10, 11],
        crown: [[0, -2], [-8, 2], [-10, 6], [-6, 4], [-4, 9], [0, 5], [4, 9], [6, 4], [10, 6], [8, 2]],
        torso: [[-11, 26], [-12, 36], [-10, 44], [-8, 50], [8, 50], [10, 44], [12, 36], [11, 26]],
        arms: [
          [[-11, 28], [-20, 42], [-12, 54]],
          [[11, 28], [20, 42], [12, 54]],
        ],
        legs: [
          [[-8, 50], [-24, 52], [-12, 56], [0, 54]],
          [[8, 50], [24, 52], [12, 56], [0, 54]],
        ],
        kneeR: 5,
        seat: { y: 60, baseY: 74, halfW: 32, kind: 'wrathSeat' },
      },
      canon: [
        { len: '96', label: '金刚、明王、护法身量均八怍九十六指，长宽同' },
        { len: '12', label: '忿怒神脚下莲座一怍（生灵八·明轮一·莲花三）' },
        { len: '36', label: '立姿两脚间距三怍，右曲左伸' },
      ],
    },
  };

  /* ---------------- 胁侍小像独立格制（各自一套指量） ---------------- */

  const ATT_PROFILES = {
    // 佛之二弟子：阿罗汉量八怍 96 指（丹巴绕登传本），立姿僧相
    disciple: {
      name: '弟子（罗汉量）', total: 96, card: '阿罗汉 · 九十六指',
      frame: { xmin: -22, xmax: 22, ymin: -12, ymax: 106 },
      rows: [
        { y: 0, n: '光头顶', k: true }, { y: 12, n: '颏' }, { y: 16, n: '颈根' },
        { y: 28, n: '心窝', k: true }, { y: 40, n: '脐' }, { y: 52, n: '阴藏' },
        { y: 70, n: '膝', k: true }, { y: 74, n: '膝下' }, { y: 92, n: '踝' }, { y: 96, n: '足底', k: true },
      ],
      halos: { head: { cx: 0, cy: 8, r: 10, label: '头光 R10' }, body: null },
      flame: false,
      fig: {
        head: [0, 6, 7, 7.5],
        torso: [[-8, 24], [-8, 38], [-6, 50], [-6, 52], [6, 52], [6, 50], [8, 38], [8, 24]],
        arms: [[[-8, 26], [-11, 44], [-6, 62]], [[8, 26], [11, 44], [6, 62]]],
        legs: [[[-6, 52], [-5, 70], [-4, 92], [-5, 96]], [[6, 52], [5, 70], [4, 92], [5, 96]]],
        kneeR: 3,
        base: { y: 96, h: 10, halfW: 15, kind: 'smallLotus' },
      },
      note: '二弟子（迦叶、阿难）按阿罗汉九十六指格另起，物理体量约主尊总高之四成。',
    },
    // 菩萨胁侍：九怍 108 指格
    bodhisattva: {
      name: '胁侍菩萨（九怍量）', total: 108, card: '菩萨胁侍 · 一百零八指',
      frame: { xmin: -24, xmax: 24, ymin: -12, ymax: 118 },
      rows: [
        { y: 0, n: '冠顶', k: true }, { y: 8, n: '发际' }, { y: 12, n: '白毫' },
        { y: 20, n: '颏' }, { y: 24, n: '颈根' }, { y: 36, n: '心窝', k: true },
        { y: 48, n: '脐' }, { y: 60, n: '阴藏' }, { y: 84, n: '膝', k: true },
        { y: 88, n: '膝下' }, { y: 106, n: '踝' }, { y: 108, n: '足底', k: true },
      ],
      halos: { head: { cx: 0, cy: 12, r: 12, label: '头光 R12' }, body: null },
      flame: false,
      fig: {
        head: [0, 11, 7.5, 10],
        crown: [[0, -2], [-5, 2], [-6, 8], [6, 8], [5, 2]],
        torso: [[-9, 28], [-8, 40], [-6, 52], [-6, 60], [6, 60], [6, 52], [8, 40], [9, 28]],
        arms: [[[-9, 30], [-12, 58], [-8, 84]], [[9, 30], [12, 58], [8, 84]]],
        legs: [[[-6, 60], [-6, 84], [-5, 106], [-5, 108]], [[6, 60], [6, 84], [5, 106], [5, 108]]],
        kneeR: 3,
        base: { y: 108, h: 10, halfW: 16, kind: 'smallLotus' },
      },
      note: '胁侍菩萨另用一百零八指格，独立定指宽与缩尺，不套用主尊格。',
    },
    // 度母胁侍天女：108 指格、女相 slender
    devi: {
      name: '胁侍天女（九怍量）', total: 108, card: '天女 · 一百零八指',
      frame: { xmin: -22, xmax: 22, ymin: -12, ymax: 118 },
      rows: [
        { y: 0, n: '冠顶', k: true }, { y: 3, n: '发际' }, { y: 7, n: '白毫' },
        { y: 15, n: '颏' }, { y: 18, n: '颈根' }, { y: 30, n: '心窝', k: true },
        { y: 42, n: '脐' }, { y: 54, n: '阴藏' }, { y: 78, n: '膝', k: true },
        { y: 81, n: '膝下' }, { y: 105, n: '踝' }, { y: 108, n: '足底', k: true },
      ],
      halos: { head: { cx: 0, cy: 8, r: 11, label: '头光 R11' }, body: null },
      flame: false,
      fig: {
        head: [0, 9, 7, 9.5],
        crown: [[0, 0], [-4, 3], [-5, 8], [5, 8], [4, 3]],
        torso: [[-8, 28], [-7, 38], [-5, 48], [-5, 54], [5, 54], [5, 48], [7, 38], [8, 28]],
        arms: [[[-8, 30], [-14, 46], [-40, 60]], [[8, 30], [14, 46], [40, 60]]],
        legs: [[[-5, 54], [-5, 78], [-4, 105], [-4, 108]], [[5, 54], [5, 78], [4, 105], [4, 108]]],
        kneeR: 2.5,
        base: { y: 108, h: 10, halfW: 14, kind: 'smallLotus' },
      },
      note: '胁侍天女用度母九怍格，肩胫梢更细；手臂定位点可按舞姿展开。',
    },
    // 忿怒尊胁侍护法：96 指、威相
    wrathAtt: {
      name: '胁侍护法（八怍量）', total: 96, card: '护法 · 九十六指',
      frame: { xmin: -26, xmax: 26, ymin: -12, ymax: 108 },
      rows: [
        { y: 0, n: '焰发顶', k: true }, { y: 4, n: '发际' }, { y: 10, n: '怒目' },
        { y: 16, n: '面颈' }, { y: 28, n: '心窝', k: true }, { y: 40, n: '脐' },
        { y: 52, n: '阴藏' }, { y: 70, n: '膝', k: true }, { y: 74, n: '膝下' },
        { y: 92, n: '踝' }, { y: 96, n: '足', k: true },
      ],
      halos: { head: { cx: 0, cy: 10, r: 12, label: '头光 R12' }, body: null },
      flame: true,
      fig: {
        head: [0, 10, 9, 10],
        crown: [[0, -2], [-7, 2], [-9, 6], [-5, 4], [-3, 9], [0, 5], [3, 9], [5, 4], [9, 6], [7, 2]],
        torso: [[-10, 26], [-11, 38], [-9, 48], [-7, 52], [7, 52], [9, 48], [11, 38], [10, 26]],
        arms: [[[-10, 28], [-20, 42], [-32, 56]], [[10, 28], [20, 42], [32, 56]]],
        legs: [[[-7, 52], [-18, 78], [-14, 90], [-16, 96]], [[7, 52], [11, 70], [14, 90], [16, 96]]],
        kneeR: 4.5,
        base: { y: 96, h: 12, halfW: 18, kind: 'wrathSeat' },
      },
      note: '胁侍护法另用八怍九十六指格，威相动态；与主尊身光保持净距。',
    },
  };

  /* ---------------- 布局计算（指 → 画心 mm） ---------------- */

  const DEFAULT_STATE = {
    cat: 'buddha', posture: 'stand',
    preset: 'p4060', w: 400, h: 600,
    marginMode: 'auto',
    gridStep: 6,
    attOn: true,
    layers: { grid: true, lines: true, points: true, labels: true, halos: true, skeleton: true },
    zoom: 1,
  };

  function computeLayout(s) {
    const cat = CATEGORIES.find((c) => c.id === s.cat) || CATEGORIES[0];
    const main = PROFILES[s.cat + '-' + s.posture] || PROFILES['buddha-stand'];
    const W = s.w, H = s.h;
    const pad = s.marginMode === 'auto'
      ? clamp(Math.round(Math.min(W, H) * 0.018), 6, 14)
      : clamp(Number(s.marginMode) || 10, 0, 60);

    const F = main.frame;
    const bw = F.xmax - F.xmin, bh = F.ymax - F.ymin;
    // 主格等比套入“画心－安全边距”，居中；余料均分（边距决策，见依据页）
    const kM = Math.min((W - 2 * pad) / bw, (H - 2 * pad) / bh);
    const mw = bw * kM, mh = bh * kM;
    const mOx = (W - mw) / 2, mOy = (H - mh) / 2;
    const MX = (fx) => mOx + (fx - F.xmin) * kM;
    const MY = (fy) => mOy + (fy - F.ymin) * kM;

    const margins = { l: r1(mOx), r: r1(W - mOx - mw), t: r1(mOy), b: r1(H - mOy - mh) };

    // 主尊身光（用于胁侍净距校验）
    const hb = main.halos.body;
    const bodyCircle = hb ? { cx: MX(hb.cx), cy: MY(hb.cy), r: hb.r * kM } : null;

    // 胁侍：独立格制、独立缩尺；物理高目标 ≈ 主尊定数总高的 42%；
    // 外齐安全边距、底齐主尊格框底线（莲座齐平），并按身光净距自动缩尺。
    const RATIO = 0.42, SAFE_GAP = 8;
    const atts = (s.attOn ? cat.atts : []).map((a) => {
      const ap = ATT_PROFILES[a.kind];
      const A = ap.frame;
      const aw0 = A.xmax - A.xmin, ah0 = A.ymax - A.ymin;
      let kA = (RATIO * main.total * kM) / ah0;
      let box = null;
      for (let i = 0; i < 28; i++) {
        const aw = aw0 * kA, ah = ah0 * kA;
        const ax = a.side < 0 ? pad : W - pad - aw;
        const ay = mOy + mh - ah;
        const clear = bodyCircle
          ? rectCircleClearance(ax, ay, aw, ah, bodyCircle.cx, bodyCircle.cy, bodyCircle.r)
          : 999;
        box = { ax, ay, aw, ah, clear, kA };
        if (clear >= SAFE_GAP || kA < 0.35) break;
        kA *= 0.9;
      }
      const AX = (fx) => box.ax + (fx - A.xmin) * box.kA;
      const AY = (fy) => box.ay + (fy - A.ymin) * box.kA;
      return {
        meta: a, profile: ap, box, AX, AY,
        heightMm: r1(ah0 * box.kA),
        totalMm: r1(ap.total * box.kA),
        clear: r1(box.clear),
        ok: box.clear >= SAFE_GAP,
      };
    });

    const warnings = [];
    if (kM < 0.9) warnings.push(`主格比例偏小（1 指 ≈ ${r1(kM)} mm），画心尺寸建议不小于 40×60 cm。`);
    if (margins.t > H * 0.16 || margins.b > H * 0.16) {
      warnings.push(`上下余白较大（上 ${margins.t} / 下 ${margins.b} mm）：余白已均分，可安排祥云、山水或关闭胁侍以放大主尊。`);
    }
    atts.forEach((t) => {
      if (!t.ok) warnings.push(`${t.meta.name} 与主尊身光净距仅 ${t.clear} mm，已缩尺至下限，请加宽画心或减少胁侍。`);
    });
    if (W < 260 || H < 360) warnings.push('画心小于常见唐卡尺寸，格线与标注在屏幕上会较密。');

    return {
      state: s, cat, main, W, H, pad, kM, mOx, mOy, mw, mh, MX, MY,
      margins, bodyCircle, atts, warnings,
      fingerMm: r2(kM), zhaMm: r1(12 * kM), mainHeightMm: Math.round(main.total * kM),
    };
  }

  /* ---------------- SVG 渲染 ---------------- */

  function svgEl(tag, attrs, parent) {
    const n = document.createElementNS('http://www.w3.org/2000/svg', tag);
    for (const k in attrs) n.setAttribute(k, attrs[k]);
    if (parent) parent.appendChild(n);
    return n;
  }

  /** 画起稿骨架（头椭圆 / 躯干 / 四肢 / 膝圆 / 座）；X,Y 为指→mm 映射 */
  function drawFigure(g, fig, X, Y, k, opts) {
    const o = opts || {};
    const sw = o.sw || 0.42;
    const cls = o.cls || 'skel';
    if (fig.head) {
      const [cx, cy, rx, ry] = fig.head;
      svgEl('ellipse', { cx: X(cx), cy: Y(cy), rx: rx * k, ry: ry * k, class: cls + ' head' }, g);
    }
    if (fig.crown) {
      svgEl('polyline', {
        points: fig.crown.map(([x, y]) => `${r2(X(x))},${r2(Y(y))}`).join(' '),
        class: cls + ' crown', fill: 'none',
      }, g);
    }
    if (fig.torso) {
      svgEl('polygon', {
        points: fig.torso.map(([x, y]) => `${r2(X(x))},${r2(Y(y))}`).join(' '),
        class: cls + ' torso',
      }, g);
    }
    (fig.arms || []).forEach((arm) => {
      svgEl('polyline', {
        points: arm.map(([x, y]) => `${r2(X(x))},${r2(Y(y))}`).join(' '),
        class: cls + ' limb', fill: 'none',
      }, g);
    });
    (fig.legs || []).forEach((leg) => {
      svgEl('polyline', {
        points: leg.map(([x, y]) => `${r2(X(x))},${r2(Y(y))}`).join(' '),
        class: cls + ' limb', fill: 'none',
      }, g);
    });
    if (fig.kneeR) {
      const knees = [];
      // 膝圆位置取腿折线中倒数第二段的起点附近：由调用方在 pts 里已有定位点，这里按 legs 拐点画
      (fig.legs || []).forEach((leg) => {
        if (leg.length >= 3) {
          const [kx, ky] = leg[1];
          knees.push([kx, ky]);
        }
      });
      knees.forEach(([kx, ky]) => {
        svgEl('circle', { cx: X(kx), cy: Y(ky), r: fig.kneeR * k, class: cls + ' kneecircle' }, g);
      });
    }
    if (fig.seat) drawSeat(g, fig.seat, X, Y, k, cls);
    if (fig.base) drawBase(g, fig.base, X, Y, k, cls);
  }

  function drawSeat(g, seat, X, Y, k, cls) {
    const { y, baseY, halfW, kind } = seat;
    // 座身梯形
    svgEl('polygon', {
      points: `${r2(X(-halfW))},${r2(Y(y))} ${r2(X(halfW))},${r2(Y(y))} ${r2(X(halfW * 0.82))},${r2(Y(baseY))} ${r2(X(-halfW * 0.82))},${r2(Y(baseY))}`,
      class: cls + ' seat',
    }, g);
    // 莲瓣层（弧线示意）
    const petals = kind === 'wrathSeat' ? 7 : 9;
    for (let i = 0; i < petals; i++) {
      const px = -halfW * 0.78 + (halfW * 1.56 * i) / (petals - 1);
      svgEl('path', {
        d: `M ${r2(X(px - halfW / petals * 0.5))} ${r2(Y(y + 1))}
            Q ${r2(X(px))} ${r2(Y(y + 7))} ${r2(X(px + halfW / petals * 0.5))} ${r2(Y(y + 1))}`,
        class: cls + ' petal', fill: 'none',
      }, g);
    }
    svgEl('line', { x1: X(-halfW), y1: Y(baseY), x2: X(halfW), y2: Y(baseY), class: cls + ' seatline' }, g);
  }

  function drawBase(g, base, X, Y, k, cls) {
    const { y, h, halfW, kind } = base;
    const y2 = y + h;
    svgEl('rect', {
      x: X(-halfW), y: Y(y), width: halfW * 2 * k, height: h * k,
      rx: 2 * k, class: cls + ' base',
    }, g);
    if (kind === 'lotusStand' || kind === 'smallLotus') {
      const n = 7;
      for (let i = 0; i < n; i++) {
        const px = -halfW * 0.8 + (halfW * 1.6 * i) / (n - 1);
        svgEl('path', {
          d: `M ${r2(X(px - 3))} ${r2(Y(y + 1))} Q ${r2(X(px))} ${r2(Y(y + h * 0.7))} ${r2(X(px + 3))} ${r2(Y(y + 1))}`,
          class: cls + ' petal', fill: 'none',
        }, g);
      }
    }
    if (kind === 'wrathSeat') {
      // 伏魔座：几何方块 + 日月轮示意
      svgEl('circle', { cx: X(0), cy: Y(y + h * 0.5), r: 3.2 * k, class: cls + ' wheel' }, g);
    }
  }

  /** 画布上用短名（完整名在表格 / 悬浮提示里） */
  function shortName(n) {
    const s = String(n).split(/[·（(]/)[0].trim();
    return s.length > 7 ? s.slice(0, 7) : s;
  }

  /** 尊像称谓：佛→佛尊、菩萨→菩萨尊、度母→度母尊、忿怒尊→忿怒尊（不叠字） */
  function catTitle(cat) {
    return cat.name.endsWith('尊') ? cat.name : cat.name + '尊';
  }

  function drawHalo(g, h, X, Y, k, layerCls, showLabel, tagName, tagPos) {
    if (!h) return;
    const cx = X(h.cx), cy = Y(h.cy), r = h.r * k;
    svgEl('circle', { cx, cy, r, class: layerCls + ' halo-outer' }, g);
    svgEl('circle', { cx, cy, r: Math.max(r - 2.6 * k, r * 0.82), class: layerCls + ' halo-inner' }, g);
    // 圆心十字
    svgEl('line', { x1: cx - 2.2 * k, y1: cy, x2: cx + 2.2 * k, y2: cy, class: layerCls + ' halo-cross' }, g);
    svgEl('line', { x1: cx, y1: cy - 2.2 * k, x2: cx, y2: cy + 2.2 * k, class: layerCls + ' halo-cross' }, g);
    svgEl('circle', { cx, cy, r: 1.5 * k, class: layerCls + ' halo-center' }, g);
    // 四正格点
    [[h.cx + h.r, h.cy], [h.cx - h.r, h.cy], [h.cx, h.cy + h.r], [h.cx, h.cy - h.r]].forEach(([px, py]) => {
      const d = svgEl('circle', { cx: X(px), cy: Y(py), r: 1.7 * k, class: layerCls + ' halo-cardinal' }, g);
      d.setAttribute('data-tip', `光轮四正格点 (${px}, ${py}) 指`);
    });
    if (showLabel) {
      const tag = `${tagName || '光轮'} R${h.r}`;
      let attrs;
      if (tagPos === 'left') {
        attrs = { x: cx - r - 2.6, y: cy + 2.8, class: layerCls + ' halo-label', 'text-anchor': 'end' };
      } else {
        attrs = { x: cx, y: Y(h.cy - h.r) - 2.2, class: layerCls + ' halo-label', 'text-anchor': 'middle' };
      }
      const t = svgEl('text', attrs, g);
      t.textContent = tag;
    }
  }

  /** 忿怒火焰背光：沿外圆等格点画三角焰 */
  function drawFlames(g, h, X, Y, k) {
    if (!h) return;
    const cx = X(h.cx), cy = Y(h.cy), r = h.r * k;
    const n = 28;
    let d = '';
    for (let i = 0; i < n; i++) {
      const a0 = (Math.PI * 2 * i) / n;
      const a1 = (Math.PI * 2 * (i + 0.5)) / n;
      const a2 = (Math.PI * 2 * (i + 1)) / n;
      const rOut = r + (i % 2 ? 5.5 : 3.2) * k;
      const p = (a, rr) => [cx + Math.cos(a) * rr, cy + Math.sin(a) * rr];
      const [x0, y0] = p(a0, r);
      const [x1, y1] = p(a1, rOut);
      const [x2, y2] = p(a2, r);
      d += `M ${r2(x0)} ${r2(y0)} L ${r2(x1)} ${r2(y1)} L ${r2(x2)} ${r2(y2)} Z `;
    }
    svgEl('path', { d, class: 'flame-ring', fill: 'none' }, g);
  }

  function renderSVG(L) {
    const s = L.state, main = L.main, W = L.W, H = L.H, lay = s.layers;
    const X = L.MX, Y = L.MY, k = L.kM;
    const parts = [];
    const svg = document.getElementById('svg');
    svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    svg.setAttribute('role', 'img');
    svg.setAttribute('aria-label', `${L.cat.name}${s.posture === 'stand' ? '立姿' : '坐姿'}唐卡度量格网，画心 ${W}×${H} 毫米`);

    // 背景画心纸
    parts.push(`<rect x="0" y="0" width="${W}" height="${H}" class="canvas-paper"/>`);
    parts.push(`<rect x="1.2" y="1.2" width="${W - 2.4}" height="${H - 2.4}" class="canvas-border"/>`);
    parts.push(`<rect x="${L.pad}" y="${L.pad}" width="${W - 2 * L.pad}" height="${H - 2 * L.pad}" class="safe-frame"/>`);

    // 常规方格
    if (lay.grid) {
      const step = s.gridStep;
      const F = main.frame;
      let g = '<g class="grid-regular">';
      for (let x = Math.ceil(F.xmin / step) * step; x <= F.xmax + 1e-6; x += step) {
        g += `<line x1="${r2(X(x))}" y1="${r2(Y(F.ymin))}" x2="${r2(X(x))}" y2="${r2(Y(F.ymax))}"/>`;
      }
      for (let y = Math.ceil(F.ymin / step) * step; y <= F.ymax + 1e-6; y += step) {
        g += `<line x1="${r2(X(F.xmin))}" y1="${r2(Y(y))}" x2="${r2(X(F.xmax))}" y2="${r2(Y(y))}"/>`;
      }
      parts.push(g + '</g>');
    }

    // 关键竖向宽度线
    if (lay.lines) {
      let g = '<g class="grid-columns">';
      (main.cols || []).forEach((c) => {
        g += `<line x1="${r2(X(c.x))}" y1="${r2(Y(main.frame.ymin))}" x2="${r2(X(c.x))}" y2="${r2(Y(main.frame.ymax))}" class="col-line" data-tip="${esc(c.n)}"/>`;
      });
      // 中轴（第一根线）
      g += `<line x1="${r2(X(0))}" y1="${r2(Y(main.frame.ymin))}" x2="${r2(X(0))}" y2="${r2(Y(main.frame.ymax))}" class="axis-line"/>`;
      parts.push(g + '</g>');
    }

    // 横向定数线
    if (lay.lines) {
      let g = '<g class="grid-rows">';
      main.rows.forEach((r) => {
        g += `<line x1="${r2(X(main.frame.xmin))}" y1="${r2(Y(r.y))}" x2="${r2(X(main.frame.xmax))}" y2="${r2(Y(r.y))}" class="row-line${r.k ? ' key' : ''}"/>`;
      });
      parts.push(g + '</g>');
    }

    // 先输出字符串图层（纸底 / 方格 / 线），再用 DOM 追加光轮、骨架、点（便于事件与属性）
    svg.innerHTML = parts.join('');

    const root = svg;
    if (lay.halos) {
      const hg = svgEl('g', { class: 'halos' }, root);
      // 佛 / 菩萨坐格中头光与身光上正点同高，头光标签改置左侧，避免叠字
      const headTagPos = (s.posture === 'seat' && (L.cat.id === 'buddha' || L.cat.id === 'bodhisattva')) ? 'left' : 'top';
      if (main.flame) drawFlames(hg, main.halos.body, X, Y, k);
      drawHalo(hg, main.halos.body, X, Y, k, 'main', true, '身光', 'top');
      drawHalo(hg, main.halos.head, X, Y, k, 'main', true, '头光', headTagPos);
    }

    if (lay.skeleton) {
      const sg = svgEl('g', { class: 'skeleton' }, root);
      drawFigure(sg, main.fig, X, Y, k, { cls: 'skel' });
    }

    // 胁侍小像
    if (s.attOn) {
      const ag = svgEl('g', { class: 'attendants' }, root);
      L.atts.forEach((t) => {
        const pg = svgEl('g', { class: 'att-group' }, ag);
        pg.setAttribute('data-tip',
          `${t.meta.name}（${t.meta.role}）｜${t.profile.card}｜落纸高 ${t.heightMm} mm｜与主尊身光净距 ${t.clear} mm｜${t.profile.note}`);
        const ap = t.profile;
        // 独立小格网（只画其行线 + 少量竖线，淡色）
        const gridG = svgEl('g', { class: 'att-grid' }, pg);
        const step = 6;
        const A = ap.frame;
        for (let y = Math.ceil(A.ymin / step) * step; y <= A.ymax; y += step) {
          svgEl('line', {
            x1: r2(t.AX(A.xmin)), y1: r2(t.AY(y)), x2: r2(t.AX(A.xmax)), y2: r2(t.AY(y)),
          }, gridG);
        }
        ap.rows.forEach((r) => {
          svgEl('line', {
            x1: r2(t.AX(A.xmin)), y1: r2(t.AY(r.y)), x2: r2(t.AX(A.xmax)), y2: r2(t.AY(r.y)),
            class: 'att-row' + (r.k ? ' key' : ''),
          }, gridG);
        });
        svgEl('line', {
          x1: r2(t.AX(0)), y1: r2(t.AY(A.ymin)), x2: r2(t.AX(0)), y2: r2(t.AY(A.ymax)), class: 'att-axis',
        }, gridG);
        // 小光轮
        if (lay.halos) {
          const hg2 = svgEl('g', { class: 'att-halos' }, pg);
          if (ap.flame) drawFlames(hg2, ap.halos.head, t.AX, t.AY, t.box.kA);
          drawHalo(hg2, ap.halos.head, t.AX, t.AY, t.box.kA, 'att', false);
        }
        // 骨架
        if (lay.skeleton) {
          const sg2 = svgEl('g', { class: 'att-skel' }, pg);
          drawFigure(sg2, ap.fig, t.AX, t.AY, t.box.kA, { cls: 'att-skel' });
        }
        // 定位点（仅关键行 + 名称标签）
        if (lay.points) {
          const pg2 = svgEl('g', { class: 'att-points' }, pg);
          ap.rows.forEach((r) => {
            const c = svgEl('circle', {
              cx: r2(t.AX(0)), cy: r2(t.AY(r.y)), r: 1.5 * t.box.kA + 0.6,
              class: 'att-dot' + (r.k ? ' key' : ''),
            }, pg2);
            c.setAttribute('data-tip', `${t.meta.name} · ${r.n}（胁侍独立格 ${ap.card}）`);
          });
        }
        // 胁侍短标签（完整信息见悬浮提示与「布局计算」表）
        const shortAtt = t.meta.name.replace(/尊者$/, '').replace(/^[左右]/, '');
        const lb = svgEl('text', {
          x: r2(t.box.ax + t.box.aw / 2), y: r2(t.box.ay - 2.4),
          class: 'att-label', 'text-anchor': 'middle',
        }, pg);
        lb.textContent = `${shortAtt} · ${ap.total}指`;
        // 碰撞警示框
        if (!t.ok) {
          svgEl('rect', {
            x: t.box.ax, y: t.box.ay, width: t.box.aw, height: t.box.ah,
            class: 'att-warn',
          }, pg);
        }
      });
    }

    // 主尊定位点 + 部位标签
    if (lay.points || lay.labels) {
      const pg = svgEl('g', { class: 'main-points' }, root);
      if (lay.points) {
        main.rows.forEach((r) => {
          const c = svgEl('circle', { cx: X(0), cy: Y(r.y), r: r.k ? 2.5 : 1.9, class: 'pt-axis' + (r.k ? ' key' : '') }, pg);
          c.setAttribute('data-tip', `${main.postureLabel} · ${r.n}｜坐标 (0, ${r.y}) 指`);
        });
        (main.pts || []).forEach((p) => {
          const c = svgEl('circle', { cx: X(p.x), cy: Y(p.y), r: 2.1, class: 'pt-pair' }, pg);
          c.setAttribute('data-tip', `${p.n}｜坐标 (${p.x}, ${p.y}) 指${p.tip ? '｜' + p.tip : ''}`);
        });
      }
      if (lay.labels) {
        const lg = svgEl('g', { class: 'row-labels' }, root);
        // 简单防重叠：标签基线沿纵轴贪心避让，被推开时加引导线
        const MIN_GAP = 9.8; // SVG 用户单位（≈mm）
        const items = main.rows.map((r) => ({ r, wantY: Y(r.y) + 3.4, ly: 0 }));
        let last = -Infinity;
        items.forEach((it) => { it.ly = Math.max(it.wantY, last + MIN_GAP); last = it.ly; });
        items.forEach((it) => {
          const r = it.r;
          const anchorX = X(0) - 3.4;
          if (it.ly - it.wantY > 2.2) {
            svgEl('line', {
              x1: r2(X(0) - 2.6), y1: r2(Y(r.y)),
              x2: r2(anchorX - 1.2), y2: r2(it.ly - 3.6), class: 'label-leader',
            }, lg);
          }
          const t = svgEl('text', {
            x: r2(anchorX), y: r2(it.ly),
            class: 'row-label' + (r.k ? ' key' : ''), 'text-anchor': 'end',
          }, lg);
          t.textContent = shortName(r.n);
        });
      }
    }

    // 图签 / 比例尺 / 画心尺寸（入图，导出与打印保留）
    const ag2 = svgEl('g', { class: 'cartouche' }, root);
    const cw = Math.min(344, W - 12);
    svgEl('rect', { x: 6, y: 6, width: cw, height: 22, rx: 3, class: 'title-cartouche' }, ag2);
    const t1 = svgEl('text', { x: 12, y: 14.6, class: 'cartouche-title' }, ag2);
    t1.textContent = `唐卡起稿格网 · ${catTitle(L.cat)} · ${s.posture === 'stand' ? '立姿' : '坐姿'} · 定数 ${main.total} 指`;
    const t2 = svgEl('text', { x: 12, y: 23.2, class: 'cartouche-sub' }, ag2);
    t2.textContent = `画心 ${W}×${H} mm ｜ 1 指 ≈ ${L.fingerMm} mm ｜ ${s.posture === 'stand' ? L.cat.cardStand : L.cat.cardSeat}`;

    // 比例尺（10 指）
    const sbLen = 10 * k;
    const sbX = 10, sbY = H - 12;
    svgEl('line', { x1: sbX, y1: sbY, x2: sbX + sbLen, y2: sbY, class: 'scale-bar' }, ag2);
    svgEl('line', { x1: sbX, y1: sbY - 2.4, x2: sbX, y2: sbY + 2.4, class: 'scale-bar' }, ag2);
    svgEl('line', { x1: sbX + sbLen, y1: sbY - 2.4, x2: sbX + sbLen, y2: sbY + 2.4, class: 'scale-bar' }, ag2);
    const st = svgEl('text', { x: sbX, y: sbY - 4, class: 'scale-text' }, ag2);
    st.textContent = `比例尺：10 指 ≈ ${r1(sbLen)} mm`;
    const rm = svgEl('text', { x: W - 10, y: H - 9, class: 'scale-text', 'text-anchor': 'end' }, ag2);
    rm.textContent = `安全边距 ${L.pad} mm（余白居中均分）`;
  }

  /* ---------------- 信息面板 ---------------- */

  function renderInfo(L, tab) {
    const main = L.main, s = L.state;
    // 度量表
    const rowsHtml = main.rows.map((r) =>
      `<tr class="${r.k ? 'key-row' : ''}"><td class="num">${r.y}</td><td>${esc(r.n)}</td></tr>`).join('');
    const haloHtml = [
      ['头光', main.halos.head], ['身光', main.halos.body],
    ].filter(([, h]) => h).map(([nm, h]) => `
      <tr><td>${nm}</td><td class="num">(${h.cx}, ${h.cy})</td><td class="num">${h.r}</td><td>${esc(h.basis || '')}</td></tr>`).join('');
    const canonHtml = (main.canon || []).map((c) =>
      `<li><span class="cv">${esc(c.len)}</span> ${esc(c.label)}</li>`).join('');
    const attHtml = L.atts.map((t) => `
      <tr>
        <td>${esc(t.meta.name)}</td><td>${esc(t.profile.card)}</td>
        <td class="num">${t.totalMm}</td><td class="num">${t.heightMm}</td>
        <td class="num ${t.ok ? 'ok' : 'bad'}">${t.clear} ${t.ok ? '✓' : '✕'}</td>
      </tr>`).join('');
    const warnHtml = L.warnings.length
      ? `<ul class="warn-list">${L.warnings.map((w) => `<li>${esc(w)}</li>`).join('')}</ul>`
      : '<p class="ok-line">✓ 格网、光轮格点与胁侍净距全部通过校验。</p>';

    document.getElementById('pane-measure').innerHTML = `
      <div class="spec-head">
        <div class="spec-glyph">${esc(L.cat.glyph)}</div>
        <div><h3>${esc(L.cat.name)} · ${main.postureLabel}</h3>
        <p class="spec-card">${esc(s.posture === 'stand' ? L.cat.cardStand : L.cat.cardSeat)}</p></div>
      </div>
      <div class="unit-note">
        单位换算（《造像量度经》）：<b>1 怍（搩/卡）＝ 12 指</b>；1 肘＝2 怍＝24 指；1 寻＝4 肘＝96 指。
        佛之十面部制以 <b>1 面部＝12.5 指</b>。“指”为尊像自身中指宽，放大缩小按比例即可。
      </div>
      <h4>横向定数线坐标（自顶线向下，单位：指）</h4>
      <div class="table-scroll"><table class="data-table"><thead><tr><th>y</th><th>定位线 / 部位</th></tr></thead>
      <tbody>${rowsHtml}</tbody></table></div>
      <h4>光轮圆心与半径（格点）</h4>
      <div class="table-scroll"><table class="data-table halo-table"><thead><tr><th>光轮</th><th>圆心</th><th>半径</th><th>格点依据</th></tr></thead>
      <tbody>${haloHtml}</tbody></table></div>
      <h4>经文分段量度</h4>
      <ul class="canon-list">${canonHtml}</ul>
      ${s.attOn ? `<h4>胁侍独立格制</h4><ul class="canon-list">${L.atts.map((t) => `<li><b>${esc(t.meta.name)}</b>：${esc(t.profile.note)}</li>`).join('')}</ul>` : ''}
    `;

    document.getElementById('pane-layout').innerHTML = `
      <h3>落纸计算</h3>
      <table class="data-table layout-table">
        <tr><td>画心尺寸</td><td class="num">${L.W} × ${L.H} mm（${r1(L.W / 10)} × ${r1(L.H / 10)} cm）</td></tr>
        <tr><td>四周安全边距</td><td class="num">${L.pad} mm（${s.marginMode === 'auto' ? '按短边 1.8% 自动' : '手动'}）</td></tr>
        <tr><td>主格缩尺</td><td class="num">1 指 ≈ ${L.fingerMm} mm；1 怍 ≈ ${L.zhaMm} mm</td></tr>
        <tr><td>主尊定数总高落纸</td><td class="num">约 ${L.mainHeightMm} mm（${r1(L.mainHeightMm / 10)} cm）</td></tr>
        <tr><td>主格框实际尺寸</td><td class="num">${r1(L.mw)} × ${r1(L.mh)} mm</td></tr>
        <tr><td>实际边距 · 左 / 右</td><td class="num">${L.margins.l} / ${L.margins.r} mm</td></tr>
        <tr><td>实际边距 · 上 / 下</td><td class="num">${L.margins.t} / ${L.margins.b} mm</td></tr>
      </table>
      <h4>边距留法（本页采用）</h4>
      <p class="body-note">主尊格网按等比缩放完整套入画心，先保 ${L.pad} mm 安全边距，再<b>居中安放、余料上下左右均分</b>；
      画心长宽比与格网不一致时，多出的纸条成为对称余白，供安排头光上方、莲座下方的祥云 / 水纹，不强行拉伸格线。
      胁侍小像<b>外齐安全边距、底齐主尊莲座底线</b>，落在主尊身光两侧下层空位，并按“与身光净距 ≥ 8 mm”自动缩尺。</p>
      <h4>胁侍校验</h4>
      ${s.attOn ? `<div class="table-scroll"><table class="data-table"><thead><tr><th>胁侍</th><th>独立格</th><th>格高</th><th>落纸高</th><th>距身光</th></tr></thead>
      <tbody>${attHtml || '<tr><td colspan="5">未启用</td></tr>'}</tbody></table></div>` : '<p class="body-note">已关闭胁侍。</p>'}
      <div class="layout-actions"><button class="btn btn-small" id="copyParams">复制布局参数</button></div>
      <div id="copyHint" class="copy-hint"></div>
      <h4>校验信息</h4>${warnHtml}
    `;

    document.getElementById('pane-source').innerHTML = `
      <h3>四类尊像定数</h3>
      <table class="data-table">
        <thead><tr><th>类别</th><th>总高（指）</th><th>卡 / 怍</th><th>要点</th></tr></thead>
        <tbody>
          <tr><td>佛</td><td class="num"><b>125</b></td><td>十面部（面 12.5 指）</td><td>肉髻四、面十二指余；会阴至肉髻六十二指</td></tr>
          <tr><td>菩萨</td><td class="num"><b>120</b></td><td>十怍（怍 12 指）</td><td>《续补》：十搩百二十，正坐与佛无异，面手足异</td></tr>
          <tr><td>度母</td><td class="num"><b>108</b></td><td>九怍</td><td>九段纵量合 108；横广链亦合 108，纵广相称</td></tr>
          <tr><td>忿怒尊</td><td class="num"><b>96</b></td><td>八怍</td><td>长宽皆 96；足距三怍 36，右曲左伸</td></tr>
        </tbody>
      </table>
      <p class="body-note">传承差异：画工怍制中佛亦作 <b>120 指（十怍）</b>；门拉顿珠《如来佛身量明晰宝论》与《造像量度经疏》主 <b>125 指</b>；
      工布查布《续补》并载菩萨由初地 108 指、十地每地增二指、圆满报身足 125 指的说法。勉唐派口诀另有
      <b>“站九坐七涅槃五”</b>——立像九分、坐像七分、涅槃五分，正是坐像另换一套比例的依据。本页坐姿格即按坐像专用分段重建。</p>
      <h3>打格与光轮做法</h3>
      <ul class="canon-list">
        <li>先弹<b>中轴垂线</b>与画心「米」字辅助线（四角对角线＋横竖中线），以中心交叉点为圆规支点画圆（故宫藏文殊唐卡技法记录）。</li>
        <li>以面长 / 一怍为模，沿中轴依次定顶、髻根、发际、白毫、眼、鼻、颏、颈、心窝、脐、会阴、膝、踝、足诸线。</li>
        <li>头光圆心取中轴×白毫（面心）格点；身光圆心取中轴×心窝格点，半径取心窝至膝线指距，四正点落格——圆规可直接放样。</li>
        <li>座椅 / 靠背圆“定基线、中线、顶线后绘圆圈，与肩平齐两边各加一个面部宽”，并向内八指绘同心圆（《佛像座椅唐卡绘画的度量》）。</li>
        <li>胁侍与主尊不共用一套指量：弟子按罗汉 96、胁侍菩萨 / 天女按 108 另起格，物理缩尺后置于身光之外。</li>
      </ul>
      <h3>参考来源</h3>
      <ul class="source-list">
        <li><a href="https://www.fjdh.cn/wumin/2010/09/090444121259.html" target="_blank" rel="noopener">康·格桑益希《藏传佛教造像量度经》（《宗教学研究》2007 年第 2 期，佛教导航全文）</a></li>
        <li><a href="http://media.tibet.cn/zt2008/08xzsclt/lwjx/200809/t20080911_425867.htm" target="_blank" rel="noopener">丹巴绕登《藏族传统绘画的量度》，2008 中国西藏传统文化艺术收藏高层论坛</a></li>
        <li><a href="https://www.cntangka.com/article.php?id=653" target="_blank" rel="noopener">《佛化身和报身像唐卡绘制的度量》· 中国唐卡网</a></li>
        <li><a href="https://www.cntangka.com/article.php?id=651" target="_blank" rel="noopener">《佛像座椅唐卡绘画的度量》· 中国唐卡网</a></li>
        <li><a href="https://www.dpm.org.cn/Uploads/File/2024/08/26/u66cc260493276.pdf" target="_blank" rel="noopener">陈见青《宫廷唐卡绘画技法研究——以养心殿〈文殊菩萨画像〉轴唐卡为例》，故宫博物院</a></li>
        <li><a href="https://k.sina.cn/article_5896353325_15f73362d00100xfg3.html" target="_blank" rel="noopener">《唐卡画像是怎么度量的》（转述印巴尖措量度体系）· 新浪</a></li>
        <li><a href="https://tibetanthangka.org/materials-and-tools-used/compass-string-proportion-drawing.htm" target="_blank" rel="noopener">The Role of Compass and String in Proportion Drawing · Tibetan Thangka</a></li>
        <li><a href="http://xzmuseum.cn/2020/12/09/1a58e25d81bf4313975e6665da149c7c.html" target="_blank" rel="noopener">《工巧明经典释读：佛造像纵广相称学说与两种造像量度》· 西藏博物馆</a></li>
      </ul>
      <p class="disclaimer">本工具为起稿辅助：各画派（勉唐、钦则、噶玛嘎赤、热贡等）与传承在细分尺度上略有差异，正式绘制请以所宗画派口诀与画师传授为准。</p>
    `;

    const copyBtn = document.getElementById('copyParams');
    if (copyBtn) {
      copyBtn.addEventListener('click', () => {
        const txt = [
          `唐卡格网参数：${L.cat.name}·${main.postureLabel}`,
          `画心 ${L.W}×${L.H} mm；安全边距 ${L.pad} mm`,
          `定数 ${main.total} 指；1 指≈${L.fingerMm} mm；主尊总高落纸约 ${L.mainHeightMm} mm`,
          `边距 左${L.margins.l} 右${L.margins.r} 上${L.margins.t} 下${L.margins.b} mm`,
          ...L.atts.map((t) => `${t.meta.name}：${t.profile.card}，落纸高 ${t.heightMm} mm，距身光净距 ${t.clear} mm`),
        ].join('\n');
        const hint = document.getElementById('copyHint');
        const done = () => { if (hint) { hint.textContent = '✓ 已复制到剪贴板'; setTimeout(() => { hint.textContent = ''; }, 2200); } };
        if (navigator.clipboard && navigator.clipboard.writeText) {
          navigator.clipboard.writeText(txt).then(done).catch(() => fallbackCopy(txt, done));
        } else fallbackCopy(txt, done);
      });
    }
  }

  function fallbackCopy(txt, done) {
    const ta = document.createElement('textarea');
    ta.value = txt; document.body.appendChild(ta); ta.select();
    try { document.execCommand('copy'); done(); } catch (e) { /* ignore */ }
    ta.remove();
  }

  /* ---------------- 状态 / Hash / 挂载 ---------------- */

  function readHash() {
    const h = location.hash.replace(/^#/, '');
    if (!h) return null;
    const p = new URLSearchParams(h);
    const out = {};
    if (CATEGORIES.some((c) => c.id === p.get('cat'))) out.cat = p.get('cat');
    if (p.get('posture') === 'stand' || p.get('posture') === 'seat') out.posture = p.get('posture');
    const w = parseFloat(p.get('w')); const hh = parseFloat(p.get('h'));
    if (w >= 100 && w <= 2000 && hh >= 100 && hh <= 2000) { out.w = w; out.h = hh; out.preset = 'custom'; }
    const step = parseInt(p.get('step'), 10);
    if ([12, 6, 3, 1].includes(step)) out.gridStep = step;
    if (p.get('att') === '0') out.attOn = false;
    return out;
  }

  function writeHash(s) {
    const p = new URLSearchParams();
    p.set('cat', s.cat); p.set('posture', s.posture);
    p.set('w', String(s.w)); p.set('h', String(s.h));
    p.set('step', String(s.gridStep)); p.set('att', s.attOn ? '1' : '0');
    const url = `${location.pathname}${location.search}#${p.toString()}`;
    history.replaceState(null, '', url);
  }

  let state = Object.assign({}, DEFAULT_STATE);
  let currentLayout = null;
  let activeTab = 'measure';

  function renderAll() {
    currentLayout = computeLayout(state);
    renderSVG(currentLayout);
    renderInfo(currentLayout, activeTab);
    syncControls();
    writeHash(state);
    requestAnimationFrame(fitSvg);
  }

  function syncControls() {
    document.querySelectorAll('[data-cat]').forEach((b) => b.classList.toggle('active', b.dataset.cat === state.cat));
    document.querySelectorAll('[data-posture]').forEach((b) => b.classList.toggle('active', b.dataset.posture === state.posture));
    const presetSel = document.getElementById('presetSelect');
    if (presetSel) presetSel.value = state.preset;
    const wIn = document.getElementById('customW');
    const hIn = document.getElementById('customH');
    if (document.activeElement !== wIn) wIn.value = r1(state.w / 10);
    if (document.activeElement !== hIn) hIn.value = r1(state.h / 10);
    document.getElementById('marginSelect').value = state.marginMode;
    document.getElementById('stepSelect').value = String(state.gridStep);
    document.getElementById('attToggle').checked = state.attOn;
    document.querySelectorAll('[data-layer]').forEach((cb) => { cb.checked = !!state.layers[cb.dataset.layer]; });
    document.getElementById('zoomPct').textContent = Math.round(state.zoom * 100) + '%';
    // 工具条摘要
    const cat = CATEGORIES.find((c) => c.id === state.cat);
    const main = PROFILES[state.cat + '-' + state.posture];
    document.getElementById('summaryChips').innerHTML =
      `<span class="chip chip-cat">${esc(catTitle(cat))}</span>` +
      `<span class="chip">${state.posture === 'stand' ? '立姿' : '坐姿'}</span>` +
      `<span class="chip chip-num">定数 ${main.total} 指</span>` +
      `<span class="chip">画心 ${state.w / 10}×${state.h / 10} cm</span>` +
      `<span class="chip chip-num">1 指 ≈ ${currentLayout.fingerMm} mm</span>`;
  }

  function fitSvg() {
    const svg = document.getElementById('svg');
    const stage = document.getElementById('stage');
    if (!svg || !stage || !currentLayout) return;
    const r = stage.getBoundingClientRect();
    const pad = 14;
    const sc = Math.min((r.width - pad * 2) / currentLayout.W, (r.height - pad * 2) / currentLayout.H);
    const z = state.zoom;
    svg.style.width = Math.round(currentLayout.W * sc * z) + 'px';
    svg.style.height = Math.round(currentLayout.H * sc * z) + 'px';
  }

  let mounted = false;
  function mount() {
    if (mounted) return;
    mounted = true;
    const hashState = readHash();
    if (hashState) state = Object.assign({}, DEFAULT_STATE, hashState, { layers: Object.assign({}, DEFAULT_STATE.layers) });

    // 动态生成类别卡片
    const catBox = document.getElementById('catCards');
    catBox.innerHTML = CATEGORIES.map((c) => `
      <button class="cat-card" data-cat="${c.id}" type="button">
        <span class="cat-glyph">${c.glyph}</span>
        <span class="cat-name">${c.name}</span>
        <span class="cat-total">${c.totalStand}/${c.totalSeat} 指</span>
        <span class="cat-sub">${c.sub}</span>
      </button>`).join('');

    // 画心预设
    document.getElementById('presetSelect').innerHTML =
      CANVAS_PRESETS.map((p) => `<option value="${p.id}">${p.label}</option>`).join('') +
      `<option value="custom">自定义尺寸…</option>`;

    // 事件绑定
    catBox.addEventListener('click', (e) => {
      const b = e.target.closest('[data-cat]');
      if (!b) return;
      state.cat = b.dataset.cat;
      renderAll();
    });
    document.getElementById('postureSwitch').addEventListener('click', (e) => {
      const b = e.target.closest('[data-posture]');
      if (!b) return;
      state.posture = b.dataset.posture;
      renderAll();
    });
    document.getElementById('presetSelect').addEventListener('change', (e) => {
      const p = CANVAS_PRESETS.find((x) => x.id === e.target.value);
      if (p) { state.preset = p.id; state.w = p.w; state.h = p.h; }
      else state.preset = 'custom';
      renderAll();
    });
    const onCustom = () => {
      const wcm = parseFloat(document.getElementById('customW').value);
      const hcm = parseFloat(document.getElementById('customH').value);
      if (wcm >= 10 && wcm <= 200 && hcm >= 10 && hcm <= 200) {
        state.w = Math.round(wcm * 10); state.h = Math.round(hcm * 10);
        state.preset = 'custom';
        renderAll();
      }
    };
    document.getElementById('customW').addEventListener('input', onCustom);
    document.getElementById('customH').addEventListener('input', onCustom);
    document.getElementById('marginSelect').addEventListener('change', (e) => {
      state.marginMode = e.target.value === 'auto' ? 'auto' : Number(e.target.value);
      renderAll();
    });
    document.getElementById('stepSelect').addEventListener('change', (e) => {
      state.gridStep = Number(e.target.value); renderAll();
    });
    document.getElementById('attToggle').addEventListener('change', (e) => {
      state.attOn = e.target.checked; renderAll();
    });
    document.querySelectorAll('[data-layer]').forEach((cb) => {
      cb.addEventListener('change', () => { state.layers[cb.dataset.layer] = cb.checked; renderAll(); });
    });
    document.querySelectorAll('.tab-btn').forEach((b) => {
      b.addEventListener('click', () => {
        activeTab = b.dataset.tab;
        document.querySelectorAll('.tab-btn').forEach((x) => x.classList.toggle('active', x === b));
        document.querySelectorAll('.tab-pane').forEach((p) => p.classList.toggle('active', p.id === 'pane-' + activeTab));
        renderInfo(currentLayout, activeTab);
      });
    });
    document.getElementById('zoomIn').addEventListener('click', () => { state.zoom = clamp(r2(state.zoom + 0.15), 0.5, 3); syncControls(); fitSvg(); });
    document.getElementById('zoomOut').addEventListener('click', () => { state.zoom = clamp(r2(state.zoom - 0.15), 0.5, 3); syncControls(); fitSvg(); });
    document.getElementById('zoomFit').addEventListener('click', () => { state.zoom = 1; syncControls(); fitSvg(); });
    document.getElementById('btnPrint').addEventListener('click', () => window.print());
    document.getElementById('btnDownload').addEventListener('click', downloadSVG);

    // 悬浮提示（事件委托）
    const tooltip = document.getElementById('tooltip');
    const stage = document.getElementById('stage');
    stage.addEventListener('mouseover', (e) => {
      const t = e.target.closest('[data-tip]');
      if (!t) { tooltip.hidden = true; return; }
      tooltip.textContent = t.getAttribute('data-tip');
      tooltip.hidden = false;
    });
    stage.addEventListener('mousemove', (e) => {
      if (tooltip.hidden) return;
      const tw = tooltip.offsetWidth || 200;
      let x = e.clientX + 14, y = e.clientY + 16;
      if (x + tw > window.innerWidth - 8) x = e.clientX - tw - 10;
      if (y + tooltip.offsetHeight > window.innerHeight - 8) y = e.clientY - tooltip.offsetHeight - 10;
      tooltip.style.left = x + 'px';
      tooltip.style.top = y + 'px';
      tooltip.style.position = 'fixed';
    });
    stage.addEventListener('mouseleave', () => { tooltip.hidden = true; });

    let resizeTimer = null;
    window.addEventListener('resize', () => { clearTimeout(resizeTimer); resizeTimer = setTimeout(fitSvg, 120); });

    renderAll();
  }

  function downloadSVG() {
    const svg = document.getElementById('svg');
    if (!svg) return;
    svg.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
    const clone = svg.cloneNode(true);
    // 导出时固定像素尺寸为毫米数 × 3.7795（96dpi），保证可打印
    clone.setAttribute('width', Math.round(currentLayout.W * 3.7795));
    clone.setAttribute('height', Math.round(currentLayout.H * 3.7795));
    const data = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(clone);
    const blob = new Blob([data], { type: 'image/svg+xml;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `唐卡格网-${state.cat}-${state.posture}-${state.w}x${state.h}mm.svg`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  }

  return {
    DEFAULT_STATE, CATEGORIES, CANVAS_PRESETS, PROFILES, ATT_PROFILES,
    computeLayout, mount, readHash, rectCircleClearance,
  };
});
