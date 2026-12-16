'use strict';

const DEFAULT_ZONES = ['Asia/Kathmandu', 'America/New_York', 'Europe/Lisbon'];

const STORAGE_KEY = 'time-difference-zones';
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const WHEEL_MARKS = (function () {
  let html = '';
  for (let minutes = 0; minutes < 1440; minutes += 15) {
    const slot = (minutes / 1440) * 360;
    const minute = minutes % 60;
    if (minute === 0) {
      const hour24 = minutes / 60;
      const hour12 = hour24 % 12 || 12;
      const suffix = hour24 >= 12 ? 'pm' : 'am';
      html +=
        '<div class="spoke tick-mark hour" style="--slot:' +
        slot +
        'deg"><span class="lbl">' +
        hour12 +
        '<small>' +
        suffix +
        '</small></span></div>';
    } else {
      html += '<div class="spoke tick-mark minor" style="--slot:' + slot + 'deg"></div>';
    }
  }
  return html;
})();

let drag = null;
let orderDrag = null;
let motion = null;
let searchPick = 0;
let liveRaf = 0;
let liveLast = 0;

const CITY_BY_ID = new Map();
CITIES.forEach(function (city) {
  CITY_BY_ID.set(city.id, city);
});

function zoneById(id) {
  return CITY_BY_ID.get(id) || null;
}

function rememberCity(id) {
  const known = zoneById(id);
  if (known) return known;
  try {
    new Intl.DateTimeFormat('en', { timeZone: id }).format();
  } catch (error) {
    return null;
  }
  const city = {
    id: id,
    name: id.split('/').pop().replace(/_/g, ' '),
    country: '',
  };
  CITIES.push(city);
  CITY_BY_ID.set(id, city);
  return city;
}

function zoneName(id) {
  const city = zoneById(id);
  if (city && city.zone) return city.zone;
  let name = '';
  try {
    const parts = new Intl.DateTimeFormat('en', {
      timeZone: id,
      hour: 'numeric',
      timeZoneName: 'longGeneric',
    }).formatToParts(new Date());
    const found = parts.find(function (part) {
      return part.type === 'timeZoneName';
    });
    name = found ? found.value : '';
  } catch (error) {
    name = '';
  }
  if (city) city.zone = name;
  return name;
}

function fold(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

function prepareCities() {
  CITIES.forEach(function (city) {
    const zone = zoneName(city.id);
    city.words = fold(city.name + ' ' + city.country + ' ' + zone)
      .split(/[^a-z0-9]+/)
      .filter(Boolean);
  });
}

const state = {
  instant: Date.now(),
  zones: loadZones(),
  skew: 0,
};

function zoneArticle(id) {
  return Array.from(document.querySelectorAll('.zone')).find(function (article) {
    return article.dataset.zone === id;
  });
}

function loadZones() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEY) || '');
    if (!Array.isArray(parsed)) return DEFAULT_ZONES.slice();
    const zones = [];
    parsed.forEach(function (id) {
      if (rememberCity(id) && zones.indexOf(id) === -1) zones.push(id);
    });
    return zones.length >= 2 ? zones : DEFAULT_ZONES.slice();
  } catch (error) {
    return DEFAULT_ZONES.slice();
  }
}

function saveZones() {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state.zones));
  } catch (error) {
    // Storage can be blocked; the dial still works for this visit.
  }
}

function esc(value) {
  return String(value).replace(/[&<>"']/g, function (char) {
    return {
      '&': '&amp;',
      '<': '&lt;',
      '>': '&gt;',
      '"': '&quot;',
      "'": '&#39;',
    }[char];
  });
}

function formatDate(parts, showYear) {
  const text = parts.weekday + ', ' + parts.day + ' ' + MONTHS[parts.month - 1];
  return showYear ? text + ' ' + parts.year : text;
}

function formatDayDelta(delta) {
  if (delta === 1) return 'Next day';
  if (delta === -1) return 'Previous day';
  if (delta > 1) return delta + ' days later';
  return Math.abs(delta) + ' days earlier';
}

