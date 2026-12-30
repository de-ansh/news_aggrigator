"""Two browser profiles against the disposable real progress endpoint. No production access."""
import os, re
from playwright.sync_api import sync_playwright
ORIGIN='http://127.0.0.1:43230'
API='http://127.0.0.1:43231'
SHOT=os.environ.get('READER_PROGRESS_SCREENSHOTS')
if SHOT:os.makedirs(SHOT,exist_ok=True)

def scroll_fraction(page,f):
    page.evaluate("""f=>{const a=document.querySelector('article');const b=a.getBoundingClientRect();window.scrollTo({top:window.scrollY+b.top+f*b.height-window.innerHeight,behavior:'instant'});} """,f)

def get_progress(page):
    response=page.request.get(ORIGIN+'/api/articles/1/progress');assert response.ok,response.status
    return response.json()['progress']

def await_fraction(page,target):
    for _ in range(60):
        position=get_progress(page)
        if position and abs(position['fraction']-target)<.035:return position
        page.wait_for_timeout(250)
    raise AssertionError(f'Position did not reach {target}: {get_progress(page)}')

with sync_playwright() as p:
    browser=p.chromium.launch(executable_path=os.environ.get('READER_PROGRESS_CHROMIUM') or None,headless=True,args=['--no-sandbox','--disable-dev-shm-usage'])
    desktop=browser.new_context(viewport={'width':1440,'height':900},service_workers='block',reduced_motion='reduce')
    mobile=browser.new_context(viewport={'width':390,'height':850},service_workers='block',reduced_motion='reduce')
    blocked=[];errors=[]
    def guard(r):
        if r.request.url.startswith(ORIGIN+'/'):r.continue_()
        else:blocked.append(r.request.url);r.abort()
    for context in (desktop,mobile):context.route('**/*',guard)
    a=desktop.new_page();b=mobile.new_page()
    for page in (a,b):page.on('pageerror',lambda e:errors.append(str(e)))
    a.goto(ORIGIN+'/article/1',wait_until='domcontentloaded',timeout=120000);a.get_by_role('heading',name='How reliable systems remember progress').wait_for(timeout=90000)
    a.wait_for_timeout(1000);assert get_progress(a) is None
    scroll_fraction(a,.42);first=await_fraction(a,.42);assert first['revision']>=1;assert first['anchor'] is not None and re.fullmatch('[a-f0-9]{64}',first['contentHash']),first
    # Brand-new device: no browser-local journal; resume card comes from the real server.
    b.goto(ORIGIN+'/',wait_until='domcontentloaded',timeout=120000);card=b.get_by_role('region',name='Continue reading');card.wait_for(timeout=90000)
    assert card.get_by_text('How reliable systems remember progress').is_visible();assert card.get_by_text('42% read',exact=False).is_visible()
    if SHOT:
        b.add_style_tag(content='nextjs-portal {display:none!important;}');b.screenshot(path=os.path.join(SHOT,'continue-reading-mobile.png'),full_page=False)
    card.get_by_role('link',name='Resume',exact=False).click();b.wait_for_url(ORIGIN+'/article/1');b.wait_for_function('scrollY>100',timeout=15000);b.wait_for_timeout(2200)
    assert get_progress(b)['revision']==first['revision'],'opening a cursor must not write over it'
    scroll_fraction(b,.7);second=await_fraction(b,.7);assert second['revision']>first['revision']
    # Do not jump an already open desktop reader; offer the remote position explicitly.
    a.evaluate("window.dispatchEvent(new Event('focus'))");a.get_by_text('Reading position changed on another device',exact=False).wait_for(timeout=10000)
    a.get_by_role('button',name='Go there').click();a.wait_for_timeout(2200);assert get_progress(b)['revision']==second['revision']
    # Real offline movement and a competing save: stale data cannot overwrite the other device.
    desktop.set_offline(True);scroll_fraction(a,.25);a.wait_for_timeout(1800)
    journal=a.evaluate("JSON.parse(localStorage.getItem('reader.articleProgress.v1'))")
    entry=next(x for x in journal['entries'] if x['id']==1);assert entry['dirty'] and abs(entry['position']['fraction']-.25)<.035,entry
    scroll_fraction(b,.8);third=await_fraction(b,.8)
    desktop.set_offline(False);a.get_by_text('Reading position changed on another device',exact=False).wait_for(timeout=15000)
    assert abs(get_progress(b)['fraction']-.8)<.035
    a.get_by_role('button',name='Keep this spot').click();fourth=await_fraction(b,.25);assert fourth['revision']>third['revision']
    # Explicit restart is allowed to regress progress, and no phantom resume card remains.
    a.get_by_role('button',name=re.compile('Start over')).click();reset=await_fraction(b,0);assert reset['revision']>fourth['revision']
    b.goto(ORIGIN+'/',wait_until='domcontentloaded');b.get_by_role('heading',name='Latest articles').wait_for();b.wait_for_timeout(1000)
    assert not b.get_by_role('region',name='Continue reading').is_visible()
    # A jump to the article's last heading must not pretend the text was read.
    a.get_by_role('button',name=re.compile('^Contents')).click();outline=a.get_by_role('dialog',name='In this article');outline.wait_for();outline.get_by_role('button',name='Conclusion').click();a.wait_for_timeout(2500)
    assert get_progress(a)['revision']==reset['revision'] and get_progress(a)['fraction']==0
    assert a.request.get(API+'/__fixture/read-calls').json()['readCalls']==0
    assert not blocked,blocked;assert not errors,errors
    print('Two-device resume, no open-to-write, live conflict, offline CAS, explicit keep/restart and source jump verified against real disposable SQLite API; no external requests.')
    browser.close()
