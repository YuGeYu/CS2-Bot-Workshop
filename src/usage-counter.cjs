const fs = require('node:fs/promises');
const path = require('node:path');

function shouldRemind(count) {
  return count === 60 || (count >= 99 && (count - 99) % 50 === 0);
}

// One claim per main process, including reloads, re-login and tray restoration.
function createUsageCounter() {
  let claimed = false;
  return async directory => {
    if (claimed) return null;
    claimed = true;
    const file = path.join(directory, 'workshop-uses.json');
    let previous = 0;
    try {
      previous = JSON.parse(await fs.readFile(file,'utf8'));
    } catch (error) {
      if (error.code !== 'ENOENT' && !(error instanceof SyntaxError)) throw error;
    }
    const count = Number.isSafeInteger(previous) && previous >= 0 ? previous + 1 : 1;
    await fs.writeFile(file+'.tmp', JSON.stringify(count), 'utf8');
    await fs.rename(file+'.tmp',file);
    return shouldRemind(count) ? count : null;
  };
}
module.exports = { createUsageCounter, shouldRemind };
