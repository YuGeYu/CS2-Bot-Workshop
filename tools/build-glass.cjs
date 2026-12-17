// Adapted from https://liquidglass.archisvaze.com/ by Archis Vaze, MIT.
// See src/liquid-glass-licenses/archisvaze-MIT.txt. Offline build only.
const sharp = require('sharp');
const path = require('node:path');
const dir = path.resolve(__dirname,'../src/images');
function calculateRefractionProfile(glassThickness, bezelWidth, heightFn, ior, samples) {
    samples = samples || 128;
    const eta = 1 / ior;
    function refract(nx, ny) {
        const dot = ny;
        const k = 1 - eta * eta * (1 - dot * dot);
        if (k < 0) return null;
        const sq = Math.sqrt(k);
        return [-(eta * dot + sq) * nx, eta - (eta * dot + sq) * ny];
    }
    const profile = new Float64Array(samples);
    for (let i = 0; i < samples; i++) {
        const x = i / samples;
        const y = heightFn(x);
        const dx = x < 1 ? 0.0001 : -0.0001;
        const y2 = heightFn(x + dx);
        const deriv = (y2 - y) / dx;
        const mag = Math.sqrt(deriv * deriv + 1);
        const ref = refract(-deriv / mag, -1 / mag);
        if (!ref) {
            profile[i] = 0;
            continue;
        }
        profile[i] = ref[0] * ((y * bezelWidth + glassThickness) / ref[1]);
    }
    return profile;
}

function generateDisplacementMap(w, h, radius, bezelWidth, profile, maxDisp) {
    const d = new Uint8ClampedArray(w*h*4);
    for (let i = 0; i < d.length; i += 4) {
        d[i] = 128;
        d[i + 1] = 128;
        d[i + 2] = 0;
        d[i + 3] = 255;
    }

    const r = radius,
        rSq = r * r,
        r1Sq = (r + 1) ** 2;
    const rBSq = Math.max(r - bezelWidth, 0) ** 2;
    const wB = w - r * 2,
        hB = h - r * 2,
        S = profile.length;

    for (let y1 = 0; y1 < h; y1++) {
        for (let x1 = 0; x1 < w; x1++) {
            const x = x1 < r ? x1 - r : x1 >= w - r ? x1 - r - wB : 0;
            const y = y1 < r ? y1 - r : y1 >= h - r ? y1 - r - hB : 0;
            const dSq = x * x + y * y;
            if (dSq > r1Sq || dSq < rBSq) continue;
            const dist = Math.sqrt(dSq);
            const fromSide = r - dist;
            const op = dSq < rSq ? 1 : 1 - (dist - Math.sqrt(rSq)) / (Math.sqrt(r1Sq) - Math.sqrt(rSq));
            if (op <= 0 || dist === 0) continue;
            const cos = x / dist,
                sin = y / dist;
            const bi = Math.min(((fromSide / bezelWidth) * S) | 0, S - 1);
            const disp = profile[bi] || 0;
            const dX = (-cos * disp) / maxDisp,
                dY = (-sin * disp) / maxDisp;
            const idx = (y1 * w + x1) * 4;
            d[idx] = (128 + dX * 127 * op + 0.5) | 0;
            d[idx + 1] = (128 + dY * 127 * op + 0.5) | 0;
        }
    }
    return d;
}

