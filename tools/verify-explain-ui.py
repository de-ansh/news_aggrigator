from playwright.sync_api import sync_playwright
import json, os, re
from urllib.parse import urlparse

# Run against an isolated local frontend, never a signed-in or production site.
ORIGIN = os.environ.get("READER_SMOKE_ORIGIN", "http://127.0.0.1:43219").rstrip("/")
parsed = urlparse(ORIGIN)
if parsed.scheme != "http" or parsed.hostname != "127.0.0.1" or not parsed.port or parsed.path or parsed.query or parsed.fragment or parsed.username or parsed.password:
    raise SystemExit("READER_SMOKE_ORIGIN must be an isolated http://127.0.0.1:<port> frontend")
SCREENSHOTS=os.environ.get('READER_ARTICLE_SMOKE_SCREENSHOTS')
if SCREENSHOTS:os.makedirs(SCREENSHOTS,exist_ok=True)
quote='The connection pool ceiling was raised from 512 to 4096 on every node.'
end='Rolling back the connection pool setting restored the service after 38 minutes.'
missing='A fabricated quote cannot be located in the source article.'
intro=[
    'A connection pool is meant to protect a database. But increasing the pool size without understanding the resources behind it can have the opposite effect.',
    'In this fictional incident, a configuration change looked harmless during review. It doubled the pressure on a service before the team had enough evidence to understand the impact.',
    'The important question is not simply how many connections a service can make. It is how many connections the database, network and operating system can serve at the same time.'
]
paragraphs=intro+[f'Engineers investigated the connection pool, database resources and health checks. This is a synthetic paragraph ({i+1}) used to exercise reading navigation and source jumps.' for i in range(22)]+[quote]+[f'Follow-up {i}: the fictional team recorded operational details for future reviews.' for i in range(12)]+[end]
html='<h2>What went wrong</h2>'.join([''.join(f'<p>{x}</p>' for x in intro), ''.join(f'<p>{x}</p>' for x in paragraphs[3:10])])
html+='<h2>How the connection pool works</h2>'+''.join(f'<p>{x}</p>' for x in paragraphs[10:22])+'<h3>Resource limits</h3><pre><code>max_connections = 512\nconnection_timeout_ms = 2500\nretry_policy = exponential_backoff_with_jitter_and_bounded_attempts_12345678901234567890</code></pre><table><thead><tr><th>Configuration</th><th>Limit</th><th>Result</th></tr></thead><tbody><tr><td>Baseline</td><td>512</td><td>Stable</td></tr><tr><td>Candidate</td><td>4096</td><td>Resource exhaustion</td></tr></tbody></table>'+''.join(f'<p>{x}</p>' for x in paragraphs[22:])+'<h2>Recovery and prevention</h2><p>Use a staged rollout and verify resource ceilings before increasing concurrency.</p>'
article={'id':1,'source_id':1,'guid':'demo','title':'Why connection pools need a safe ceiling','canonical_url':'https://example.test/article','published_at':'2026-12-29T00:00:00Z','status':'extracted','created_at':'2026-12-29T00:00:00Z','lead_image':None,'author':'Demo author','word_count':1560,'is_read':0,'is_starred':0,'source_title':'Fictional Engineering','clean_html':html,'plain_text':' '.join(paragraphs),'has_media':False,'media_links':[],'from_feed':False}
answer={'mainPoint':[quote,end],'keyTerms':['TLS','DNS'],'plain':'QUICK TAKEAWAY: The oversized connection pool caused a fictional outage.\nHOW IT WORKS:\n- More connections consumed file descriptors.\n- Health checks failed and drained the nodes.\nWHY IT MATTERS:\n- A canary would limit how many nodes get a change.','evidence':[missing,quote,end]}
with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('READER_SMOKE_CHROMIUM') or None,headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width,theme in [(320,'light'),(390,'light'),(768,'light'),(1024,'light'),(1440,'light'),(390,'dark'),(1440,'dark')]:
        context=browser.new_context(viewport={'width':width,'height':900},device_scale_factor=1,service_workers='block',reduced_motion='reduce',color_scheme=theme)
        page=context.new_page(); modes=[]; errors=[]; external=[]; read_calls=[]
        page.on('pageerror',lambda error: errors.append(str(error)))
        def route(r):
            path=r.request.url
            if not path.startswith(ORIGIN + '/'):
                external.append(path);r.abort();return
            if '/api/' not in path:r.continue_();return
            u=path.split('/api/',1)[1].split('?',1)[0]
            if u=='explain/status': data={'enabled':True,'simpler':True}
            elif u=='articles/1': data=article
            elif u=='articles/1/explain':data=answer
            elif u=='articles/1/explain-passage':
                req=r.request.post_data_json or {}; mode=req.get('mode','simpler');modes.append(mode)
                data={'simpler':'Detailed mechanism: the pool grew from 512 to 4096.' if mode=='detail' else 'The pool allowed many more connections.'}
            elif u=='reading/audio/voices':data={'neural':False}
            elif u.endswith('/read'): read_calls.append(u);data={'success':True}
            elif u.endswith('/marks'):data=[]
            else:data=[]
            r.fulfill(status=200,content_type='application/json',body=json.dumps(data))
        page.route('**/*',route)
        page.goto(ORIGIN + '/article/1',wait_until='domcontentloaded',timeout=120000)
        page.get_by_role('button',name='Explain',exact=True).wait_for(timeout=90000)
        page.get_by_role('heading',name=article['title'],exact=True).wait_for()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),width
        assert page.get_by_role('link',name='Original',exact=False).first.get_attribute('rel')=='noopener noreferrer'
        if SCREENSHOTS and width in (390,1440) and theme=='light':
            page.add_style_tag(content='nextjs-portal {display:none!important;}')
            page.screenshot(path=os.path.join(SCREENSHOTS,f'article-reader-{width}.png'),full_page=False)
        # Reading display settings and More remain inside the viewport and close without leaving the article.
        page.get_by_role('button',name='Reading settings').click()
        settings=page.get_by_role('dialog',name='Reading settings');settings.wait_for()
        assert settings.evaluate('(e)=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1;}'),width
        page.keyboard.press('Escape');settings.wait_for(state='hidden');assert '/article/1' in page.url
        page.get_by_label('More actions',exact=True).click()
        assert page.get_by_role('button',name='Download offline',exact=True).is_visible()
        page.keyboard.press('Escape');assert '/article/1' in page.url
        assert not page.get_by_role('button',name='Download offline',exact=True).is_visible()
        # Article outline uses actual headings and jumps below the persistent chrome, without marking read.
        page.get_by_role('button',name=re.compile('^Contents')).click()
        outline=page.get_by_role('dialog',name='In this article');outline.wait_for()
        outline.get_by_role('button',name='Recovery and prevention',exact=True).click();outline.wait_for(state='hidden')
        page.wait_for_function('window.scrollY>100');assert page.get_by_role('button',name='Back to the article list').evaluate('(el)=>el.getBoundingClientRect().top>=0 && el.getBoundingClientRect().top<75')
        assert not read_calls,read_calls
        page.get_by_role('button',name='Back to where you were').click();page.wait_for_timeout(400)
        # Restore orientation for the screenshot and ensure persistent Explain remains available.
        page.evaluate('window.scrollTo(0,0)');page.wait_for_timeout(100)
        page.get_by_role('button',name='Explain',exact=True).click()
        dialog=page.get_by_role('dialog',name='Explain article')
        dialog.get_by_text('The oversized connection pool caused a fictional outage.').wait_for(timeout=30000)
        if SCREENSHOTS and width==390 and theme=='light':page.screenshot(path=os.path.join(SCREENSHOTS,'article-explain-390.png'),full_page=False)
        assert not dialog.get_by_text('More connections consumed file descriptors.').is_visible(),width
        dialog.get_by_text('Technical deep dive',exact=False).click()
        assert dialog.get_by_text('More connections consumed file descriptors.',exact=False).is_visible(),width
        dialog.get_by_text('Why it matters',exact=False).click()
        assert dialog.get_by_text('A canary would limit',exact=False).is_visible(),width
        dialog.get_by_text('Source evidence',exact=False).click()
        dialog.get_by_role('button',name=re.compile('A fabricated quote')).click()
        assert dialog.get_by_text('That exact passage could not be uniquely located',exact=False).is_visible(),width
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth + 1'),width
        assert dialog.evaluate('(el) => el.scrollWidth <= el.clientWidth + 1'),width
        # Keyboard trap includes summaries and excludes closed details.
        dialog.get_by_role('button',name='Close explain').focus();page.keyboard.press('Shift+Tab')
        assert dialog.evaluate('(el) => el.contains(document.activeElement)'),width
        dialog.get_by_role('button',name=re.compile('The connection pool ceiling')).click()
        dialog.wait_for(state='hidden'); page.wait_for_function('window.scrollY > 100',timeout=5000)
        assert page.get_by_role('button',name='Back to where you were').is_visible(),width
        page.get_by_role('button',name='Back to where you were').click();page.wait_for_timeout(500)
        # Select exact source passage via browser DOM, then test both modes and explicit re-selection.
        page.evaluate("""() => { const p=[...document.querySelectorAll('article p')].find(e=>e.textContent.includes('512 to 4096')); const range=document.createRange(); range.selectNodeContents(p); const s=window.getSelection(); s.removeAllRanges();s.addRange(range);document.dispatchEvent(new Event('selectionchange')); }""")
        toolbar=page.get_by_role('toolbar',name='Selected text');toolbar.get_by_role('button',name='Explain further').wait_for(timeout=5000)
        assert toolbar.evaluate('(e)=>{const r=e.getBoundingClientRect();return r.left>=-1 && r.right<=innerWidth+1;}'),width
        toolbar.get_by_role('button',name='Explain further').click()
        selected=page.get_by_role('dialog',name='Selected passage');selected.get_by_text('Detailed mechanism:',exact=False).wait_for(timeout=10000)
        assert selected.get_by_role('button',name='Explain further').get_attribute('aria-pressed')=='true'
        selected.get_by_role('button',name='Simplify').click();selected.get_by_text('The pool allowed many more connections.').wait_for(timeout=10000)
        assert modes[-2:]==['detail','simpler'],modes
        page.keyboard.press('Escape');selected.wait_for(state='hidden');assert '/article/1' in page.url
        assert not errors,errors
        assert not external,external
        print(f'{width}px {theme}: sticky reading tools, outline, settings, takeaway, source jumps, selection modes, keyboard and bounds passed; no external requests',flush=True)
        context.close()
    browser.close()
