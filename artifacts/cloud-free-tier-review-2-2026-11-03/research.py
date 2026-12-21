import concurrent.futures
import hashlib
import json
import pathlib
import re
import sys
import requests
from bs4 import BeautifulSoup

ROOT = pathlib.Path(__file__).resolve().parent

def fetch(url):
    key = hashlib.sha256(url.encode()).hexdigest()[:16]
    out = ROOT / (key + '.txt')
    meta = ROOT / (key + '.json')
    if out.exists() and meta.exists():
        return json.loads(meta.read_text(encoding='utf-8'))
    try:
        r = requests.get(url, timeout=35, headers={'User-Agent': 'Mozilla/5.0 (compatible; documentation-review)'})
        r.raise_for_status()
        content_type = r.headers.get('Content-Type', '')
        if 'pdf' in content_type:
            import io
            import pypdf
            text = '\n'.join(page.extract_text() or '' for page in pypdf.PdfReader(io.BytesIO(r.content)).pages)
        elif 'html' in content_type:
            soup = BeautifulSoup(r.content, 'html.parser')
            for node in soup.select('script,style,nav,aside,header,footer,svg,noscript'):
                node.decompose()
            main = soup.find('main') or soup.find('article') or soup.body or soup
            for table in main.find_all('table'):
                rows = [' | '.join(cell.get_text(' ', strip=True) for cell in tr.find_all(['th','td'])) for tr in table.find_all('tr')]
                table.replace_with('\n' + '\n'.join(rows) + '\n')
            text = main.get_text('\n', strip=True)
        else:
            text = r.text
        out.write_text(text, encoding='utf-8')
        info = {'url':url, 'resolved_url':r.url, 'status':r.status_code, 'path':str(out), 'characters':len(text), 'checked':'2026-11-03'}
    except Exception as e:
        info = {'url':url, 'error':str(e), 'checked':'2026-11-03'}
    meta.write_text(json.dumps(info, ensure_ascii=False, indent=2), encoding='utf-8')
    return info

if __name__ == '__main__':
    urls = [line.strip() for line in sys.stdin.read().splitlines() if line.strip().startswith('https://')]
    with concurrent.futures.ThreadPoolExecutor(max_workers=12) as pool:
        for info in pool.map(fetch, urls):
            print(json.dumps(info, ensure_ascii=False))