function generateSpecularMap(w, h, radius, bezelWidth, angle) {
    angle = angle != null ? angle : Math.PI / 3;
    const d = new Uint8ClampedArray(w*h*4);
    d.fill(0);

    const r = radius,
        rSq = r * r,
        r1Sq = (r + 1) ** 2;
    const rBSq = Math.max(r - bezelWidth, 0) ** 2;
    const wB = w - r * 2,
        hB = h - r * 2;
    const sv = [Math.cos(angle), Math.sin(angle)];

    for (let y1 = 0; y1 < h; y1++) {
        for (let x1 = 0; x1 < w; x1++) {
            const x = x1 < r ? x1 - r : x1 >= w - r ? x1 - r - wB : 0;
            const y = y1 < r ? y1 - r : y1 >= h - r ? y1 - r - hB : 0;
            const dSq = x * x + y * y;
            if (dSq > r1Sq || dSq < rBSq) continue;
            const dist = Math.sqrt(dSq);
            const fromSide = r - dist;
            const op = dSq < rSq ? 1 : 1 - (dist - Math.sqrt(rSq)) / (Math.sqrt(r1Sq) - Math.sqrt(rSq));
            if (op <= 0 || dist === 0) continue;
            const cos = x / dist,
                sin = -y / dist;
            const dot = Math.abs(cos * sv[0] + sin * sv[1]);
            const edge = Math.sqrt(Math.max(0, 1 - (1 - fromSide) ** 2));
            const coeff = dot * edge;
            const col = (255 * coeff) | 0;
            const alpha = (col * coeff * op) | 0;
            const idx = (y1 * w + x1) * 4;
            d[idx] = col;
            d[idx + 1] = col;
            d[idx + 2] = col;
            d[idx + 3] = alpha;
        }
    }
    return d;
}


// Use the same two maps for the native SVG and the cached wallpaper pass.
// The alpha of the cached centre is zero: the real page remains visible.
async function build(name,w,h,radius) {
  const bezel=Math.max(1,Math.min(60,radius-1,Math.min(w,h)/2-1));
  const profile=calculateRefractionProfile(80,bezel,x=>(1-(1-x)**4)**.25,3,128);
  const scale=Math.max(...profile.map(Math.abs)) || 1;
  const disp=generateDisplacementMap(w,h,radius,bezel,profile,scale);
  const spec=generateSpecularMap(w,h,radius,bezel*2.5);
  const png=(pixels,file)=>sharp(Buffer.from(pixels),{raw:{width:w,height:h,channels:4}}).png({compressionLevel:9}).toFile(path.join(dir,file+'.png'));
  if(name==='default') {
    await png(disp,'workshop-disp');
    await png(spec,'workshop-spec');
  }
  const bg=await sharp(path.join(dir,'liquid-glass-smoke.webp')).resize(w,h).greyscale().blur(.3).raw().toBuffer();
  const out=Buffer.alloc(w*h*4);
  const clamp=x=>Math.max(0,Math.min(255,x));
  for(let y=0;y<h;y++) for(let x=0;x<w;x++){
    const i=(y*w+x)*4;
    const edge=radius-Math.hypot(x-Math.min(w-radius,Math.max(radius,x)),y-Math.min(h-radius,Math.max(radius,y)));
    if(edge<0||edge>=bezel) continue;
    const u=Math.max(0,Math.min(w-1,Math.round(x+scale*(disp[i]/255-.5))));
    const v=Math.max(0,Math.min(h-1,Math.round(y+scale*(disp[i+1]/255-.5))));
    // Luminance displacement difference; saturation is neutral on grey.
    const delta=bg[v*w+u]-bg[y*w+x];
    const gloss=spec[i+3]/510;
    const opacity=Math.min(.48,Math.abs(delta)/120)*(1-edge/bezel);
    const a=gloss+opacity*(1-gloss);
    if(!a) continue;
    const c=clamp(Math.round((gloss*spec[i]+opacity*(1-gloss)*(delta>0?255:0))/a));
    out[i]=out[i+1]=out[i+2]=c;out[i+3]=Math.round(a*255);
  }
  await png(out,'workshop-'+name);
  console.log(name,{w,h,radius,bezel,scale});
}
(async()=>{
  await build('default',300,200,60);
  await build('wide',1080,240,24);
  await build('panel',660,480,20);
  await build('card',240,156,16);
  await build('bar',640,48,18);
})().catch(e=>{console.error(e);process.exitCode=1});
