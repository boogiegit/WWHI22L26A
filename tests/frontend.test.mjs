import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { webcrypto } from 'node:crypto';
import { createRequire } from 'node:module';
const root = path.resolve(import.meta.dirname, '..');
const require = createRequire(path.join(root, 'tests/.runtime/package.json'));
const { parseHTML } = require('linkedom');
const html = fs.readFileSync(path.join(root, 'app.html'), 'utf8');
const { document } = parseHTML(html);
const calls = [];
function store() {
  return { getItem(key) { return this[key] ?? null; }, setItem(key, value) { this[key] = String(value); }, removeItem(key) { delete this[key]; } };
}
let serverRole = null;
let uploadMode = 'ok';
let saveFails = false;
const processedPhotoUrl = './api.php?action=privateFile&path=uploads%2Fphotos%2F' + 'c'.repeat(40) + '.jpg';
const fakeLocation = new URL('https://tour.example.invalid/WWHI22L26A/app.html?admin=1&pin=synthetic');
fakeLocation.replace = () => {};
const context = {
  document, crypto:webcrypto, location: fakeLocation, URL, URLSearchParams, Blob, FormData, AbortController,
  TextEncoder, TextDecoder, Uint8Array, DataView, Date, Intl, console: { log() {}, warn() {}, error() {} },
  navigator: { language: 'en-GB', userAgent: 'Test', platform: 'Test', maxTouchPoints: 0 },
  localStorage: store(), sessionStorage: store(), innerWidth: 1024, innerHeight: 800,
  screen: { width: 1024, height: 800 }, matchMedia: () => ({ matches: false, addEventListener() {} }),
  history: { replaceState(_s, _t, url) { calls.push({ history: url }); } },
  setTimeout: () => 1, clearTimeout() {}, setInterval: () => 1, clearInterval() {},
  requestAnimationFrame() {}, addEventListener() {}, scrollTo() {}, alert() {},
  getComputedStyle: () => ({ getPropertyValue: () => '' }),
  fetch: async (input, options = {}) => {
    const url = new URL(input, fakeLocation);
    calls.push({ url: url.href, options });
    if (url.pathname.endsWith('/api.php')) {
      const body = options.body && typeof options.body === 'string' ? JSON.parse(options.body) : {};
      const action = body.action || url.searchParams.get('action');
      let data = { keys: [], value: null };
      if (action === 'uploadPhoto') {
        assert.ok(options.body instanceof FormData && options.headers['X-CSRF-Token'] === 'synthetic-csrf', 'Images use authenticated multipart upload');
        return { ok: uploadMode !== 'quota', status: uploadMode === 'quota' ? 413 : 200,
          json: async () => uploadMode === 'quota' ? { error: 'Photo storage limit reached.' } : { url: uploadMode === 'inline' ? 'data:image/jpeg;base64,AAAA' : processedPhotoUrl } };
      }
      if (action === 'set' && saveFails) return {ok:false,status:503,json:async()=>({error:'Synthetic unavailable'})};
      if (action === 'login') {
        assert.ok(body.role === 'admin' && body.password === 'synthetic-new-password', 'Admin login goes to server');
        serverRole = 'admin';
      }
      if (action === 'lockAdmin') serverRole = null;
      if (['session', 'login', 'lockAdmin'].includes(action)) data = {
        role: serverRole, csrfToken: 'synthetic-csrf', config: { whatsappCommunityUrl: serverRole === 'admin' ? 'https://chat.example.invalid/synthetic' : '', analyticsEnabled: true }
      };
      return { ok: true, status: 200, json: async () => data };
    }
    const rel = url.pathname.replace('/WWHI22L26A/', '');
    if (url.origin === fakeLocation.origin && rel.startsWith('config/') || rel.startsWith('tours/')) {
      return { ok: true, status: 200, text: async () => fs.readFileSync(path.join(root, rel), 'utf8'), json: async () => JSON.parse(fs.readFileSync(path.join(root, rel), 'utf8')) };
    }
    return { ok: false, status: 404, json: async () => ({}) };
  }
};
context.window = context;
vm.createContext(context);
for (const match of html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)) {
  const src = /src="([^\"]+)"/.exec(match[1])?.[1];
  if (src?.startsWith('./')) vm.runInContext(fs.readFileSync(path.join(root, src.split('?')[0]), 'utf8'), context, { filename: src });
  else if (!src) vm.runInContext(match[2], context, { filename: 'app.html' });
}
for (let n = 0; n < 40; n++) await new Promise(resolve => setImmediate(resolve));
if (document.getElementById('app').textContent.includes('Could not load the app')) console.log(document.getElementById('app').textContent.trim());
assert.ok(!document.getElementById('app').textContent.includes('Could not load the app'), 'Full app startup renders successfully');
assert.ok(document.getElementById('app').textContent.length > 500, 'Tour content rendered');
assert.equal(document.querySelector('#tour-sign-in'), null, 'No guest login screen');
assert.ok(!calls.some(c => c.options?.body && typeof c.options.body === 'string' && JSON.parse(c.options.body).action === 'login'), 'Public startup does not authenticate');
assert.ok(vm.runInContext('ADMIN_MODE === false', context), 'URL PIN cannot enable admin');
assert.ok(calls.some(call => call.history && !call.history.includes('pin=')), 'Legacy PIN removed from URL');
assert.ok(vm.runInContext('WHATSAPP_COMMUNITY_URL === authState.config.whatsappCommunityUrl', context), 'Runtime community configuration applied');
for (const tab of ['today', 'programme', 'experiences', 'announcements', 'tools', 'director', 'contacts']) {
  vm.runInContext(`setTab(${JSON.stringify(tab)})`, context);
}
vm.runInContext('openAdminLogin()', context);
const passwordInput = document.querySelector('[data-admin-pin]');
assert.ok(passwordInput && passwordInput.type === 'password', 'Admin password dialog rendered');
passwordInput.value = 'synthetic-new-password';
await vm.runInContext('unlockAdminWithPin()', context);
assert.ok(vm.runInContext('ADMIN_MODE', context), 'Server-confirmed admin unlock');
await vm.runInContext('lockMobileAdmin()', context);
assert.ok(vm.runInContext('!ADMIN_MODE && !FULL_ADMIN_UI', context), 'Server-confirmed admin lock');
const before = calls.length;
vm.runInContext("trackAnalytics('click:Synthetic name'); trackAnalytics('doc:private.pdf'); trackAnalytics('visit');", context);
const analytics = calls.slice(before).filter(call => call.options?.body).map(call => JSON.parse(call.options.body));
assert.ok(analytics.length === 1 && analytics[0].event === 'visit' && Object.keys(analytics[0]).length === 2, 'Only fixed analytics events leave client');