function announceOrder() {
  document.getElementById('status').textContent = state.zones
    .map(function (id) {
      return zoneById(id).name;
    })
    .join(', ');
}

function render() {
  const root = document.getElementById('dials');
  root.innerHTML = state.zones
    .map(function (id) {
      const zone = zoneById(id);
      const domId = id.replace(/[^a-zA-Z0-9_-]/g, '-');
      const removeDisabled = state.zones.length <= 2 ? ' disabled' : '';
      return (
        '<article class="zone" data-zone="' +
        esc(id) +
        '" aria-labelledby="city-' +
        domId +
        '">' +
        '<div class="zone-head">' +
        '<button type="button" class="reorder" aria-label="Move ' +
        esc(zone.name) +
        '"><span class="grip" aria-hidden="true"></span></button>' +
        '<div class="identity">' +
        '<h2 id="city-' +
        domId +
        '">' +
        esc(zone.name) +
        '</h2>' +
        '<p class="tz" data-field="tz"></p>' +
        '</div>' +
        '<div class="readout">' +
        '<input class="time" data-zone="' +
        esc(id) +
        '" aria-label="' +
        esc(zone.name) +
        ' time" inputmode="text" spellcheck="false" autocomplete="off" autocorrect="off" maxlength="12">' +
        '<p class="when"><span data-field="date"></span><span class="day-delta" data-field="delta" hidden></span></p>' +
        '</div>' +
        '</div>' +
        '<div class="dial" role="slider" tabindex="0" data-zone="' +
        esc(id) +
        '" aria-label="' +
        esc(zone.name) +
        ' time dial" aria-describedby="dial-help" aria-orientation="horizontal" aria-valuemin="0" aria-valuemax="1439">' +
        '<div class="viewport">' +
        '<div class="scene">' +
        '<div class="wheel" data-field="wheel">' +
        WHEEL_MARKS +
        '</div>' +
        '</div>' +
        '<div class="lens" aria-hidden="true"></div>' +
        '<div class="notch" aria-hidden="true"></div>' +
        '</div>' +
        '</div>' +
        '<div class="actions">' +
        '<button type="button" data-action="prev-day">−1 day</button>' +
        '<button type="button" data-action="next-day">+1 day</button>' +
        '<button type="button" class="remove" data-action="remove"' +
        removeDisabled +
        '>Remove</button>' +
        '</div>' +
        '</article>'
      );
    })
    .join('');
}

function placeLine(city) {
  if (city.country && city.country.toLowerCase() !== city.name.toLowerCase()) return city.country;
  return city.zone || '';
}

function searchCities(query) {
  const terms = fold(query)
    .split(/[^a-z0-9]+/)
    .filter(Boolean);
  if (!terms.length) return [];
  const used = new Set(state.zones);
  const hits = [];
  CITIES.forEach(function (city) {
    if (used.has(city.id) || !city.words) return;
    const matched = terms.every(function (term) {
      return city.words.some(function (word) {
        return word.indexOf(term) === 0;
      });
    });
    if (!matched) return;
    const name = fold(city.name);
    const typed = terms.join(' ');
    let rank = 3;
    if (name === typed) rank = 0;
    else if (name.indexOf(typed) === 0) rank = 1;
    else if (terms.every(function (term) { return name.indexOf(term) !== -1; })) rank = 2;
    hits.push({ city: city, rank: rank });
  });
  hits.sort(function (a, b) {
    if (a.rank !== b.rank) return a.rank - b.rank;
    return a.city.name.localeCompare(b.city.name);
  });
  return hits.slice(0, 20);
}

