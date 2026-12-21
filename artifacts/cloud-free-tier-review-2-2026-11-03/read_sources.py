import argparse
import json
import pathlib
import re
import sys

sys.stdout.reconfigure(encoding='utf-8')

p=argparse.ArgumentParser()
p.add_argument('urlpart')
p.add_argument('--pattern', default='.')
p.add_argument('--context', type=int, default=1)
p.add_argument('--chars', type=int, default=5000)
a=p.parse_args()
for meta in sorted(pathlib.Path(__file__).parent.glob('*.json')):
    info=json.loads(meta.read_text(encoding='utf-8'))
    if a.urlpart not in info.get('url',''):
        continue
    print('\nSOURCE '+info['url'])
    if 'path' not in info:
        print(info)
        continue
    lines=pathlib.Path(info['path']).read_text(encoding='utf-8').splitlines()
    selected=set()
    for i,line in enumerate(lines):
        if re.search(a.pattern,line,re.I):
            selected.update(range(max(0,i-a.context),min(len(lines),i+a.context+1)))
    output='\n'.join(f'{i+1}: {lines[i]}' for i in sorted(selected))
    print(output[:a.chars])
    if len(output)>a.chars:
        print(f'[excerpt clipped: {len(output)} characters matched]')