// Real upload orchestration must never save local or inline fallbacks after a server failure.
vm.runInContext(`
  authState.config.uploadsEnabled = true;
  prepareGalleryPhoto = async () => ({ blob: new Blob(['synthetic upload transport'], { type: 'image/png' }) });
  loadToolPhotos = async () => {};
  setToolPhotoStatus = (text) => { globalThis.photoStatus = text; };
  alert = (text) => { globalThis.photoAlert = text; };
`, context);
const photoEvent = () => ({ target: { files: [{ name: 'synthetic.png' }], value: 'selected' } });
context.photoEvent = photoEvent();
let photoCallStart = calls.length;
await vm.runInContext('handleToolPhotoUpload(photoEvent)', context);
let photoWrites = calls.slice(photoCallStart).filter(call => typeof call.options?.body === 'string').map(call => JSON.parse(call.options.body)).filter(body => body.action === 'set');
assert.ok(photoWrites.length === 1, 'Successful processed photo is saved once');
const storedPhoto = JSON.parse(photoWrites[0].value);
assert.ok(['url','downloadUrl','thumbUrl'].every(field => storedPhoto[field] === processedPhotoUrl), 'Thumbnail, display and download all reuse processed URL');
assert.ok(!photoWrites[0].value.includes('data:'), 'No inline thumbnail enters shared storage');
for (const failureMode of ['quota', 'inline']) {
  uploadMode = failureMode;
  context.photoEvent = photoEvent();
  photoCallStart = calls.length;
  await vm.runInContext('handleToolPhotoUpload(photoEvent)', context);
  photoWrites = calls.slice(photoCallStart).filter(call => typeof call.options?.body === 'string').map(call => JSON.parse(call.options.body)).filter(body => body.action === 'set');
  assert.ok(photoWrites.length === 0 && context.photoStatus.includes('failed'), 'Rejected upload has no storage fallback');
}
uploadMode = 'ok';
context.photoEvent = photoEvent();
photoCallStart = calls.length;
await vm.runInContext("handleOptionalUpload(photoEvent, 'Synthetic experience')", context);
photoWrites = calls.slice(photoCallStart).filter(call => typeof call.options?.body === 'string').map(call => JSON.parse(call.options.body)).filter(body => body.action === 'set');
assert.ok(photoWrites.length === 1 && photoWrites[0].value === processedPhotoUrl, 'Experience uploader uses processed URL too');
uploadMode = 'quota';
context.photoEvent = photoEvent();
photoCallStart = calls.length;
await vm.runInContext("handleOptionalUpload(photoEvent, 'Synthetic failure')", context);
assert.ok(!calls.slice(photoCallStart).some(call => typeof call.options?.body === 'string' && JSON.parse(call.options.body).action === 'set'), 'Experience upload failure cannot save inline bytes');
assert.ok(context.photoAlert.includes('limit'), 'Experience upload failure is reported');
vm.runInContext('USE_REMOTE_STORAGE = false', context);
context.photoEvent = photoEvent();
photoCallStart = calls.length;
await vm.runInContext('handleToolPhotoUpload(photoEvent)', context);
assert.ok(calls.length === photoCallStart && context.photoStatus.includes('Sign in'), 'Preview cannot create a local photo-byte fallback');
vm.runInContext('USE_REMOTE_STORAGE = true', context);


// Tour-specific day coverage and onward form behaviour.
assert.equal(vm.runInContext('tour.days.length',context),12);
for(let day=1;day<=12;day++) {
  assert.ok(vm.runInContext(`endOfDayPreviewCard(dayByNumber(${day})).includes("Today's Journey Recap")`,context));
  assert.equal(vm.runInContext(`dayLinksAndDocumentsSection(dayByNumber(${day})).includes('No links or documents')`,context), ![1,5,6].includes(day));
}
assert.equal(vm.runInContext('getDayResourceLinks(1).length',context),2);
vm.runInContext('dayResourceCache.set(dayResourceLinksKey(1), JSON.stringify({items:[]}))', context);
assert.equal(vm.runInContext('getDayResourceLinks(1).length',context),0,'An admin can remove all bundled links without their reappearing');
vm.runInContext('dayResourceCache.delete(dayResourceLinksKey(1))', context);
assert.ok(vm.runInContext(`traditionalEuropeExperiences().some(item => item.title.includes('Montmartre') && item.price === '€50')`,context));
assert.ok(vm.runInContext(`!traditionalEuropeExperiences().some(item => /Tyrolean|Versailles/.test(item.title))`,context));
assert.equal(vm.runInContext("(renderItineraryDays().match(/Today's Links & Documents/g)||[]).length",context),12);
vm.runInContext('showOnwardOpeningPrompt=false',context);
for(let day=1;day<=12;day++)assert.equal(vm.runInContext(`renderTodayImportantActions(dayByNumber(${day})).includes('Please complete your onward travel details.')`,context),[5,6,7].includes(day));
assert.ok(vm.runInContext("renderIntroWelcome().includes('Please complete your onward travel details.')",context));
assert.ok(!vm.runInContext("renderIntroWelcome().includes('Preferably')",context));
const flight={name:'Synthetic Guest',plan:'flying',airport:'Paris CDG',flightDate:'2026-10-22',flightTime:'10:31',terminal:'Not known',airline:'Example Air',flightNumber:'EX123',transferType:'complimentary'};
function mountForm(record){context.formRecord=record;vm.runInContext('APP_ROOT.innerHTML=renderOnwardTravelForm(formRecord)',context);}
function writesAfter(index){return calls.slice(index).filter(c=>typeof c.options?.body==='string').map(c=>JSON.parse(c.options.body)).filter(b=>b.action==='set');}
mountForm({...flight,flightTime:'10:30'});let start=calls.length;
await vm.runInContext('submitOnwardTravel()',context);assert.equal(writesAfter(start).length,0);assert.ok(document.getElementById('onward-status').textContent.includes('after 10:30'));
mountForm(flight);start=calls.length;await vm.runInContext('submitOnwardTravel()',context);assert.equal(writesAfter(start).length,1);
const first=JSON.parse(writesAfter(start)[0].value);assert.equal(first.airline,'Example Air');assert.equal(first.transferType,'complimentary');
assert.ok(vm.runInContext('loadLocalOnwardTravel().submittedAt',context));
saveFails=true;mountForm({...flight,name:'Changed synthetic guest'});await vm.runInContext('submitOnwardTravel()',context);
assert.ok(document.getElementById('onward-status').textContent.includes('not confirmed'));assert.equal(vm.runInContext('loadLocalOnwardTravel().name',context),flight.name);saveFails=false;
const rail={name:'Synthetic Rail Guest',plan:'eurostar',eurostarDate:'2026-10-22',eurostarTime:'09:00',londonFlying:'yes',londonAirport:'Heathrow',londonFlightDate:'2026-10-23',londonFlightTime:'13:00',londonTerminal:'5',londonAirline:'Example Air',londonFlightNumber:'EX456'};
mountForm({...rail,londonFlightNumber:''});start=calls.length;await vm.runInContext('submitOnwardTravel()',context);assert.equal(writesAfter(start).length,1);
mountForm(rail);start=calls.length;await vm.runInContext('submitOnwardTravel()',context);assert.equal(JSON.parse(writesAfter(start)[0].value).londonFlightNumber,'EX456');
mountForm({...rail,londonFlying:'no'});start=calls.length;await vm.runInContext('submitOnwardTravel()',context);assert.ok(!('londonAirport' in JSON.parse(writesAfter(start)[0].value)));
mountForm({...flight,plan:'staying'});start=calls.length;await vm.runInContext('submitOnwardTravel()',context);const stay=JSON.parse(writesAfter(start)[0].value);assert.ok(!('airport' in stay));assert.equal(stay.sharedKey,first.sharedKey);
vm.runInContext('ADMIN_MODE=true;FULL_ADMIN_UI=true',context);
await vm.runInContext("persistDayResource(5,'https://example.invalid/guide','Synthetic guide')",context);
assert.ok(vm.runInContext("dayLinksAndDocumentsSection(dayByNumber(5),'itinerary').includes('Synthetic guide')",context));
assert.ok(!vm.runInContext("dayLinksAndDocumentsSection(dayByNumber(6)).includes('Synthetic guide')",context));
await assert.rejects(vm.runInContext("persistDayResource(5,'javascript:alert(1)','bad')",context));
saveFails=true;await assert.rejects(vm.runInContext("persistDayResource(5,'https://example.invalid/new','Not saved')",context));saveFails=false;
assert.equal(vm.runInContext('getDayResourceLinks(5).length',context),2, 'Failed save preserves the bundled link and the successfully added link');
vm.runInContext('ADMIN_MODE=false;FULL_ADMIN_UI=false',context);
await assert.rejects(vm.runInContext("persistDayResource(5,'https://example.invalid/new','Not allowed')",context));
assert.deepEqual([...vm.runInContext('SAFE_ANALYTICS_EVENTS',context)].sort(),JSON.parse(fs.readFileSync(path.join(root,'config/analytics-events.json'),'utf8')).sort());
start=calls.length;vm.runInContext("trackAnalytics('tool:weather');trackAnalytics('tab:programme');trackAnalytics('itinerary:day:12');trackAnalytics('onward:submitted');trackAnalytics('doc:Synthetic Guest.pdf')",context);
assert.equal(calls.slice(start).filter(c=>typeof c.options?.body==='string').length,4);
console.log('PASS: 12 recaps and resource days, welcome/day 5–7 prompts, 10:30 cutoff, Paris/private/Eurostar/London form fields, private saved state, failure recovery, shared resource persistence and fixed analytics coverage.');