function renderSearch() {
  const input = document.getElementById('city-search');
  const list = document.getElementById('city-results');
  const hits = searchCities(input.value);
  if (!hits.length) {
    list.hidden = true;
    list.innerHTML = '';
    input.setAttribute('aria-expanded', 'false');
    input.removeAttribute('aria-activedescendant');
    return;
  }
  if (searchPick >= hits.length) searchPick = hits.length - 1;
  if (searchPick < 0) searchPick = 0;
  list.hidden = false;
  input.setAttribute('aria-expanded', 'true');
  list.innerHTML = hits
    .map(function (hit, index) {
      const city = hit.city;
      const where = placeLine(city);
      return (
        '<li role="presentation"><button type="button" role="option" id="city-opt-' +
        index +
        '" data-zone="' +
        esc(city.id) +
        '" aria-selected="' +
        (index === searchPick ? 'true' : 'false') +
        '"><span class="city-name">' +
        esc(city.name) +
        '</span>' +
        (where ? '<span class="where">' + esc(where) + '</span>' : '') +
        '</button></li>'
      );
    })
    .join('');
  input.setAttribute('aria-activedescendant', 'city-opt-' + searchPick);
  const active = document.getElementById('city-opt-' + searchPick);
  if (active) active.scrollIntoView({ block: 'nearest' });
}

function chooseCity(id) {
  if (!id || state.zones.indexOf(id) !== -1 || !zoneById(id)) return;
  state.zones.push(id);
  saveZones();
  const input = document.getElementById('city-search');
  input.value = '';
  searchPick = 0;
  renderSearch();
  render();
  paint();
  const dial = zoneArticle(id) && zoneArticle(id).querySelector('.dial');
  if (dial) dial.focus();
  announce();
}

function paint() {
  const referenceId = state.zones[0];
  const referenceParts = TimeDiff.getParts(state.instant, referenceId);

  state.zones.forEach(function (id) {
    const article = zoneArticle(id);
    if (!article) return;
    const zone = zoneById(id);
    const parts = TimeDiff.getParts(state.instant, id);
    const minutes = parts.hour * 60 + parts.minute;

    article.querySelector('[data-field="tz"]').textContent = zoneName(id);

    const input = article.querySelector('.time');
    const clockText = TimeDiff.format12(parts.hour, parts.minute);
    if (document.activeElement !== input && input.value !== clockText) input.value = clockText;
    article.querySelector('[data-field="date"]').textContent = formatDate(
      parts,
      parts.year !== referenceParts.year
    );

    const delta = TimeDiff.dayDelta(referenceParts, parts);
    const deltaEl = article.querySelector('[data-field="delta"]');
    deltaEl.hidden = delta === 0;
    deltaEl.textContent = delta === 0 ? '' : formatDayDelta(delta);

    const dial = article.querySelector('.dial');
    const floatMinutes =
      parts.hour * 60 +
      parts.minute +
      (parts.second + (state.instant % 1000) / 1000) / 60;
    dial.setAttribute('aria-valuenow', String(minutes));
    dial.setAttribute(
      'aria-valuetext',
      TimeDiff.format12(parts.hour, parts.minute) + ', ' + formatDate(parts, true) + ', ' + zone.name
    );
    layoutWheel(article.querySelector('[data-field="wheel"]'), floatMinutes);
  });

  const utc = TimeDiff.getParts(state.instant, 'UTC');
  document.getElementById('utc').textContent =
    TimeDiff.format12(utc.hour, utc.minute) + ' UTC';
}

function announce() {
  document.getElementById('status').textContent = state.zones
    .map(function (id) {
      const parts = TimeDiff.getParts(state.instant, id);
      return zoneById(id).name + ' ' + TimeDiff.format12(parts.hour, parts.minute);
    })
    .join(', ');
}

function wrapDelta(slot, selected) {
  let delta = slot - selected;
  delta = ((delta % 360) + 360) % 360;
  if (delta > 180) delta -= 360;
  return delta;
}

function placeSpoke(el, slot, selected, radius, turn) {
  const delta = wrapDelta(slot, selected);
  if (Math.abs(delta) > 112) {
    el.style.visibility = 'hidden';
    return;
  }
  const visual = delta * turn;
  const rad = (visual * Math.PI) / 180;
  const x = Math.sin(rad) * radius;
  const fade = Math.cos((delta * Math.PI) / 180);
  el.style.visibility = 'visible';
  el.style.opacity = String(Math.max(0.14, Math.pow(Math.max(fade, 0), 1.55)));
  el.style.zIndex = String(100 + Math.round((Math.cos(rad) + 1) * 40));
  el.style.transform =
    'translate3d(' +
    x.toFixed(2) +
    'px,0,0) translate(-50%,-50%) rotateY(' +
    visual.toFixed(2) +
    'deg)';
}

