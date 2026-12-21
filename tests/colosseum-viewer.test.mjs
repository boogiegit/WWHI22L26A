import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import {createRequire} from 'node:module';
const root=path.resolve(import.meta.dirname,'..');
const require=createRequire(path.join(root,'tests/.runtime/package.json'));
const {parseHTML}=require('linkedom');
const html=fs.readFileSync(path.join(root,'colosseum-tickets.html'),'utf8');
const script=html.match(/<script>([\s\S]*?)<\/script>/)[1];
async function viewer(locked){
 const {document,HTMLElement}=parseHTML(html);HTMLElement.prototype.scrollIntoView=()=>{};
 const context={document,setTimeout:()=>{},fetch:async()=>({ok:!locked,json:async()=>locked?{locked:true}:{items:[{id:'a'.repeat(24),name:'José Synthetic'},{id:'b'.repeat(24),name:'Alice Example'}]}})};
 vm.createContext(context);vm.runInContext(script,context);await vm.runInContext('loadTickets()',context);return {document,context};
}
const locked=await viewer(true);assert.equal(locked.document.getElementById('ticket-controls').hidden,true);assert.equal(locked.document.querySelectorAll('.ticket-row').length,0);
const {document,context}=await viewer(false);assert.equal(document.getElementById('ticket-controls').hidden,false);
assert.equal(document.querySelector('#groups .ticket-name').textContent,'Alice Example');
document.getElementById('q').value='jose';vm.runInContext('search()',context);
assert.equal(document.querySelectorAll('#results .ticket-row').length,1);
document.querySelector('#results button').click();
assert.equal(document.getElementById('passName').textContent,'José Synthetic');
assert.ok(document.getElementById('passImage').getAttribute('src').endsWith('&format=image'));
assert.ok(document.getElementById('openPass').getAttribute('href').includes('id='+ 'a'.repeat(24)));
console.log('PASS: ticket viewer locked state, name dropdown, accent-insensitive search and full-page ticket/PDF selection.');
