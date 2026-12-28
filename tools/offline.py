"""Build a standalone editor from the checked-in web assets, without a network or npm."""
import base64,hashlib,json,re
from pathlib import Path
import sys

ROOT=Path(__file__).resolve().parents[1]
WEB=ROOT/'docs'
def read(p):
    return p.read_text(encoding='utf-8')
def b64(b):
    return base64.b64encode(b).decode('ascii')
def digest(s):
    return "'sha256-"+b64(hashlib.sha256(s.encode()).digest())+"'"
def pack():
    page=read(WEB/'index.html')
    page=re.sub(r'<link rel="stylesheet" href="\.\/([\w/.-]+)"\s*>',
                lambda m:'<style>'+read(WEB/m[1])+'</style>',page)
    page=page.replace('./ui/brand.svg','data:image/svg+xml;base64,'+b64((WEB/'ui/brand.svg').read_bytes()))
    page=page.replace('>网页版</span>','>单文件版</span>')
    modules={};files=sorted(list(WEB.rglob('*.js'))+list(WEB.rglob('*.mjs')))
    for f in files:
        name=f.relative_to(WEB).as_posix()
        code=read(f)
        def replacement(m):
            target=(f.parent/m[2]).resolve().relative_to(WEB.resolve()).as_posix()
            if not (WEB/target).is_file():raise ValueError(target)
            return m[1]+'wf/'+target
        code=re.sub(r"""((?:from\s+|import\(\s*)['"])(\.{1,2}/[^'"]+\.m?js)(?=['"])""",replacement,code)
        if name=='web/store.js':
            code=code.replace("new URL('../',import.meta.url).pathname","location.pathname")
        if name=='web/runtime.js':
            code=code.replace("new URL('../',import.meta.url).href","'https://playerc0419.github.io/video-workflow/'")
        if 'import.meta.url' in code:raise ValueError('Unresolved module location in '+name)
        modules['wf/'+name]='data:text/javascript;base64,'+b64(code.encode())
    mappings=json.dumps({'imports':modules},separators=(',',':'))
    entry='import "wf/web/boot.js";'
    page=page.replace("script-src 'self';","script-src data: "+digest(mappings)+" "+digest(entry)+";")
    page=page.replace('<script type="module" src="./web/boot.js"></script>',
                      '<script type="importmap">'+mappings+'</script>\n<script type="module">'+entry+'</script>')
    # The distribution must retain the original notices of all included components.
    for p in [WEB/'ui/Lucide-LICENSE.txt',*sorted((WEB/'vendor').glob('*-LICENSE.txt'))]:
        page=page.replace('</body>',f'<!-- {p.name}\n'+read(p).replace('--','- -')+'\n-->\n</body>')
    page=page.replace('href="./" class="btn primary"','href="" class="btn primary"')
    if 'src="./' in page or 'href="./' in page:raise ValueError('Relative assets remain')
    return page

if __name__=='__main__':
    dest=Path(sys.argv[1]) if len(sys.argv)>1 else ROOT/'dist'/'video-workflow.html'
    dest.parent.mkdir(parents=True,exist_ok=True)
    dest.write_text(pack(),encoding='utf-8',newline='\n')
    print(dest.name,dest.stat().st_size,'bytes')