function layoutWheel(wheel, floatMinutes) {
  const dial = wheel.closest('.dial');
  const style = getComputedStyle(dial);
  const radius = parseFloat(style.getPropertyValue('--radius'));
  const turn = parseFloat(style.getPropertyValue('--turn')) || 0.34;
  const selected = (floatMinutes / 1440) * 360;
  const marks = wheel.querySelectorAll('.tick-mark');
  for (let i = 0; i < marks.length; i += 1) {
    placeSpoke(marks[i], i * 3.75, selected, radius, turn);
  }
  let index = Math.round(floatMinutes / 15);
  index = ((index % marks.length) + marks.length) % marks.length;
  if (wheel.dataset.hi !== String(index)) {
    if (wheel.dataset.hi !== undefined && marks[Number(wheel.dataset.hi)]) {
      marks[Number(wheel.dataset.hi)].classList.remove('is-near');
    }
    marks[index].classList.add('is-near');
    wheel.dataset.hi = String(index);
  }
}

function reduceMotion() {
  return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
}

function stopMotion() {
  if (motion && motion.raf) cancelAnimationFrame(motion.raf);
  motion = null;
  document.querySelectorAll('.zone.is-active').forEach(function (zone) {
    zone.classList.remove('is-active');
  });
}

function pixelsPerMinute(dial) {
  const style = getComputedStyle(dial);
  const radius = parseFloat(style.getPropertyValue('--radius'));
  const turn = parseFloat(style.getPropertyValue('--turn')) || 0.34;
  return radius * turn * (Math.PI / 180) * 0.25;
}

function syncInstant() {
  state.instant = Date.now() + state.skew;
}

function noteSkew() {
  state.skew = state.instant - Date.now();
}

function startLive() {
  if (document.hidden || liveRaf) return;
  liveLast = 0;
  liveRaf = requestAnimationFrame(liveTick);
}

function liveTick(now) {
  liveRaf = 0;
  if (document.hidden) return;
  const gap = reduceMotion() ? 1000 : 100;
  if (!drag && !motion && now - liveLast >= gap) {
    liveLast = now;
    syncInstant();
    paint();
  }
  if (!document.hidden) liveRaf = requestAnimationFrame(liveTick);
}

function catchUp() {
  if (document.hidden) return;
  syncInstant();
  paint();
  startLive();
}

function setZoneDateMinutes(id, year, month, day, floatMinutes) {
  let minutes = floatMinutes;
  let y = year;
  let m = month;
  let d = day;
  while (minutes >= 1440) {
    const next = TimeDiff.addCalendarDays(y, m, d, 1);
    y = next.year;
    m = next.month;
    d = next.day;
    minutes -= 1440;
  }
  while (minutes < 0) {
    const prev = TimeDiff.addCalendarDays(y, m, d, -1);
    y = prev.year;
    m = prev.month;
    d = prev.day;
    minutes += 1440;
  }
  const totalMs = Math.round(minutes * 60000);
  const hour = Math.floor(totalMs / 3600000);
  const minute = Math.floor((totalMs % 3600000) / 60000);
  const rest = totalMs % 60000;
  state.instant = TimeDiff.zonedToUtc(y, m, d, hour, minute, id) + rest;
  noteSkew();
  paint();
}

function setZoneClock(id, hour, minute) {
  stopMotion();
  const parts = TimeDiff.getParts(state.instant, id);
  setZoneDateMinutes(id, parts.year, parts.month, parts.day, hour * 60 + minute);
}

function finishSpin() {
  motion = null;
  document.querySelectorAll('.zone.is-active').forEach(function (zone) {
    zone.classList.remove('is-active');
  });
  announce();
}

