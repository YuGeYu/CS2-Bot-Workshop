const test = require('node:test');
const assert = require('node:assert/strict');

async function loadIntentModule() {
  return import('../src/search-intent.js');
}

test('recognizes Chinese translation commands and strips the command', async () => {
  const { detectSearchIntent } = await loadIntentModule();
  assert.deepEqual(detectSearchIntent('翻译成英文：今天天气很好'), {
    type: 'translate', query: '翻译成英文：今天天气很好', text: '今天天气很好', target: 'en', confidence: 'explicit',
  });
});

test('recognizes English translation prompts and requested languages', async () => {
  const { detectSearchIntent } = await loadIntentModule();
  assert.deepEqual(detectSearchIntent('translate to 日语: good morning'), {
    type: 'translate', query: 'translate to 日语: good morning', text: 'good morning', target: 'jp', confidence: 'explicit',
  });
  assert.deepEqual(detectSearchIntent('how do you say good morning in Japanese?'), {
    type: 'translate', query: 'how do you say good morning in Japanese?', text: 'good morning', target: 'jp', confidence: 'explicit',
  });
});

test('recognizes foreign phrases and single words while preserving Chinese search and URLs', async () => {
  const { detectSearchIntent } = await loadIntentModule();
  assert.deepEqual(detectSearchIntent('Old West Learning'), {
    type: 'translate', query: 'Old West Learning', text: 'Old West Learning', target: 'zh', confidence: 'likely',
  });
  assert.equal(detectSearchIntent('hello').type, 'translate');
  assert.equal(detectSearchIntent('bonjour').type, 'translate');
  assert.equal(detectSearchIntent('こんにちは').type, 'translate');
  assert.equal(detectSearchIntent('안녕하세요').type, 'translate');
  assert.equal(detectSearchIntent('I would like to know whether the train is still running today.').confidence, 'likely');
  assert.deepEqual(detectSearchIntent('今天天气很好'), { type: 'search', query: '今天天气很好' });
  assert.deepEqual(detectSearchIntent('CS2 最佳设置'), { type: 'search', query: 'CS2 最佳设置' });
  assert.deepEqual(detectSearchIntent('https://example.com/path?q=1'), {
    type: 'url', query: 'https://example.com/path?q=1', url: 'https://example.com/path?q=1',
  });
  assert.deepEqual(detectSearchIntent('www.example.com/path'), {
    type: 'url', query: 'www.example.com/path', url: 'https://www.example.com/path',
  });
  assert.deepEqual(detectSearchIntent('example.com'), {
    type: 'url', query: 'example.com', url: 'https://example.com/',
  });
  assert.deepEqual(detectSearchIntent('example'), { type: 'translate', query: 'example', text: 'example', target: 'zh', confidence: 'likely' });
});

test('builds a Baidu translation page URL with encoded text and language direction', async () => {
  const { buildTranslationUrl } = await loadIntentModule();
  const url = new URL(buildTranslationUrl({ text: '你好，world', target: 'en' }));
  assert.equal(url.origin, 'https://fanyi.baidu.com');
  assert.equal(url.pathname, '/mtpe-individual/transText');
  assert.equal(url.searchParams.get('query'), '你好，world');
  assert.equal(url.searchParams.get('from'), 'auto');
  assert.equal(url.searchParams.get('to'), 'en');
});
