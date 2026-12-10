import json,glob,os,re
out=[]
def text_of(c):
    if isinstance(c,str): return c
    return ' '.join(x.get('text','') for x in c if isinstance(x,dict) and x.get('type')=='text')
for f in glob.glob(os.path.expanduser('~/.pi/agent/sessions/*/*.jsonl')):
    if os.path.getsize(f)>40_000_000: continue
    hist=[]  # completed prior turns: (role,text)
    cur_user=None; cur_asst=[]
    try:
        for line in open(f,errors='ignore'):
            if '"role"' not in line: continue
            try: e=json.loads(line)
            except: continue
            m=e.get('message') or {}; role=m.get('role'); c=m.get('content')
            if role=='user':
                t=text_of(c).strip()
                if not t or t.startswith('<'): continue
                if cur_user is not None:
                    hist.append(('user',cur_user))
                    if cur_asst: hist.append(('assistant',' '.join(cur_asst)[-600:]))
                cur_user=t; cur_asst=[]; fired=False
            elif role=='assistant' and isinstance(c,list) and cur_user is not None:
                for x in c:
                    if x.get('type')=='text': cur_asst.append(x.get('text',''))
                    if x.get('type')=='toolCall' and x.get('name','').lower()=='read' and not fired:
                        mm=re.search(r'/([^/]+)/SKILL\.md$',(x.get('arguments') or {}).get('path') or '')
                        if mm:
                            fired=True
                            out.append({'prompt':cur_user[:1500],'skill':mm.group(1),
                                'prevUser':[t[:400] for r,t in hist if r=='user'][-2:],
                                'prevAsst':([t for r,t in hist if r=='assistant'][-1:] or [''])[0]})
    except Exception: pass
seen=set(); ded=[]
for o in out:
    k=(o['prompt'][:80],o['skill'])
    if k not in seen: seen.add(k); ded.append(o)
json.dump(ded,open('/tmp/skill-eval-ctx.json','w')); print(len(ded))
