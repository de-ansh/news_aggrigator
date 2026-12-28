import { captureVisibleArticle } from './capture.js';
const base = 'http://127.0.0.1:43181';
const status = document.querySelector('#status');
const form = document.querySelector('#capture');
const check = document.querySelector('#authorized');
const save = document.querySelector('#save');
const friend = document.querySelector('#friend');
let capture;
document.querySelector('#inspect').addEventListener('click', async () => {
  capture = undefined; form.hidden = true; friend.hidden = true; check.checked = false; save.disabled = true;
  status.textContent = 'Looking at the current article…';
  try {
    const [tab] = await chrome.tabs.query({ active:true,currentWindow:true });
    if (!tab?.id) throw Error('No active tab found.');
    const [result] = await chrome.scripting.executeScript({target:{tabId:tab.id},func:captureVisibleArticle});
    const value = result?.result;
    if (value?.friendLink) { friend.href = value.friendLink; friend.hidden = false; }
    if (!value || value.error) throw Error(value?.error || 'No article found.');
    capture = value;
    document.querySelector('#title').textContent = capture.title;
    document.querySelector('#words').textContent = capture.words + ' visible words';
    form.hidden = false; status.textContent = 'Ready to save the visible article.';
  } catch(e){ status.textContent = e instanceof Error ? e.message : 'Could not inspect this page.'; }
});
check.addEventListener('change', () => {save.disabled = !check.checked || !capture;});
save.addEventListener('click', async () => {
  if (!capture || !check.checked) return;
  save.disabled = true; status.textContent = 'Saving to your local reader…';
  try {
    const {url,title,html,author} = capture;
    const r = await fetch(base+'/api/articles/capture',{method:'POST',credentials:'omit',headers:{'Content-Type':'application/json'},body:JSON.stringify({url,title,html,author,authorized:true})});
    const data = await r.json().catch(()=>({}));
    if (!r.ok || !Number.isSafeInteger(data.id) || data.id<=0) throw Error(data.error || 'Local reader rejected the capture.');
    status.textContent = 'Saved. Opening the reader…';
    await chrome.tabs.create({url:base+'/article/'+data.id});
    capture=undefined; form.hidden=true;
  } catch(e){ status.textContent = e instanceof Error ? e.message : 'Could not save. Check that the local reader is running.'; save.disabled=false; }
});
