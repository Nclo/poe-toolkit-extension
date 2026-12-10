/**
 * Poe Toolkit 站点清单（弹窗与设置页共用）
 * 数组顺序即弹窗行顺序（固定，不提供拖拽调整）
 */
window.POEWA_SITES = [
  {
    key: 'trade-intl', name: '国际服市集', desc: 'pathofexile.com', ac: '#c98a8a', bg: '#2a1d1d',
    poe1: { url: 'https://www.pathofexile.com/trade', host: 'pathofexile.com' },
    poe2: { url: 'https://www.pathofexile.com/trade2', host: 'pathofexile.com' },
  },
  {
    key: 'trade-cn', name: '国服市集', desc: '腾讯交易', ac: '#c98a8a', bg: '#2a1d1d',
    poe1: { url: 'https://poe.game.qq.com/trade/', host: 'poe.game.qq.com' },
    poe2: { url: 'https://poe.game.qq.com/trade2/', host: 'poe.game.qq.com' },
  },
  {
    key: 'poedb', name: '编年史', desc: '中文资料库', ac: '#7fc98a', bg: '#1e2a20',
    poe1: {
      url: 'https://poedb.tw/tw', host: 'poedb.tw',
      langUrls: { sc: 'https://poedb.tw/cn', tc: 'https://poedb.tw/tw', en: 'https://poedb.tw/us' },
    },
    poe2: {
      url: 'https://poe2db.tw/tw', host: 'poe2db.tw',
      langUrls: { sc: 'https://poe2db.tw/cn', tc: 'https://poe2db.tw/tw', en: 'https://poe2db.tw/us' },
    },
  },
  {
    key: 'poewiki', name: 'PoE Wiki', desc: 'PoE1 维基百科', ac: '#c9c28a', bg: '#2a2817',
    guide: true, siteKey: 'poewiki',
    poe1: { url: 'https://www.poewiki.net/', host: 'poewiki.net' },
  },
  {
    key: 'poe2wiki', name: 'PoE2 Wiki', desc: 'PoE2 维基百科', ac: '#c9c28a', bg: '#2a2817',
    guide: true, siteKey: 'poe2wiki',
    poe2: { url: 'https://www.poe2wiki.net/', host: 'poe2wiki.net' },
  },
  {
    key: 'ninja', name: 'poe.ninja', desc: '构筑排行 · 经济', ac: '#8b7fd4', bg: '#232038',
    tri: true, guide: true, siteKey: 'ninja',
    poe1: { url: 'https://poe.ninja/poe1/builds', host: 'poe.ninja' },
    poe2: { url: 'https://poe.ninja/poe2/builds', host: 'poe.ninja' },
  },
  {
    key: 'mobalytics', name: 'Mobalytics', desc: '构筑攻略 · 指南', ac: '#4aa8c9', bg: '#1b2a33',
    tri: true, guide: true, siteKey: 'mobalytics',
    poe1: { url: 'https://mobalytics.gg/poe', host: 'mobalytics.gg' },
    poe2: { url: 'https://mobalytics.gg/poe-2', host: 'mobalytics.gg' },
  },
  {
    key: 'maxroll', name: 'Maxroll', desc: '攻略 · 数据库', ac: '#d4a15f', bg: '#2a2318',
    tri: true, guide: true, siteKey: 'maxroll',
    poe1: { url: 'https://maxroll.gg/poe', host: 'maxroll.gg' },
    poe2: { url: 'https://maxroll.gg/poe2', host: 'maxroll.gg' },
  },
  {
    key: 'pobb', name: 'pobb.in', desc: 'POB 分享页', ac: '#a9b6c9', bg: '#20242e',
    tri: true, guide: true, siteKey: 'pobb',
    poe1: { url: 'https://pobb.in/', host: 'pobb.in' },
    poe2: { url: 'https://pobb.in/', host: 'pobb.in' },
  },
  {
    key: 'filterblade', name: 'FilterBlade', desc: '掉落过滤器', ac: '#a9b6c9', bg: '#20242e',
    guide: true, siteKey: 'filterblade',
    poe1: { url: 'https://www.filterblade.xyz/?game=Poe1', host: 'filterblade.xyz' },
    poe2: { url: 'https://www.filterblade.xyz/?game=Poe2', host: 'filterblade.xyz' },
  },
  {
    key: 'craft', name: 'Craft of Exile', desc: '制作模拟器（新版）', ac: '#9d8ac9', bg: '#241f33',
    guide: true, siteKey: 'craft',
    poe1: {
      url: 'https://beta.craftofexile.com/?game=poe1&language=cn', host: 'beta.craftofexile.com',
      langUrls: {
        sc: 'https://beta.craftofexile.com/?game=poe1&language=cn',
        tc: 'https://beta.craftofexile.com/?game=poe1&language=tw',
        en: 'https://beta.craftofexile.com/?game=poe1&language=us',
      },
    },
    poe2: {
      url: 'https://beta.craftofexile.com/?game=poe2&language=cn', host: 'beta.craftofexile.com',
      langUrls: {
        sc: 'https://beta.craftofexile.com/?game=poe2&language=cn',
        tc: 'https://beta.craftofexile.com/?game=poe2&language=tw',
        en: 'https://beta.craftofexile.com/?game=poe2&language=us',
      },
    },
  },
];
