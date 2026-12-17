const milestones = new Map([
  ['cs2-installed', ['准备就绪', '新装备入巷，下一场尽兴。']],
  ['account-created', ['欢迎入巷', '此刻启程，好事将近。']],
  ['bilidesk-installed', ['片刻精彩', '观影已就绪，热爱正开场。']],
  ['xcmusic-installed', ['旋律就位', '让喜欢的歌，陪你下一程。']],
]);
let active = null;
let reserved = false;

// All milestones share one persisted main-process quota. Never queue a replay.
export async function celebrate(key, preferences = {}, desktop) {
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const contrast = matchMedia('(forced-colors: active)');
  const blocked = () => document.hidden || motion.matches || contrast.matches || preferences.lightweight
    || document.documentElement.dataset.lightweight === 'true'
    || document.documentElement.dataset.effectsPaused === 'true';
  const stage = document.querySelector('#sceneStage');
  if (!milestones.has(key) || reserved || active || blocked() || !stage) return false;
  reserved = true;
  let layer;
  try {
    if (!await desktop?.claimCelebration?.(key)) return false;
    preferences.celebrationAt = Date.now();
    if (blocked()) return false;
    layer = document.createElement('div');
    layer.className = 'alley-celebration'; layer.setAttribute('aria-hidden', 'true'); layer.inert = true;
    const colors = ['#779dff', '#d97970', '#b18bd4', '#e6bf68', '#d8deea'];
    const aurora = document.createElement('div'); aurora.className = 'celebration-aurora'; layer.append(aurora);
    // Fixed node budget, finite choreography, no canvas, RAF loop or audio.
    for (let burst = 0; burst < 8; burst++) {
      const origin = document.createElement('div'); origin.className = 'celebration-burst';
      origin.style.cssText = `--x:${[14,86,30,72,9,91,38,64][burst]}%;--y:${[35,30,64,61,72,70,25,32][burst]}%;--delay:${burst * 280}ms;--spark:${colors[burst % colors.length]}`;
      for (const className of ['celebration-halo', 'celebration-core']) {
        const node = document.createElement('span'); node.className = className; origin.append(node);
      }
      for (let ray = 0; ray < 40; ray++) {
        const spark = document.createElement('i'), angle = ray * Math.PI * 2 / 40;
        const radius = 90 + (ray % 4) * 36;
        spark.className = 'celebration-spark';
        spark.style.cssText = `--dx:${Math.cos(angle)*radius}px;--dy:${Math.sin(angle)*radius}px;--turn:${ray*9}deg`; origin.append(spark);
      }
      layer.append(origin);
    }
    for (let index = 0; index < 64; index++) {
      const ribbon = document.createElement('i'); ribbon.className = 'celebration-ribbon';
      ribbon.style.cssText = `--x:${(index*37)%100}%;--drift:${(index%2?1:-1)*(45+index%8*16)}px;--delay:${index%13*65}ms;--spark:${colors[index%colors.length]};--twist:${index%2?360:-360}deg`; layer.append(ribbon);
    }
    for (let index = 0; index < 24; index++) {
      const star = document.createElement('i'); star.className = 'celebration-stardust';
      star.style.cssText = `--x:${index*31%100}%;--y:${index*17%94}%;--delay:${index%9*220}ms;--spark:${colors[index%colors.length]}`; layer.append(star);
    }
    const badge = document.createElement('div'); badge.className = 'celebration-message';
    const title = document.createElement('strong'), note = document.createElement('span');
    [title.textContent, note.textContent] = milestones.get(key); badge.append(title, note); layer.append(badge);
    stage.append(layer); active = layer;
    let timer;
    const stop = () => {
      layer.remove(); if (active === layer) active = null;
      document.removeEventListener('visibilitychange', onVisibility);
      motion.removeEventListener('change', onPreference); contrast.removeEventListener('change', onPreference);
      document.removeEventListener('alley:suspend-effects', stop); observer.disconnect(); clearTimeout(timer);
    };
    const onVisibility = () => { if (document.hidden) stop(); };
    const onPreference = () => { if (blocked()) stop(); };
    const observer = new MutationObserver(onPreference);
    observer.observe(document.documentElement, { attributes: true, attributeFilter: ['data-lightweight', 'data-effects-paused'] });
    document.addEventListener('visibilitychange', onVisibility);
    motion.addEventListener('change', onPreference); contrast.addEventListener('change', onPreference);
    document.addEventListener('alley:suspend-effects', stop);
    timer = setTimeout(stop, 6200);
    return true;
  } catch { layer?.remove(); if (active === layer) active = null; return false; }
  finally { reserved = false; }
}
