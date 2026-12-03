const repository = 'https://api.github.com/repos/Solidus904/cash-forecast-data';
const tokenKey = 'cash-forecast:device-token:v1';
const byElementId = id => document.getElementById(id);
const form = byElementId('github-connect-form');
const tokenInput = byElementId('github-token');
const status = byElementId('github-connect-status');

function request(token,url,options = {}) {
  return fetch(url,{...options,cache:'no-store',credentials:'omit',redirect:'error',referrerPolicy:'no-referrer',headers:{
    Accept:'application/vnd.github+json',Authorization:`Bearer ${token}`,...options.headers
  }});
}

async function requirePrivate(token) {
  const result = await request(token,repository);
  if (!result.ok) throw Error('GitHub could not open the private data repository. Check the token and its repository access.');
  const meta = await result.json();
  if (meta.private !== true) throw Error('Set the data repository to Private before opening the tracker.');
  return meta.default_branch;
}

function encode(value) {
  const bytes = new TextEncoder().encode(JSON.stringify(value)+'\n');
  if (bytes.length > 950000) throw Error('The tracker has reached its GitHub file size limit.');
  let binary = '';
  for (let i=0; i<bytes.length; i+=16384) binary += String.fromCharCode(...bytes.subarray(i,i+16384));
  return btoa(binary);
}

function saveFailure(response) {
  if (response.status === 401 || response.status === 403) return Error('GitHub refused this save. Check that your token is current and has Contents: Read and write.');
  return Error(`GitHub could not save the payment log (${response.status}). Try again.`);
}

async function connect(token) {
  const branch = await requirePrivate(token);
  const fileUrl = `${repository}/contents/data.json`;
  const readUrl = `${fileUrl}?ref=${encodeURIComponent(branch)}`;
  const response = await request(token,readUrl);
  if (!response.ok) throw Error('Could not open data.json in the private repository. Check the token’s Contents permission.');
  const file = await response.json();
  const record = JSON.parse(new TextDecoder().decode(Uint8Array.from(atob(file.content.replace(/\s/g,'')),c=>c.charCodeAt(0))));
  if (record.version !== 1 || !Array.isArray(record.setup?.forecast?.transactions) || !Array.isArray(record.setup?.seeds)) throw Error('The tracker’s data file is invalid.');
  let sha = file.sha;
  return {record,sync:{async save(progress){
    await requirePrivate(token);
    const update = await request(token,fileUrl,{method:'PUT',headers:{'Content-Type':'application/json'},body:JSON.stringify({
      message:'Update tracker progress',content:encode({...record,progress}),sha,branch
    })});
    if (update.status === 409 || update.status === 422) {
      const current = await request(token,readUrl);
      if (current.ok && (await current.json()).sha !== sha) {
        const error = Error('Progress changed on another device.');
        error.kind = 'conflict';
        throw error;
      }
    }
    if (!update.ok) throw saveFailure(update);
    sha = (await update.json()).content.sha;
  }}};
}

async function openTracker(token,remember) {
  const button = byElementId('github-connect-button');
  button.disabled = true;
  status.textContent = 'Opening your private tracker…';
  try {
    if (!/^github_pat_[A-Za-z0-9_]+$/.test(token)) throw Error('Enter a fine-grained GitHub personal access token.');
    const {record,sync} = await connect(token);
    startTracker(record,sync);
    let remembered = false;
    try {
      if (remember) {localStorage.setItem(tokenKey,token); remembered = true;}
      else localStorage.removeItem(tokenKey);
    } catch { /* The tracker still works for this visit. */ }
    tokenInput.value = '';
    byElementId('github-connect').hidden = true;
    byElementId('tracker-app').hidden = false;
    byElementId('github-session').hidden = false;
    if (remember && !remembered) byElementId('github-disconnect').textContent = 'Disconnect (token remembered for this visit only)';
    window.dispatchEvent(new Event('resize'));
  } catch(error) {
    status.textContent = error.message;
  } finally { button.disabled = false; }
}

form.addEventListener('submit',event=>{
  event.preventDefault();
  void openTracker(tokenInput.value.trim(),byElementId('github-remember').checked);
});
byElementId('github-disconnect').addEventListener('click',()=>{
  try {localStorage.removeItem(tokenKey);} catch { /* No saved token. */ }
  location.reload();
});
try {
  const stored = localStorage.getItem(tokenKey);
  if (stored) void openTracker(stored,true);
} catch { /* Offer a fresh launch when the browser blocks storage. */ }

