import re
import sys
import requests
from bs4 import BeautifulSoup
from urllib.parse import urljoin
sys.stdout.reconfigure(encoding='utf-8')
pattern = sys.argv[1]
for url in sys.argv[2:]:
    print('\nSOURCE', url)
    try:
        r=requests.get(url, timeout=25)
        soup=BeautifulSoup(r.content,'html.parser')
        seen=set()
        for a in soup.find_all('a',href=True):
            href=urljoin(r.url,a['href'])
            label=a.get_text(' ',strip=True)
            if re.search(pattern,label+' '+href,re.I) and href not in seen:
                print(label[:100],href)
                seen.add(href)
    except Exception as e:
        print(type(e).__name__,str(e))
