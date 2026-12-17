const languageCodes = Object.freeze({
  中文: 'zh',
  汉语: 'zh',
  英文: 'en',
  英语: 'en',
  日文: 'jp',
  日语: 'jp',
  韩文: 'kor',
  韩语: 'kor',
  法文: 'fra',
  法语: 'fra',
  德文: 'de',
  德语: 'de',
  西班牙语: 'spa',
  西语: 'spa',
  俄文: 'ru',
  俄语: 'ru',
  Chinese: 'zh',
  English: 'en',
  Japanese: 'jp',
  Korean: 'kor',
  French: 'fra',
  German: 'de',
  Spanish: 'spa',
  Russian: 'ru',
});

const languagePattern = Object.keys(languageCodes).sort((left, right) => right.length - left.length).join('|');

function inferredTarget(text) {
  const hasJapaneseOrKoreanScript = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(text);
  return /\p{Script=Han}/u.test(text) && !hasJapaneseOrKoreanScript ? 'en' : 'zh';
}

function explicitTranslation(query) {
  const prefix = new RegExp(`^(?:请)?(?:帮我)?(?:翻译|译)(?:一下)?(?:成|为)?\\s*(?:(${languagePattern}))?\\s*[:：,，]?\\s*(.+)$`, 'i');
  const suffix = new RegExp(`^(.+?)\\s*(?:翻译成|翻译为|译成|译为)\\s*(${languagePattern})$`, 'i');
  const english = new RegExp(`^translate(?: this)?(?:\\s+(?:to|into)\\s+(${languagePattern}))?\\s*[:：]?\\s*(.+)$`, 'i');
  const howToSay = new RegExp(`^how do you say\\s+(.+?)\\s+in\\s+(${languagePattern})[?？]?$`, 'i');

  for (const [pattern, textIndex, languageIndex] of [
    [prefix, 2, 1],
    [suffix, 1, 2],
    [english, 2, 1],
    [howToSay, 1, 2],
  ]) {
    const match = query.match(pattern);
    if (!match) continue;
    const text = match[textIndex]?.trim();
    if (!text) continue;
    const language = match[languageIndex]?.trim();
    return { text, target: languageCodes[language] || inferredTarget(text), confidence: 'explicit' };
  }
  return null;
}

function detectUrlIntent(query) {
  let url;
  if (/^https?:\/\//i.test(query)) {
    try { url = new URL(query); } catch { return null; }
  } else {
    const bareUrl = /^(?:www\.)?(?:localhost|\d{1,3}(?:\.\d{1,3}){3}|[\p{L}\p{N}-]+(?:\.[\p{L}\p{N}-]+)+)(?::\d+)?(?:[/?#]\S*)?$/u;
    if (!bareUrl.test(query)) return null;
    try { url = new URL(`https://${query}`); } catch { return null; }
  }
  if (!['http:', 'https:'].includes(url.protocol) || url.username || url.password) return null;
  return { type: 'url', query, url: url.href };
}

export function detectSearchIntent(value) {
  const query = String(value || '').trim().replace(/\s+/g, ' ');
  if (!query) return { type: 'empty', query: '' };

  const explicit = explicitTranslation(query);
  if (explicit) return { type: 'translate', query, ...explicit };

  const url = detectUrlIntent(query);
  if (url) return url;

  const hasHan = /\p{Script=Han}/u.test(query);
  const hasJapaneseOrKoreanScript = /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}]/u.test(query);
  const hasForeignLetter = [...query].some((character) => /\p{L}/u.test(character) && !/\p{Script=Han}/u.test(character));
  const hasUrlScheme = /^[a-z][a-z0-9+.-]*:/i.test(query);
  if (!hasUrlScheme && hasForeignLetter && (!hasHan || hasJapaneseOrKoreanScript)) {
    return { type: 'translate', query, text: query, target: inferredTarget(query), confidence: 'likely' };
  }

  return { type: 'search', query };
}

export function buildTranslationUrl(intent) {
  const url = new URL('https://fanyi.baidu.com/mtpe-individual/transText');
  url.searchParams.set('query', intent.text);
  url.searchParams.set('from', 'auto');
  url.searchParams.set('to', intent.target || inferredTarget(intent.text));
  return url.href;
}
