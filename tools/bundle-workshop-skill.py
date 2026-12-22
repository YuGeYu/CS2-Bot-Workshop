"""Bundle only reviewed Skill files. Keep an existing identical ZIP byte-for-byte."""
import hashlib, json, zipfile
from pathlib import Path

root = Path(__file__).resolve().parents[1]
name = 'cs2-workshop-tools'
files = ['SKILL.md','agents/openai.yaml','assets/example/index.html','assets/example/tool.json','scripts/schema.mjs','scripts/workshop.mjs']
data = {key:(root/'skills'/name/key).read_bytes() for key in files}
assert data['scripts/schema.mjs'] == (root/'src/player-tool-schema.js').read_bytes()
out = root/'src/skill-package'
out.mkdir(exist_ok=True)
archive = out/(name+'.zip')
desired = {name+'/'+key:value for key,value in data.items()}
previous = {}
if archive.exists():
    with zipfile.ZipFile(archive) as z:
        previous = {i.filename:z.read(i) for i in z.infolist() if not i.is_dir()}
if desired != previous:
    with zipfile.ZipFile(archive,'w') as z:
        for key,value in desired.items():
            z.writestr(zipfile.ZipInfo(key),value,compress_type=zipfile.ZIP_DEFLATED)
def digest(b): return hashlib.sha256(b).hexdigest()
manifest = dict(name=name,version='1.0.0',sha256=digest(archive.read_bytes()),files={k:digest(b) for k,b in data.items()})
(out/'manifest.json').write_text(json.dumps(manifest,indent=2)+'\n',encoding='utf8')
print(manifest['sha256'])
