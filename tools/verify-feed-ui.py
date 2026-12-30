from playwright.sync_api import sync_playwright
from urllib.parse import urlparse, parse_qs, quote
import json, re, os, copy
ORIGIN=os.environ.get('READER_UI_SMOKE_ORIGIN','http://127.0.0.1:43220').rstrip('/')
parsed=urlparse(ORIGIN)
if parsed.scheme!='http' or parsed.hostname!='127.0.0.1' or not parsed.port or parsed.path or parsed.query or parsed.fragment or parsed.username or parsed.password:
    raise SystemExit('Use an isolated local frontend, http://127.0.0.1:<port>')
SCREENSHOTS=os.environ.get('READER_UI_SMOKE_SCREENSHOTS')
if SCREENSHOTS: os.makedirs(SCREENSHOTS,exist_ok=True)
# Fixture content, no actual personal data or publisher images.
photo='data:image/svg+xml,'+quote('<svg xmlns="http://www.w3.org/2000/svg" width="320" height="220"><rect width="320" height="220" fill="#dce9e7"/><g fill="none" stroke="#436d6e" stroke-width="5"><path d="M40 170 95 95 146 132 213 49 281 90"/><circle cx="95" cy="95" r="11" fill="#f2c078"/><circle cx="213" cy="49" r="11" fill="#f2c078"/></g><path d="M25 184H295M25 185V28" stroke="#7fa4a2" stroke-width="2"/></svg>')
names=[('Making vector search faster without losing recall','Scale Engineering','AI & machine learning','A practical look at candidate selection, rescoring and the latency trade-offs behind reliable retrieval.',True),('Why background jobs need a durable retry strategy','Systems Journal','Backend engineering','A queue is not a guarantee. Here is how to isolate retry storms, preserve idempotency and recover safely.',False),('The hidden operational cost of a hot database index','Database Notes','Backend engineering','An incident walkthrough explains how a seemingly small change grew into a production bottleneck.',True),('Episode: engineering interviews beyond algorithms','Developer Radio','AI & machine learning','A conversation about systems thinking, trade-offs and communicating a design clearly.',False),('A better way to test streaming API responses','Testing Weekly','Testing & quality','The test harness validates partial responses, cancellation and error recovery without relying on sleeps.',False),('An undated engineering note from the archive','Incident Review','Backend engineering','The source did not supply a timestamp, but the full technical article remains available.',False)]
base=[]
for i in range(53):
    title,source,section,excerpt,image=names[i%len(names)]
    base.append(dict(id=i+1,source_id=i%6,guid='fictional'+str(i),title=title if i<6 else title+' · notes '+str(i+1),canonical_url='https://example.test/article/'+str(i+1),published_at=None if i%6==5 else '2026-12-29T09:10:00Z',status='extracted',created_at='2026-12-29T10:00:00Z',lead_image=photo if image else None,excerpt=excerpt,author=None,word_count=1560 if i%6==0 else 700,is_read=1 if i%3==1 else 0,is_starred=1 if i==4 else 0,source_title=source,has_media=i%6==3,section=section))
