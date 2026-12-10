import json,glob,os,re
out=[]
files=glob.glob(os.path.expanduser('~/.pi/agent/sessions/*/*.jsonl'))
for f in files:
    if os.path.getsize(f)>40_000_000: continue
    last_user=None
    try:
        for line in open(f,errors='ignore'):
            if 'SKILL.md' not in line and '"role":"user"' not in line and '"role": "user"' not in line: continue
            try: e=json.loads(line)
            except: continue
            m=e.get('message') or {}
            role=m.get('role')
            c=m.get('content')
            if role=='user':
                t=c if isinstance(c,str) else ' '.join(x.get('text','') for x in c if isinstance(x,dict) and x.get('type')=='text')
                t=t.strip()
                if t and not t.startswith('<') : last_user=t
            elif role=='assistant' and isinstance(c,list):
                for x in c:
                    if x.get('type')=='toolCall':
                        a=x.get('arguments') or {}
                        p=a.get('path') or ''
                        mm=re.search(r'/([^/]+)/SKILL\.md$',p)
                        if x.get('name','').lower()=='read' and mm and last_user:
                            out.append({'prompt':last_user[:1500],'skill':mm.group(1),'file':os.path.basename(f)}); last_user=None
    except Exception as ex: pass
print(len(out), len(files))
seen=set(); ded=[]
for o in out:
    k=(o['prompt'][:80],o['skill'])
    if k in seen: continue
    seen.add(k); ded.append(o)
json.dump(ded,open('/tmp/skill-eval.json','w'))
from collections import Counter
print(len(ded), Counter(o['skill'] for o in ded).most_common(12))