const listeners = {};
const cached = [];
const fetched = [];
const scope = 'https://tour.example.invalid/WWHI22L26A/';
const worker = {
  URL, self: { registration: { scope }, location: { origin: new URL(scope).origin },
    addEventListener: (type, fn) => { listeners[type] = fn; }, skipWaiting() {}, clients: { claim() {} } },
  caches: { open: async () => ({ addAll: async urls => { cached.push(...urls); }, put: async () => {} }),
    keys: async () => ['wwhi22l26a-static-old', 'ewhi11j26a-static-v169', 'bush-tour-v156', 'other-app-cache'], delete: async key => { cached.push(`deleted:${key}`); }, match: async () => undefined },
  fetch: async (req, options) => { fetched.push({ req, options }); return { ok: true, redirected: false, headers: { get: () => '' }, clone() { return this; } }; }
};
vm.createContext(worker);
vm.runInContext(fs.readFileSync(path.join(root, 'sw.js'), 'utf8'), worker);
let pending;
listeners.install({ waitUntil(promise) { pending = promise; } }); await pending;
for (const url of cached) {
  assert.ok(fs.existsSync(path.join(root, new URL(url).pathname.replace('/WWHI22L26A/', ''))), 'Every precache resource exists');
  assert.ok(!/api\.php|menu-choices|seating-plans|tickets|passes|tour-data|app\.html/.test(url), 'Precache excludes private resources');
}
listeners.activate({ waitUntil(promise) { pending = promise; } }); await pending;
assert.ok(cached.includes('deleted:wwhi22l26a-static-old') && !cached.includes('deleted:ewhi11j26a-static-v169') && !cached.includes('deleted:bush-tour-v156') && !cached.includes('deleted:other-app-cache'), 'New tour cache purged without touching original tour caches');
for (const file of ['api.php?action=get', 'menu-choices.json', 'seating-plans/private.pdf', 'uploads/photos/private.jpg', 'app.html']) {
  listeners.fetch({ request: { url: scope + file, method: 'GET', mode: 'cors' }, respondWith(promise) { pending = promise; } }); await pending;
  assert.ok(fetched.at(-1).options.cache === 'no-store', 'Private request bypasses cache');
}
console.log('PASS: Full app startup, seven tabs, admin sign-in/lock, invitation config, validated photo/thumbnail routes, failed-upload rejection, analytics filtering and service-worker privacy.');

vm.runInContext("activeTab='today'; recordAnalyticsVisit()",context);
assert.ok(calls.some(c=>c.options?.body?.includes?.('tab:today')),'Initial Today counted');
assert.ok(vm.runInContext('renderOnwardTravelForm({partySize:2})',context).includes('both names if travelling as a couple'));
assert.ok(vm.runInContext('renderOnwardTravelForm({partySize:2})',context).includes('value="2" selected'));
const days=JSON.parse(fs.readFileSync(path.join(root,'tours/WWHI22L26A/itinerary.json'))).days;
const expected={2:['06:15|Breakfast and Bags'],3:['13:15|Depart Munich'],4:['07:15|Breakfast and bags','08:15|Depart Innsbruck'],6:["08:00|Arrive Vatican — Inside St. Peter's","10:15|Depart on coach to continue Inside St. Peter's and Legends and Landmarks of Rome","12:45|Arrival for entrance to Colosseum visit"],7:['12:15|Free time and shopping opportunities for leather and gold','14:30|Meet in Piazza Santa Croce (Holy Cross Square) for our included sightseeing walk'],9:['08:00|Depart hotel for Mount Pilatus'],10:['06:15|Breakfast and Bags','19:30|Visit Trocadéro'],11:['07:00|Breakfast','08:00|Depart hotel for Montmartre and Artists’ Village','09:00|Arrive Montmartre — Montmartre and Artists’ Village','11:00|Meet for departure from Montmartre','12:00|Arrive in the Latin Quarter','14:15|Depart the Latin Quarter for hotel','15:00|Arrive hotel','17:45|Depart hotel for Moulin Rouge cabaret show and farewell dinner']};
for(const [number,rows] of Object.entries(expected))for(const row of rows)assert.ok(days.find(d=>d.number===Number(number)).schedule.some(s=>`${s.time}|${s.title}`===row),row);
vm.runInContext(`const oldDay={number:3,schedule:[{time:'13:30',title:'Depart'}]}; applyOctoberScheduleUpdates(oldDay); if(oldDay.schedule[0].time!=='13:15')throw Error('Migration'); oldDay.schedule[0].time='13:30';applyOctoberScheduleUpdates(oldDay,'20261002-details');if(oldDay.schedule[0].time!=='13:30')throw Error('New edits must survive');`,context);
assert.equal(vm.runInContext("timelineItemMatchesMapCity({number:10},{title:'Depart Lucerne'},'lucerne')",context),false);
console.log('PASS: revised itinerary, selective old-override migration, couples form and initial Today analytics.');

