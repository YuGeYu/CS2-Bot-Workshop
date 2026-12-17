const fs = require('node:fs');
const path = require('node:path');

const outDir = path.join(__dirname, '..', 'assets');
fs.mkdirSync(outDir, { recursive: true });

// The checked-in transparent PNG is the master. Never repaint it during packaging.
const sharp = require('sharp');
const master = path.join(outDir, 'rain-alley.png');
async function pixels(size) {
  return sharp(master).resize(size, size, {fit:'contain',background:'#00000000'}).ensureAlpha().raw().toBuffer();
}
async function writeIco() {
  const sizes = [16, 20, 24, 32, 40, 48, 64, 128, 256];
  const images = [];
  for (const size of sizes) {
    const rgba = await pixels(size);
    const xorBytes = size * size * 4;
    const maskRow = Math.ceil(size / 32) * 4;
    const maskBytes = maskRow * size;
    const image = Buffer.alloc(40 + xorBytes + maskBytes);
    image.writeUInt32LE(40, 0); image.writeInt32LE(size, 4); image.writeInt32LE(size * 2, 8);
    image.writeUInt16LE(1, 12); image.writeUInt16LE(32, 14); image.writeUInt32LE(0, 16); image.writeUInt32LE(xorBytes + maskBytes, 20);
    let offset = 40;
    for (let y = size - 1; y >= 0; y--) for (let x = 0; x < size; x++) {
      const i = (y * size + x) * 4;
      if (!rgba[i + 3]) image[40 + xorBytes + (size - 1 - y) * maskRow + (x >> 3)] |= 128 >> (x & 7);
      image[offset++] = rgba[i + 2]; image[offset++] = rgba[i + 1]; image[offset++] = rgba[i]; image[offset++] = rgba[i + 3];
    }
    images.push({ size, image });
  }
  let offset = 6 + images.length * 16;
  const header = Buffer.alloc(offset);
  header.writeUInt16LE(0, 0); header.writeUInt16LE(1, 2); header.writeUInt16LE(images.length, 4);
  images.forEach(({ size, image }, index) => {
    const i = 6 + index * 16;
    header.writeUInt8(size === 256 ? 0 : size, i); header.writeUInt8(size === 256 ? 0 : size, i + 1);
    header.writeUInt8(0, i + 2); header.writeUInt8(0, i + 3); header.writeUInt16LE(1, i + 4); header.writeUInt16LE(32, i + 6);
    header.writeUInt32LE(image.length, i + 8); header.writeUInt32LE(offset, i + 12); offset += image.length;
  });
  fs.writeFileSync(path.join(outDir, 'rain-alley.ico'), Buffer.concat([header, ...images.map((entry) => entry.image)]));
}

function writeBmp(file, width, height, painter) {
  const rowStride = Math.ceil(width * 3 / 4) * 4;
  const bytes = Buffer.alloc(54 + rowStride * height);
  bytes.write('BM', 0); bytes.writeUInt32LE(bytes.length, 2); bytes.writeUInt32LE(54, 10);
  bytes.writeUInt32LE(40, 14); bytes.writeInt32LE(width, 18); bytes.writeInt32LE(height, 22);
  bytes.writeUInt16LE(1, 26); bytes.writeUInt16LE(24, 28); bytes.writeUInt32LE(rowStride * height, 34);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const rgb = painter(x, y); const i = 54 + (height - 1 - y) * rowStride + x * 3;
    bytes[i] = rgb[2]; bytes[i + 1] = rgb[1]; bytes[i + 2] = rgb[0];
  }
  fs.writeFileSync(path.join(outDir, file), bytes);
}

async function illustration(file, w, h, size, left, top) {
  const mark = await pixels(size);
  writeBmp(file,w,h,(x,y)=>{
    const u=x-left, v=y-top;
    const k=(v*size+u)*4;
    const alpha=u>=0 && v>=0 && u<size && v<size ? mark[k+3]/255 : 0;
    const band=(x+y*.54)%76;
    const light=Math.max(0,1-Math.hypot(u-size/2,v-size/2)/size);
    const base=(y>=h-3 || (band<9 && y>h*.84)) ? [255,122,9] :
      [13,26,43].map(c=>c+light*39+(band<1?12:0));
    return base.map((b,i)=>Math.round(alpha ? b*(1-alpha)+mark[k+i]*alpha : b));
  });
}
Promise.all([
  // The full-size master is build input, not a runtime window texture.
  sharp(master).resize(128,128).png().toFile(path.join(outDir,'workshop-ui.png')),
  writeIco(),
  illustration('installer-header.bmp',150,57,48,88,3),
  illustration('installer-sidebar.bmp',164,314,138,13,74)
]).then(()=>console.log('CS2 Bot Workshop icons and NSIS artwork generated.'))
  .catch(error=>{console.error(error);process.exitCode=1;});

if(process.platform==='win32'){
  const compiler=path.join(process.env.SystemRoot,'Microsoft.NET','Framework64','v4.0.30319','csc.exe');
  require('node:child_process').execFileSync(compiler,['/nologo','/target:winexe','/optimize+','/out:'+path.join(outDir,'WorkshopUpdate.exe'),path.join(__dirname,'WorkshopUpdate.cs')],{windowsHide:true,stdio:'inherit'});
}
