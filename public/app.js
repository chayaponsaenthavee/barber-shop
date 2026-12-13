/* ── Small helpers ─────────────────────────────────────────────────── */
const $ = (selector, root = document) => root.querySelector(selector);
const $$ = (selector, root = document) => [...root.querySelectorAll(selector)];

const esc = (value) =>
  String(value ?? '').replace(
    /[&<>"']/g,
    (char) =>
      ({
        '&': '&amp;',
        '<': '&lt;',
        '>': '&gt;',
        '"': '&quot;',
        "'": '&#39;',
      })[char],
  );

const STATUS = {
  confirmed: { label: 'ยืนยันแล้ว', className: 'badge-confirmed' },
  cancelled: { label: 'ยกเลิกแล้ว', className: 'badge-cancelled' },
  completed: { label: 'เสร็จสิ้น', className: 'badge-completed' },
  no_show: { label: 'ไม่มา', className: 'badge-no_show' },
};

const REMINDER_LABEL = {
  reminder_24h: 'ก่อนนัด 24 ชม.',
  reminder_2h: 'ก่อนนัด 2 ชม.',
};

const WEEKDAYS = [
  'อาทิตย์',
  'จันทร์',
  'อังคาร',
  'พุธ',
  'พฤหัสบดี',
  'ศุกร์',
  'เสาร์',
];

/**
 * Thai wording and a colour tone for every action the API can audit. Keeping
 * this table on the client means the API stays language-neutral.
 */
const AUDIT_ACTION_META = {
  'auth.sign_up': { label: 'สมัครสมาชิก', tone: 'auth' },
  'auth.sign_in': { label: 'เข้าสู่ระบบ', tone: 'auth' },
  'auth.sign_in_failed': { label: 'เข้าสู่ระบบไม่สำเร็จ', tone: 'danger' },
  'auth.sign_out': { label: 'ออกจากระบบ', tone: 'auth' },
  'auth.refresh_failed': { label: 'ต่ออายุเซสชันไม่สำเร็จ', tone: 'danger' },
  'auth.sessions_revoked': { label: 'ออกจากระบบทุกอุปกรณ์', tone: 'auth' },
  'auth.password_changed': { label: 'เปลี่ยนรหัสผ่าน', tone: 'auth' },
  'booking.create': { label: 'จองคิว', tone: 'booking' },
  'booking.cancel': { label: 'ยกเลิกการจอง', tone: 'booking' },
  'booking.status': { label: 'ปิดงานนัดหมาย', tone: 'booking' },
  'service.create': { label: 'เพิ่มบริการ', tone: 'catalog' },
  'service.update': { label: 'แก้ไขบริการ', tone: 'catalog' },
  'resource.create': { label: 'เพิ่มช่าง/ห้อง', tone: 'catalog' },
  'resource.schedule': { label: 'แก้ตารางงาน', tone: 'catalog' },
  'resource.day_off.add': { label: 'เพิ่มวันลา', tone: 'catalog' },
  'resource.day_off.remove': { label: 'ลบวันลา', tone: 'catalog' },
  'closure.add': { label: 'ปิดร้าน', tone: 'catalog' },
  'closure.remove': { label: 'เปิดร้าน', tone: 'catalog' },
};

function auditMeta(action) {
  return AUDIT_ACTION_META[action] ?? { label: action, tone: 'auth' };
}


const state = {
  session: loadSession(),
  view: 'book',
  services: [],
  resources: [],
  service: null,
  resource: null,
  date: null,
  slot: null,
  availability: null,
  timeZone: 'Asia/Bangkok',
  adminDate: '',
  adminPanel: 'day',
  audit: {
    items: [],
    total: 0,
    offset: 0,
    limit: 20,
    action: '',
    q: '',
    stats: null,
  },
  customers: {
    items: [],
    total: 0,
    offset: 0,
    limit: 20,
    q: '',
    activeId: null,
  },
  authMode: 'signin',
  pendingConfirm: false,
};

let toastTimer = null;
let refreshPromise = null;
let auditSearchTimer = null;
let customerSearchTimer = null;

/* ── Session ───────────────────────────────────────────────────────── */
function loadSession() {
  try {
    const raw = localStorage.getItem('booking.session');
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
  }
}

function saveSession(session) {
  state.session = session;
  if (session) {
    localStorage.setItem('booking.session', JSON.stringify(session));
  } else {
    localStorage.removeItem('booking.session');
  }
  renderAuthSlot();
}

function isAdmin() {
  return state.session?.user?.role === 'admin';
}

/* ── API ───────────────────────────────────────────────────────────── */
class ApiError extends Error {
  constructor(message, status, body) {
    super(message);
    this.status = status;
    this.body = body;
  }
}

async function api(path, options = {}) {
  const { method = 'GET', body, auth = true, retry = true } = options;
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (auth && state.session?.accessToken) {
    headers.Authorization = `Bearer ${state.session.accessToken}`;
  }

  const response = await fetch(path, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });

  if (
    response.status === 401 &&
    retry &&
    auth &&
    state.session?.refreshToken &&
    !path.startsWith('/auth/')
  ) {
    if (await refreshSession()) return api(path, { ...options, retry: false });
  }

  if (response.status === 204) return null;

  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      typeof data?.message === 'string'
        ? data.message
        : Array.isArray(data?.message)
          ? data.message.join(', ')
          : `เกิดข้อผิดพลาด (${response.status})`;
    throw new ApiError(message, response.status, data);
  }
  return data;
}

async function refreshSession() {
  if (!state.session?.refreshToken) return false;
  if (!refreshPromise) {
    refreshPromise = doRefresh().finally(() => {
      refreshPromise = null;
    });
  }
  return refreshPromise;
}

async function doRefresh() {
  try {
    const tokens = await api('/auth/refresh', {
      method: 'POST',
      body: { refreshToken: state.session.refreshToken },
      auth: false,
      retry: false,
    });
    saveSession({ ...state.session, ...tokens });
    return true;
  } catch {
    saveSession(null);
    filterAdminNav();
    return false;
  }
}

/* ── Formatting ────────────────────────────────────────────────────── */
function keyInZone(date = new Date()) {
  return new Intl.DateTimeFormat('en-CA', {
    timeZone: state.timeZone,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(date);
}

function keyParts(key) {
  const [year, month, day] = key.split('-').map(Number);
  return { year, month, day };
}

function shiftKey(key, days) {
  const { year, month, day } = keyParts(key);
  const shifted = new Date(Date.UTC(year, month - 1, day + days));
  return `${shifted.getUTCFullYear()}-${String(shifted.getUTCMonth() + 1).padStart(2, '0')}-${String(shifted.getUTCDate()).padStart(2, '0')}`;
}

function keyAsDate(key) {
  const { year, month, day } = keyParts(key);
  return new Date(Date.UTC(year, month - 1, day));
}

function weekdayShort(key) {
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'UTC',
    weekday: 'short',
  }).format(keyAsDate(key));
}

function dayNumber(key) {
  return keyParts(key).day;
}

function monthShort(key) {
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: 'UTC',
    month: 'short',
  }).format(keyAsDate(key));
}

function timeLabel(iso) {
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: state.timeZone,
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  }).format(new Date(iso));
}

function dateLabel(iso) {
  return new Intl.DateTimeFormat('th-TH', {
    timeZone: state.timeZone,
    weekday: 'short',
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  }).format(new Date(iso));
}

function dateTimeLabel(iso) {
  return `${dateLabel(iso)} · ${timeLabel(iso)}`;
}

function money(cents) {
  return new Intl.NumberFormat('th-TH', {
    style: 'currency',
    currency: 'THB',
    maximumFractionDigits: 0,
  }).format(cents / 100);
}

