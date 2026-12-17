const current = require('./inventory-payload-manifest.json');
const historical = [
  require('./inventory-3.8.3-payload-manifest.json'),
  require('./inventory-3.8.2-payload-manifest.json'),
  require('./inventory-legacy-payload-manifest.json'),
];
const archiveName = `InventorySimulator-v${current.version}.zip`;
module.exports = { current, historical, archiveName };