assert.equal(vm.runInContext("periodForTime('Evening')",context),'evening');
assert.equal(vm.runInContext("periodForTime('EVE')",context),'evening');

vm.runInContext(`const repeated={number:3,schedule:[{time:'09:45',title:'Depart'},{time:'13:30',title:'Depart'}]};applyOctoberScheduleUpdates(repeated);if(repeated.schedule[0].title!=='Depart'||repeated.schedule[1].title!=='Depart Munich'||repeated.schedule[1].time!=='13:15')throw Error('Repeated departure matching');`,context);

vm.runInContext(`const oldDeparture={number:2,schedule:[{time:'14:20',title:'Depart St. Goar'}]};applyOctoberScheduleUpdates(oldDeparture,'20261002-details');if(oldDeparture.schedule[0].title!=='Depart Boppard')throw Error('Saved departure migration'); oldDeparture.schedule[0].title='Depart St. Goar';applyOctoberScheduleUpdates(oldDeparture,'20261006-fixes');if(oldDeparture.schedule[0].title!=='Depart St. Goar')throw Error('Later admin edit must survive');`,context);

vm.runInContext(`localStorage.setItem('tour:EWHI11J26A:keep','original'); localStorage.setItem('tour:WWHI22L26A:clear','new'); clearPrivateBrowserState(); if(localStorage.getItem('tour:EWHI11J26A:keep')!=='original' || localStorage.getItem('tour:WWHI22L26A:clear')!==null)throw Error('Independent tour storage');`,context);

vm.runInContext("tour.meta.dayOneReleaseAt='2020-12-21T16:00:00Z'",context);

// An unfinished form survives redraws and reloads on a day that offers the form.
fakeLocation.search="?builderPreview=1&previewDay=5";
vm.runInContext("clearOnwardTravelDraft(); sessionStorage.removeItem(storageKey('onward-travel-mine')); ADMIN_MODE=false; activeTab='today'; onwardTravelOpen=true; renderApp()",context);
document.getElementById('onward-name').value='Unfinished synthetic couple';
document.getElementById('onward-airport').value='';
document.getElementById('onward-flight-number').value='EX999';
vm.runInContext('captureOnwardTravelDraft(); renderApp()',context);
assert.equal(document.getElementById('onward-name').value,'Unfinished synthetic couple');
assert.equal(document.getElementById('onward-airport').value,'');
assert.equal(document.getElementById('onward-flight-number').value,'EX999');
assert.equal(vm.runInContext('loadLocalOnwardTravel()',context),null);
vm.runInContext('onwardDraft=null; renderApp()',context);
assert.equal(document.getElementById('onward-name').value,'Unfinished synthetic couple','Draft restored from session storage');
let tick;
context.setInterval=(callback,ms)=>{if(ms===60000)tick=callback;return 1;};
vm.runInContext('todayTickerStarted=false; startTodayTicker()',context);
const editingInput=document.getElementById('onward-name');
tick();
assert.equal(document.getElementById('onward-name'),editingInput,'Minute refresh leaves active form and focus intact');
mountForm(flight);await vm.runInContext('submitOnwardTravel()',context);
assert.equal(vm.runInContext('onwardDraft',context),null,'Successful submission clears draft');
assert.ok(vm.runInContext('loadOnwardTravelDraft().submittedAt',context));
console.log('PASS: unfinished onward draft survives redraw/reload; timer preserves form; successful submission clears draft.');
fakeLocation.search='';

vm.runInContext("sessionStorage.setItem(storageKey('onward-travel-draft'),JSON.stringify({name:'Reload synthetic'})); sessionStorage.setItem(storageKey('private-test'),'secret'); localStorage.setItem(storageKey('private-test'),'secret'); onwardDraft=null",context);
serverRole=null;
await vm.runInContext('initializeSession()',context);
assert.equal(vm.runInContext('loadOnwardTravelDraft().name',context),'Reload synthetic','Guest startup retains own tab draft');
assert.equal(vm.runInContext("sessionStorage.getItem(storageKey('private-test'))",context),null);
assert.equal(vm.runInContext("localStorage.getItem(storageKey('private-test'))",context),null);
vm.runInContext('clearPrivateBrowserState()',context);
assert.equal(vm.runInContext('loadOnwardTravelDraft()',context),null,'Explicit sign-out still clears form data');
console.log('PASS: normal guest startup preserves own form only; explicit sign-out clears it.');

for(const plan of ['flying','eurostar']) {
 mountForm({name:'Synthetic incomplete guest',plan});
 for(const input of document.querySelectorAll('.onward-input')) if(input.id!=='onward-name')input.value='';
 const before=calls.length;
 await vm.runInContext('submitOnwardTravel()',context);
 assert.equal(writesAfter(before).length,1,'Partial '+plan+' form submits');
 assert.ok(document.getElementById('onward-status').textContent.includes('Thank you'));
}
console.log('PASS: incomplete Paris and London flight details submit successfully.');

assert.equal(vm.runInContext('buildWeatherDestinations().join(",")',context),'Amsterdam,Boppard,Heidelberg,Munich,Innsbruck,Venice,Rome,Florence,Lucerne,Paris');
assert.ok(vm.runInContext('buildWeatherDestinations().every(city=>TOOL_CITY_COORDS[city]?.length===2)',context));
assert.equal(vm.runInContext('TOOL_TRANSLATE_LANGS.map(lang=>lang.code).join(",")',context),'en,fr,de,it,es,ja');
for(const file of ['app.html','js/maps/map-panel.js']) {
 const source=fs.readFileSync(path.join(root,file),'utf8');
 assert.ok(!source.includes('cartocdn.com'));
 assert.ok(source.includes('https://tile.openstreetmap.org/{z}/{x}/{y}.png'));
 assert.ok(source.includes('referrerPolicy: "strict-origin"'));
}
console.log('PASS: exact tour weather order, six translation languages and key-free map backgrounds.');

