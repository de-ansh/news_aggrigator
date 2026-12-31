"""Fictional navigation smoke: never accesses a production/signed-in server."""
from playwright.sync_api import sync_playwright
from urllib.parse import urlparse
import json, os
ORIGIN=os.environ.get('READER_NAV_SMOKE_ORIGIN','http://127.0.0.1:43221').rstrip('/')
parsed=urlparse(ORIGIN)
if parsed.scheme!='http' or parsed.hostname!='127.0.0.1' or not parsed.port or parsed.path or parsed.query or parsed.fragment or parsed.username or parsed.password:
    raise SystemExit('Use an isolated http://127.0.0.1:<port> frontend')
ROUTES=[('/edition','Daily edition'),('/inbox','Smart inbox'),('/grouped','By source'),('/reading','My reading'),('/reading/history','Reading history'),('/reading/saved','Saved articles'),('/reading/downloads','Downloads'),('/library','Book library'),('/listen','Listening queue'),('/vault','Knowledge Vault'),('/semantic','Find by meaning'),('/stats','Reading stats'),('/save','Add article'),('/sources','Manage sources')]
article={'id':1,'source_id':1,'guid':'fixture','title':'Fictional technical article','source_title':'Fictional Engineering','canonical_url':'https://example.test/article','published_at':'2026-12-29T00:00:00Z','created_at':'2026-12-29T00:00:00Z','status':'extracted','lead_image':None,'author':None,'word_count':250,'is_read':0,'is_starred':0,'clean_html':'<p>Fictional article text for navigation testing only.</p><h2>Design</h2><p>A technical example.</p><h2>Outcome</h2><p>No real data.</p>','plain_text':'Fictional article text for navigation testing only. Design A technical example. Outcome No real data.','from_feed':False,'has_media':False,'media_links':[]}
books=[{'id':10,'driveFileId':'fixture','title':'Fictional book.epub','author':'Demo','mimeType':'application/epub+zip','addedAt':'2026-12-29T00:00:00Z','progress':None}]

