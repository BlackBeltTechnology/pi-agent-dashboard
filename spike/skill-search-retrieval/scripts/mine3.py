import json,glob,os,re
out=[]
def text_of(c):
    if isinstance(c,str): return c
    return ' '.join(x.get('text','') for x in c if isinstance(x,dict) and x.get('type')=='text')
SK=re.compile(r'/([A-Za-z0-9_.-]+)/SKILL\.md')
def skill_from_call(name,args):
    name=(name or '').lower()
    if name in ('skill',) and args.get('skill'): return args['skill'].split(':')[-1], 'cc-skill'
    for k in ('path','file_path','command','file'):
        v=args.get(k)
        if isinstance(v,str):
            m=SK.search(v)
            if m: return m.group(1), name
    if name=='skill_read' and args.get('skill'): return args['skill'],'skill_read'
    return None,None
def process(f, src):
    hist=[]; cur=None; asst=[]; fired=False; cwd=None
    for line in open(f,errors='ignore'):
        if len(line)>2_000_000: continue
        try: e=json.loads(line)
        except: continue
        if cwd is None: cwd=e.get('cwd')
        m=e.get('message') or {}
        role=m.get('role') or e.get('type'); c=m.get('content')
        if role=='user':
            if isinstance(c,list) and any(isinstance(x,dict) and x.get('type')=='tool_result' for x in c): continue
            t=text_of(c).strip()
            if not t or t.startswith('<') or t.startswith('Base directory for this skill'): continue
            if cur is not None:
                hist.append(('user',cur))
                if asst: hist.append(('assistant',' '.join(asst)[-600:]))
            cur=t; asst=[]; fired=False
        elif role=='assistant' and isinstance(c,list) and cur is not None:
            for x in c:
                if not isinstance(x,dict): continue
                if x.get('type')=='text': asst.append(x.get('text',''))
                if x.get('type') in ('toolCall','tool_use') and not fired:
                    s,how=skill_from_call(x.get('name'), x.get('arguments') or x.get('input') or {})
                    if s:
                        fired=True
                        out.append({'prompt':cur[:1500],'skill':s,'how':how,'src':src,'cwd':cwd,
                          'prevUser':[t[:400] for r,t in hist if r=='user'][-2:],
                          'prevAsst':([t for r,t in hist if r=='assistant'][-1:] or [''])[0]})
for f in glob.glob(os.path.expanduser('~/.pi/agent/sessions/*/*.jsonl')):
    try: process(f,'pi')
    except Exception as ex: pass
for f in glob.glob(os.path.expanduser('~/.claude/projects/*/*.jsonl')):
    try: process(f,'cc')
    except Exception: pass
seen=set(); ded=[]
for o in out:
    k=(o['prompt'][:80],o['skill'])
    if k not in seen: seen.add(k); ded.append(o)
json.dump(ded,open('/tmp/skill-eval-big.json','w'))
from collections import Counter
print('raw',len(out),'dedup',len(ded)); print(Counter(o['src'] for o in ded), Counter(o['how'] for o in ded).most_common(6)); print('distinct skills',len(set(o['skill'] for o in ded)))