function settle(origin) {
  const target = Math.round(origin.minutes / 15) * 15;
  const from = origin.minutes;
  if (reduceMotion() || Math.abs(target - from) < 0.05) {
    setZoneDateMinutes(origin.id, origin.year, origin.month, origin.day, target);
    finishSpin();
    return;
  }
  const start = performance.now();
  function frame(now) {
    const t = Math.min(1, (now - start) / 220);
    const eased = 1 - Math.pow(1 - t, 3);
    setZoneDateMinutes(
      origin.id,
      origin.year,
      origin.month,
      origin.day,
      from + (target - from) * eased
    );
    if (t < 1 && motion) motion.raf = requestAnimationFrame(frame);
    else if (motion) finishSpin();
  }
  motion = { raf: requestAnimationFrame(frame), id: origin.id };
}

function startGlide(origin) {
  let velocity = origin.velocity;
  if (velocity > 0.45) velocity = 0.45;
  if (velocity < -0.45) velocity = -0.45;
  if (reduceMotion() || Math.abs(velocity) < 0.004) {
    settle(origin);
    return;
  }
  let minutes = origin.minutes;
  let last = performance.now();
  function frame(now) {
    if (!motion) return;
    const dt = Math.min(34, now - last);
    last = now;
    minutes += velocity * dt;
    velocity *= Math.exp(-0.0032 * dt);
    setZoneDateMinutes(origin.id, origin.year, origin.month, origin.day, minutes);
    if (Math.abs(velocity) > 0.004) {
      motion.raf = requestAnimationFrame(frame);
    } else {
      settle({
        id: origin.id,
        year: origin.year,
        month: origin.month,
        day: origin.day,
        minutes: minutes,
      });
    }
  }
  motion = { raf: requestAnimationFrame(frame), id: origin.id };
}

function shiftZoneDay(id, delta) {
  stopMotion();
  const parts = TimeDiff.getParts(state.instant, id);
  const next = TimeDiff.addCalendarDays(parts.year, parts.month, parts.day, delta);
  state.instant = TimeDiff.zonedToUtc(next.year, next.month, next.day, parts.hour, parts.minute, id);
  noteSkew();
  paint();
  announce();
}

function moveZone(id, toIndex) {
  const from = state.zones.indexOf(id);
  if (from < 0 || toIndex < 0 || toIndex >= state.zones.length || toIndex === from) return false;
  const chosen = state.zones.splice(from, 1)[0];
  state.zones.splice(toIndex, 0, chosen);
  const root = document.getElementById('dials');
  state.zones.forEach(function (zoneId) {
    root.appendChild(zoneArticle(zoneId));
  });
  paint();
  return true;
}

function removeZone(id) {
  if (state.zones.length <= 2) return;
  const index = state.zones.indexOf(id);
  state.zones = state.zones.filter(function (zoneId) {
    return zoneId !== id;
  });
  saveZones();
  render();
  paint();
  const nextId = state.zones[Math.min(index, state.zones.length - 1)];
  const dial = zoneArticle(nextId) && zoneArticle(nextId).querySelector('.dial');
  if (dial) dial.focus();
  announce();
}

function commitTime(input) {
  const parsed = TimeDiff.parseTime(input.value);
  if (!parsed) {
    const parts = TimeDiff.getParts(state.instant, input.dataset.zone);
    input.value = TimeDiff.format12(parts.hour, parts.minute);
    return;
  }
  setZoneClock(input.dataset.zone, parsed.hour, parsed.minute);
  announce();
}

function zoneTops() {
  const tops = new Map();
  document.querySelectorAll('.zone').forEach(function (el) {
    tops.set(el.dataset.zone, el.getBoundingClientRect().top);
  });
  return tops;
}

function clearZoneMotion() {
  document.querySelectorAll('.zone').forEach(function (el) {
    el.style.transition = 'none';
    el.style.transform = '';
    el.classList.remove('is-dragging');
  });
}

function playZoneMotion(before) {
  document.querySelectorAll('.zone').forEach(function (el) {
    const previous = before.get(el.dataset.zone);
    if (previous === undefined) return;
    const delta = previous - el.getBoundingClientRect().top;
    if (Math.abs(delta) > 0.5) {
      el.style.transition = 'none';
      el.style.transform = 'translate3d(0,' + delta.toFixed(1) + 'px,0)';
    }
  });
  document.body.getBoundingClientRect();
  requestAnimationFrame(function () {
    document.querySelectorAll('.zone').forEach(function (el) {
      el.style.transition = '';
      el.style.transform = '';
    });
  });
}

