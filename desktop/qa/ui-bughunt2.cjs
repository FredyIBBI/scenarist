'use strict';
/* UI bug hunt phase 2: dialogs/popovers/inspector/nav/empty/help at small sizes. */
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const OUT = path.join(__dirname, '..', 'qa-screenshots', 'ui-hunt');
const sleep = ms => new Promise(r => setTimeout(r, ms));
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(), 'scenarist-uihunt2-')));
app.disableHardwareAcceleration();
app.whenReady().then(async () => {
  const win = new BrowserWindow({ width: 1024, height: 640, show: true,
    webPreferences: { preload: path.join(__dirname, '..', 'app', 'preload.js'),
      contextIsolation: true, nodeIntegration: false, sandbox: true } });
  const shot = async (label) => { await sleep(300);
    await win.webContents.capturePage(); await sleep(90);
    const img = await win.webContents.capturePage();
    fs.writeFileSync(path.join(OUT, label + '.png'), img.toPNG());
    const info = await win.webContents.executeJavaScript(`(() => {
      const out = [];
      for (const sel of ['#overflowMenu','#settingsPop','#palette .paletteCard','#snippetPicker .snippetCard','#docCard','#helpOverlay .helpCard','#boardMenu,.boardMenu','#elementPicker','#autocomplete','#inspector','#navigator','#toast','#welcomeCard']) {
        const el = document.querySelector(sel);
        if (el && !el.hidden && getComputedStyle(el).display !== 'none') {
          const r = el.getBoundingClientRect();
          if (r.width && (r.right > innerWidth+2 || r.left < -2 || r.bottom > innerHeight+2 || r.top < -2))
            out.push(sel+' rect='+[r.left,r.top,r.right,r.bottom].map(Math.round).join(',')+' vw='+innerWidth+' vh='+innerHeight+' scrollable='+(el.scrollHeight>el.clientHeight));
        } }
      return out; })()`);
    console.log(label, info.length ? info.join(' | ') : 'ok');
  };
  const js = s => win.webContents.executeJavaScript(s);
  await win.loadFile(path.join(__dirname, '..', 'app', 'index.html'));
  await sleep(400);
  await js(`new Promise(r=>{const t=setInterval(()=>{if(!document.querySelector('#splash')){clearInterval(t);r(1)}},50)})`);
  await sleep(400);
  await js(`localStorage.setItem('scenarist-tutorial-seen','1'); localStorage.setItem('scenarist-welcome-dismissed','1');
    if(typeof endTutorial==='function')endTutorial();
    const ss=document.querySelector('#startScreen'); if(ss)ss.hidden=true; window.confirm=()=>true; true`);
  await js(`openExampleProject().then(()=>true)`); await sleep(500);
  await js(`setTheme('dark'); setLanguage('en'); switchView('editor'); true`);

  // inspector open + navigator expanded at 1024 and 800
  await js(`document.querySelector('#inspectorBtn')?.click(); true`);
  await shot('inspector-1024');
  await js(`document.querySelector('#navToggle')?.click(); true`);
  await shot('inspector-nav-1024');
  win.setSize(800, 600); await sleep(250);
  await shot('inspector-nav-800');
  await js(`document.querySelector('#inspectorBtn')?.click(); document.querySelector('#navToggle')?.click(); true`);
  win.setSize(1024, 640); await sleep(250);

  // settings popover (find its opener in overflow menu)
  await js(`document.querySelector('#menuBtn')?.click(); true`); await sleep(200);
  await js(`[...document.querySelectorAll('#overflowMenu button')].find(b=>/settings/i.test(b.textContent))?.click(); true`);
  await shot('settings-1024');
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`); await sleep(200);

  // help overlay
  await js(`typeof openHelp==='function' ? openHelp() : document.dispatchEvent(new KeyboardEvent('keydown',{key:'F1',bubbles:true})); true`);
  await shot('help-1024');
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}));
    document.querySelector('#helpOverlay')?.remove(); true`); await sleep(200);

  // board menu + export dialog at 1024 and zoom200
  await js(`switchView('storyboard'); true`); await sleep(300);
  await js(`[...document.querySelectorAll('.boardTools button')].pop()?.click(); true`);
  await shot('boardmenu-1024');
  await js(`document.body.click(); true`); await sleep(150);
  await js(`typeof openStoryboardExport==='function' && openStoryboardExport(); true`);
  await shot('sbexport-1024');
  win.webContents.setZoomFactor(2); await sleep(300);
  await shot('sbexport-zoom200');
  win.webContents.setZoomFactor(1); await sleep(200);
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);

  // palette + snippet at zoom200
  win.webContents.setZoomFactor(2); await sleep(250);
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'k',ctrlKey:true,bubbles:true})); true`);
  await shot('palette-zoom200');
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`); await sleep(200);
  await js(`switchView('editor'); document.dispatchEvent(new KeyboardEvent('keydown',{key:' ',ctrlKey:true,shiftKey:true,bubbles:true})); true`);
  await shot('snippet-zoom200');
  await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true})); true`);
  win.webContents.setZoomFactor(1); await sleep(200);

  // focus-visible matching check
  await js(`switchView('editor'); document.body.focus(); true`);
  const focus = [];
  for (let i = 0; i < 18; i++) {
    win.webContents.sendInputEvent({ type: 'keyDown', keyCode: 'Tab' });
    win.webContents.sendInputEvent({ type: 'keyUp', keyCode: 'Tab' });
    await sleep(70);
    focus.push(await js(`(() => { const el=document.activeElement;
      if(!el||el===document.body) return 'body';
      const s=getComputedStyle(el);
      return el.tagName+'#'+el.id+' fv='+el.matches(':focus-visible')+' outline='+s.outlineStyle+'/'+s.outlineWidth+' shadow='+(s.boxShadow!=='none'); })()`));
  }
  console.log('FOCUS', focus.join(' | '));

  // empty project real
  await js(`menuAction('new').then(()=>true)`); await sleep(500);
  const VIEWS = ['editor','corkboard','beats','outline','bible','scratchpad','production','storyboard','coverage','continuity','schedule','budget','callsheets','package','analytics','doctor','tableread'];
  for (const v of VIEWS) { await js(`switchView('${v}'); true`); await shot('empty2-' + v + '-1024'); }
  // launcher list view + search no results
  await js(`openStartScreen(); true`); await sleep(300);
  await js(`const s=document.querySelector('.launcherSearch input'); if(s){s.value='zzzz-nothing';s.dispatchEvent(new Event('input',{bubbles:true}));} true`);
  await shot('launcher-noresults-1024');
  console.log('DONE2');
  app.exit(0);
}).catch(e => { console.error(e); app.exit(2); });