function startTracker({setup:initialSetup,progress:initialProgress},githubSync) {


const get = id => document.getElementById(id);
const data = initialSetup.forecast;
const balance = get('balance'), asOf = get('as-of'), cutoff = get('cutoff');
const money = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD'});
const shortDate = new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric', timeZone:'UTC'});
const longDate = new Intl.DateTimeFormat('en-US', {month:'short', day:'numeric', year:'numeric', timeZone:'UTC'});
const wholeMoney = new Intl.NumberFormat('en-US', {style:'currency', currency:'USD', maximumFractionDigits:0});
const ms = date => Date.parse(date + 'T00:00:00Z');
const cash = cents => money.format(cents / 100);
const pretty = (date, format = shortDate) => format.format(ms(date));
const localDate = () => {
  const now = new Date();
  return [now.getFullYear(), now.getMonth() + 1, now.getDate()].map(part => String(part).padStart(2,'0')).join('-');
};
let lastToday = localDate(), followsToday = true, expanded = false, latest = null;
asOf.value = lastToday;

function parseBalance(input) {
  const raw = input.trim();
  if (!raw) return null;
  const value = raw.replace(/\s+/g, '').replace(/^(-?)\$/, '$1');
  if (!/^-?(?:(?:\d+|\d{1,3}(?:,\d{3})+)(?:\.\d{0,2})?|\.\d{1,2})$/.test(value)) return NaN;
  const cents = Math.round(Number(value.replaceAll(',', '')) * 100);
  return Number.isSafeInteger(cents) && Math.abs(cents) <= 999999999999 ? cents : NaN;
}

function setMoney(id, value) {
  const field = get(id);
  field.textContent = value === null ? '—' : cash(value);
  field.classList.toggle('negative', value < 0);
}

function render() {
  const date = asOf.value;
  const validDate = Boolean(date && date >= data.start && date <= data.end);
  const entered = parseBalance(balance.value);
  const invalidBalance = Number.isNaN(entered);
  balance.setAttribute('aria-invalid', String(invalidBalance));
  asOf.setAttribute('aria-invalid', String(!validDate));
  get('balance-error').hidden = !invalidBalance;
  get('balance-error').textContent = invalidBalance ? 'Enter a dollar amount with up to two decimal places, such as 1250.50.' : '';
  get('date-error').hidden = validDate;
  get('date-error').textContent = validDate ? '' : `Choose a balance date from ${pretty(data.start, longDate)} through ${pretty(data.end, longDate)}.`;
  const opening = validDate && !invalidBalance ? entered : null;
  const scope = validDate ? data.transactions.filter(t => (t[0] > date || (t[0] === date && cutoff.value === 'before')) && (window.debtTransactionIncluded?.(t) ?? true)) : [];
  const totals = {income:0, bill:0, weekly:0};
  let running = opening;
  let firstNegative = opening < 0 ? {date, balance:opening} : null;
  let low = opening === null ? null : {date, balance:opening};
  const entries = scope.map(([projected, nominal, name, type, amount]) => {
    totals[type] += amount;
    if (running !== null) {
      running += amount;
      if (running < low.balance) low = {date:projected, balance:running};
      if (running < 0 && firstNegative === null) firstNegative = {date:projected, balance:running};
    }
    return {projected, nominal, name, type, amount, running};
  });
  const net = totals.income + totals.bill + totals.weekly;
  latest = {date, opening, entries, low, running};
  setMoney('ending', running);
  setMoney('lowest', low ? low.balance : null);
  get('low-date').textContent = low ? pretty(low.date, longDate) : 'Enter a balance';
  setMoney('shortfall', firstNegative ? firstNegative.balance : null);
  if (opening !== null && !firstNegative) get('shortfall').textContent = 'None';
  get('shortfall-detail').textContent = firstNegative ? pretty(firstNegative.date, longDate) : opening === null ? 'Enter a balance' : `Through ${pretty(data.end,longDate)}`;
  setMoney('income', validDate ? totals.income : null);
  setMoney('bills', validDate ? -totals.bill : null);
  setMoney('weekly', validDate ? -totals.weekly : null);
  setMoney('net', validDate ? net : null);
  get('range').textContent = validDate ? `${pretty(date, longDate)} to ${pretty(data.end,longDate)}` : `Through ${pretty(data.end,longDate)}`;
  const weeks = entries.filter(t => t.type === 'weekly').length;
  get('count').textContent = validDate ? `${weeks} ${weeks === 1 ? 'weekly withdrawal' : 'weekly withdrawals'} remaining` : '';
  drawChart();
  renderTable();
}

function renderTable() {
  const {entries} = latest;
  const body = get('rows');
  const fragment = document.createDocumentFragment();
  const shown = expanded ? entries : entries.slice(0, 8);
  for (const entry of shown) {
    const tr = document.createElement('tr');
    const columns = [pretty(entry.projected, longDate), entry.name, cash(entry.amount), entry.running === null ? '—' : cash(entry.running)];
    for (const [i, text] of columns.entries()) {
      const td = document.createElement('td');
      td.textContent = text;
      if (i === 0) td.classList.add('date');
      if (i === 1) {
        const compactDate = document.createElement('small');
        compactDate.className = 'date-mobile';
        compactDate.textContent = columns[0];
        td.prepend(compactDate);
      }
      if (i === 1 && entry.nominal !== entry.projected) {
        const note = document.createElement('small');
        note.style.color = 'var(--muted)';
        note.style.display = 'block';
        note.textContent = `Moved from ${pretty(entry.nominal)}`;
        td.append(note);
      }
      if (i >= 2) td.classList.add('amount');
      if (i === 2 && entry.amount > 0) td.classList.add('income');
      if (i === 3 && entry.running < 0) td.classList.add('negative');
      tr.append(td);
    }
    fragment.append(tr);
  }
  body.replaceChildren(fragment);
  get('table-wrap').hidden = !entries.length;
  get('table-caption').textContent = entries.length ? `Showing ${shown.length} of ${entries.length} scheduled transactions` : get('date-error').hidden ? 'No scheduled transactions remain after this cutoff.' : 'Choose a date within the forecast period.';
  const button = get('expand');
  button.hidden = entries.length <= 8;
  button.textContent = expanded ? 'Show next 8' : 'Show full schedule';
  button.setAttribute('aria-expanded', String(expanded));
}

function drawChart() {
  const chart = get('chart'), empty = get('chart-empty');
  if (!latest || latest.opening === null) {
    empty.hidden = false; chart.hidden = true;
    empty.textContent = get('date-error').hidden ? 'Enter your checking balance to see the forecast.' : 'Choose a date within the forecast period.';
    return;
  }
  empty.hidden = true; chart.hidden = false;
  const {date, opening, entries, low, running} = latest;
  const points = [[date, opening], ...entries.map(t => [t.projected, t.running]), [data.end, running]];
  const balances = points.map(p => p[1]);
  const min = Math.min(...balances, 0), max = Math.max(...balances, 0);
  const rawStep = Math.max((max - min) / 4, 1000);
  const scale = 10 ** Math.floor(Math.log10(rawStep));
  const step = scale * ([1, 2, 2.5, 5, 10].find(n => n * scale >= rawStep) || 10);
  const bottom = Math.floor(min / step) * step;
  const top = Math.max(Math.ceil(max / step) * step, bottom + step);
  const width = get('chart-wrap').clientWidth, height = get('chart-wrap').clientHeight;
  const tickLabels = Array.from({length:Math.round((top-bottom)/step)+1}, (_, index) => bottom + index*step);
  const formatAxis = cents => Math.abs(cents) >= 100000 ? `${cents < 0 ? '−' : ''}$${+(Math.abs(cents)/100000).toPrecision(3)}k` : wholeMoney.format(cents/100);
  const left = Math.max(36, ...tickLabels.map(t => formatAxis(t).length * 7 + 9));
  const right = width - 8, base = height - 26;
  const first = ms(date), last = ms(data.end);
  const x = time => first === last ? (left + right)/2 : left + (time-first)/(last-first)*(right-left);
  const y = value => base - (value-bottom)/(top-bottom)*(base-9);
  const add = (tag, attributes, label) => {
    const node = document.createElementNS('http://www.w3.org/2000/svg',tag);
    for (const [name,value] of Object.entries(attributes)) node.setAttribute(name,value);
    if (label) node.textContent = label;
    chart.append(node);
  };
  chart.replaceChildren();
  chart.setAttribute('viewBox', `0 0 ${width} ${height}`);
  chart.setAttribute('aria-label', `Projected cash from ${cash(opening)} to ${cash(running)}, with a low of ${cash(low.balance)} on ${pretty(low.date,longDate)}`);
  for (const tick of tickLabels) {
    add('line',{x1:left,y1:y(tick),x2:right,y2:y(tick),class:tick === 0 ? 'zero-line' : 'axis-line'});
    add('text',{x:left-5,y:y(tick)+4,'text-anchor':'end',class:'axis'},formatAxis(tick));
  }
  const count = first === last ? 1 : Math.min(width < 430 ? 3 : 5, Math.floor((last-first)/86400000)+1);
  for (let i = 0; i < count; i++) {
    const time = count === 1 ? first : first + (last-first) * i/(count-1);
    const label = shortDate.format(time);
    add('text',{x:x(time),y:height-6,'text-anchor':count === 1 ? 'middle' : i === 0 ? 'start' : i === count-1 ? 'end' : 'middle',class:'axis'},label);
  }
  let path = `M${x(ms(points[0][0]))},${y(points[0][1])}`;
  for (const [day, value] of points.slice(1)) path += `H${x(ms(day))}V${y(value)}`;
  add('path',{d:path,class:'line'});
  add('circle',{cx:x(ms(low.date)),cy:y(low.balance),r:4.5,class:'low-mark'});
}

function useToday() {
  const today = localDate();
  if (asOf.value !== today) balance.value = '';
  followsToday = true;
  lastToday = today;
  asOf.value = today;
  render();
}

function checkDateChange() {
  if (followsToday && localDate() !== lastToday) useToday();
}

balance.addEventListener('input',render);
asOf.addEventListener('change',() => {followsToday = false; expanded = false; render();});
cutoff.addEventListener('change',render);
get('today').addEventListener('click',useToday);
get('expand').addEventListener('click',() => {expanded = !expanded; renderTable();});
new ResizeObserver(drawChart).observe(get('chart-wrap'));
window.addEventListener('focus',checkDateChange);
document.addEventListener('visibilitychange',checkDateChange);
setInterval(checkDateChange, 15000);
render();

const monthLabelForHeader = new Intl.DateTimeFormat('en-US',{month:'long',year:'numeric',timeZone:'UTC'});
get('forecast-end').textContent = pretty(data.end,longDate);
document.querySelector('.period').textContent = `${pretty(data.start,monthLabelForHeader)} – ${pretty(data.end,monthLabelForHeader)}`;

(() => {
  'use strict';
  const seeds = initialSetup.seeds.map(([id, name, principal, minimum, apr, payee]) => ({id, name, principal, minimum, apr, payee}));
  const dayMs = 86400000;
  const maxMoney = 999999999;
  const modelStart = initialSetup.debtStart || data.start;
  const seedMap = new Map(seeds.map(d => [d.id, d]));
  const budgetBills = new Map(data.transactions.filter(t => t[3] === 'bill').map(t => [t[2], -t[4]]));
  const billSchedules = new Map();
  for (const [projected,nominal,name,kind] of data.transactions) {
    if (kind !== 'bill') continue;
    if (!billSchedules.has(name)) billSchedules.set(name,{due:Number(nominal.slice(-2)),dates:new Map()});
    billSchedules.get(name).dates.set(nominal.slice(0,7),ms(projected));
  }
  const frontLoaded = 'vystar-loan';
  const emptyState = () => ({version:2, start:modelStart, goal:30000, inputs:Object.fromEntries(seeds.map(d => [d.id,{principal:d.principal, minimum:d.minimum, apr:d.apr}])), payments:[], confirmed:{}});
  const byId = id => ({...seedMap.get(id), ...saved.inputs[id]});
  const dateString = timestamp => new Date(timestamp).toISOString().slice(0,10);
  const dollarsInput = cents => cents === null ? '' : (cents / 100).toFixed(2);
  const dayIsValid = value => typeof value === 'string' && /^20\d{2}-\d{2}-\d{2}$/.test(value) && Number.isFinite(ms(value)) && dateString(ms(value)) === value;
  const nonnegative = (value, max) => Number.isInteger(value) && value >= 0 && value <= max;
  const optionalNumber = (value, max) => value === null || nonnegative(value,max);
  const isObject = value => value !== null && typeof value === 'object' && !Array.isArray(value);
  const newId = () => globalThis.crypto?.randomUUID?.() || `${Date.now()}-${Math.random().toString(36).slice(2)}`;

  function parseBackup(candidate) {
    if (!isObject(candidate) || ![1,2].includes(candidate.version) || !dayIsValid(candidate.start) || !nonnegative(candidate.goal,maxMoney) || candidate.goal === 0 || !isObject(candidate.inputs) || !isObject(candidate.confirmed) || !Array.isArray(candidate.payments) || candidate.payments.length > 10000) throw Error('This is not a valid debt payoff backup.');
    const normalized = {...emptyState(), start:candidate.start, goal:candidate.goal};
    for (const {id} of seeds) {
      const d = candidate.inputs[id];
      if (!isObject(d) || !optionalNumber(d.principal,maxMoney) || !optionalNumber(d.minimum,maxMoney) || !optionalNumber(d.apr,10000)) throw Error('The backup contains invalid debt inputs.');
      normalized.inputs[id] = {principal:d.principal, minimum:d.minimum, apr:id === frontLoaded ? 0 : d.apr};
    }
    for (const [id, date] of Object.entries(candidate.confirmed)) {
      if (candidate.version === 1 && id === 'affirm') continue;
      if (!seedMap.has(id) || !normalized.inputs[id].principal || !dayIsValid(date) || date < normalized.start) throw Error('The backup contains an invalid payoff date.');
      normalized.confirmed[id] = date;
    }
    const paymentIds = new Set();
    for (const p of candidate.payments) {
      if (candidate.version === 1 && p?.debt === 'affirm') continue;
      if (!isObject(p) || typeof p.id !== 'string' || p.id.length > 80 || paymentIds.has(p.id) || !seedMap.has(p.debt) || !normalized.inputs[p.debt].principal || !dayIsValid(p.date) || p.date < normalized.start || (normalized.confirmed[p.debt] && p.date > normalized.confirmed[p.debt]) || !nonnegative(p.amount,maxMoney) || p.amount === 0) throw Error('The backup contains an invalid payment.');
      paymentIds.add(p.id);
      normalized.payments.push({id:p.id,debt:p.debt,date:p.date,amount:p.amount});
    }
    return normalized;
  }

  let saved = initialProgress ? parseBackup(initialProgress) : emptyState();
  let pending = false;
  let saving = false;
  let conflict = false;
  let storageNote = 'Your debt log and settings autosave to your private GitHub repository.';
  let editing = null;
  let debtToday = localDate();
  let currentRows = [];

  function syncStatus(message) {
    storageNote = message;
    get('debt-storage').textContent = message;
    get('debt-sync-inline').textContent = message;
    get('debt-sync-retry').hidden = saving || !pending || conflict;
  }

  async function saveChanges() {
    if (saving || conflict) return;
    saving = true;
    try {
      while (pending) {
        pending = false;
        syncStatus('Saving changes…');
        await githubSync.save(saved);
      }
      syncStatus('Saved to your private GitHub repository.');
    } catch (error) {
      pending = true;
      saving = false;
      conflict = error.kind === 'conflict';
      syncStatus(conflict ? 'Another device has newer progress. Export your unsaved log before reloading.' : `${error.message} Export a backup before closing if the save still fails.`);
    } finally {
      saving = false;
      get('debt-sync-retry').hidden = !pending || conflict;
    }
  }

  function commit(next) {
    saved = next;
    pending = true;
    refreshDebt(undefined,true);
    render();
    if (conflict) syncStatus('Export a backup before reloading. Another tab or device has newer saved progress.');
    else void saveChanges();
  }

  get('debt-sync-retry').addEventListener('click',saveChanges);

  function minimumDate(start, months) {
    const date = new Date(ms(start));
    const month = date.getUTCMonth() + months;
    const lastDay = new Date(Date.UTC(date.getUTCFullYear(),month+1,0)).getUTCDate();
    return Date.UTC(date.getUTCFullYear(),month,Math.min(date.getUTCDate(),lastDay));
  }

  function* debtMinimumDates(debt,start,limit) {
    if (!debt.minimum) return;
    const schedule = billSchedules.get(debt.payee);
    const cutoff = ms(start);
    for (let month = schedule ? 0 : 1; ; month++) {
      const anchor = new Date(minimumDate(start,month));
      let day = Number(anchor);
      if (schedule) {
        const monthKey = dateString(day).slice(0,7);
        const planned = schedule.dates.get(monthKey);
        if (planned !== undefined) day = planned;
        else {
          const year = anchor.getUTCFullYear(), m = anchor.getUTCMonth();
          const end = new Date(Date.UTC(year,m+1,0)).getUTCDate();
          day = Date.UTC(year,m,Math.min(schedule.due,end));
          const weekday = new Date(day).getUTCDay();
          if (weekday === 0 || weekday === 6) day -= (weekday === 0 ? 2 : 1)*dayMs;
        }
      }
      if (day > limit) return;
      // The starting balance is the snapshot after activity on its date.
      if (day > cutoff) yield day;
    }
  }

  function projectPayoffs(start, weeklyExtra, debts, asOf, payments, confirmed) {
    const first = ms(start);
    const today = Math.max(first,ms(asOf));
    const limit = minimumDate(dateString(today),120);
    const rows = debts.filter(d => d.principal > 0).sort((a,b) => a.principal-b.principal).map(debt => {
      const minimums = debtMinimumDates(debt,start,limit);
      return {...debt, balance:debt.principal, dailyRate:(debt.apr || 0)/10000/365, extraStart:null, payoff:null, minimums, nextMinimum:minimums.next().value};
    });
    const rowById = new Map(rows.map(row => [row.id,row]));
    const loggedByDate = new Map();
    for (const entry of payments) {
      if (entry.date > asOf) continue;
      const day = ms(entry.date);
      if (!loggedByDate.has(day)) loggedByDate.set(day,[]);
      loggedByDate.get(day).push(entry);
    }
    const frames = [];
    if (!rows.length) return {first, last:first, rows, frames};
    let nextExtra = today + (7-new Date(today).getUTCDay())*dayMs;
    const firstWeekMonday = dateString(nextExtra-6*dayMs);
    // Credit payments already logged in the week of the next projected Sunday.
    let nextWeeklyAmount = Math.max(0,weeklyExtra-payments.filter(p => p.date >= firstWeekMonday && p.date <= asOf).reduce((sum,p) => sum+p.amount,0));
    const reduce = (debt, amount, day) => {
      const applied = Math.min(debt.balance,amount);
      debt.balance -= applied;
      if (debt.balance <= 0.5) {
        debt.balance = 0;
        debt.payoff = day;
      }
      return applied;
    };
    for (let day=first; day<=limit; day+=dayMs) {
      for (const debt of rows) {
        if (debt.payoff) continue;
        if (day > first) debt.balance *= 1+debt.dailyRate;
        if (day === debt.nextMinimum) {
          reduce(debt,debt.minimum,day);
          debt.nextMinimum = debt.minimums.next().value;
        }
      }
      for (const entry of loggedByDate.get(day) || []) {
        const debt = rowById.get(entry.debt);
        if (!debt || debt.payoff) continue;
        debt.extraStart ??= day;
        reduce(debt,entry.amount,day);
      }
      // Existing confirmations from earlier versions still take effect on their saved dates.
      for (const debt of rows) if (!debt.payoff && confirmed[debt.id] && ms(confirmed[debt.id]) === day && day <= today) reduce(debt,debt.balance,day);
      if (day === nextExtra) {
        let available = nextWeeklyAmount;
        for (const debt of rows) {
          if (available <= 0.5) break;
          if (debt.payoff) continue;
          debt.extraStart ??= day;
          available -= reduce(debt,available,day);
        }
        nextExtra += 7*dayMs;
        nextWeeklyAmount = weeklyExtra;
      }
      const allClear = rows.every(debt => debt.payoff !== null);
      const monthEnd = new Date(day+dayMs).getUTCDate() === 1;
      if (day >= today && (day === today || allClear || monthEnd || day === limit)) frames.push({day,balances:rows.map(d => Math.round(d.balance))});
      if (allClear && day >= today) return {first,last:day,rows,frames};
    }
    return {first,last:limit,rows,frames};
  }

  const monthLabel = new Intl.DateTimeFormat('en-US',{month:'short',year:'numeric',timeZone:'UTC'});
  let planProjection;
  let planInputs;

  function refreshTimeline(showToday = false) {
    const signature = JSON.stringify([debtToday,saved.start,saved.goal,saved.inputs,saved.payments,saved.confirmed]);
    const slider = get('timeline-date');
    if (signature === planInputs && !showToday) return;
    if (signature !== planInputs) {
      planInputs = signature;
      planProjection = projectPayoffs(saved.start,saved.goal,seeds.map(d => byId(d.id)),debtToday,saved.payments,saved.confirmed);
    }
    slider.max = Math.max(0,planProjection.frames.length-1);
    slider.value = '0';
    slider.disabled = planProjection.frames.length < 2;
    get('timeline-assumptions').textContent = `Today’s view includes logged extras and minimums assumed paid by their scheduled dates. Future months assume ${cash(saved.goal)} extra every Sunday. Freed minimums return to the budget.`;
    get('timeline-content').hidden = !planProjection.rows.length;
    get('timeline-empty').hidden = Boolean(planProjection.rows.length);
    if (planProjection.rows.length) showTimeline();
  }

  function showTimeline() {
    const {first,last,rows,frames} = planProjection;
    const slider = get('timeline-date');
    const index = Number(slider.value);
    const {day,balances} = frames[index];
    const total = rows.reduce((sum,debt) => sum+debt.principal,0);
    const remaining = balances.reduce((sum,balance) => sum+balance,0);
    const cleared = rows.filter(debt => debt.payoff && debt.payoff <= day);
    const returned = cleared.reduce((sum,debt) => sum+(debt.minimum || 0),0);
    const totalMinimum = rows.reduce((sum,debt) => sum+(debt.minimum || 0),0);
    const paidPercent = Math.max(0,Math.round((total-remaining)/total*100));
    const selectedDate = pretty(dateString(day),longDate);
    const label = index ? selectedDate : `${day === ms(debtToday) ? 'Today' : 'Start'} · ${selectedDate}`;
    slider.setAttribute('aria-valuetext',label);
    get('timeline-view').textContent = label;
    get('timeline-paid').textContent = `${paidPercent}% ${index ? 'projected' : 'estimated'} paid down`;
    get('timeline-paid-bar').value = paidPercent;
    get('timeline-paid-note').textContent = `${cash(remaining)} left · ${cleared.length} of ${rows.length} debts ${index ? 'projected' : 'estimated'} cleared`;
    get('timeline-freed').textContent = `${cash(returned)}/mo ${index ? 'projected' : 'estimated'} freed up`;
    get('timeline-freed-bar').value = totalMinimum ? returned/totalMinimum*100 : 0;
    get('timeline-freed-note').textContent = `${cash(totalMinimum)}/mo once all ${rows.length} debts are cleared`;

    const percent = timestamp => (timestamp-first)/Math.max(1,last-first)*100;
    const tickCount = last === first ? 1 : Math.min(7,Math.max(2,Math.floor((last-first)/(35*dayMs))+1));
    const labels = get('timeline-labels');
    labels.replaceChildren();
    for (let i=0; i<tickCount; i++) {
      const label = document.createElement('span');
      const fraction = tickCount === 1 ? 0 : i/(tickCount-1);
      label.textContent = monthLabel.format(first+(last-first)*fraction);
      label.style.left = `${fraction*100}%`;
      if (i%2 && i !== tickCount-1) label.className = 'minor';
      labels.append(label);
    }
    const container = get('timeline-rows');
    container.replaceChildren();
    for (const [i,debt] of rows.entries()) {
      const element = (tag,className,content) => {
        const el = document.createElement(tag);
        el.className = className;
        if (content) el.textContent = content;
        return el;
      };
      const row = element('div','timeline-row');
      const debtInfo = element('div','timeline-debt');
      const progress = Math.max(0,Math.round((debt.principal-balances[i])/debt.principal*100));
      const progressBar = element('progress','');
      progressBar.max = 100;
      progressBar.value = progress;
      progressBar.setAttribute('aria-label',`${debt.name} projected progress`);
      debtInfo.append(element('div','timeline-name',debt.name),progressBar,element('p','timeline-sub',`${progress}% paid down · ${cash(balances[i])} left`));
      if (debt.id === frontLoaded) debtInfo.append(element('p','timeline-sub','Front-loaded interest'));
      else if (debt.apr === null) debtInfo.append(element('p','timeline-sub','APR unavailable'));
      const end = debt.payoff || last;
      const payoff = debt.payoff ? monthLabel.format(debt.payoff) : 'Beyond 10 years';
      const track = element('div','timeline-track');
      track.setAttribute('role','img');
      const phase = debt.extraStart ? `Weekend extras start ${pretty(dateString(debt.extraStart),longDate)}.` : 'Minimum payments only.';
      track.setAttribute('aria-label',`${debt.name}. ${phase} Projected payoff ${payoff}.`);
      const bar = (left,right,isExtra) => {
        if (right <= left) return;
        const mark = element('span',isExtra ? 'timeline-bar extra' : 'timeline-bar');
        mark.style.left = `${percent(left)}%`;
        mark.style.width = `${percent(right)-percent(left)}%`;
        track.append(mark);
      };
      if (debt.minimum) bar(first,debt.extraStart ?? end,false);
      if (debt.extraStart !== null) bar(debt.extraStart,end,true);
      if (debt.payoff) {
        const dot = element('span','timeline-dot');
        dot.style.left = `${percent(end)}%`;
        track.append(dot);
      }
      if (day > first) {
        const marker = element('span','timeline-marker');
        marker.style.left = `${percent(day)}%`;
        track.append(marker);
      }
      const month = element('div','timeline-date',payoff);
      if (debt.payoff) month.title = pretty(dateString(debt.payoff),longDate);
      row.append(debtInfo,track,month);
      container.append(row);
    }
  }

  get('timeline-date').addEventListener('input',showTimeline);

  // Use integer cents for cash transactions. Keep sub-cent interest until display.
  function simulate(debt, start, extras, until = null) {
    let balance = debt.principal;
    let interest = 0;
    let paidOn = null;
    let cursor = ms(start);
    const finish = until === null ? minimumDate(start,600) : Math.max(cursor,ms(until));
    const rate = Math.log1p((debt.apr || 0) / 10000 / 365);
    const ordered = [...extras].sort((a,b) => a.date.localeCompare(b.date));
    const minimums = debtMinimumDates(debt,start,finish);
    let nextMinimum = minimums.next().value ?? Infinity;
    let extraIndex = 0;
    const accrue = timestamp => {
      const charge = balance * Math.expm1(rate * (timestamp - cursor) / dayMs);
      cursor = timestamp;
      balance += charge;
      interest += charge;
    };
    while ((balance > 0.5 || extraIndex < ordered.length) && balance < 1e14) {
      const extraDay = extraIndex < ordered.length ? ms(ordered[extraIndex].date) : Infinity;
      const next = balance > 0.5 ? Math.min(nextMinimum, extraDay) : extraDay;
      if (!Number.isFinite(next) || next > finish) break;
      accrue(next);
      if (next === nextMinimum) {
        balance = Math.max(0,balance - debt.minimum);
        nextMinimum = minimums.next().value ?? Infinity;
      }
      while (extraIndex < ordered.length && ms(ordered[extraIndex].date) === next) {
        const amount = ordered[extraIndex++].amount;
        balance = Math.max(0,balance - amount);
      }
      if (balance <= 0.5) {
        balance = 0;
        paidOn ??= dateString(next);
      }
    }
    if (until !== null && balance > 0.5) accrue(finish);
    return {balance:Math.round(balance), interest, cleared:balance <= 0.5, paidOn};
  }

  function debtSummary(today) {
    return seeds.map(seed => {
      const debt = byId(seed.id);
      if (!debt.principal) return {...debt, remaining:null, savedInterest:null};
      const extras = saved.payments.filter(p => p.debt === debt.id && p.date <= today);
      const confirmation = saved.confirmed[debt.id];
      const confirmed = confirmation && confirmation <= today ? confirmation : null;
      const current = simulate(debt,saved.start,extras,today);
      let savedInterest = null;
      if (debt.apr !== null) {
        const baseline = simulate(debt,saved.start,[]);
        const withExtras = extras.length ? simulate(debt,saved.start,extras) : baseline;
        if (baseline.cleared && withExtras.cleared) savedInterest = Math.max(0,Math.round(baseline.interest - withExtras.interest));
      }
      const paidOn = [confirmed,current.paidOn].filter(Boolean).sort()[0] || null;
      return {...debt, remaining:paidOn ? 0 : current.balance, paidOn, savedInterest};
    }).sort((a,b) => {
      const group = d => d.remaining === null ? 2 : d.paidOn ? 1 : 0;
      return group(a)-group(b) || (a.remaining ?? 0)-(b.remaining ?? 0);
    });
  }

  const originalTransactionFilter = t => {
    if (t[3] !== 'bill') return true;
    const paid = currentRows.find(d => d.payee === t[2])?.paidOn;
    return !(paid && t[0] > paid);
  };
  // Called by the existing cash forecast before it computes remaining transactions.
  window.debtTransactionIncluded = originalTransactionFilter;

  function action(label, fn) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'debt-quiet';
    button.textContent = label;
    button.addEventListener('click',fn);
    return button;
  }
  function cell(row, value, amount = false) {
    const td = row.insertCell();
    td.textContent = value;
    if (amount) td.className = 'amount';
    return td;
  }
  function note(id, message, error = false) {
    const el = get(id);
    el.textContent = message;
    el.classList.toggle('error',error);
  }

  function setDebtOptions(target, previous) {
    const select = get('debt-select');
    select.replaceChildren();
    for (const d of currentRows.filter(d => d.principal && (!d.paidOn || editing))) select.add(new Option(d.name,d.id));
    if (!select.options.length) select.add(new Option('No open debts',''));
    if (previous && [...select.options].some(o => o.value === previous)) select.value = previous;
    else if (target) select.value = target.id;
    get('debt-submit').disabled = !select.value;
  }

  function refreshDebt(preferred, showToday = false) {
    debtToday = localDate();
    const {start, payments, goal} = saved;
    currentRows = debtSummary(debtToday);
    const included = currentRows.filter(d => d.remaining !== null);
    const paid = included.filter(d => d.paidOn);
    const pending = included.filter(d => !d.paidOn);
    const target = pending.find(d => d.remaining > 0);
    const knownInterest = included.filter(d => d.savedInterest !== null);
    const applicable = payments.filter(p => p.date <= debtToday);
    const principal = included.reduce((sum,d) => sum+d.principal,0);
    const remaining = included.reduce((sum,d) => sum+d.remaining,0);
    const released = paid.reduce((sum,d) => sum+(d.minimum || 0),0);
    const budget = paid.reduce((sum,d) => sum+(budgetBills.get(d.payee) || 0),0);
    setMoney('debt-remaining',remaining);
    get('debt-remaining-note').textContent = `From ${cash(principal)} starting debt · ${paid.length} of ${included.length} estimated cleared`;
    setMoney('debt-interest',knownInterest.length ? knownInterest.reduce((sum,d) => sum+d.savedInterest,0) : null);
    get('debt-interest-note').textContent = `Logged extras · ${knownInterest.length} of ${included.length} debts modeled for savings`;
    setMoney('debt-released',released);
    get('debt-released-note').textContent = `${cash(budget)} per month removed from the cash forecast schedule`;
    const daysSinceMonday = (new Date(ms(debtToday)).getUTCDay()+6)%7;
    const Monday = dateString(ms(debtToday)-daysSinceMonday*dayMs);
    const thisWeek = applicable.filter(p => p.date >= Monday).reduce((sum,p) => sum+p.amount,0);
    const meter = get('debt-week-bar');
    meter.max = goal;
    meter.value = Math.min(goal,thisWeek);
    get('debt-week').textContent = `${cash(thisWeek)} of ${cash(goal)} paid extra this week · Mon–Sun`;
    const totalExtra = applicable.reduce((sum,p) => sum+p.amount,0);
    get('debt-extra-total').textContent = `Total extra payments logged: ${cash(totalExtra)}`;
    get('debt-next').textContent = target ? target.name : 'No open debts in the estimate';
    get('debt-next-detail').textContent = target ? `${cash(target.remaining)} estimated remaining · ${cash(target.minimum || 0)} monthly minimum` : 'All debts with starting balances have reached zero in the model.';
    get('debt-date').min = start;
    get('debt-date').max = debtToday;
    setDebtOptions(target, preferred || (editing ? get('debt-select').value : null));
    get('debt-storage').textContent = storageNote;
    drawLog();
    refreshTimeline(showToday);
    const cashNote = get('cash-debt-note');
    cashNote.hidden = !budget;
    cashNote.textContent = budget ? `${cash(budget)} per month returns to the budget from debts already cleared in the tracker. Future payoff previews do not remove bills.` : '';
  }

  function drawLog() {
    const body = get('debt-history');
    body.replaceChildren();
    const entries = [...saved.payments].sort((a,b) => b.date.localeCompare(a.date));
    get('debt-history-wrap').hidden = !entries.length;
    get('debt-history-note').textContent = entries.length ? `${entries.length} saved ${entries.length === 1 ? 'payment' : 'payments'}` : 'Your extra payments will appear here as you log them.';
    for (const p of entries) {
      const tr = body.insertRow();
      cell(tr,pretty(p.date,longDate));
      cell(tr,seedMap.get(p.debt).name);
      cell(tr,cash(p.amount),true);
      const controls = cell(tr,'');
      controls.append(action('Edit',() => {
        editing = p.id;
        setDebtOptions(null,p.debt);
        get('debt-date').value = p.date;
        get('debt-amount').value = dollarsInput(p.amount);
        get('debt-cancel').hidden = false;
        get('debt-submit').textContent = 'Save changes';
        note('debt-feedback','Editing a saved payment.');
        get('debt-amount').focus();
      }), document.createTextNode(' '), action('Delete',() => {
        if (!window.confirm(`Delete the ${cash(p.amount)} payment to ${seedMap.get(p.debt).name}?`)) return;
        if (editing === p.id) clearForm();
        commit({...saved,payments:saved.payments.filter(other => other.id !== p.id)});
        note('debt-feedback','Payment deleted.');
      }));
    }
  }

  function clearForm() {
    editing = null;
    get('debt-date').value = debtToday < saved.start ? saved.start : debtToday;
    get('debt-amount').value = '';
    get('debt-cancel').hidden = true;
    get('debt-submit').textContent = 'Save payment';
  }

  get('debt-form').addEventListener('submit',event => {
    event.preventDefault();
    const debt = get('debt-select').value;
    const date = get('debt-date').value;
    const amount = parseBalance(get('debt-amount').value);
    if (!nonnegative(amount,maxMoney) || !amount) return note('debt-feedback','Enter a positive extra payment with up to two decimal places.',true);
    if (!dayIsValid(date) || date < saved.start || date > localDate()) return note('debt-feedback','Choose a date from the starting balance date through today.',true);
    if (!saved.inputs[debt]?.principal) return note('debt-feedback','Select a debt with a starting balance.',true);
    if (saved.confirmed[debt] && date > saved.confirmed[debt]) return note('debt-feedback','This date is after the payoff date saved in the tracker. Check the payment date.',true);
    if (!editing && saved.payments.length >= 10000) return note('debt-feedback','The payment log is full. Export a backup before making changes.',true);
    const item = {id:editing || newId(),debt,date,amount};
    const payments = editing ? saved.payments.map(p => p.id === editing ? item : p) : [...saved.payments,item];
    clearForm();
    commit({...saved,payments});
    note('debt-feedback',`${cash(amount)} entered for ${seedMap.get(debt).name}.`);
  });
  get('debt-cancel').addEventListener('click',() => {clearForm(); refreshDebt(); note('debt-feedback','');});

  function populateSettings() {
    get('debt-start').value = saved.start;
    get('debt-start').max = debtToday;
    get('debt-week-goal').value = dollarsInput(saved.goal);
    const body = get('debt-settings-rows');
    body.replaceChildren();
    for (const d of seeds.map(seed => byId(seed.id))) {
      const tr = body.insertRow();
      cell(tr,d.name);
      for (const [field,label] of [['principal','starting balance'],['minimum','monthly minimum'],['apr','APR']]) {
        const input = document.createElement('input');
        input.id = `debt-input-${d.id}-${field}`;
        input.inputMode = 'decimal';
        input.setAttribute('aria-label',`${d.name} ${label}`);
        input.value = dollarsInput(d[field]);
        input.placeholder = '—';
        if (d.id === frontLoaded && field === 'apr') input.readOnly = true;
        cell(tr,'').append(input);
      }
    }
  }
  get('debt-reset-settings').addEventListener('click',() => {populateSettings(); note('debt-settings-feedback','Unsaved changes discarded.');});
  get('debt-settings-form').addEventListener('submit',event => {
    event.preventDefault();
    const start = get('debt-start').value;
    const goal = parseBalance(get('debt-week-goal').value);
    if (!dayIsValid(start) || start > localDate()) return note('debt-settings-feedback','Choose a starting balance date on or before today.',true);
    if (!nonnegative(goal,maxMoney) || !goal) return note('debt-settings-feedback','Enter a positive weekly goal.',true);
    const inputs = {};
    for (const {id,name} of seeds) {
      const entry = {};
      for (const field of ['principal','minimum','apr']) {
        const n = parseBalance(get(`debt-input-${id}-${field}`).value);
        if (!optionalNumber(n,field === 'apr' ? 10000 : maxMoney)) return note('debt-settings-feedback',`${name} has an invalid amount or APR. Enter an APR from 0 to 100 or leave it blank.`,true);
        entry[field] = n;
      }
      inputs[id] = id === frontLoaded ? {...entry,apr:0} : entry;
    }
    try {parseBackup({...saved,start,goal,inputs});}
    catch {return note('debt-settings-feedback','These changes conflict with saved payment or payoff dates, or clear a balance with saved history.',true);}
    commit({...saved,start,goal,inputs});
    note('debt-settings-feedback','Debt inputs updated.');
  });

  function downloadFile(file) {
    const url = URL.createObjectURL(file);
    const link = document.createElement('a');
    link.href = url;
    link.download = file.name;
    document.body.append(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url),30000);
  }

  get('debt-export').addEventListener('click',() => {
    downloadFile(new File([JSON.stringify(saved,null,2)],`debt-payoff-backup-${localDate()}.json`,{type:'application/json'}));
    note('debt-backup-feedback','Backup prepared. Keep this file with your financial records.');
  });
  get('debt-import').addEventListener('click',() => get('debt-file').click());
  get('debt-file').addEventListener('change',async event => {
    const file = event.target.files[0];
    if (!file) return;
    try {
      if (file.size > 3000000) throw Error('This backup is too large.');
      const backup = parseBackup(JSON.parse(await file.text()));
      if (backup.start > localDate() || backup.payments.some(p => p.date > localDate()) || Object.values(backup.confirmed).some(d => d > localDate())) throw Error('This backup contains future dates. Check the device date.');
      if (JSON.stringify(saved) !== JSON.stringify(emptyState()) && !window.confirm('Replace the current saved debt data with this backup? Export the current data first if you want to keep it.')) return;
      clearForm();
      commit(backup);
      populateSettings();
      note('debt-backup-feedback','Backup loaded. Check the save status above.');
    } catch(error) {note('debt-backup-feedback',`Could not import the backup. ${error.message}`,true);}
    finally {event.target.value = '';}
  });

  const tabs = ['tab-cash','tab-debt'];
  function selectTab(id, focus = false) {
    for (const tab of tabs) {
      const button = get(tab);
      button.setAttribute('aria-selected',String(tab === id));
      button.tabIndex = tab === id ? 0 : -1;
      get(button.getAttribute('aria-controls')).hidden = tab !== id;
    }
    if (id === 'tab-debt') refreshDebt(get('debt-select').value);
    else render();
    if (focus) get(id).focus();
  }
  for (const id of tabs) {
    get(id).addEventListener('click',() => selectTab(id));
    get(id).addEventListener('keydown',event => {
      if (!['ArrowLeft','ArrowRight','Home','End'].includes(event.key)) return;
      event.preventDefault();
      selectTab(event.key === 'Home' ? tabs[0] : event.key === 'End' ? tabs[1] : tabs.find(tab => tab !== id),true);
    });
  }

  function rollover() {
    if (localDate() === debtToday) return;
    const updateDate = get('debt-date').value === debtToday && !editing;
    refreshDebt(get('debt-select').value);
    if (updateDate) get('debt-date').value = debtToday;
    render();
  }
  clearForm();
  populateSettings();
  refreshDebt();
  render();
  window.addEventListener('beforeunload',event => {if (pending || saving) {event.preventDefault();event.returnValue = '';}});
  window.addEventListener('focus',rollover);
  document.addEventListener('visibilitychange',rollover);
  setInterval(rollover,15000);
})();


}
