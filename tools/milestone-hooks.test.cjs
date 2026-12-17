const test = require('node:test');
const assert = require('node:assert/strict');

for (const [file, bindName, prefix, api, key] of [
  ['bilidesk-ui.js', 'bindBiliDeskControls', 'bili', 'biliDesk', 'bilidesk-installed'],
  ['xcmusic-ui.js', 'bindXCMusicControls', 'xcm', 'xcMusic', 'xcmusic-installed'],
]) {
  for (const scenario of ['install', 'cancel', 'failure', 'repair', 'refresh', 'launch']) {
    test(`${file}: ${scenario} celebrates only a verified successful installation`, async () => {
      const { [bindName]: bind } = await import('../src/' + file);
      const nodes = new Map();
      const element = selector => {
        if (!nodes.has(selector)) nodes.set(selector, {
          dataset: {}, attrs: {}, disabled: false, hidden: false, textContent: '',
          setAttribute(name, value) { this.attrs[name] = value; },
          addEventListener(name, handler) { this[name] = handler; },
        });
        return nodes.get(selector);
      };
      const buttons = ['install', 'repair', 'refresh', 'launch', 'uninstall'].map(action => {
        const node = element(action); node.dataset[prefix] = action; return node;
      });
      const surface = { querySelector: element, querySelectorAll: () => buttons };
      let installed = scenario === 'repair' || scenario === 'launch';
      const celebrations = [], errors = [];
      const desktop = {
        [api + 'Status']: async () => ({ installed, available: true, directory: 'fixture', profile: 'fixture', version: 'test', size: 1, archiveBytes: 1 }),
        [api + 'Install']: async () => {
          if (scenario === 'failure') throw Error('fixture install failed');
          if (scenario === 'cancel') return { cancelled: true };
          installed = true; return { cancelled: false };
        },
        [api + 'Launch']: async () => true,
      };
      bind(surface, { desktop, choose: async () => true, onStatus: async () => {}, toast: (message, tone) => { if (tone === 'error') errors.push(message); }, onCelebrate: value => celebrations.push(value) });
      // Let the initial status refresh finish before simulating an action.
      for (let i = 0; i < 10 && element('.' + prefix + '-workbench').attrs['aria-busy'] !== 'false'; i++) await new Promise(resolve => setImmediate(resolve));
      const action = ['cancel', 'failure'].includes(scenario) ? 'install' : scenario;
      await element(action).click();
      assert.deepEqual(celebrations, scenario === 'install' ? [key] : []);
      assert.equal(errors.length, scenario === 'failure' ? 1 : 0);
      assert.equal(element('.' + prefix + '-workbench').attrs['aria-busy'], 'false');
    });
  }
}
