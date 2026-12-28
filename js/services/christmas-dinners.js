// Guest menu lookup. Operational selections are served separately, never bundled in Git.
const christmasDinnerCache = new Map();
function christmasDinnerInfo(day) {
  if (Number(day) === 10) return {title:'Paris dinner choices',date:'31 December 2026 · Paris',time:'18:00'};
  return Number(day) === 3 ? {title:'Christmas Eve dinner',date:'24 December 2026 · Innsbruck',time:'18:20'} : {title:'Christmas Day dinner',date:'25 December 2026 · Venice',time:'18:00'};
}
function christmasDinnerCard(day) {
  if (![3,4,10].includes(Number(day))) return '';
  const info=christmasDinnerInfo(day);
  return `<details class="christmas-menu" data-dinner-day="${day}" ontoggle="if(this.open)loadChristmasDinner(this)">
    <summary><span>🍽️ ${escapeHtml(info.title)}<small>Find your name · View your menu choices</small></span></summary>
    <div class="christmas-menu-content"><p>Search or tap your name to see what you chose. Take a screenshot of your menu to keep it on your phone.</p>
      <label>Find your name<input type="search" placeholder="Type your first name or surname" autocomplete="off" oninput="filterChristmasDinner(this)"></label>
      <div class="christmas-menu-results" aria-live="polite">Loading menu choices…</div>
      <p class="christmas-menu-help">Name missing or something incorrect? Please speak to Brendon.</p>
    </div></details>`;
}
function christmasDinnerResults(choices,day,query='') {
  const normalise=value=>String(value).normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  const tokens=normalise(query).trim().split(/\s+/).filter(Boolean);
  const matches=choices.filter(row=>tokens.every(token=>normalise(row.name).includes(token)));
  const info=christmasDinnerInfo(day);
  if(!matches.length) return '<p>No matching name. Try your first name or surname, or ask Brendon.</p>';
  return matches.map(row=>`<details class="christmas-menu-person"><summary>${escapeHtml(row.name)}</summary><div class="christmas-menu-selection">
    <p class="christmas-menu-date">${escapeHtml(info.date)}</p><h3>${escapeHtml(row.name)}</h3><p>${escapeHtml(info.title)} · ${info.time}</p>
    <dl>${(Number(day)!==4?[['Starter',row.starter],['Main course',row.main],['Dessert',row.dessert]]:[['Your chosen menu',row.menu]]).map(([label,value])=>`<dt>${label}</dt><dd>${escapeHtml(value||'No selection recorded')}</dd>`).join('')}</dl>
    <p class="christmas-menu-save">📱 Take a screenshot to save your choices.</p>
    </div></details>`).join('');
}
async function loadChristmasDinner(panel) {
  if(panel.dataset.loaded==='yes'||panel.dataset.loading==='yes')return;
  const day=Number(panel.dataset.dinnerDay), results=panel.querySelector('.christmas-menu-results');
  panel.dataset.loading='yes';results.textContent='Loading menu choices…';
  try {
    if(!christmasDinnerCache.has(day)) {
      const response=await fetch(`./api.php?action=christmasDinnerChoices&day=${day}`,{cache:'no-store'});
      if(!response.ok)throw new Error('Unavailable');
      const data=await response.json();if(!Array.isArray(data.choices))throw new Error('Unavailable');
      christmasDinnerCache.set(day,data.choices);
    }
    panel.dataset.loaded='yes';
    results.innerHTML=christmasDinnerResults(christmasDinnerCache.get(day),day,panel.querySelector('input').value);
  } catch {
    results.innerHTML='<p>Connect to the internet to load your menu choices.</p><button type="button" onclick="loadChristmasDinner(this.closest(\'.christmas-menu\'))">Try again</button>';
  } finally {panel.dataset.loading='no';}
}
function filterChristmasDinner(input) {
  const panel=input.closest('.christmas-menu'),day=Number(panel.dataset.dinnerDay);
  if(christmasDinnerCache.has(day))panel.querySelector('.christmas-menu-results').innerHTML=christmasDinnerResults(christmasDinnerCache.get(day),day,input.value);
}
