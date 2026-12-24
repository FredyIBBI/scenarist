'use strict';
const test=require('node:test'),assert=require('node:assert/strict'),fs=require('fs'),path=require('path');
const r=fs.readFileSync(path.join(__dirname,'..','app','renderer.js'),'utf8');
const css=fs.readFileSync(path.join(__dirname,'..','app','styles.css'),'utf8');
test('arrow drag cleanup all exits',()=>{for(const x of ['pointercancel','contextmenu','visibilitychange','ev.buttons','temp.remove()','previewPath'])assert.ok(r.includes(x),x);assert.ok(!r.includes('const ghost = { x: p.x - boardDims().w'));});
test('elegant preview + card fit css',()=>{assert.ok(css.includes('.boardArrow.temp{stroke:var(--accent);stroke-width:1.75'));assert.ok(css.includes('grid-template-columns:minmax(0,.75fr) minmax(0,1.25fr) 54px'));assert.ok(css.includes('overflow-wrap:break-word'));});