function applyReorder() {
  const scrollDelta = window.scrollY - orderDrag.startScroll;
  const dy = orderDrag.lastClientY - orderDrag.startClientY + scrollDelta;
  if (!orderDrag.moved) {
    if (Math.abs(orderDrag.lastClientY - orderDrag.startClientY) < 4) return;
    orderDrag.moved = true;
  }
  const from = orderDrag.fromIndex;
  const dragged = orderDrag.metrics[from];
  const center = dragged.mid + dy;
  let to = 0;
  for (let i = 0; i < orderDrag.metrics.length; i += 1) {
    if (i === from) continue;
    if (center > orderDrag.metrics[i].mid) to += 1;
  }
  orderDrag.toIndex = to;
  const shift = dragged.height + orderDrag.gap;
  orderDrag.metrics.forEach(function (item, index) {
    const el = zoneArticle(item.id);
    if (!el) return;
    if (index === from) {
      el.style.transform = 'translate3d(0,' + dy.toFixed(1) + 'px,0) scale(1.012)';
      return;
    }
    let delta = 0;
    if (from < to && index > from && index <= to) delta = -shift;
    else if (to < from && index >= to && index < from) delta = shift;
    el.style.transform = delta ? 'translate3d(0,' + delta.toFixed(1) + 'px,0)' : '';
  });
}

function reorderTick() {
  if (!orderDrag) return;
  const y = orderDrag.lastClientY;
  if (orderDrag.moved) {
    const edge = 72;
    if (y < edge) window.scrollBy(0, -Math.max(6, Math.round((edge - y) / 3)));
    else if (y > window.innerHeight - edge) {
      window.scrollBy(0, Math.max(6, Math.round((y - (window.innerHeight - edge)) / 3)));
    }
  }
  applyReorder();
  orderDrag.raf = requestAnimationFrame(reorderTick);
}

function onReorderDown(event) {
  const handle = event.target.closest('.reorder');
  if (!handle || orderDrag || drag || event.button !== 0) return;
  event.preventDefault();
  const article = handle.closest('.zone');
  const cards = Array.from(document.querySelectorAll('.zone'));
  const scroll = window.scrollY;
  const metrics = cards.map(function (card) {
    const rect = card.getBoundingClientRect();
    return {
      id: card.dataset.zone,
      top: rect.top + scroll,
      height: rect.height,
      mid: rect.top + scroll + rect.height / 2,
    };
  });
  const fromIndex = metrics.findIndex(function (item) {
    return item.id === article.dataset.zone;
  });
  const gap =
    metrics.length > 1 ? metrics[1].top - (metrics[0].top + metrics[0].height) : 8;
  orderDrag = {
    id: article.dataset.zone,
    pointerId: event.pointerId,
    fromIndex: fromIndex,
    toIndex: fromIndex,
    startClientY: event.clientY,
    startScroll: scroll,
    lastClientY: event.clientY,
    metrics: metrics,
    gap: gap,
    moved: false,
    raf: 0,
  };
  article.classList.add('is-dragging');
  document.body.classList.add('is-reordering');
  document.addEventListener('pointermove', onReorderMove);
  document.addEventListener('pointerup', endReorder);
  document.addEventListener('pointercancel', endReorder);
  try {
    handle.setPointerCapture(event.pointerId);
  } catch (error) {
    // Listeners above still follow the drag if capture is unavailable.
  }
  orderDrag.raf = requestAnimationFrame(reorderTick);
}

function onReorderMove(event) {
  if (!orderDrag || event.pointerId !== orderDrag.pointerId) return;
  orderDrag.lastClientY = event.clientY;
  applyReorder();
}