/* ── Feedback ──────────────────────────────────────────────────────── */
function toast(message, isError = false) {
  const node = $('#toast');
  node.textContent = message;
  node.classList.toggle('is-error', isError);
  node.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    node.hidden = true;
  }, 3800);
}

function showError(error) {
  toast(error instanceof Error ? error.message : String(error), true);
}

/* ── Header & views ────────────────────────────────────────────────── */
function renderAuthSlot() {
  const slot = $('#authSlot');
  if (!state.session) {
    slot.innerHTML =
      '<button class="btn btn-ghost" id="loginBtn">เข้าสู่ระบบ</button>';
    $('#loginBtn').addEventListener('click', () => openAuth('signin'));
    filterAdminNav();
    return;
  }

  const user = state.session.user;
  const initial = (user.name || user.email || '?').trim().charAt(0);
  slot.innerHTML = `
    <div class="account-wrap">
      <button class="user-pill" id="accountBtn" type="button"
        aria-haspopup="menu" aria-expanded="false" aria-controls="accountMenu">
        <span class="avatar">${esc(initial)}</span>
        <span class="user-pill-name">${esc(user.name)}</span>
        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6" /></svg>
      </button>
      <div class="menu" id="accountMenu" role="menu" hidden>
        <div class="menu-head">
          <strong>${esc(user.name)}</strong>
          <span>${esc(user.email)}${user.role === 'admin' ? ' · ผู้ดูแล' : ''}</span>
        </div>
        <button class="menu-item" id="changePasswordBtn" type="button" role="menuitem">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="10" width="16" height="10" rx="2.5"/><path d="M8 10V7a4 4 0 0 1 8 0v3"/></svg>
          เปลี่ยนรหัสผ่าน
        </button>
        <button class="menu-item" id="signOutAllBtn" type="button" role="menuitem">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M17 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-3"/><path d="m16 12 5 0m0 0-3-3m3 3-3 3"/></svg>
          ออกจากระบบทุกอุปกรณ์
        </button>
        <button class="menu-item danger" id="logoutBtn" type="button" role="menuitem">
          <svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>
          ออกจากระบบ
        </button>
      </div>
    </div>`;

  const menu = $('#accountMenu');
  const accountBtn = $('#accountBtn');
  const toggleMenu = (open) => {
    menu.hidden = open === undefined ? !menu.hidden : !open;
    accountBtn.setAttribute('aria-expanded', String(!menu.hidden));
  };

  accountBtn.addEventListener('click', () => toggleMenu());
  $('#changePasswordBtn').addEventListener('click', () => {
    toggleMenu(false);
    openPasswordModal();
  });
  $('#signOutAllBtn').addEventListener('click', () => {
    toggleMenu(false);
    signOutAll();
  });
  $('#logoutBtn').addEventListener('click', () => {
    toggleMenu(false);
    signOut();
  });

  filterAdminNav();
}


function filterAdminNav() {
  $('#navAdmin').hidden = !isAdmin();
}