def response(path,admin):
    if path=='/api/me':return {'email':'reader@example.test','isAdmin':admin}
    if path=='/api/books':return books
    if path=='/api/articles/1':return article
    if path=='/api/articles':return [article]
    if path=='/api/reading-edition':return {'sections':[],'count':0,'sourceCount':0,'matched':0,'generatedAt':'2026-12-29T00:00:00Z','hours':48,'candidates':0,'limited':False}
    if path=='/api/reading-inbox':return {'groups':[],'brief':[],'sources':[],'count':0,'limited':False,'window':24}
    if path=='/api/reading-stats':return {'articlesRead':0,'wordsRead':0,'recentReads':[],'bookDays':[],'books':{'reading':0,'finished':[]},'highlights':0}
    if path in ['/api/vault/search','/api/vault/review']:return {'items':[],'hasMore':False}
    if path=='/api/saved-articles/collections':return {'items':[],'hasMore':False}
    if path=='/api/saved-articles/search':return {'items':[],'total':0,'page':1,'hasMore':False}
    if path=='/api/explain/status':return {'enabled':True,'simpler':False}
    if path=='/api/semantic/status':return {'enabled':False}
    if path=='/api/reading/audio/voices':return {'neural':False}
    return []

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('READER_NAV_SMOKE_CHROMIUM') or None,headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width in (320,390,768,1024,1440):
        context=browser.new_context(viewport={'width':width,'height':900},service_workers='block',reduced_motion='reduce')
        page=context.new_page(); errors=[]; external=[]; api=[]
        page.on('pageerror',lambda e:errors.append(str(e)))
        def intercept(r):
            url=r.request.url
            if not url.startswith(ORIGIN+'/'):external.append(url);r.abort();return
            path=urlparse(url).path
            if not path.startswith('/api/'):r.continue_();return
            api.append(path);r.fulfill(status=200,content_type='application/json',body=json.dumps(response(path,True)))
        page.route('**/*',intercept)
        targets=ROUTES if width in (390,1440) else [ROUTES[i] for i in (0,3,4,5,10)]
        page.goto(ORIGIN+targets[0][0],wait_until='domcontentloaded',timeout=120000)
        for i,(path,label) in enumerate(targets):
            page.wait_for_url(ORIGIN+path,timeout=90000)
            bar=page.locator('header[aria-label="Clean Reader navigation"]');bar.wait_for(timeout=90000)
            assert page.evaluate('document.documentElement.scrollWidth<=innerWidth+1'),(width,path)
            trigger=bar.get_by_label('Navigate workspace',exact=True)
            assert trigger.bounding_box()['x']<bar.get_by_label('Clean Reader articles').bounding_box()['x'],(width,path,'workspace menu not on left')
            trigger.click()
            links=bar.get_by_role('navigation',name='Workspace destinations');links.wait_for()
            links.get_by_role('link',name='Manage sources',exact=True).wait_for(timeout=10000)
            assert links.get_by_role('link',name=label,exact=True).get_attribute('aria-current')=='page',(path,label)
            assert all(links.get_by_role('link',name=n,exact=True).is_visible() for _,n in ROUTES),(width,path)
            assert links.evaluate('(e)=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1;}'),(width,path)
            if i+1<len(targets):links.get_by_role('link',name=targets[i+1][1],exact=True).click()
            else:
                page.keyboard.press('Escape');links.wait_for(state='hidden');assert page.url==ORIGIN+path
        # Readers have their own compact menu rather than a second app header.
        page.goto(ORIGIN+'/article/1',wait_until='domcontentloaded');page.get_by_role('button',name='More actions',exact=True).count()
        page.get_by_role('button',name='Navigate workspace',exact=True).click(timeout=90000)
        nav=page.get_by_role('dialog',name='Go to page');nav.wait_for();assert nav.bounding_box()['x']<2;assert nav.get_by_role('link',name='Articles',exact=True).get_attribute('aria-current')=='page'
        nav.get_by_role('link',name='My reading',exact=True).click();page.wait_for_url(ORIGIN+'/reading')
        page.goto(ORIGIN+'/book/10',wait_until='domcontentloaded');page.get_by_role('heading',name='Fictional book',exact=True).wait_for(timeout=90000)
        page.get_by_label('Navigate workspace',exact=True).click();links=page.get_by_role('navigation',name='Workspace destinations');links.wait_for();assert links.get_by_role('link',name='Book library',exact=True).get_attribute('aria-current')=='page'
        assert links.evaluate('(e)=>{const r=e.getBoundingClientRect();return r.left>=-1&&r.right<=innerWidth+1;}'),width
        links.get_by_role('link',name='Daily edition',exact=True).click();page.wait_for_url(ORIGIN+'/edition')
        assert not errors,errors;assert not external,external
        if width==390:
            page.goto(ORIGIN+'/about',wait_until='domcontentloaded');page.wait_for_timeout(300)
            assert not page.locator('header[aria-label="Clean Reader navigation"]').count()
            assert not page.get_by_label('Navigate workspace',exact=True).count()
        print(f'{width}px: {len(targets)} workspace pages + article/book reader navigation, active state and menu bounds passed',flush=True)
        context.close()
    # Hiding admin links is an affordance only: existing server-side authorization remains.
    context=browser.new_context(viewport={'width':390,'height':850},service_workers='block')
    page=context.new_page()
    def nonadmin(r):
        if not r.request.url.startswith(ORIGIN+'/'):r.abort();return
        path=urlparse(r.request.url).path
        if path.startswith('/api/'):r.fulfill(status=200,content_type='application/json',body=json.dumps(response(path,False)))
        else:r.continue_()
    page.route('**/*',nonadmin);page.goto(ORIGIN+'/reading',wait_until='domcontentloaded');page.get_by_text('Start a book or article and it will appear here.').wait_for(timeout=90000)
    with page.expect_response(lambda r: r.url.endswith('/api/me')):
        page.get_by_label('Navigate workspace').click()
    nav=page.get_by_role('navigation',name='Workspace destinations');nav.wait_for();page.wait_for_timeout(150)
    assert not nav.get_by_role('link',name='Manage sources',exact=True).count()
    assert not nav.get_by_role('link',name='Add article',exact=True).count()
    print('Non-admin menu does not expose admin actions',flush=True)
    context.close();browser.close()