sections=[{'name':x,'sources':i+3} for i,x in enumerate(['AI & machine learning','Backend engineering','Testing & quality','The Daily Diff','Company engineering','AI newsletters','A very long section name to test mobile wrapping'])]
book=[{'id':10,'driveFileId':'fictional','title':'Designing Data-Intensive Applications.epub','author':'Fictional example','mimeType':'application/epub+zip','addedAt':'2026-12-29T00:00:00Z','progress':{'position':'chapter-2','percent':.42,'finished':False,'updatedAt':'2026-12-29T12:00:00Z'}}]
with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('READER_UI_SMOKE_CHROMIUM') or None,headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    for width,theme in [(320,'light'),(390,'light'),(768,'light'),(1024,'light'),(1440,'light'),(390,'dark'),(1440,'dark')]:
        data=copy.deepcopy(base); calls=[]; errors=[]; external=[]; pagination=[]; marked=[]; starred=[]
        context=browser.new_context(viewport={'width':width,'height':900},device_scale_factor=1,service_workers='block',color_scheme=theme,reduced_motion='reduce')
        page=context.new_page();page.on('pageerror',lambda e:errors.append(str(e)))
        def intercept(r):
            u=r.request.url
            if not u.startswith(ORIGIN+'/'):
                external.append(u);r.abort();return
            path=urlparse(u).path
            if not path.startswith('/api/'):
                r.continue_();return
            q=parse_qs(urlparse(u).query); calls.append((path,q))
            if path=='/api/me': result={'email':'reader@example.test','isAdmin':True}
            elif path=='/api/sections':result=sections
            elif path=='/api/books':result=book
            elif path=='/api/articles' or path=='/api/articles/starred':
                rows=[a for a in data if (path.endswith('starred') and a['is_starred'] or not path.endswith('starred')) and (not q.get('unread') or not a['is_read']) and (not q.get('section') or a['section']==q['section'][0]) and (not q.get('q') or q['q'][0].lower() in a['title'].lower())]
                offset=int(q.get('offset',['0'])[0]);limit=int(q.get('limit',['100'])[0]);pagination.append(offset);result=rows[offset:offset+limit]
            elif re.match(r'/api/articles/\d+/star$',path):
                id=int(path.split('/')[-2]);starred.append(id)
                for a in data:
                    if a['id']==id:a['is_starred']=1-a['is_starred']
                result={'ok':True}
            elif path=='/api/articles/read-all':
                req=r.request.post_data_json;marked.append(req)
                for a in data:
                    if not req.get('section') or a['section']==req['section']:a['is_read']=1
                result={'marked':12}
            else:result=[]
            r.fulfill(status=200,content_type='application/json',body=json.dumps(result))
        page.route('**/*',intercept)
        page.goto(ORIGIN+'/',wait_until='domcontentloaded',timeout=120000)
        page.get_by_role('heading',name='Latest articles',exact=True).wait_for(timeout=90000)
        page.get_by_role('heading',name=names[0][0],exact=True).wait_for(timeout=30000)
        page.get_by_text('50 articles shown',exact=False).wait_for()
        assert page.locator('ul[data-layout]').get_attribute('data-layout')=='list'
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),(width,theme)
        assert page.locator('ul[data-layout]').evaluate('(el)=>el.scrollWidth<=el.clientWidth+1'),(width,theme)
        if width==1440:
            page.get_by_text('42% read',exact=True).wait_for();assert page.get_by_role('complementary',name='Reading shelf').is_visible()
        else:
            assert not page.get_by_role('complementary',name='Reading shelf').is_visible()
            assert not any(p=='/api/books' for p,q in calls),(width,calls)
        if SCREENSHOTS and (width==390 or width==1440) and theme=='light':
            page.add_style_tag(content='nextjs-portal { display:none !important; }') # suppress development-only overlay in preview
            page.screenshot(path=os.path.join(SCREENSHOTS,f'reader-ui-{width}-preview.png'),full_page=False)
        # Desktop sidebar and mobile drawer both expose the same destinations, without hidden offscreen focus.
        if width<1024:
            assert not page.get_by_role('navigation',name='Browse articles').is_visible()
            page.get_by_role('button',name='Toggle sidebar').click();drawer=page.get_by_role('dialog',name='Reader navigation');drawer.wait_for()
            assert drawer.get_by_role('link',name='Book library').is_visible()
            assert drawer.get_by_role('link',name='Find by meaning').is_visible()
            page.keyboard.press('Escape');drawer.wait_for(state='hidden')
            assert page.get_by_role('button',name='Toggle sidebar').evaluate('(e)=>document.activeElement===e')
        else:
            assert page.get_by_role('navigation',name='Browse articles').is_visible()
        page.get_by_role('button',name='Cards',exact=True).click();assert page.locator('ul[data-layout]').get_attribute('data-layout')=='cards'
        page.reload(wait_until='domcontentloaded');page.locator('ul[data-layout="cards"]').wait_for(timeout=30000)
        page.get_by_role('button',name='List',exact=True).click();assert page.locator('ul[data-layout]').get_attribute('data-layout')=='list'
        # Search, clearing and filtering still drive the original endpoints.
        page.locator('body').click(position={'x':width-5,'y':400});page.keyboard.press('/')
        search=page.get_by_role('searchbox',name='Search articles');assert search.evaluate('(e)=>document.activeElement===e')
        search.fill('vector search');page.get_by_role('heading',name='Search results',exact=True).wait_for();page.get_by_text('matching articles shown',exact=False).wait_for()
        assert all('vector search' in x.lower() for x in page.locator('ul[data-layout] h2').all_text_contents())
        search.fill('nothing matches this query');page.get_by_text('No matching articles.').wait_for();page.get_by_role('button',name='Clear search').click();page.get_by_role('heading',name=names[0][0],exact=True).wait_for()
        if width>=1024: filt=page.get_by_role('navigation',name='Browse articles')
        else:filt=page.get_by_role('group',name='Article filter')
        filt.get_by_role('button',name='Unread',exact=True).click();page.get_by_role('heading',name='Unread articles',exact=True).wait_for();page.get_by_role('heading',name=names[0][0],exact=True).wait_for()
        assert not page.get_by_role('heading',name=names[1][0],exact=True).is_visible()
        filt.get_by_role('button',name=re.compile('^All( articles)?$')).click();page.get_by_role('heading',name=names[1][0],exact=True).wait_for()
        page.get_by_role('combobox',name='Filter by section').select_option('Backend engineering');page.get_by_role('heading',name='Backend engineering',exact=True).wait_for();page.get_by_role('heading',name=names[2][0],exact=True).wait_for()
        page.once('dialog',lambda dialog:dialog.accept());page.get_by_role('button',name='Mark all as read').click();page.wait_for_timeout(250)
        assert marked and marked[-1]['section']=='Backend engineering' and marked[-1]['before'],marked
        page.get_by_role('combobox',name='Filter by section').select_option('');page.get_by_role('heading',name=names[0][0],exact=True).wait_for()
        first=page.locator('ul[data-layout] > li').first;first.get_by_role('button',name='Save article').click();first.get_by_role('button',name='Remove from saved articles').wait_for();assert starred[-1]==1
        filt.get_by_role('button',name='Saved',exact=True).click();page.get_by_role('heading',name='Saved articles',exact=True).wait_for();page.get_by_role('heading',name=names[0][0],exact=True).wait_for();assert page.locator('ul[data-layout] li').count()==2
        filt.get_by_role('button',name=re.compile('^All( articles)?$')).click();page.get_by_role('heading',name=names[1][0],exact=True).wait_for();first=page.locator('ul[data-layout] > li').first
        first.get_by_role('button',name='Listen later',exact=False).click();assert first.get_by_role('button',name='Queued',exact=False).get_attribute('aria-pressed')=='true'
        # Import form is reachable on mobile without an overflowing floating panel.
        page.get_by_text('Add article',exact=False).first.click();page.get_by_role('button',name='Save link',exact=False).click();page.get_by_label('Web address',exact=True).wait_for()
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth+1'),(width,theme,'import')
        page.get_by_text('Add article',exact=False).first.click()
        page.get_by_role('button',name='Load more articles').click();page.get_by_text('You’ve reached the end.').wait_for();assert 50 in pagination
        assert not errors,errors;assert not external,external
        print(f'{width}px {theme}: layout, nav, filters, search, pagination, save/queue, section mark-read and import bounds passed; no external requests',flush=True)
        context.close()
    browser.close()