function showView(name) {
  if (name === 'admin' && !isAdmin()) {
    toast('ต้องเข้าสู่ระบบด้วยบัญชีผู้ดูแล', true);
    openAuth('signin');
    return;
  }

  // Coming back to the booking tab after a confirmation starts a fresh flow
  // instead of showing the old success card again.
  if (name === 'book' && !$('#bookSuccess').hidden) resetBookingFlow();

  state.view = name;
  for (const view of ['book', 'mine', 'admin']) {
    $(`#view-${view}`).hidden = view !== name;
  }
  $$('.nav-link').forEach((link) => {
    link.classList.toggle('is-active', link.dataset.view === name);
  });

  if (name === 'mine') loadMine();
  if (name === 'admin') loadAdmin();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/* ── Booking flow ──────────────────────────────────────────────────── */
function currentStep() {
  if (!state.service) return 1;
  if (!state.resource) return 2;
  if (!state.slot) return 3;
  return 4;
}

function renderSteps() {
  const step = currentStep();
  $$('.step').forEach((node) => {
    const number = Number(node.dataset.step);
    node.classList.toggle('is-current', number === step);
    node.classList.toggle('is-done', number < step);
  });
}

function syncBookingVisibility() {
  $('#stepResource').hidden = !state.service;
  $('#stepTime').hidden = !state.resource;
  $('#stepConfirm').hidden = !state.slot;
  renderSteps();
}

function renderServices() {
  const list = $('#serviceList');
  if (state.services.length === 0) {
    list.innerHTML =
      '<div class="empty-state">ยังไม่มีบริการที่เปิดให้จอง</div>';
    return;
  }
  list.innerHTML = state.services
    .map(
      (service) => `
      <button type="button" class="choice ${state.service?.id === service.id ? 'is-selected' : ''}"
        data-action="service" data-id="${service.id}" role="radio"
        aria-checked="${state.service?.id === service.id}">
        <div class="choice-name">${esc(service.name)}</div>
        <div class="choice-meta">
          <span>${service.durationMinutes} นาที</span>
          <span class="choice-price">${money(service.priceCents)}</span>
        </div>
      </button>`,
    )
    .join('');
}

function renderResources() {
  const list = $('#resourceList');
  if (state.resources.length === 0) {
    list.innerHTML = '<div class="empty-state">ยังไม่มีช่างที่เปิดให้บริการ</div>';
    return;
  }
  list.innerHTML = state.resources
    .map(
      (resource) => `
      <button type="button" class="chip ${state.resource?.id === resource.id ? 'is-selected' : ''}"
        data-action="resource" data-id="${resource.id}" role="radio"
        aria-checked="${state.resource?.id === resource.id}">
        ${esc(resource.name)}
      </button>`,
    )
    .join('');
}

function renderDateStrip() {
  const strip = $('#dateStrip');
  const today = keyInZone();
  if (!state.date) state.date = today;
  const days = [];
  for (let index = 0; index < 21; index += 1) {
    const key = shiftKey(today, index);
    days.push(`
      <button type="button" class="date-chip ${state.date === key ? 'is-selected' : ''}"
        data-action="date" data-key="${key}" role="listitem"
        aria-label="${esc(dateLabel(keyAsDate(key).toISOString()))}">
        <span class="dow">${index === 0 ? 'วันนี้' : weekdayShort(key)}</span>
        <span class="dom">${dayNumber(key)}</span>
        <span class="mon">${monthShort(key)}</span>
      </button>`);
  }
  strip.innerHTML = days.join('');
}

async function selectService(id) {
  state.service = state.services.find((item) => item.id === id) ?? null;
  state.resource = null;
  state.slot = null;
  state.availability = null;
  renderServices();
  renderResources();
  resetSlots('เลือกช่างก่อน แล้วระบบจะแสดงเวลาที่ว่าง');
  syncBookingVisibility();
  renderSummary();
  if (state.service) {
    $('#stepResource').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function selectResource(id) {
  state.resource = state.resources.find((item) => item.id === id) ?? null;
  state.slot = null;
  state.availability = null;
  renderResources();
  syncBookingVisibility();
  renderSummary();
  if (state.resource) {
    const today = keyInZone();
    if (!state.date || state.date < today) state.date = today;
    renderDateStrip();
    loadAvailability();
    $('#stepTime').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function resetSlots(message) {
  $('#slotGrid').innerHTML = `<div class="empty-state">${esc(message)}</div>`;
  $('#slotHint').textContent = message;
}

async function loadAvailability() {
  if (!state.service || !state.resource || !state.date) return;
  resetSlots('กำลังเช็กเวลาว่าง…');
  try {
    const data = await api(
      `/bookings/availability?serviceId=${state.service.id}&resourceId=${state.resource.id}&date=${state.date}`,
      { auth: false },
    );
    state.availability = data;
    state.timeZone = data.timeZone;
    $('#footerTz').textContent = data.timeZone;

    const windows = data.windows
      .map((window) => `${window.start}–${window.end}`)
      .join(', ');
    $('#slotHint').textContent = data.closed
      ? data.reason || 'ร้านปิดในวันนี้'
      : windows
        ? `เวลาทำการ ${windows} น. · คลิกเพื่อเลือก`
        : 'เลือกเวลาที่ต้องการ';

    renderSlots();
  } catch (error) {
    state.availability = null;
    resetSlots('โหลดเวลาว่างไม่สำเร็จ');
    showError(error);
  }
  renderSummary();
}

function renderSlots() {
  const grid = $('#slotGrid');
  const data = state.availability;
  if (!data) return;

  if (data.closed) {
    grid.innerHTML = `<div class="empty-state">${esc(data.reason || 'ร้านปิดในวันนี้')}</div>`;
    return;
  }
  if (data.slots.length === 0) {
    grid.innerHTML =
      '<div class="empty-state">วันนี้ไม่มีเวลาว่างแล้ว — ลองเลือกวันอื่น</div>';
    return;
  }
  grid.innerHTML = data.slots
    .map(
      (iso) => `
      <button type="button" class="slot ${state.slot === iso ? 'is-selected' : ''}"
        data-action="slot" data-iso="${iso}" aria-pressed="${state.slot === iso}">
        ${timeLabel(iso)}
      </button>`,
    )
    .join('');
}

function selectSlot(iso) {
  state.slot = iso;
  renderSlots();
  syncBookingVisibility();
  renderSummary();
  if (state.slot) {
    $('#stepConfirm').scrollIntoView({ block: 'nearest', behavior: 'smooth' });
  }
}

function renderSummary() {
  const asideList = $('#asideList');
  const asideEmpty = $('#asideEmpty');
  const hasAnything = Boolean(state.service);

  asideList.hidden = !hasAnything;
  asideEmpty.hidden = hasAnything;
  if (hasAnything) {
    $('#asideService').textContent = state.service.name;
    $('#asideResource').textContent = state.resource?.name ?? 'ยังไม่เลือก';
    $('#asideTime').textContent = state.slot
      ? dateTimeLabel(state.slot)
      : state.date
        ? dateLabel(keyAsDate(state.date).toISOString())
        : '—';
    $('#asidePrice').textContent = money(state.service.priceCents);
  }

  const summary = $('#summary');
  if (!state.slot) {
    summary.innerHTML = '';
  } else {
    summary.innerHTML = `
      <div class="summary-row"><span class="k">บริการ</span><span class="v">${esc(state.service.name)} (${state.service.durationMinutes} นาที)</span></div>
      <div class="summary-row"><span class="k">ช่าง</span><span class="v">${esc(state.resource.name)}</span></div>
      <div class="summary-row"><span class="k">วันเวลา</span><span class="v">${esc(dateTimeLabel(state.slot))}</span></div>
      <div class="summary-row"><span class="k">ราคา</span><span class="v">${money(state.service.priceCents)}</span></div>`;
  }

  const needsLogin = !state.session;
  $('#loginNotice').hidden = !needsLogin;
  const button = $('#confirmBtn');
  button.disabled = !state.slot;
  button.textContent = needsLogin
    ? 'เข้าสู่ระบบเพื่อยืนยัน'
    : 'ยืนยันการจอง';
}

async function confirmBooking() {
  if (!state.slot) return;
  if (!state.session) {
    state.pendingConfirm = true;
    openAuth('signin');
    return;
  }
  if (!state.service || !state.resource) return;

  const button = $('#confirmBtn');
  button.disabled = true;
  button.textContent = 'กำลังจอง…';

  try {
    const booking = await api('/bookings', {
      method: 'POST',
      body: {
        serviceId: state.service.id,
        resourceId: state.resource.id,
        startAt: state.slot,
      },
    });
    state.pendingConfirm = false;
    showBookingSuccess(booking);
    toast('จองคิวสำเร็จ');
  } catch (error) {
    if (error instanceof ApiError && error.status === 409) {
      showError(new Error('เวลานี้เพิ่งถูกจองไปแล้ว กรุณาเลือกเวลาอื่น'));
      state.slot = null;
      await loadAvailability();
    } else {
      showError(error);
    }
  } finally {
    renderSummary();
  }
}

function showBookingSuccess(booking) {
  $('.steps').hidden = true;
  $('.booking-grid').hidden = true;
  const success = $('#bookSuccess');
  success.hidden = false;
  $('#successText').textContent =
    `${booking.service.name} กับ ${booking.resource.name} · ${dateTimeLabel(booking.startAt)} · รหัสการจอง #${booking.id}`;
  success.scrollIntoView({ behavior: 'smooth', block: 'center' });
}

function resetBookingFlow() {
  state.slot = null;
  state.availability = null;
  $('#bookSuccess').hidden = true;
  $('.steps').hidden = false;
  $('.booking-grid').hidden = false;
  resetSlots('เลือกวัน แล้วระบบจะแสดงเวลาที่ว่าง');
  renderDateStrip();
  renderSummary();
  syncBookingVisibility();
  if (state.service && state.resource) loadAvailability();
}

/* ── My bookings ───────────────────────────────────────────────────── */
function bookingCard(booking, { admin = false } = {}) {
  const status = STATUS[booking.status] ?? {
    label: booking.status,
    className: '',
  };
  const start = new Date(booking.startAt);
  const day = keyInZone(start);
  return `
    <article class="booking-card" data-booking="${booking.id}">
      <div class="booking-when">
        <span class="day">${dayNumber(day)}</span>
        <span class="month">${monthShort(day)}</span>
        <span class="time">${timeLabel(booking.startAt)}</span>
      </div>
      <div class="booking-body">
        <div class="booking-title">
          ${esc(booking.service.name)}
          <span class="badge ${status.className}">${status.label}</span>
        </div>
        <div class="booking-sub">
          ${timeLabel(booking.startAt)}–${timeLabel(booking.endAt)} · ${esc(booking.resource.name)} · #${booking.id}
        </div>
        ${
          admin
            ? `<div class="booking-sub">${esc(booking.customer.name)} · ${esc(booking.customer.email)}</div>`
            : ''
        }
      </div>
      <div class="booking-actions">
        ${
          booking.status === 'confirmed'
            ? `<button class="btn btn-ghost btn-small" data-action="cancel" data-id="${booking.id}">ยกเลิก</button>`
            : ''
        }
        ${
          admin && booking.status === 'confirmed'
            ? `<button class="btn btn-ghost btn-small" data-action="complete" data-id="${booking.id}">เสร็จสิ้น</button>
               <button class="btn btn-danger btn-small" data-action="no-show" data-id="${booking.id}">ไม่มา</button>`
            : ''
        }
      </div>
    </article>`;
}

async function loadMine() {
  const container = $('#mineList');
  if (!state.session) {
    container.innerHTML = `
      <div class="empty-state">
        เข้าสู่ระบบเพื่อดูและจัดการการจองของคุณ<br /><br />
        <button class="btn btn-primary" data-action="open-auth">เข้าสู่ระบบ</button>
      </div>`;
    return;
  }

  container.innerHTML = '<div class="empty-state">กำลังโหลด…</div>';
  try {
    const bookings = await api('/bookings');
    if (bookings.length === 0) {
      container.innerHTML = `
        <div class="empty-state">
          ยังไม่มีการจอง — เริ่มจากเลือกบริการที่ต้องการ<br /><br />
          <button class="btn btn-primary" data-view="book">จองคิวแรก</button>
        </div>`;
      return;
    }

    const now = Date.now();
    const upcoming = bookings
      .filter(
        (booking) =>
          booking.status === 'confirmed' &&
          new Date(booking.startAt).getTime() >= now,
      )
      .sort((a, b) => a.startAt.localeCompare(b.startAt));
    const history = bookings
      .filter(
        (booking) =>
          booking.status !== 'confirmed' ||
          new Date(booking.startAt).getTime() < now,
      )
      .sort((a, b) => b.startAt.localeCompare(a.startAt));

    container.innerHTML = `
      ${
        upcoming.length > 0
          ? `<h2 class="section-title">กำลังจะมาถึง</h2>${upcoming.map((booking) => bookingCard(booking)).join('')}`
          : '<div class="empty-state">ยังไม่มีนัดหมายที่กำลังจะมาถึง</div>'
      }
      ${
        history.length > 0
          ? `<h2 class="section-title">ประวัติ</h2>${history.map((booking) => bookingCard(booking)).join('')}`
          : ''
      }`;
  } catch (error) {
    container.innerHTML = '<div class="empty-state">โหลดการจองไม่สำเร็จ</div>';
    showError(error);
  }
}

async function cancelBooking(id) {
  if (!window.confirm('ยืนยันการยกเลิกการจองนี้หรือไม่?')) return;
  try {
    await api(`/bookings/${id}`, { method: 'DELETE' });
    toast('ยกเลิกการจองแล้ว');
    if (state.view === 'mine') await loadMine();
    if (state.view === 'admin' && state.adminPanel === 'day') await loadAdminDay();
    if (state.view === 'book' && state.availability) loadAvailability();
  } catch (error) {
    showError(error);
  }
}

/* ── Admin ─────────────────────────────────────────────────────────── */
function loadAdmin() {
  if (!state.adminDate) state.adminDate = keyInZone();
  $('#adminDate').value = state.adminDate;
  $('.admin-day').hidden = state.adminPanel !== 'day';
  $$('#adminTabs .subtab').forEach((tab) => {
    tab.classList.toggle('is-active', tab.dataset.panel === state.adminPanel);
  });
  for (const panel of [
    'day',
    'services',
    'staff',
    'closures',
    'reminders',
    'customers',
    'audit',
  ]) {
    $(`#panel-${panel}`).hidden = panel !== state.adminPanel;
  }

  if (state.adminPanel === 'day') loadAdminDay();
  if (state.adminPanel === 'services') loadAdminServices();
  if (state.adminPanel === 'staff') loadAdminStaff();
  if (state.adminPanel === 'closures') loadAdminClosures();
  if (state.adminPanel === 'reminders') loadAdminReminders();
  if (state.adminPanel === 'customers') loadCustomers();
  if (state.adminPanel === 'audit') loadAudit();
}

async function loadAdminDay() {
  const container = $('#adminBookings');
  const stats = $('#dayStats');
  container.innerHTML = '<div class="empty-state">กำลังโหลด…</div>';
  stats.innerHTML = '';
  try {
    const bookings = await api(
      `/admin/bookings?date=${encodeURIComponent(state.adminDate)}`,
    );
    const count = (status) =>
      bookings.filter((booking) => booking.status === status).length;
    stats.innerHTML = [
      ['นัดทั้งหมด', bookings.length],
      ['ยืนยันแล้ว', count('confirmed')],
      ['เสร็จสิ้น', count('completed')],
      ['ไม่มา', count('no_show')],
      ['ยกเลิก', count('cancelled')],
    ]
      .map(
        ([label, value]) =>
          `<div class="stat"><div class="k">${label}</div><div class="v">${value}</div></div>`,
      )
      .join('');

    if (bookings.length === 0) {
      container.innerHTML =
        '<div class="empty-state">ไม่มีนัดหมายในวันนี้</div>';
      return;
    }
    container.innerHTML = bookings
      .map((booking) => bookingCard(booking, { admin: true }))
      .join('');
  } catch (error) {
    container.innerHTML = '<div class="empty-state">โหลดตารางนัดไม่สำเร็จ</div>';
    showError(error);
  }
}

async function loadAdminServices() {
  const container = $('#serviceAdminList');
  container.innerHTML = '<div class="empty-state">กำลังโหลด…</div>';
  try {
    const services = await api('/admin/services');
    container.innerHTML = services
      .map(
        (service) => `
        <div class="list-row">
          <div>
            <div class="title">${esc(service.name)}
              <span class="badge ${service.active ? 'badge-confirmed' : 'badge-cancelled'}">${service.active ? 'เปิด' : 'ปิด'}</span>
            </div>
            <div class="sub">${service.durationMinutes} นาที · ${money(service.priceCents)}</div>
          </div>
          <button class="icon-btn" data-action="toggle-service" data-id="${service.id}" data-active="${service.active}">
            ${service.active ? 'ปิดบริการ' : 'เปิดบริการ'}
          </button>
        </div>`,
      )
      .join('');
  } catch (error) {
    container.innerHTML = '<div class="empty-state">โหลดบริการไม่สำเร็จ</div>';
    showError(error);
  }
}

async function loadAdminStaff() {
  const container = $('#staffList');
  container.innerHTML = '<div class="empty-state">กำลังโหลด…</div>';
  try {
    const resources = await api('/admin/resources');
    const schedules = await Promise.all(
      resources.map((resource) =>
        api(`/resources/${resource.id}/schedule`).catch(() => null),
      ),
    );
    container.innerHTML = resources
      .map((resource, index) =>
        resourceCard(resource, schedules[index]),
      )
      .join('');
  } catch (error) {
    container.innerHTML = '<div class="empty-state">โหลดข้อมูลช่างไม่สำเร็จ</div>';
    showError(error);
  }
}

function resourceCard(resource, schedule) {
  const follow = schedule?.followBusinessHours ?? resource.followBusinessHours;
  const weekly = new Map(
    (schedule?.weekly ?? []).map((window) => [window.weekday, window]),
  );
  const daysOff = schedule?.daysOff ?? [];

  const weekRows = WEEKDAYS.map((name, weekday) => {
    const window = weekly.get(weekday);
    const checked = Boolean(window) && !follow;
    const open = window?.open ?? '09:00';
    const close = window?.close ?? '18:00';
    return `
      <div class="week-row">
        <span>${name}</span>
        <input type="checkbox" data-role="weekday" data-weekday="${weekday}"
          ${checked ? 'checked' : ''} ${follow ? 'disabled' : ''} />
        <input type="time" data-role="open" value="${open}" step="900"
          ${follow ? 'disabled' : ''} />
        <input type="time" data-role="close" value="${close}" step="900"
          ${follow ? 'disabled' : ''} />
      </div>`;
  }).join('');

  return `
    <article class="resource-card" data-resource="${resource.id}">
      <div class="resource-head">
        <div>
          <h3>${esc(resource.name)}</h3>
          <p class="muted">${follow ? 'ใช้เวลาทำการของร้าน' : `ตารางงานเฉพาะ ${[...weekly.keys()].length} วัน/สัปดาห์`}${
            daysOff.length ? ` · ลา ${daysOff.length} วัน` : ''
          }</p>
        </div>
        <span class="badge ${resource.active ? 'badge-confirmed' : 'badge-cancelled'}">${resource.active ? 'เปิด' : 'ปิด'}</span>
      </div>

      <details>
        <summary>ตารางงานรายสัปดาห์</summary>
        <form data-form="schedule" data-id="${resource.id}">
          <label class="check-row">
            <input type="checkbox" data-role="follow" ${follow ? 'checked' : ''} />
            ใช้เวลาทำการของร้าน (ไม่ต้องกำหนดเอง)
          </label>
          <p class="muted small">กำหนดเอง: ติ๊กวันที่ทำงานและเวลาเปิด–ปิด (ต้องอยู่ภายในเวลาทำการร้าน)</p>
          <div class="week-grid">${weekRows}</div>
          <div class="schedule-actions">
            <button class="btn btn-primary btn-small" type="submit">บันทึกตาราง</button>
          </div>
        </form>
      </details>

      <details>
        <summary>วันลา / วันหยุดของช่าง</summary>
        ${
          daysOff.length
            ? `<div class="tag-row">${daysOff
                .map(
                  (day) => `
                  <span class="tag">${esc(day.day)}${day.reason ? ` · ${esc(day.reason)}` : ''}
                    <button type="button" data-action="remove-dayoff" data-resource="${resource.id}" data-day="${day.day}" aria-label="ลบ">×</button>
                  </span>`,
                )
                .join('')}</div>`
            : '<p class="muted small">ยังไม่มีวันลา</p>'
        }
        <form data-form="dayoff" data-id="${resource.id}" class="inline-form">
          <input type="date" name="day" required />
          <input name="reason" maxlength="200" placeholder="เหตุผล (ไม่บังคับ)" />
          <button class="btn btn-ghost btn-small" type="submit">เพิ่มวันลา</button>
        </form>
      </details>
    </article>`;
}

async function loadAdminClosures() {
  const container = $('#closureList');
  container.innerHTML = '<div class="empty-state">กำลังโหลด…</div>';
  try {
    const closures = await api('/admin/closures');
    if (closures.length === 0) {
      container.innerHTML =
        '<div class="empty-state">ยังไม่มีวันหยุดร้านที่ตั้งไว้</div>';
      return;
    }
    container.innerHTML = closures
      .map(
        (closure) => `
        <div class="list-row">
          <div>
            <div class="title">${esc(closure.day)}</div>
            <div class="sub">${esc(closure.reason || 'ไม่ระบุเหตุผล')}</div>
          </div>
          <button class="icon-btn" data-action="remove-closure" data-day="${closure.day}">ลบ</button>
        </div>`,
      )
      .join('');
  } catch (error) {
    container.innerHTML = '<div class="empty-state">โหลดวันหยุดไม่สำเร็จ</div>';
    showError(error);
  }
}

async function loadAdminReminders() {
  const container = $('#reminderList');
  container.innerHTML = '<div class="empty-state">กำลังโหลด…</div>';
  try {
    const reminders = await api('/admin/reminders');
    if (reminders.length === 0) {
      container.innerHTML =
        '<div class="empty-state">ยังไม่มีคิวแจ้งเตือนใน 7 วันข้างหน้า</div>';
      return;
    }
    container.innerHTML = reminders
      .map(
        (reminder) => `
        <div class="list-row">
          <div>
            <div class="title">${REMINDER_LABEL[reminder.type] ?? reminder.type} · #${reminder.bookingId}</div>
            <div class="sub">${esc(reminder.customer.name)} · ${esc(reminder.customer.email)}</div>
            <div class="sub">${esc(reminder.service)} กับ ${esc(reminder.resource)} · นัด ${dateTimeLabel(reminder.startAt)}</div>
          </div>
          <div class="sub">ส่ง ${dateTimeLabel(reminder.dueAt)}</div>
        </div>`,
      )
      .join('');
  } catch (error) {
    container.innerHTML = '<div class="empty-state">โหลดการแจ้งเตือนไม่สำเร็จ</div>';
    showError(error);
  }
}

/* ── Audit history ─────────────────────────────────────────────────── */
function auditRow(item) {
  const meta = auditMeta(item.action);
  const actor = item.actor?.email ?? 'ระบบ / ไม่ทราบผู้ใช้';
  const roleTag = item.actor?.role === 'admin' ? 'audit-role-admin' : '';
  const entity = item.entityType
    ? `<span class="audit-code">${esc(item.entityType)}${item.entityId ? ` #${esc(item.entityId)}` : ''}</span>`
    : '';
  const technical = JSON.stringify(
    { userAgent: item.userAgent ?? null, metadata: item.metadata ?? null },
    null,
    2,
  );

  return `
    <article class="timeline-item tone-${meta.tone}">
      <span class="timeline-dot" aria-hidden="true"></span>
      <div class="timeline-head">
        <div class="timeline-title">${esc(item.summary)}</div>
        <time class="timeline-when" datetime="${esc(item.createdAt)}">${dateTimeLabel(item.createdAt)}</time>
      </div>
      <div class="timeline-meta">
        <span class="audit-code">${esc(meta.label)}</span>
        <span class="audit-actor ${roleTag}">${esc(actor)}</span>
        ${item.ip ? `<span class="audit-ip">IP ${esc(item.ip)}</span>` : ''}
        ${entity}
      </div>
      <details>
        <summary>รายละเอียดทางเทคนิค</summary>
        <pre>${esc(technical)}</pre>
      </details>
    </article>`;
}

function renderAuditStats() {
  const stats = state.audit.stats;
  if (!stats) return;
  $('#auditStats').innerHTML = [
    ['ทั้งหมด', stats.total],
    ['วันนี้', stats.today],
    ['ประเภท', stats.byAction.length],
  ]
    .map(
      ([label, value]) =>
        `<div class="audit-total"><div class="v">${Number(value).toLocaleString('th-TH')}</div><div class="k">${label}</div></div>`,
    )
    .join('');
}

function renderAuditFilters() {
  const byAction = state.audit.stats?.byAction ?? [];
  const known = Object.keys(AUDIT_ACTION_META);
  const rows = byAction.map((row) => ({ ...row }));
  if (state.audit.action && !rows.some((row) => row.action === state.audit.action)) {
    rows.push({ action: state.audit.action, count: 0 });
  }
  const sorted = rows.sort(
    (a, b) =>
      known.indexOf(a.action) - known.indexOf(b.action) || b.count - a.count,
  );

  const select = $('#auditAction');
  select.innerHTML = [
    '<option value="">ทุกการกระทำ</option>',
    ...sorted.map(
      (row) =>
        `<option value="${esc(row.action)}">${esc(auditMeta(row.action).label)}${row.count ? ` (${row.count})` : ''}</option>`,
    ),
  ].join('');
  select.value = state.audit.action;

  $('#auditActionChips').innerHTML = [
    `<button type="button" class="action-chip ${state.audit.action ? '' : 'is-active'}" data-audit-action="">ทั้งหมด</button>`,
    ...sorted
      .filter((row) => row.count > 0 || row.action === state.audit.action)
      .map(
        (row) => `
        <button type="button" class="action-chip ${row.action === state.audit.action ? 'is-active' : ''}" data-audit-action="${esc(row.action)}">
          ${esc(auditMeta(row.action).label)}<span class="count">${row.count.toLocaleString('th-TH')}</span>
        </button>`,
      ),
  ].join('');
}

async function loadAudit({ append = false } = {}) {
  const list = $('#auditList');
  if (!append) {
    state.audit.offset = 0;
    list.innerHTML = '<div class="empty-state">กำลังโหลดประวัติ…</div>';
  }
  $('#auditMore').hidden = true;

  const params = new URLSearchParams({
    limit: String(state.audit.limit),
    offset: String(state.audit.offset),
  });
  if (state.audit.action) params.set('action', state.audit.action);
  if (state.audit.q) params.set('q', state.audit.q);

  try {
    // Both queries hit SQLite: the page is ordered and paginated in SQL, and
    // the counters are GROUP BY results, so the browser never sums the table.
    const [page, stats] = await Promise.all([
      api(`/admin/audit-logs?${params.toString()}`),
      api('/admin/audit-logs/stats'),
    ]);

    state.audit.stats = stats;
    state.audit.total = page.total;
    state.audit.items = append
      ? [...state.audit.items, ...page.items]
      : page.items;
    state.audit.offset += page.items.length;

    renderAuditStats();
    renderAuditFilters();
    list.innerHTML =
      state.audit.items.length === 0
        ? '<div class="empty-state">ไม่พบประวัติที่ตรงกับเงื่อนไข</div>'
        : state.audit.items.map(auditRow).join('');
    $('#auditMore').hidden = state.audit.offset >= page.total;
  } catch (error) {
    if (!append) {
      list.innerHTML = '<div class="empty-state">โหลดประวัติไม่สำเร็จ</div>';
    }
    showError(error);
  }
}

/* ── Customers ─────────────────────────────────────────────────────── */
function statCard(label, value) {
  return `<div class="stat"><div class="k">${esc(label)}</div><div class="v">${value}</div></div>`;
}

function customerCard(customer) {
  const stats = customer.stats;
  const initial = (customer.name || customer.email || '?')
    .trim()
    .charAt(0);
  const last = stats.lastVisitAt
    ? dateTimeLabel(stats.lastVisitAt)
    : 'ยังไม่เคยใช้บริการ';
  const next = stats.nextVisitAt
    ? ` · นัดถัดไป ${dateTimeLabel(stats.nextVisitAt)}`
    : '';

  return `
    <button type="button" class="customer-card ${customer.id === state.customers.activeId ? 'is-active' : ''}" data-customer-id="${customer.id}">
      <span class="customer-card-head">
        <span class="avatar avatar-lg">${esc(initial)}</span>
        <span class="customer-card-id">
          <strong>${esc(customer.name)}</strong>
          <span>${esc(customer.email)}</span>
        </span>
        <span class="customer-visits">${Number(stats.total).toLocaleString('th-TH')} ครั้ง</span>
      </span>
      <span class="customer-card-stats">
        <span>เสร็จสิ้น <b>${Number(stats.completed).toLocaleString('th-TH')}</b></span>
        <span>ไม่มา <b>${Number(stats.noShow).toLocaleString('th-TH')}</b></span>
        <span>ยกเลิก <b>${Number(stats.cancelled).toLocaleString('th-TH')}</b></span>
        <span>ยอดรวม <b>${money(stats.spendCents)}</b></span>
      </span>
      <span class="customer-card-meta">ครั้งล่าสุด: ${last}${next}</span>
    </button>`;
}

function customerBookingRow(booking) {
  const meta = STATUS[booking.status] ?? {
    label: booking.status,
    className: '',
  };
  return `
    <div class="history-row">
      <div class="history-when">
        <span class="history-date">${dateLabel(booking.startAt)}</span>
        <span class="history-time">${timeLabel(booking.startAt)}</span>
      </div>
      <div class="history-body">
        <div class="title">${esc(booking.service.name)}</div>
        <div class="sub">${esc(booking.resource.name)} · ${booking.service.durationMinutes} นาที · ${money(booking.service.priceCents)}</div>
      </div>
      <span class="badge ${meta.className}">${esc(meta.label)}</span>
    </div>`;
}

function customerDetailHtml({ customer, bookings, activity }) {
  const stats = customer.stats;
  const initial = (customer.name || customer.email || '?')
    .trim()
    .charAt(0);
  const last = stats.lastVisitAt
    ? `ใช้บริการล่าสุด ${dateTimeLabel(stats.lastVisitAt)}`
    : 'ยังไม่เคยใช้บริการ';
  const next = stats.nextVisitAt
    ? ` · นัดถัดไป ${dateTimeLabel(stats.nextVisitAt)}`
    : '';

  return `
    <div class="customer-detail-head">
      <span class="avatar avatar-lg">${esc(initial)}</span>
      <div class="customer-detail-id">
        <h3>${esc(customer.name)}</h3>
        <span>${esc(customer.email)}</span>
        <span>สมาชิกตั้งแต่ ${dateLabel(customer.createdAt)}</span>
        <span>${last}${next}</span>
      </div>
      <button type="button" class="modal-close customer-close" data-close-customer aria-label="ปิด">×</button>
    </div>

    <div class="stat-row customer-stats">
      ${statCard('จองทั้งหมด', Number(stats.total).toLocaleString('th-TH'))}
      ${statCard('เสร็จสิ้น', Number(stats.completed).toLocaleString('th-TH'))}
      ${statCard('ไม่มา', Number(stats.noShow).toLocaleString('th-TH'))}
      ${statCard('ยกเลิก', Number(stats.cancelled).toLocaleString('th-TH'))}
      ${statCard('ยอดรวม', money(stats.spendCents))}
    </div>

    <p class="section-title">ประวัติการจอง</p>
    <div class="history-list">
      ${
        bookings.length
          ? bookings.map(customerBookingRow).join('')
          : '<div class="empty-state">ยังไม่มีการจอง</div>'
      }
    </div>

    <p class="section-title">กิจกรรมในระบบ</p>
    ${
      activity.length
        ? `<div class="timeline timeline-compact">${activity.map(auditRow).join('')}</div>`
        : '<div class="empty-state">ยังไม่มีกิจกรรม</div>'
    }`;
}

function renderCustomerList() {
  const list = $('#customerList');
  list.innerHTML = state.customers.items.length
    ? state.customers.items.map(customerCard).join('')
    : '<div class="empty-state">ไม่พบลูกค้าที่ตรงกับคำค้น</div>';
  $('#customerMore').hidden = state.customers.offset >= state.customers.total;
}

function closeCustomer() {
  state.customers.activeId = null;
  const detail = $('#customerDetail');
  detail.hidden = true;
  detail.innerHTML = '';
  $$('#customerList .customer-card').forEach((card) =>
    card.classList.remove('is-active'),
  );
}

async function loadCustomers({ append = false } = {}) {
  const list = $('#customerList');
  if (!append) {
    state.customers.offset = 0;
    closeCustomer();
    list.innerHTML = '<div class="empty-state">กำลังโหลดรายชื่อลูกค้า…</div>';
  }
  $('#customerMore').hidden = true;

  const params = new URLSearchParams({
    limit: String(state.customers.limit),
    offset: String(state.customers.offset),
  });
  if (state.customers.q) params.set('q', state.customers.q);

  try {
    // The list is a GROUP BY over users + bookings, and the profile is one
    // more query per table, so everything stays in SQLite.
    const page = await api(`/admin/customers?${params.toString()}`);
    state.customers.items = append
      ? [...state.customers.items, ...page.items]
      : page.items;
    state.customers.total = page.total;
    state.customers.offset += page.items.length;

    if (state.customers.items.length === 0) closeCustomer();
    renderCustomerList();
  } catch (error) {
    if (!append) {
      list.innerHTML = '<div class="empty-state">โหลดรายชื่อลูกค้าไม่สำเร็จ</div>';
    }
    showError(error);
  }
}

async function openCustomer(id) {
  state.customers.activeId = id;
  $$('#customerList .customer-card').forEach((card) =>
    card.classList.toggle(
      'is-active',
      Number(card.dataset.customerId) === Number(id),
    ),
  );

  const detail = $('#customerDetail');
  detail.hidden = false;
  detail.innerHTML = '<div class="empty-state">กำลังโหลดประวัติ…</div>';

  try {
    const data = await api(`/admin/customers/${id}`);
    detail.innerHTML = customerDetailHtml(data);
  } catch (error) {
    detail.innerHTML = '<div class="empty-state">โหลดประวัติไม่สำเร็จ</div>';
    showError(error);
  }
}

async function completeBooking(id, status) {
  const wording = status === 'completed' ? 'เสร็จสิ้น' : 'ไม่มา';
  if (!window.confirm(`ทำเครื่องหมายว่า "${wording}" หรือไม่?`)) return;
  try {
    await api(`/admin/bookings/${id}`, {
      method: 'PATCH',
      body: { status },
    });
    toast(`อัปเดตสถานะเป็น ${wording}`);
    loadAdminDay();
  } catch (error) {
    showError(error);
  }
}

/* ── Auth modal ────────────────────────────────────────────────────── */
function openAuth(mode = 'signin') {
  state.authMode = mode;
  renderAuthModal();
  const dialog = $('#authModal');
  if (!dialog.open) dialog.showModal();
}

function renderAuthModal() {
  const signup = state.authMode === 'signup';
  $('#authTitle').textContent = signup ? 'สมัครสมาชิก' : 'เข้าสู่ระบบ';
  $('#authSubtitle').textContent = signup
    ? 'สร้างบัญชีเพื่อจองและจัดการคิวของคุณ'
    : 'ใช้บัญชีเดิมเพื่อดูและจัดการคิวของคุณ';
  $('#nameField').hidden = !signup;
  $('#nameField input').required = signup;
  $('#authSubmit').textContent = signup ? 'สมัครสมาชิก' : 'เข้าสู่ระบบ';
  $('#authSwitchText').firstChild.textContent = signup
    ? 'มีบัญชีอยู่แล้ว? '
    : 'ยังไม่มีบัญชี? ';
  $('#authSwitch').textContent = signup ? 'เข้าสู่ระบบ' : 'สมัครสมาชิก';
  $('#authError').textContent = '';
  $('#authForm').password.autocomplete = signup
    ? 'new-password'
    : 'current-password';
}

async function submitAuth(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const button = $('#authSubmit');
  const errorBox = $('#authError');
  errorBox.textContent = '';
  button.disabled = true;

  const payload = {
    email: form.email.value.trim(),
    password: form.password.value,
  };
  if (state.authMode === 'signup') payload.name = form.name.value.trim();

  try {
    const result = await api(
      state.authMode === 'signup' ? '/auth/sign-up' : '/auth/sign-in',
      { method: 'POST', body: payload, auth: false, retry: false },
    );
    saveSession({
      accessToken: result.accessToken,
      refreshToken: result.refreshToken,
      user: result.user,
    });
    $('#authModal').close();
    form.reset();
    renderAuthSlot();
    toast(`ยินดีต้อนรับ ${result.user.name}`);
    renderSummary();

    if (state.pendingConfirm && state.slot) {
      state.pendingConfirm = false;
      await confirmBooking();
    } else if (state.view === 'mine') {
      loadMine();
    } else if (state.view === 'admin') {
      loadAdmin();
    }
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

async function signOut() {
  const refreshToken = state.session?.refreshToken;
  saveSession(null);
  filterAdminNav();
  if (refreshToken) {
    api('/auth/sign-out', {
      method: 'POST',
      body: { refreshToken },
      auth: false,
      retry: false,
    }).catch(() => {});
  }
  toast('ออกจากระบบแล้ว');
  showView('book');
  renderSummary();
}

async function signOutAll() {
  if (
    !window.confirm(
      'ออกจากระบบทุกอุปกรณ์ที่เคยเข้าสู่ระบบไว้หรือไม่? อุปกรณ์อื่นจะต้องเข้าสู่ระบบใหม่',
    )
  ) {
    return;
  }
  try {
    await api('/auth/sign-out-all', {
      method: 'POST',
      retry: false,
      body: {},
    });
    toast('ออกจากระบบทุกอุปกรณ์แล้ว');
  } catch (error) {
    // The access token may already have expired; the local sign-out is what
    // the person asked for, so finish it either way.
    if (error.status !== 401) {
      showError(error);
      return;
    }
    toast('เซสชันหมดอายุ — ออกจากระบบแล้ว');
  }
  saveSession(null);
  showView('book');
  renderSummary();
}

/* ── Password ──────────────────────────────────────────────────────── */
function openPasswordModal() {
  $('#passwordError').textContent = '';
  $('#passwordForm').reset();
  const dialog = $('#passwordModal');
  if (!dialog.open) dialog.showModal();
}

async function submitPassword(event) {
  event.preventDefault();
  const form = event.currentTarget;
  const errorBox = $('#passwordError');
  const button = $('#passwordSubmit');
  errorBox.textContent = '';

  if (form.newPassword.value !== form.confirmPassword.value) {
    errorBox.textContent = 'รหัสผ่านใหม่ทั้งสองช่องไม่ตรงกัน';
    return;
  }

  button.disabled = true;
  try {
    const tokens = await api('/auth/password', {
      method: 'PATCH',
      body: {
        currentPassword: form.currentPassword.value,
        newPassword: form.newPassword.value,
      },
      retry: false,
    });
    // The server revokes every other session and hands this device a new pair.
    saveSession({ ...state.session, ...tokens });
    $('#passwordModal').close();
    form.reset();
    toast('เปลี่ยนรหัสผ่านแล้ว · อุปกรณ์อื่นถูกออกจากระบบ');
  } catch (error) {
    errorBox.textContent = error.message;
  } finally {
    button.disabled = false;
  }
}

/* ── Admin actions ─────────────────────────────────────────────────── */
async function toggleService(id, active) {
  try {
    await api(`/services/${id}`, {
      method: 'PATCH',
      body: { active: !active },
    });
    toast(active ? 'ปิดบริการแล้ว' : 'เปิดบริการแล้ว');
    loadAdminServices();
    loadCatalog();
  } catch (error) {
    showError(error);
  }
}

async function saveSchedule(form) {
  const resourceId = Number(form.dataset.id);
  const follow = $('[data-role="follow"]', form).checked;
  const rows = $$('[data-role="weekday"]', form);
  const weekly = [];

  for (const checkbox of rows) {
    if (!checkbox.checked) continue;
    const row = checkbox.closest('.week-row');
    weekly.push({
      weekday: Number(checkbox.dataset.weekday),
      open: $('[data-role="open"]', row).value,
      close: $('[data-role="close"]', row).value,
    });
  }

  if (!follow && weekly.length === 0) {
    toast('เลือกวันทำงานอย่างน้อย 1 วัน หรือใช้เวลาทำการร้าน', true);
    return;
  }

  try {
    await api(`/resources/${resourceId}/schedule`, {
      method: 'PUT',
      body: { followBusinessHours: follow, weekly },
    });
    toast('บันทึกตารางงานแล้ว');
    loadAdminStaff();
  } catch (error) {
    showError(error);
  }
}

async function addDayOff(form) {
  const resourceId = Number(form.dataset.id);
  const day = form.day.value;
  const reason = form.reason.value.trim();
  if (!day) return;
  try {
    await api(`/resources/${resourceId}/days-off`, {
      method: 'POST',
      body: { day, ...(reason ? { reason } : {}) },
    });
    toast('เพิ่มวันลาแล้ว');
    loadAdminStaff();
  } catch (error) {
    showError(error);
  }
}

async function removeDayOff(resourceId, day) {
  try {
    await api(`/resources/${resourceId}/days-off/${day}`, {
      method: 'DELETE',
    });
    toast('ลบวันลาแล้ว');
    loadAdminStaff();
  } catch (error) {
    showError(error);
  }
}

async function addClosure(form) {
  const day = form.day.value;
  const reason = form.reason.value.trim();
  if (!day) return;
  try {
    await api('/admin/closures', {
      method: 'POST',
      body: { day, ...(reason ? { reason } : {}) },
    });
    form.reset();
    toast('เพิ่มวันหยุดร้านแล้ว');
    loadAdminClosures();
  } catch (error) {
    showError(error);
  }
}

async function removeClosure(day) {
  try {
    await api(`/admin/closures/${day}`, { method: 'DELETE' });
    toast('ลบวันหยุดร้านแล้ว');
    loadAdminClosures();
  } catch (error) {
    showError(error);
  }
}

async function createService(form) {
  const name = form.name.value.trim();
  const durationMinutes = Number(form.durationMinutes.value);
  const price = Number(form.price.value);
  try {
    await api('/services', {
      method: 'POST',
      body: {
        name,
        durationMinutes,
        priceCents: Math.round(price * 100),
      },
    });
    form.reset();
    form.durationMinutes.value = '30';
    form.price.value = '300';
    toast('เพิ่มบริการแล้ว');
    loadAdminServices();
    loadCatalog();
  } catch (error) {
    showError(error);
  }
}

async function createResource(form) {
  const name = form.name.value.trim();
  try {
    await api('/resources', { method: 'POST', body: { name } });
    form.reset();
    toast('เพิ่มช่างแล้ว');
    loadAdminStaff();
    loadCatalog();
  } catch (error) {
    showError(error);
  }
}

/* ── Catalog ───────────────────────────────────────────────────────── */
async function loadCatalog() {
  try {
    const [services, resources] = await Promise.all([
      api('/services', { auth: false }),
      api('/resources', { auth: false }),
    ]);
    state.services = services;
    state.resources = resources;
    if (state.service) {
      state.service =
        services.find((service) => service.id === state.service.id) ?? null;
    }
    if (state.resource) {
      state.resource =
        resources.find((resource) => resource.id === state.resource.id) ??
        null;
    }
    renderServices();
    renderResources();
    syncBookingVisibility();
    renderSummary();
  } catch (error) {
    showError(error);
    $('#serviceList').innerHTML =
      '<div class="empty-state">โหลดรายการบริการไม่สำเร็จ — ลองรีเฟรชหน้า</div>';
  }
}

/* ── Events ────────────────────────────────────────────────────────── */
function bindEvents() {
  // Top-level navigation
  document.addEventListener('click', (event) => {
    const menu = $('#accountMenu');
    if (menu && !menu.hidden && !event.target.closest('#authSlot')) {
      menu.hidden = true;
      $('#accountBtn')?.setAttribute('aria-expanded', 'false');
    }
    const viewButton = event.target.closest('[data-view]');
    if (viewButton) {
      showView(viewButton.dataset.view);
      return;
    }
    if (event.target.closest('[data-action="open-auth"]')) {
      openAuth('signin');
    }
  });

  $('#serviceList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="service"]');
    if (button) selectService(Number(button.dataset.id));
  });

  $('#resourceList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="resource"]');
    if (button) selectResource(Number(button.dataset.id));
  });

  $('#dateStrip').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="date"]');
    if (!button) return;
    state.date = button.dataset.key;
    state.slot = null;
    renderDateStrip();
    renderSummary();
    syncBookingVisibility();
    loadAvailability();
  });

  $('#slotGrid').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="slot"]');
    if (button) selectSlot(button.dataset.iso);
  });

  $('#confirmBtn').addEventListener('click', confirmBooking);
  $('#summaryLogin').addEventListener('click', () => {
    state.pendingConfirm = true;
    openAuth('signin');
  });
  $('#bookAgain').addEventListener('click', resetBookingFlow);

  // My bookings
  $('#mineList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="cancel"]');
    if (button) cancelBooking(Number(button.dataset.id));
  });

  // Admin panels
  $('#adminDate').addEventListener('change', (event) => {
    state.adminDate = event.target.value || keyInZone();
    loadAdminDay();
  });

  $('#adminTabs').addEventListener('click', (event) => {
    const tab = event.target.closest('[data-panel]');
    if (!tab) return;
    state.adminPanel = tab.dataset.panel;
    loadAdmin();
  });

  $('#adminBookings').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action]');
    if (!button) return;
    const id = Number(button.dataset.id);
    if (button.dataset.action === 'cancel') cancelBooking(id);
    if (button.dataset.action === 'complete') completeBooking(id, 'completed');
    if (button.dataset.action === 'no-show') completeBooking(id, 'no_show');
  });

  $('#serviceAdminList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="toggle-service"]');
    if (button) {
      toggleService(Number(button.dataset.id), button.dataset.active === 'true');
    }
  });

  $('#staffList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="remove-dayoff"]');
    if (button) {
      removeDayOff(Number(button.dataset.resource), button.dataset.day);
    }
  });

  $('#staffList').addEventListener('change', (event) => {
    if (event.target.dataset.role !== 'follow') return;
    const form = event.target.closest('form');
    const disabled = event.target.checked;
    $$('[data-role="weekday"], [data-role="open"], [data-role="close"]', form)
      .forEach((input) => {
        input.disabled = disabled;
      });
  });

  $('#staffList').addEventListener('submit', (event) => {
    event.preventDefault();
    const form = event.target;
    if (form.dataset.form === 'schedule') saveSchedule(form);
    if (form.dataset.form === 'dayoff') addDayOff(form);
  });

  $('#closureList').addEventListener('click', (event) => {
    const button = event.target.closest('[data-action="remove-closure"]');
    if (button) removeClosure(button.dataset.day);
  });

  $('#serviceForm').addEventListener('submit', (event) => {
    event.preventDefault();
    createService(event.target);
  });

  $('#resourceForm').addEventListener('submit', (event) => {
    event.preventDefault();
    createResource(event.target);
  });

  $('#closureForm').addEventListener('submit', (event) => {
    event.preventDefault();
    addClosure(event.target);
  });

  // Audit history
  $('#auditSearch').addEventListener('input', (event) => {
    clearTimeout(auditSearchTimer);
    const value = event.target.value.trim();
    auditSearchTimer = setTimeout(() => {
      state.audit.q = value;
      loadAudit();
    }, 300);
  });
  $('#auditAction').addEventListener('change', (event) => {
    state.audit.action = event.target.value;
    loadAudit();
  });
  $('#auditActionChips').addEventListener('click', (event) => {
    const chip = event.target.closest('[data-audit-action]');
    if (!chip) return;
    state.audit.action = chip.dataset.auditAction;
    loadAudit();
  });
  $('#auditRefresh').addEventListener('click', () => loadAudit());
  $('#auditMore').addEventListener('click', () => loadAudit({ append: true }));

  // Customers
  $('#customerSearch').addEventListener('input', (event) => {
    clearTimeout(customerSearchTimer);
    const value = event.target.value.trim();
    customerSearchTimer = setTimeout(() => {
      state.customers.q = value;
      loadCustomers();
    }, 300);
  });
  $('#customerRefresh').addEventListener('click', () => loadCustomers());
  $('#customerMore').addEventListener('click', () =>
    loadCustomers({ append: true }),
  );
  $('#customerList').addEventListener('click', (event) => {
    const card = event.target.closest('[data-customer-id]');
    if (!card) return;
    if (Number(card.dataset.customerId) === state.customers.activeId) {
      closeCustomer();
      return;
    }
    openCustomer(Number(card.dataset.customerId));
  });
  $('#customerDetail').addEventListener('click', (event) => {
    if (event.target.closest('[data-close-customer]')) closeCustomer();
  });

  // Password modal
  $('#passwordForm').addEventListener('submit', submitPassword);
  $('#passwordClose').addEventListener('click', () =>
    $('#passwordModal').close(),
  );
  $('#passwordModal').addEventListener('click', (event) => {
    if (event.target === $('#passwordModal')) $('#passwordModal').close();
  });

  // Auth modal
  $('#authForm').addEventListener('submit', submitAuth);
  $('#authSwitch').addEventListener('click', () => {
    state.authMode = state.authMode === 'signin' ? 'signup' : 'signin';
    renderAuthModal();
  });
  $('#authClose').addEventListener('click', () => $('#authModal').close());
  $('#authModal').addEventListener('click', (event) => {
    if (event.target === $('#authModal')) $('#authModal').close();
  });
  $('#loginBtn').addEventListener('click', () => openAuth('signin'));
}

/* ── Boot ──────────────────────────────────────────────────────────── */
async function restoreSession() {
  if (!state.session) return;
  try {
    const user = await api('/auth/me');
    saveSession({ ...state.session, user });
  } catch {
    saveSession(null);
  }
}

async function init() {
  bindEvents();
  renderDateStrip();
  renderAuthSlot();
  renderSummary();
  syncBookingVisibility();
  await restoreSession();
  await loadCatalog();
  filterAdminNav();
}

init();