// Nearby works without credentials, sorts by distance, and links exact coordinates.
const normalFetch=context.fetch;
context.navigator.geolocation={getCurrentPosition(resolve){resolve({coords:{latitude:52.37,longitude:4.90}});}};
context.fetch=async (url,options)=>{
 assert.equal(url,'https://overpass.private.coffee/api/interpreter');
 assert.ok(options.body.get('data').includes('around:5000,52.37000,4.90000'));
 return {ok:true,json:async()=>({elements:[
  {type:'node',id:1,lat:52.39,lon:4.9,tags:{name:'Further place'}},
  {type:'node',id:2,lat:52.3701,lon:4.9,tags:{name:'Closest place','addr:street':'Test Street','addr:housenumber':'5','addr:city':'Amsterdam'}},
  {type:'way',id:3,center:{lat:52.3702,lon:4.9},tags:{name:'Private place',access:'private'}}
 ]})};
};
vm.runInContext("APP_ROOT.innerHTML='<div id=ess-results></div><div id=ess-map-wrap></div>'",context);
for(const category of ['ATM','pharmacy','supermarket','public toilet','cafe','laundromat','taxi stand','Hospital']) {
 context.nearbyCategory=category;
 await vm.runInContext("searchEssentials(nearbyCategory,'','red',nearbyCategory)",context);
 const body=document.getElementById('ess-results');
 assert.ok(body.textContent.indexOf('Closest place')<body.textContent.indexOf('Further place'));
 assert.ok(body.textContent.includes('5 Test Street, Amsterdam'));
 assert.ok(!body.textContent.includes('Private place'));
 assert.ok(body.querySelector('a[href*="/maps/dir/"]').getAttribute('href').includes('52.3701%2C4.9'));
}
context.fetch=async()=>{throw Error('Synthetic outage');};
await vm.runInContext("searchEssentials('ATM','','red')",context);
assert.ok(document.getElementById('ess-results').textContent.includes('Find in Google Maps'));
context.navigator.geolocation={getCurrentPosition(_resolve,reject){reject({code:1});}};
await vm.runInContext("searchEssentials('ATM','','red')",context);
assert.ok(document.getElementById('ess-results').textContent.includes('Allow location access'));
context.fetch=normalFetch;
console.log('PASS: all eight Nearby categories, location-based ordering, addresses, exact directions, permission denial and service-outage fallback.');

// A minute tick updates clocks without replacing the screen or the reader's content.
vm.runInContext("ADMIN_MODE=true; activeTab='today'; onwardTravelOpen=false; onwardSaving=false; renderApp()",context);
const readingScreen=document.getElementById('scr-today');
const readingTimeline=document.getElementById('today-timeline');
readingScreen.scrollTop=950;
readingScreen.getBoundingClientRect=()=>({top:0});
const clockBanner=document.getElementById('today-next-up');
clockBanner.getBoundingClientRect=()=>({bottom:100});
// Layout-specific marker drawing has separate browser coverage.
const originalMarker=context.renderTodayTimelineNowLine;
context.renderTodayTimelineNowLine=()=>{};
tick();
assert.equal(document.getElementById('scr-today'),readingScreen);
assert.equal(document.getElementById('today-timeline'),readingTimeline);
assert.equal(readingScreen.scrollTop,950);
vm.runInContext('renderApp({preserveScroll:true})',context);
assert.equal(document.getElementById('scr-today').scrollTop,950,'Background content refresh preserves scroll');
context.renderTodayTimelineNowLine=originalMarker;

console.log("PASS: imported shared features preserve form drafts, nearby searches, translations and Today scroll.");

vm.runInContext("ADMIN_MODE=false;activeTab='announcements';announcementState.loaded=true;announcementState.items=[{id:7,title:'<img src=x onerror=alert(1)>',body:'Meet here https://maps.app.goo.gl/example\\nWatch https://youtu.be/example\\n<script>bad()</script>',photo:'javascript:alert(1)',created:'2026-12-22T10:00:00Z'}];renderApp();syncAnnouncementView()",context);
assert.equal(document.querySelectorAll('#ann-feed script,#ann-feed img').length,0,'No injected markup or unsafe photo URLs');
assert.equal(document.querySelectorAll('#ann-feed a').length,2,'Maps and YouTube are clickable');
assert.ok(document.getElementById('ann-feed').textContent.includes('<img'),'Title is rendered as text');
assert.equal(document.querySelectorAll('#scr-announcements form').length,0,'Guests have no composer or reply form');
assert.equal(vm.runInContext('announcementUnread()',context),1,'Opening the tab must not mark messages read');
assert.ok(!document.querySelector('.ann-caught-up'),'Unread feed hides caught-up state');
vm.runInContext('markAnnouncementSeen(7)',context);
assert.equal(vm.runInContext('announcementUnread()',context),0);
assert.ok(document.querySelector('.ann-caught-up'));
vm.runInContext("announcementState.items.unshift({id:8,title:'New',body:'New update',photo:'',created:'2026-12-22T11:00:00Z'});syncAnnouncementView()",context);
assert.equal(vm.runInContext('announcementUnread()',context),1,'New posts reset caught-up status');
assert.ok(!document.querySelector('.ann-caught-up'));
vm.runInContext("activeTab='today';markAnnouncementSeen(8)",context);
assert.equal(vm.runInContext('announcementUnread()',context),1,'Hidden tab cannot mark read');
vm.runInContext("activeTab='announcements';markAnnouncementSeen(8)",context);
assert.ok(document.querySelector('.ann-caught-up'),'Caught-up returns after latest message is seen');
assert.deepEqual(JSON.parse(context.localStorage.getItem('wwhi22l26a-announcements-seen-v2')),[7,8]);
vm.runInContext("ADMIN_MODE=true;announcementState.draft.title='Draft title';announcementState.draft.body='My message';renderApp()",context);
assert.equal(document.getElementById('ann-title').value,'Draft title');
assert.ok(document.getElementById('ann-publish'),'Admin can publish');
vm.runInContext("activeTab='today';renderApp();activeTab='announcements';renderApp()",context);
assert.equal(document.getElementById('ann-title').value,'Draft title','Navigation preserves the announcement draft');
context.fetch=async()=>{throw Error('Synthetic offline');};
await vm.runInContext('publishAnnouncement()',context);
assert.equal(document.getElementById('ann-title').value,'Draft title','Failed publishing preserves draft');
assert.ok(document.getElementById('ann-status').textContent.includes('retry safely'));
context.fetch=normalFetch;
console.log('PASS: announcement guest/admin isolation, safe links and markup, unread state, draft persistence and failure recovery.');
vm.runInContext("announcementState.items=[{id:8,title:'Meet here',body:'*Bold* and **also bold** _italic_ 😊 <script>bad()</script> https://maps.apple.com/?q=Paris',created:'2026-12-22T10:00:00Z',media:'javascript:bad()'}];renderApp()",context);
assert.equal(document.querySelectorAll('#ann-feed strong').length,2);
assert.equal(document.querySelectorAll('#ann-feed em').length,1);
assert.equal(document.querySelectorAll('#ann-feed script,#ann-feed video').length,0);
assert.ok(document.getElementById('ann-feed').textContent.includes('😊'));
assert.ok(document.getElementById('ann-feed').textContent.includes('Open Apple Maps'));
vm.runInContext("ADMIN_MODE=false;activeTab='experiences';renderApp()",context);
assert.ok(document.querySelector('.interest-button'));
assert.ok(!document.getElementById('interest-summary'),'No private summary in guest markup');
vm.runInContext("ADMIN_MODE=true;interestState.summary=[{experience:traditionalEuropeExperiences()[0].experienceId,name:'<script>name</script>',people:2}];renderApp()",context);
assert.ok(document.getElementById('interest-summary').textContent.includes('2 people · 1 response'));
assert.equal(document.querySelectorAll('#interest-summary script').length,0);
assert.ok(vm.runInContext("packingSections().some(s=>s.category==='Winter essentials'&&s.items.some(i=>i.title==='Thermal underwear / base layers'))",context));
console.log('PASS: readable formatting, safe Apple Maps links, interest party counts/privacy and winter packing content.');
assert.ok(vm.runInContext("(toolsConfig().faq||TOOL_FAQ_SECTIONS).some(s=>s.title==='Arrival in London')",context));
assert.ok(!vm.runInContext("JSON.stringify(toolsConfig().faq||TOOL_FAQ_SECTIONS)",context).includes('Meeting Point 3'));
assert.ok(vm.runInContext('renderAnnouncements()',context).includes('Add a heading (optional)'));
console.log('PASS: London FAQ and optional announcement heading.');

