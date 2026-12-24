'use strict';
const {app,BrowserWindow}=require('electron');const fs=require('fs'),path=require('path');
const sleep=ms=>new Promise(r=>setTimeout(r,ms));let pass=0,fail=0;
const check=(n,ok,x)=>{console.log((ok?'PASS ':'FAIL ')+n+(x?' — '+x:''));ok?pass++:fail++;};
const OUT=path.join(__dirname,'..','qa-screenshots');
app.setPath('userData',fs.mkdtempSync(path.join(require('os').tmpdir(),'scenarist-qa-')));app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
 const win=new BrowserWindow({width:1280,height:820,show:true,webPreferences:{preload:path.join(__dirname,'..','app','preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 const errors=[];win.webContents.on('console-message',(_e,l,m)=>{if(l>=3)errors.push(m);});
 const js=c=>win.webContents.executeJavaScript(c);
 const shot=async n=>{await sleep(200);const i=await win.webContents.capturePage();fs.writeFileSync(path.join(OUT,n),i.toPNG());return i.toPNG().length;};
 await win.loadFile(path.join(__dirname,'..','app','index.html'));
 await js(`try{localStorage.setItem('scenarist-tutorial-seen','1')}catch(e){} true`);await sleep(1300);
 await js(`closeStartScreen(false);true`);await sleep(250);
 await js(`(async()=>{state=L.normalizeState({title:'Arrow fix',blocks:[{id:'s1',kind:'sceneHeading',text:'INT. SCHOOL - DAY'}]});ensureP3(state);selSceneId='s1';syncSceneCardsNow();const b=curBoard();b.cardSize='L';b.cards=[{id:'c3',code:'C3',x:330,y:150,sceneId:'s1',description:'OTS MATEI to ANA at the lockers [reference frame for the match cut]',size:'OTS',movement:'Dolly',lens:'35mm',image:''},{id:'c9',code:'C9',x:760,y:430,sceneId:'s1',description:'INT. Karper DAY wide master',size:'WS',movement:'Static',lens:'24mm',image:''}];b.arrows=[{id:'a1',from:'c9',to:'c3',label:'Match cut',style:'solid',color:L.ARROW_COLORS[0]}];setTheme('light');setLanguage('en');switchView('storyboard');boardZoom=1;boardPan={x:40,y:20};renderStoryboard();await new Promise(r=>setTimeout(r,400));})()`);
 const fit=await js(`(()=>{const c=document.querySelector('[data-board-card="c3"]'),d=c.querySelector('.boardDescText'),m=c.querySelector('.boardMeta'),lens=c.querySelector('[data-board-lens]');return{descH:d.clientHeight,descScroll:d.scrollHeight,metaRight:m.getBoundingClientRect().right,cardRight:c.getBoundingClientRect().right,lens:lens.value,lensW:lens.clientWidth,lensScroll:lens.scrollWidth};})()`);
 check('desc clamp + 35mm fits',fit.descH>=32&&fit.metaRight<=fit.cardRight&&fit.lens==='35mm'&&fit.lensScroll<=fit.lensW+1,JSON.stringify(fit));
 // exact drag: handle mousedown, move down-left (old loop), screenshot, Escape cleanup
 await js(`(()=>{const h=document.querySelector('[data-board-handle="c3"]'),r=h.getBoundingClientRect();h.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:r.left+5,clientY:r.top+5,button:0,buttons:1}));document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:r.left-90,clientY:r.top+190,buttons:1}));})()`);
 await sleep(350);
 const prev=await js(`(()=>{const t=document.querySelector('.boardArrow.temp');return{temp:!!t,d:t&&t.getAttribute('d'),w:t&&getComputedStyle(t).strokeWidth};})()`);
 check('elegant preview no ghost loop',prev.temp&&prev.w==='1.75px',JSON.stringify(prev));
 check('screenshot drag exact scenario',await shot('board-arrow-drag-v2412.png')>8000);
 await js(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);await sleep(250);
 check('Escape removes preview',await js(`!document.querySelector('.boardArrow.temp')&&!document.querySelector('#boardCanvas.boardDragging')`));
 // pointercancel cleanup
 await js(`(()=>{const h=document.querySelector('[data-board-handle="c3"]'),r=h.getBoundingClientRect();h.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:r.left+5,clientY:r.top+5,button:0,buttons:1}));document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:r.left+120,clientY:r.top+80,buttons:1}));})()`);await sleep(250);
 await js(`document.dispatchEvent(new Event('pointercancel',{bubbles:true}))`);await sleep(200);
 check('pointercancel removes preview',await js(`!document.querySelector('.boardArrow.temp')`));
 // successful drop C3->C9
 await js(`(()=>{const h=document.querySelector('[data-board-handle="c3"]'),hr=h.getBoundingClientRect(),t=document.querySelector('[data-board-card="c9"]').getBoundingClientRect();h.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:hr.left+5,clientY:hr.top+5,button:0,buttons:1}));document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:t.left+80,clientY:t.top+60,buttons:1}));document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,clientX:t.left+80,clientY:t.top+60,button:0}));})()`);await sleep(450);
 const dropped=await js(`({arrows:curBoard().arrows.map(a=>a.from+'->'+a.to),temp:!!document.querySelector('.boardArrow.temp'),view:currentView,toast:document.querySelector('#toast')?.textContent})`);
 check('drop creates arrow, preview gone',dropped.arrows.includes('c3->c9')&&!dropped.temp,JSON.stringify(dropped));
 check('screenshot after drop',await shot('board-arrow-after-v2412.png')>8000);
 const snap=await js(`(async()=>{boardZoom=1.5;boardPan={x:-120,y:-60};renderStoryboard();await new Promise(r=>setTimeout(r,300));const h=document.querySelector('[data-board-handle="c3"]'),hr=h.getBoundingClientRect(),t=document.querySelector('[data-board-card="c9"]').getBoundingClientRect();h.dispatchEvent(new MouseEvent('mousedown',{bubbles:true,clientX:hr.left+5,clientY:hr.top+5,button:0,buttons:1}));document.dispatchEvent(new MouseEvent('mousemove',{bubbles:true,clientX:t.left-28,clientY:t.top+t.height/2,buttons:1}));await new Promise(r=>setTimeout(r,300));const dot=document.querySelector('.boardArrowTempDot');const out={snap:dot&&dot.classList.contains('snap'),cx:dot&&+dot.getAttribute('cx'),cy:dot&&+dot.getAttribute('cy'),target:document.querySelector('.boardCard.snapTarget')?.dataset.boardCard};document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true,clientX:t.left-28,clientY:t.top+t.height/2,button:0}));await new Promise(r=>setTimeout(r,350));out.arrows=curBoard().arrows.map(a=>a.from+'->'+a.to);out.temp=!!document.querySelector('.boardArrow.temp');const saved=JSON.stringify(state);state=L.normalizeState(JSON.parse(saved));ensureP3(state);switchView('storyboard');renderStoryboard();await new Promise(r=>setTimeout(r,300));out.reopen=curBoard().arrows.map(a=>a.from+'->'+a.to);return out;})()`);
 check('snap C9 port zoom/pan drop save reopen',snap.snap&&snap.cx===760&&snap.cy===542&&snap.target==='c9'&&snap.arrows.includes('c3->c9')&&!snap.temp&&snap.reopen.includes('c3->c9'),JSON.stringify(snap));
 check('screenshot snap zoom pan',await shot('board-arrow-snap-v2412.png')>8000);
 check('zero console errors',errors.length===0,errors.join(' | '));
 console.log(`DONE ${pass}/${pass+fail} pass`);app.exit(fail?1:0);
}).catch(e=>{console.error(e);app.exit(2);});