function endReorder(event) {
  if (!orderDrag || event.pointerId !== orderDrag.pointerId) return;
  document.removeEventListener('pointermove', onReorderMove);
  document.removeEventListener('pointerup', endReorder);
  document.removeEventListener('pointercancel', endReorder);
  if (orderDrag.raf) cancelAnimationFrame(orderDrag.raf);
  const toIndex = orderDrag.toIndex;
  const moved = orderDrag.moved && toIndex !== orderDrag.fromIndex;
  const before = zoneTops();
  clearZoneMotion();
  document.body.classList.remove('is-reordering');
  if (moved) moveZone(orderDrag.id, toIndex);
  if (!reduceMotion()) playZoneMotion(before);
  else {
    document.querySelectorAll('.zone').forEach(function (el) {
      el.style.transition = '';
    });
  }
  orderDrag = null;
  if (moved) {
    saveZones();
    announceOrder();
  }
}

function onPointerDown(event) {
  const dial = event.target.closest('.dial');
  if (!dial || drag || event.button !== 0) return;
  stopMotion();
  const id = dial.dataset.zone;
  const parts = TimeDiff.getParts(state.instant, id);
  drag = {
    id: id,
    pointerId: event.pointerId,
    lastX: event.clientX,
    year: parts.year,
    month: parts.month,
    day: parts.day,
    minutes:
      parts.hour * 60 + parts.minute + (parts.second + (state.instant % 1000) / 1000) / 60,
    samples: [{ x: event.clientX, t: event.timeStamp }],
  };
  dial.focus();
  zoneArticle(id).classList.add('is-active');
  document.addEventListener('pointermove', onPointerMove);
  document.addEventListener('pointerup', endDrag);
  document.addEventListener('pointercancel', endDrag);
  try {
    dial.setPointerCapture(event.pointerId);
  } catch (error) {
    // A real pointer can be captured. Listeners above still follow the drag.
  }
}

function onPointerMove(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  const article = zoneArticle(drag.id);
  if (!article) return;
  const dial = article.querySelector('.dial');
  const dx = event.clientX - drag.lastX;
  drag.lastX = event.clientX;
  drag.minutes += -dx / pixelsPerMinute(dial);
  drag.samples.push({ x: event.clientX, t: event.timeStamp });
  const cutoff = event.timeStamp - 90;
  while (drag.samples.length > 2 && drag.samples[0].t < cutoff) drag.samples.shift();
  setZoneDateMinutes(drag.id, drag.year, drag.month, drag.day, drag.minutes);
}

function endDrag(event) {
  if (!drag || event.pointerId !== drag.pointerId) return;
  document.removeEventListener('pointermove', onPointerMove);
  document.removeEventListener('pointerup', endDrag);
  document.removeEventListener('pointercancel', endDrag);
  const samples = drag.samples;
  const first = samples[0];
  const last = samples[samples.length - 1];
  const dt = last.t - first.t;
  const article = zoneArticle(drag.id);
  let velocity = 0;
  if (article && dt > 16) {
    const dx = last.x - first.x;
    velocity = -dx / pixelsPerMinute(article.querySelector('.dial')) / dt;
  }
  const origin = {
    id: drag.id,
    year: drag.year,
    month: drag.month,
    day: drag.day,
    minutes: drag.minutes,
    velocity: velocity,
  };
  drag = null;
  startGlide(origin);
}

function stepForward(minutes) {
  return Math.floor(minutes / 15) * 15 + 15;
}

function stepBackward(minutes) {
  return Math.ceil(minutes / 15) * 15 - 15;
}