vm.runInContext("activeTab='today';moreNavOpen=false",context);
let nav=vm.runInContext('renderNav()',context);
assert.equal((nav.match(/class="ni /g)||[]).length,5);
assert.ok(nav.indexOf("setTab('announcements')")<nav.indexOf("setTab('experiences')"));
vm.runInContext('moreNavOpen=true',context);nav=vm.runInContext('renderNav()',context);
for(const label of ['Itinerary','Contacts & hotels','Brendon'])assert.ok(nav.includes(label));
assert.ok(vm.runInContext('announcementCaughtUp()',context).includes('You’re all caught up'));
assert.ok(vm.runInContext('renderExperiences()',context).includes('swiss-carriages-winter.jpeg'));
console.log('PASS: five-button navigation, More destinations, caught-up message and winter carriage photo.');

assert.equal(vm.runInContext("londonPreparationVisible(Date.parse('2026-12-21T23:59:59Z'))",context),true);
assert.equal(vm.runInContext("londonPreparationVisible(Date.parse('2026-12-22T07:00:00Z'))",context),false);
context.navigator.onLine=false;
vm.runInContext("interestState.items=[{experience:'known',people:2}];",context);
assert.match(vm.runInContext("interestButton({experienceId:'known'})",context),/disabled.*You’re interested/);
assert.match(vm.runInContext("interestButton({experienceId:'new'})",context),/disabled.*Connect to show interest/);
const beforeOffline=calls.length;
await vm.runInContext("openInterest('new');saveInterest(false)",context);
assert.equal(calls.length,beforeOffline,'Offline interest never sends a request');
context.navigator.onLine=true;
assert.doesNotMatch(vm.runInContext("interestButton({experienceId:'new'})",context),/disabled/);
console.log('PASS: exact London departure cutoff, offline interest state and blocked submission, online green action.');

// Guest welcome-only mode and exact UTC release, independent of device timezone.
vm.runInContext("ADMIN_MODE=false; tour.meta.dayOneReleaseAt='2026-12-21T16:00:00+00:00'",context);
const RealDate=context.Date;
function at(iso){const time=Date.parse(iso);context.Date=class extends RealDate{constructor(...args){super(...(args.length?args:[time]));}static now(){return time;}};}
at('2026-12-21T15:59:59Z');
assert.equal(vm.runInContext('startHereOnly()',context),true);
let welcomeOnly=vm.runInContext('renderToday()',context);
assert.ok(welcomeOnly.includes('Welcome to London'));
assert.ok(welcomeOnly.includes('london.png'));
assert.ok(welcomeOnly.includes('offline-guide-save'));
assert.ok(welcomeOnly.includes('before 18 December 2026'));
vm.runInContext('onwardTravelOpen=true; renderApp()',context);
assert.equal(document.querySelectorAll('#onward-name').length,1);
vm.runInContext('onwardTravelOpen=false',context);
assert.ok(!welcomeOnly.includes('today-hero')&&!welcomeOnly.includes('today-timeline'));
assert.ok(vm.runInContext('renderHeader()',context).includes('Start Here'));
vm.runInContext('renderApp()',context);
at('2026-12-21T16:00:00Z');
vm.runInContext('refreshLondonPhase()',context);
assert.ok(document.getElementById('start-here-only'));
assert.ok(document.getElementById('departure-preview'));
assert.ok(document.getElementById('london-preparation'));
at('2026-12-22T00:00:00Z');vm.runInContext('refreshLondonPhase()',context);
assert.equal(document.getElementById('london-preparation'),null);
assert.ok(document.getElementById('today-timeline'));
at('2026-12-20T12:00:00Z');vm.runInContext('ADMIN_MODE=true',context);
for(let n=1;n<=12;n++) {
  vm.runInContext(`setAdminDay(${n})`,context);
  const daily=vm.runInContext('renderToday()',context);
  assert.ok(daily.includes('today-timeline'));
  assert.ok(!daily.includes('id="london-preparation"'));
  assert.ok(!daily.includes('Coach Safety'));
  assert.ok(!daily.includes('today-kicker">Tomorrow'));
}
context.Date=RealDate;
console.log('PASS: guest Start Here only, exact release transition, London departure removal and admin schedule preview.');
vm.runInContext('ADMIN_MODE=false; moreNavOpen=true; activeTab="today"',context);
const permanentMore=vm.runInContext('renderNav()',context);
assert.ok(permanentMore.includes("setTab('director')")&&permanentMore.includes("setTab('rewards')"));
vm.runInContext("setTab('rewards')",context);
assert.equal(vm.runInContext('activeTab',context),'rewards');
const toolsView=vm.runInContext('renderTools()',context);
assert.ok(toolsView.indexOf('offline-guide-card')>toolsView.lastIndexOf('data-tool-id='));
const welcomeResources=vm.runInContext('renderWelcomeResources()',context);
assert.ok(welcomeResources.includes('og-trafalgar-know-before-you-go.jpg'));
assert.ok(welcomeResources.includes('og-eurostar-boarding.jpg'));
assert.ok(!vm.runInContext('renderExperiences()',context).includes('booking-note-inline'));
console.log('PASS: permanent More destinations, welcome preview cards and offline saving after tools.');

// Bundled destination guides appear on matching days without losing admin removals.
for (const [day, names] of [[4,['Venice']],[5,['Venice','Rome']],[6,['Rome']],[7,['Rome','Florence']],[8,['Florence']]]) {
  const links=vm.runInContext(`getCityGuideLinks(${day})`,context);
  assert.deepEqual(Array.from(links,x=>x.title.split(' ')[0]),names);
}
assert.equal(vm.runInContext('getCityGuideLinks(1)[0].url',context),'https://trafalgarmenu.fillout.com/t/dFXwveETgyus');
assert.ok(vm.runInContext('renderItineraryDays()',context).includes('https://trafalgarmenu.fillout.com/t/dFXwveETgyus'));
assert.ok(vm.runInContext('cityGuidesSection(dayByNumber(1))',context).includes('https://trafalgarmenu.fillout.com/t/dFXwveETgyus'));
vm.runInContext('cityGuideCache.set(cityGuideLinksKey(4), JSON.stringify({items:[]}))',context);
assert.equal(vm.runInContext('getCityGuideLinks(4).length',context),0,'Explicit admin removal remains respected');
vm.runInContext('cityGuideCache.delete(cityGuideLinksKey(4))',context);
assert.ok(vm.runInContext('renderItineraryDays()',context).includes('Florence City Guide'));
console.log('PASS: destination guide day matching, itinerary rendering and explicit admin removals.');

at('2026-12-21T16:00:00Z');
assert.match(vm.runInContext('guestDayHeading(dayByNumber(1))',context),/^Tuesday/);
at('2026-12-22T00:00:00Z');
assert.doesNotMatch(vm.runInContext('guestDayHeading(dayByNumber(1))',context),/Tomorrow/);
at('2026-12-20T12:00:00Z');
const preparation=vm.runInContext('renderLondonPreparation()',context);
assert.ok(preparation.indexOf('Complete transfer details')<preparation.indexOf('<details'));
assert.ok(preparation.includes('Day 1 in this app is Tuesday 22 December'));
assert.ok(preparation.includes('id="save-app-instructions"'));
at('2026-12-22T16:00:00Z');
assert.match(vm.runInContext('tomorrowPreviewCard(dayByNumber(2))',context),/Tomorrow — Wednesday/);
context.Date=RealDate;
console.log('PASS: visible preparation actions and date-labelled departure preview.');

assert.match(vm.runInContext('departureTimeChipMarkup(dayByNumber(1))',context),/Departure time 07:00/);
assert.ok(vm.runInContext("announcementText('Please complete https://form.fillout.com/t/example')",context).includes('href="https://form.fillout.com/t/example"'));

// December schedule edits survive legacy published admin overrides.
for (const number of [2,4,10,11]) {
  const bundled=days.find(d=>d.number===number);
  const config={scheduleRevision:'20261006-fixes',schedule:JSON.parse(JSON.stringify(bundled.schedule))};
  if(number===2) config.schedule.find(s=>s.title==='Depart St. Goar').time='14:20';
  if(number===4) config.schedule.find(s=>s.title.includes('Falciani')).meetingPoint=null;
  if(number===10) config.schedule.push({time:'18:00',title:'Depart for La Nouvelle Eve Cabaret and Dinner'});
  if(number===11) config.schedule=[{time:'17:30',title:'Paris Included Dinner'}];
  context.decemberFixture={bundled,config};
  const migrated=vm.runInContext(`(() => {const {bundled,config}=decemberFixture;const day=JSON.parse(JSON.stringify(bundled));applyDayContent(day,config);applyDecemberScheduleUpdates(day,config,bundled);return day;})()`,context);
  if(number===2) assert.ok(migrated.schedule.some(s=>s.time==='14:15'&&s.title==='Depart St. Goar'));
  if(number===4) assert.ok(migrated.schedule.find(s=>s.title.includes('Falciani')).meetingPoint.mapsUrl.includes('San+Marco+353'));
  if(number===10) assert.ok(!migrated.schedule.some(s=>/cabaret/i.test(s.title)));
  if(number===11) assert.ok(migrated.schedule.some(s=>s.time==='08:00')&&!migrated.schedule.some(s=>/Included Dinner/.test(s.title)));
  config.scheduleRevision='20261221-paris';config.schedule=[{time:'09:00',title:'Later admin update'}];
  const newer=vm.runInContext(`(() => {const {bundled,config}=decemberFixture;const day=JSON.parse(JSON.stringify(bundled));applyDayContent(day,config);applyDecemberScheduleUpdates(day,config,bundled);return day;})()`,context);
  assert.equal(newer.schedule[0].title,'Later admin update');
}
for (let number=1;number<=4;number++) {
  context.checkDay=days[number-1];
  assert.ok(!vm.runInContext('renderTodayImportantActions(checkDay)',context).includes('Complete Form'));
}
assert.ok(days[9].guest.heroImage.endsWith('paris-01.jpg'));
assert.ok(days[10].guest.heroImage.endsWith('paris-03.jpg'));
assert.ok(days[11].guest.heroImage.endsWith('heading-home.jpg'));
console.log('PASS: December schedules migrate old admin content, preserve later edits, remove Days 1–4 transfer prompt and use the requested heroes.');

// Guest conversations run oldest to newest regardless of media type or identical timestamps.
vm.runInContext("ADMIN_MODE=false;activeTab='announcements';announcementState.loaded=true;announcementState.items=[{id:103,title:'Latest link',body:'https://example.com/form',created:'2026-12-21T12:00:00Z'},{id:102,title:'Second photo',body:'',photo:'./api.php?action=announcementPhoto&id=102',created:'2026-12-21T12:00:00Z'},{id:101,title:'First message',body:'Welcome',created:'2026-12-21T11:00:00Z'}];renderApp()",context);
assert.deepEqual([...document.querySelectorAll('#ann-feed .ann-card h2')].map(el=>el.textContent),['First message','Second photo','Latest link']);
vm.runInContext("announcementState.items.unshift({id:104,title:'New arrival',body:'Hello',created:'2026-12-21T12:01:00Z'});syncAnnouncementView()",context);
assert.equal([...document.querySelectorAll('#ann-feed .ann-card h2')].at(-1).textContent,'New arrival');
assert.equal(vm.runInContext('announcementState.items[0].id',context),104,'Guest rendering does not mutate admin feed order');
vm.runInContext('ADMIN_MODE=true;renderApp()',context);
assert.equal(document.querySelector('#ann-feed .ann-card h2').textContent,'New arrival','Admin keeps newest first');
console.log('PASS: guest announcement messages, photos and links append in publication order; admin ordering preserved.');

at('2026-12-25T22:59:59Z');
assert.equal(vm.runInContext('colosseumTicketsUnlocked()',context),false);
assert.ok(vm.runInContext('dayTimelineExtraHtml(dayByNumber(6),{time:"12:45",title:"Arrival for entrance to Colosseum visit"})',context).includes('Colosseum Tickets Locked'));
assert.ok(vm.runInContext('renderItineraryDays()',context).includes('Colosseum Tickets Locked'));
at('2026-12-25T23:00:00Z');
assert.equal(vm.runInContext('colosseumTicketsUnlocked()',context),true);
assert.ok(vm.runInContext('dayTimelineExtraHtml(dayByNumber(6),{time:"12:45",title:"Arrival for entrance to Colosseum visit"})',context).includes('./colosseum-tickets.html'));
context.Date=RealDate;
console.log('PASS: Day 6 Today and Itinerary ticket cards; exact Day 5 Italy-time release.');

// Landing follows unread messages, handles delayed notification fetches and returns to caught-up.
vm.runInContext("ADMIN_MODE=false;activeTab='announcements';announcementSeen.clear();announcementState.loaded=true;announcementState.items=[{id:103,body:'new'},{id:102,body:'photo'},{id:101,body:'old'}];announcementSeen.add(101);renderApp()",context);
assert.equal(vm.runInContext('announcementLandingTarget().id',context),103);
const announcementScreen=document.getElementById('scr-announcements');
announcementScreen.scrollTop=0;
Object.defineProperty(announcementScreen,'scrollHeight',{value:1600,configurable:true});
announcementScreen.getBoundingClientRect=()=>({top:0});
for (const edge of announcementScreen.querySelectorAll('[data-ann-edge="start"]')) edge.getBoundingClientRect=()=>({top:Number(edge.dataset.annId)*10-announcementScreen.scrollTop});
context.requestAnimationFrame=callback=>callback();
vm.runInContext('requestAnnouncementLanding();positionAnnouncementView()',context);
assert.equal(announcementScreen.scrollTop,1014,'Open newest message even when older messages are unread');
vm.runInContext('requestAnnouncementLanding(103);positionAnnouncementView()',context);
assert.equal(announcementScreen.scrollTop,1014,'Notification opens its specific unread message');
vm.runInContext('requestAnnouncementLanding(104);positionAnnouncementView()',context);
assert.equal(vm.runInContext('announcementLandingPending',context),true,'Wait for a notification message not yet fetched');
vm.runInContext('announcementSeen.add(102);announcementSeen.add(103);requestAnnouncementLanding();positionAnnouncementView()',context);
assert.equal(announcementScreen.scrollTop,1600,'Returning after reading opens caught-up at bottom');
announcementScreen.scrollTop=300;
vm.runInContext('syncAnnouncementView()',context);
assert.equal(announcementScreen.scrollTop,300,'Unchanged refresh allows browsing older messages');
vm.runInContext('ADMIN_MODE=true;requestAnnouncementLanding();positionAnnouncementView()',context);
assert.equal(announcementScreen.scrollTop,300,'Admin view does not auto-scroll');
context.requestAnimationFrame=()=>{};
console.log('PASS: unread and notification landing, delayed fetch, caught-up bottom and free browsing.');

assert.ok(vm.runInContext('dayTimelineExtraHtml({number:3},{time:"18:20",title:"Meet for included dinner in a local restaurant"})',context).includes('Christmas Eve dinner'));
assert.ok(vm.runInContext('dayTimelineExtraHtml({number:4},{time:"18:00",title:"Meet for Christmas dinner - Restaurant Falciani"})',context).includes('Christmas Day dinner'));
assert.ok(!vm.runInContext('dayTimelineExtraHtml({number:3},{time:"07:00",title:"Breakfast"})',context).includes('christmas-menu'));
context.dinnerFixture=[{name:'René Example',starter:'Soup',main:'Chicken',dessert:'Cake'},{name:'Other Guest',starter:'Salad',main:'Vegetables',dessert:'Fruit'}];
const dinnerMarkup=vm.runInContext('christmasDinnerResults(dinnerFixture,3,"rene")',context);
assert.ok(dinnerMarkup.includes('René Example')&&!dinnerMarkup.includes('Other Guest'));
assert.ok(dinnerMarkup.includes('Soup')&&dinnerMarkup.includes('Chicken')&&dinnerMarkup.includes('Cake')&&dinnerMarkup.includes('screenshot'));
assert.ok(vm.runInContext('christmasDinnerResults(dinnerFixture,3,"Nobody")',context).includes('No matching name'));
assert.ok(vm.runInContext('christmasDinnerResults([{name:"<script>",menu:"MEAT"}],4)',context).includes('&lt;script&gt;'));
console.log('PASS: Christmas dinner placement, course display, accent-insensitive search and safe guest names.');

vm.runInContext("ADMIN_MODE=false;activeTab='announcements';announcementSeen.clear();announcementState.items=[{id:101},{id:102},{id:103}];markAnnouncementSeen(103)",context);
assert.equal(vm.runInContext('announcementUnread()',context),0,'Reading newest message completes the conversation');
assert.equal(vm.runInContext('announcementLandingTarget()',context),null,'Return to caught-up after newest read');
vm.runInContext('announcementState.items.push({id:104})',context);
assert.equal(vm.runInContext('announcementLandingTarget().id',context),104,'Next new message opens next time');
const dinnerItinerary=vm.runInContext('renderItineraryDays()',context);
assert.ok(dinnerItinerary.includes('data-dinner-day="3"')&&dinnerItinerary.includes('data-dinner-day="4"'),'Both menu lookups accessible in Itinerary');
console.log('PASS: latest-message conversation completion and both itinerary dinner lookups.');

for(const [day,view] of [[5,'default'],[5,'itinerary'],[6,'itinerary']]) {
 assert.ok(vm.runInContext(`dayLinksAndDocumentsSection(dayByNumber(${day}),"${view}")`,context).includes('https://trafalgarmenu.fillout.com/t/fbGeWTAKJbus'));
}
assert.ok(!vm.runInContext('dayLinksAndDocumentsSection(dayByNumber(6))',context).includes('fbGeWTAKJbus'));
vm.runInContext('dayResourceCache.set(dayResourceLinksKey(5),JSON.stringify({items:[{url:"https://example.com/existing",title:"Existing admin link"}]}))',context);
const parisResources=vm.runInContext('dayLinksAndDocumentsSection(dayByNumber(5))',context);
assert.ok(parisResources.includes('Existing admin link')&&parisResources.includes('fbGeWTAKJbus'));
console.log('PASS: Paris dinner form in Today Day 5 and Itinerary Days 5/6, preserving admin links.');

assert.ok(vm.runInContext('dayTimelineExtraHtml({number:9},{time:"15:15",title:"Return to hotel - Free afternoon and evening"})',context).includes('data-dinner-day="10"'));
assert.ok(vm.runInContext('dayTimelineExtraHtml({number:10},{time:"18:00",title:"Paris included dinner at a local restaurant"})',context).includes('Paris dinner choices'));
assert.ok(!vm.runInContext('dayTimelineExtraHtml({number:9},{time:"11:10",title:"Return to hotel"})',context).includes('christmas-menu'));
const parisMenu=vm.runInContext('christmasDinnerResults([{name:"Example Guest",starter:"No starter please",main:"Risotto",dessert:"Profiteroles"}],10)',context);
assert.ok(parisMenu.includes('No starter please')&&parisMenu.includes('Risotto')&&parisMenu.includes('Profiteroles')&&parisMenu.includes('screenshot'));
const parisItinerary=vm.runInContext('renderItineraryDays()',context);
assert.equal((parisItinerary.match(/data-dinner-day="10"/g)||[]).length,1);
assert.ok(!parisItinerary.includes('Your Moulin Rouge menu choices'));
