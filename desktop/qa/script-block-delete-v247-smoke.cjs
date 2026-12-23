'use strict';
const { app, BrowserWindow } = require('electron');
const fs = require('fs'); const path = require('path');
const sleep = ms => new Promise(r => setTimeout(r, ms));
let pass=0, fail=0; const check=(n,ok,x)=>{console.log((ok?'PASS':'FAIL')+' '+n+(x?' — '+x:'')); ok?pass++:fail++;};
const OUT=path.join(__dirname,'..','qa-screenshots');
app.setPath('userData', fs.mkdtempSync(path.join(require('os').tmpdir(),'scenarist-qa-')));
app.disableHardwareAcceleration();
app.whenReady().then(async()=>{
 const win=new BrowserWindow({width:1440,height:900,show:true,webPreferences:{preload:path.join(__dirname,'..','app','preload.js'),contextIsolation:true,nodeIntegration:false,sandbox:true}});
 const errors=[]; win.webContents.on('console-message',(_e,l,m)=>{if(l>=3)errors.push(m);});
 const js=c=>win.webContents.executeJavaScript(c);
 await win.loadFile(path.join(__dirname,'..','app','index.html'));
 await js(`try{localStorage.setItem('scenarist-tutorial-seen','1')}catch(e){} true`); await sleep(1300);
 await js(`closeStartScreen(false); true`); await sleep(300);
 await js(`state=L.normalizeState({title:'Delete block',blocks:[
   {id:'b1',kind:'sceneHeading',text:'INT. LAB - DAY'},
   {id:'b2',kind:'action',text:'The yard shrinks to a lit square. The watch ticks under the titles.'},
   {id:'b3',kind:'character',text:'IOANA'},
   {id:'b4',kind:'dialogue',text:'We shoot at dawn.'},
   {id:'b5',kind:'transition',text:'CUT TO:'}]});
   ensureP3(state); setTheme('light'); setLanguage('en'); switchView('storyboard');
   boardMode='script'; renderStoryboard(); true`);
 await sleep(500);
 const before=await js(`(()=>{const c=document.querySelectorAll('.scriptBlock')[1];
   const b=c.querySelector('.scriptBlockDelete'); const r=b.getBoundingClientRect();
   return {opacity:getComputedStyle(b).opacity,pointer:getComputedStyle(b).pointerEvents,
     label:b.getAttribute('aria-label'),title:b.title,icon:!!b.querySelector('svg'),
     inside:r.right<=c.getBoundingClientRect().right+1 && r.left>=c.getBoundingClientRect().left,
     center:{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)},
     cardCenter:{x:Math.round(c.getBoundingClientRect().left+80),y:Math.round(c.getBoundingClientRect().top+80)}}})()`);
 check('trash hidden before hover', before.opacity==='0' && before.pointer==='none', JSON.stringify(before));
 check('trash labelled with icon inside card', before.label==='Delete block 2' && before.title==='Delete block' && before.icon && before.inside, JSON.stringify(before));
 win.webContents.sendInputEvent({type:'mouseMove',x:before.cardCenter.x,y:before.cardCenter.y});
 await sleep(350);
 const hover=await js(`(()=>{const b=document.querySelectorAll('.scriptBlockDelete')[1];
   return {opacity:getComputedStyle(b).opacity,pointer:getComputedStyle(b).pointerEvents,
     hover:document.querySelectorAll('.scriptBlock')[1].matches(':hover')}})()`);
 check('trash appears on block-card hover', hover.opacity==='1' && hover.pointer==='auto' && hover.hover, JSON.stringify(hover));
 await win.webContents.capturePage(); await sleep(200);
 fs.writeFileSync(path.join(OUT,'script-block-delete-hover-v247.png'),(await win.webContents.capturePage()).toPNG());
 // click trash: no confirm, deletes exactly block 2
 win.webContents.sendInputEvent({type:'mouseMove',x:before.center.x,y:before.center.y});
 win.webContents.sendInputEvent({type:'mouseDown',x:before.center.x,y:before.center.y,button:'left',clickCount:1});
 win.webContents.sendInputEvent({type:'mouseUp',x:before.center.x,y:before.center.y,button:'left',clickCount:1});
 await sleep(400);
 let ids=await js(`state.blocks.map(b=>b.id).join(',')`);
 check('trash click deletes block without confirm', ids==='b1,b3,b4,b5', ids);
 await js(`doUndo(); boardMode='script'; renderStoryboard(); true`); await sleep(300);
 ids=await js(`state.blocks.map(b=>b.id).join(',')`);
 check('undo restores trash-deleted block', ids==='b1,b2,b3,b4,b5', ids);
 // plain Delete while editing text must not delete whole block
 const edit=await js(`(()=>{const t=document.querySelectorAll('[data-block-text]')[1];
   t.focus(); t.setSelectionRange(0,0);
   t.dispatchEvent(new KeyboardEvent('keydown',{key:'Delete',bubbles:true,cancelable:true}));
   return state.blocks.length})()`);
 check('plain Delete in textarea keeps block', edit===5, String(edit));
 // focus card itself + Delete
 await js(`document.querySelectorAll('.scriptBlock')[1].focus(); true`); await sleep(100);
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Delete'});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'Delete'});
 await sleep(400);
 ids=await js(`state.blocks.map(b=>b.id).join(',')`);
 check('Delete key on focused card deletes block', ids==='b1,b3,b4,b5', ids);
 await js(`doUndo(); boardMode='script'; renderStoryboard(); true`); await sleep(300);
 ids=await js(`state.blocks.map(b=>b.id).join(',')`);
 check('undo restores Delete-key block', ids==='b1,b2,b3,b4,b5', ids);

 // storyboard arrow: hover reveals trash, click deletes, undo restores;
 // click arrow selects + focuses canvas, Delete key deletes.
 await js(`settings().autoSceneCards=false; state.boards=L.normalizeBoards(null);
   const sc=scenes()[0]; state.shots=[
     {id:L.uid(),sceneId:sc.id,desc:'Wide yard',size:'WS',movement:'Static',lens:'24mm',notes:''},
     {id:L.uid(),sceneId:sc.id,desc:'CU watch',size:'CU',movement:'Dolly',lens:'50mm',notes:''}];
   boardMode='frames'; switchView('storyboard'); boardAddFromShots(); renderStoryboard(); true`);
 await sleep(500);
 const arrow=await js(`(()=>{const board=curBoard(); const a=board.arrows[0];
   const hit=document.querySelector('[data-board-arrow="'+a.id+'"]');
   const btn=document.querySelector('[data-board-arrow-del="'+a.id+'"]');
   const r=btn.getBoundingClientRect(); const len=hit.getTotalLength();
   const pt=hit.getPointAtLength(len/2); const m=hit.getScreenCTM();
   return {id:a.id,count:board.arrows.length,opacity:getComputedStyle(btn).opacity,
     label:btn.getAttribute('aria-label'),icon:!!btn.querySelector('svg'),
     btn:{x:Math.round(r.left+r.width/2),y:Math.round(r.top+r.height/2)},
     line:{x:Math.round(m.a*pt.x+m.c*pt.y+m.e),y:Math.round(m.b*pt.x+m.d*pt.y+m.f)}}})()`);
 check('arrow trash hidden before hover', arrow.opacity==='0' && arrow.label==='Delete arrow' && arrow.icon, JSON.stringify(arrow));
 win.webContents.sendInputEvent({type:'mouseMove',x:arrow.line.x,y:arrow.line.y});
 await sleep(350);
 const arrowHover=await js(`(()=>{const b=document.querySelector('[data-board-arrow-del="${arrow.id}"]');
   return {opacity:getComputedStyle(b).opacity,show:b.classList.contains('show')}})()`);
 check('arrow trash appears on arrow hover', arrowHover.opacity==='1' && arrowHover.show, JSON.stringify(arrowHover));
 await win.webContents.capturePage(); await sleep(200);
 fs.writeFileSync(path.join(OUT,'board-arrow-delete-hover-v247.png'),(await win.webContents.capturePage()).toPNG());
 win.webContents.sendInputEvent({type:'mouseMove',x:arrow.btn.x,y:arrow.btn.y});
 win.webContents.sendInputEvent({type:'mouseDown',x:arrow.btn.x,y:arrow.btn.y,button:'left',clickCount:1});
 win.webContents.sendInputEvent({type:'mouseUp',x:arrow.btn.x,y:arrow.btn.y,button:'left',clickCount:1});
 await sleep(400);
 let arrowCount=await js(`curBoard().arrows.length`);
 check('arrow trash click deletes arrow', arrowCount===arrow.count-1, arrow.count+' -> '+arrowCount);
 await js(`doUndo(); boardMode='frames'; renderStoryboard(); true`); await sleep(400);
 arrowCount=await js(`curBoard().arrows.length`);
 check('undo restores arrow', arrowCount===arrow.count, String(arrowCount));
 const arrow2=await js(`(()=>{const a=curBoard().arrows[0];
   const hit=document.querySelector('[data-board-arrow="'+a.id+'"]');
   const pt=hit.getPointAtLength(hit.getTotalLength()/2); const m=hit.getScreenCTM();
   return {x:Math.round(m.a*pt.x+m.c*pt.y+m.e),y:Math.round(m.b*pt.x+m.d*pt.y+m.f)}})()`);
 win.webContents.sendInputEvent({type:'mouseMove',x:arrow2.x,y:arrow2.y});
 win.webContents.sendInputEvent({type:'mouseDown',x:arrow2.x,y:arrow2.y,button:'left',clickCount:1});
 win.webContents.sendInputEvent({type:'mouseUp',x:arrow2.x,y:arrow2.y,button:'left',clickCount:1});
 await sleep(400);
 const selected=await js(`({sel:boardSelArrow,focus:document.activeElement.id,
   trash:document.querySelector('.boardArrowDelete.show')!==null})`);
 check('click arrow selects, shows trash, focuses canvas', !!selected.sel && selected.focus==='boardCanvas' && selected.trash, JSON.stringify(selected));
 win.webContents.sendInputEvent({type:'keyDown',keyCode:'Delete'});
 win.webContents.sendInputEvent({type:'keyUp',keyCode:'Delete'});
 await sleep(400);
 arrowCount=await js(`curBoard().arrows.length`);
 check('Delete key deletes selected arrow', arrowCount===arrow.count-1, String(arrowCount));
 await js(`doUndo(); boardMode='frames'; renderStoryboard(); true`); await sleep(300);
 check('zero console errors', errors.length===0, errors.join(' | '));
 console.log('DONE '+pass+'/'+(pass+fail)+' pass'); app.exit(fail?1:0);
});