function onKeyDown(event) {
  if (event.target.classList.contains('time')) {
    if (event.key === 'Enter') {
      event.preventDefault();
      commitTime(event.target);
    } else if (event.key === 'Escape') {
      const parts = TimeDiff.getParts(state.instant, event.target.dataset.zone);
      event.target.value = TimeDiff.format12(parts.hour, parts.minute);
      event.target.blur();
    }
    return;
  }

  const handle = event.target.closest('.reorder');
  if (handle) {
    const id = handle.closest('.zone').dataset.zone;
    const index = state.zones.indexOf(id);
    let toIndex = index;
    if (event.key === 'ArrowUp') toIndex = index - 1;
    else if (event.key === 'ArrowDown') toIndex = index + 1;
    else return;
    event.preventDefault();
    const before = zoneTops();
    if (!moveZone(id, toIndex)) return;
    if (!reduceMotion()) playZoneMotion(before);
    saveZones();
    announceOrder();
    const moved = zoneArticle(id).querySelector('.reorder');
    if (moved) moved.focus();
    return;
  }

  const dial = event.target.closest('.dial');
  if (!dial) return;
  stopMotion();
  const parts = TimeDiff.getParts(state.instant, dial.dataset.zone);
  let minutes = parts.hour * 60 + parts.minute + parts.second / 60;
  if (event.key === 'ArrowRight' || event.key === 'ArrowUp') {
    minutes = event.shiftKey ? minutes + 60 : stepForward(minutes);
  } else if (event.key === 'ArrowLeft' || event.key === 'ArrowDown') {
    minutes = event.shiftKey ? minutes - 60 : stepBackward(minutes);
  } else if (event.key === 'Home') {
    minutes = 0;
  } else if (event.key === 'End') {
    minutes = 23 * 60 + 45;
  } else if (event.key === ' ') {
    event.preventDefault();
    return;
  } else {
    return;
  }
  event.preventDefault();
  setZoneDateMinutes(dial.dataset.zone, parts.year, parts.month, parts.day, minutes);
}

function onZoneClick(event) {
  const button = event.target.closest('button[data-action]');
  if (!button || button.disabled) return;
  const id = button.closest('.zone').dataset.zone;
  if (button.dataset.action === 'prev-day') shiftZoneDay(id, -1);
  else if (button.dataset.action === 'next-day') shiftZoneDay(id, 1);
  else if (button.dataset.action === 'remove') removeZone(id);
}

function onSearchKey(event) {
  const list = document.getElementById('city-results');
  const options = list.querySelectorAll('[role="option"]');
  if (event.key === 'ArrowDown') {
    event.preventDefault();
    if (!options.length) return;
    searchPick = Math.min(options.length - 1, searchPick + 1);
    renderSearch();
  } else if (event.key === 'ArrowUp') {
    event.preventDefault();
    if (!options.length) return;
    searchPick = Math.max(0, searchPick - 1);
    renderSearch();
  } else if (event.key === 'Enter') {
    event.preventDefault();
    const active = options[searchPick];
    if (active) chooseCity(active.dataset.zone);
  } else if (event.key === 'Escape') {
    event.preventDefault();
    event.target.value = '';
    searchPick = 0;
    renderSearch();
  }
}

function init() {
  prepareCities();
  render();
  paint();
  requestAnimationFrame(function () {
    document.getElementById('dials').classList.add('is-ready');
  });
  document.getElementById('now').addEventListener('click', function () {
    stopMotion();
    state.skew = 0;
    catchUp();
    announce();
  });
  const search = document.getElementById('city-search');
  const results = document.getElementById('city-results');
  search.addEventListener('input', function () {
    searchPick = 0;
    renderSearch();
  });
  search.addEventListener('keydown', onSearchKey);
  search.addEventListener('focus', function () {
    if (search.value.trim()) renderSearch();
  });
  results.addEventListener('mousedown', function (event) {
    event.preventDefault();
  });
  results.addEventListener('click', function (event) {
    const option = event.target.closest('[data-zone]');
    if (option) chooseCity(option.dataset.zone);
  });
  document.addEventListener('pointerdown', function (event) {
    if (event.target.closest('.addbar')) return;
    results.hidden = true;
    search.setAttribute('aria-expanded', 'false');
  });
  const dials = document.getElementById('dials');
  dials.addEventListener('click', onZoneClick);
  dials.addEventListener('pointerdown', onReorderDown);
  dials.addEventListener('pointerdown', onPointerDown);
  dials.addEventListener('keydown', onKeyDown);
  dials.addEventListener('change', function (event) {
    if (event.target.classList.contains('time')) commitTime(event.target);
  });
  document.addEventListener('visibilitychange', function () {
    if (document.hidden) {
      if (liveRaf) cancelAnimationFrame(liveRaf);
      liveRaf = 0;
      return;
    }
    catchUp();
  });
  window.addEventListener('focus', catchUp);
  startLive();
}

init();
