/* =====================================================================
   ระบบส่งแลกวัสดุปราศจากเชื้อ — Frontend logic
   ระบบใช้งานฐานข้อมูลจริงผ่าน Google Apps Script Web App เท่านั้น
   ===================================================================== */

const DEMO_MODE = false;
const DEMO_DB_KEY = 'sterileExchangeDemoDB_v1';
const USER_LIST_PAGE_SIZE = 10;
let userListPage = 1;
let editingRequestId = '';

/* ------------------------- DEMO MODE MOCK BACKEND ------------------------- */
function demoLoadDB() {
  let db = JSON.parse(localStorage.getItem(DEMO_DB_KEY) || 'null');
  if (!db) {
    db = {
      master: [
        { itemName: 'ชุดเปิดแผลเล็ก (Set A)', mainCategory: 'ชุดทำแผล', unit: 'ชุด' },
        { itemName: 'ผ้าห่อเครื่องมือใหญ่', mainCategory: 'ผ้าห่อ', unit: 'ผืน' },
        { itemName: 'สำลีก้อนปราศจากเชื้อ', mainCategory: 'สำลี/ผ้าก๊อซ', unit: 'ห่อ' },
        { itemName: 'ชุดทำคลอด', mainCategory: 'ชุดทำคลอด', unit: 'ชุด' },
        { itemName: 'ผ้าก๊อซปราศจากเชื้อ 4x4', mainCategory: 'สำลี/ผ้าก๊อซ', unit: 'ห่อ' },
        { itemName: 'ชุดใส่สายสวนหลอดเลือดกลาง', mainCategory: 'ชุดหัตถการ', unit: 'ชุด' }
      ],
      headers: [],
      lines: [],
      carryForward: [],
      seq: 0
    };
    localStorage.setItem(DEMO_DB_KEY, JSON.stringify(db));
  }
  return db;
}
function demoSaveDB(db) { localStorage.setItem(DEMO_DB_KEY, JSON.stringify(db)); }
function demoNow() {
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  return `${pad(d.getDate())}/${pad(d.getMonth() + 1)}/${d.getFullYear()} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}
function demoRequestNo(db) {
  db.seq += 1;
  const d = new Date();
  const pad = n => String(n).padStart(2, '0');
  const today = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  return `ST-REQ-${today}-${String(db.seq).padStart(3, '0')}`;
}
function demoNum(v, fb) { fb = fb || 0; const n = Number(v); return isNaN(n) ? fb : n; }

async function demoApi(action, payload) {
  const db = demoLoadDB();
  const now = demoNow();

  const getReq = (id) => {
    const header = db.headers.find(h => h.requestId === id);
    if (!header) throw new Error('ไม่พบใบเบิก');
    const lines = db.lines.filter(l => l.requestId === id).sort((a, b) => a.lineNo - b.lineNo);
    return { header, lines };
  };
  const summarize = (r) => ({
    requestId: r.header.requestId, requestNo: r.header.requestNo, requestDate: r.header.requestDate,
    ward: r.header.ward, shift: r.header.shift, status: r.header.status, requesterName: r.header.requesterName,
    submittedAt: r.header.submittedAt, updatedAt: r.header.lastUpdatedAt,
    totalRequested: r.lines.reduce((s, l) => s + demoNum(l.requestedQty), 0),
    totalCounted: r.lines.reduce((s, l) => s + demoNum(l.countedQty), 0),
    totalIssued: r.lines.reduce((s, l) => s + demoNum(l.issuedQty), 0),
    totalOutstanding: r.lines.reduce((s, l) => s + demoNum(l.outstandingQty), 0)
  });

  switch (action) {
    case 'getWards': {
      const wards = [];
      return { status: 'success', data: wards };
    }
    case 'getAppMeta':
      return { status: 'success', data: { checkedAt: now } };
    case 'getSterileMaster': {
      const carryMap = {};
      db.carryForward.forEach(c => { if (c.ward === payload.ward && demoNum(c.outstandingQty) > 0) carryMap[c.itemName] = demoNum(c.outstandingQty); });
      const items = db.master.map(m => ({
        itemName: m.itemName, mainCategory: m.mainCategory, unit: m.unit, carriedQty: carryMap[m.itemName] || 0
      }));
      return { status: 'success', data: items };
    }
    case 'getWardRequests': {
      const data = db.headers.filter(h => h.ward === payload.ward).map(h => summarize(getReq(h.requestId)))
        .sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      return { status: 'success', data };
    }
    case 'getAdminRequests': {
      let data = db.headers.map(h => summarize(getReq(h.requestId)));
      if (payload.status) data = data.filter(d => d.status === payload.status);
      data = data.sort((a, b) => (b.updatedAt || '').localeCompare(a.updatedAt || ''));
      return { status: 'success', data };
    }
    case 'getRequestDetail':
      return { status: 'success', data: getReq(payload.requestId) };

    case 'submitRequest': {
      const requestId = 'r_' + Date.now() + '_' + Math.random().toString(36).slice(2, 7);
      const requestNo = demoRequestNo(db);
      const header = {
        requestId, requestNo, requestDate: payload.requestDate, ward: payload.ward, shift: payload.shift,
        status: 'submitted', requesterName: payload.requesterName, submittedAt: now,
        adminReceiverName: '', adminReceivedAt: '', adminCountedAt: '', adminIssuerName: '', adminIssuedAt: '',
        wardReceiverName: '', wardReceivedAt: '', lastUpdatedAt: now, lastUpdatedBy: payload.requesterName
      };
      db.headers.push(header);
      (payload.lines || []).forEach((l, idx) => {
        db.lines.push({
          requestId, lineNo: idx + 1, itemName: l.itemName, mainCategory: l.mainCategory, unit: l.unit,
          carriedQty: demoNum(l.carriedQty), exchangedQty: demoNum(l.exchangedQty), requestedQty: demoNum(l.requestedQty),
          wardNote: l.wardNote || '', countedQty: '', issuedQty: '', outstandingQty: '', adminNote: ''
        });
        const cf = db.carryForward.find(c => c.ward === payload.ward && c.itemName === l.itemName);
        if (cf) cf.outstandingQty = 0;
      });
      demoSaveDB(db);
      return { status: 'success', message: 'สร้างใบเบิกเรียบร้อยแล้ว', data: { requestId, requestNo } };
    }

    case 'adminReceiveRequest': {
      const r = getReq(payload.requestId);
      if (r.header.status !== 'submitted') throw new Error('ใบเบิกนี้ถูกรับไปแล้ว');
      r.header.status = 'received'; r.header.adminReceiverName = payload.receiverName; r.header.adminReceivedAt = now;
      r.header.lastUpdatedAt = now; r.header.lastUpdatedBy = payload.receiverName;
      demoSaveDB(db);
      return { status: 'success', message: 'รับใบเบิกเรียบร้อยแล้ว', data: { requestId: payload.requestId, status: 'received' } };
    }

    case 'adminRecordCount': {
      const r = getReq(payload.requestId);
      (payload.lines || []).forEach(pl => {
        const target = r.lines.find(l => l.lineNo === pl.lineNo);
        if (!target) return;
        target.countedQty = demoNum(pl.countedQty);
        target.adminNote = pl.adminNote || '';
      });
      r.header.status = 'processing'; r.header.adminCountedAt = now; r.header.lastUpdatedAt = now;
      r.header.lastUpdatedBy = payload.actorName || r.header.adminReceiverName;
      demoSaveDB(db);
      return { status: 'success', message: 'บันทึกรายการตอบรับเรียบร้อยแล้ว', data: { requestId: payload.requestId, status: 'processing' } };
    }

    case 'adminIssueRequest': {
      const r = getReq(payload.requestId);
      (payload.lines || []).forEach(pl => {
        const target = r.lines.find(l => l.lineNo === pl.lineNo);
        if (!target) return;
        const requestedQty = demoNum(pl.requestedQty, target.requestedQty);
        const issuedQty = demoNum(pl.issuedQty);
        target.issuedQty = issuedQty;
        target.outstandingQty = Math.max(requestedQty - issuedQty, 0);
        if (pl.adminNote !== undefined) target.adminNote = pl.adminNote;
      });
      r.header.status = 'issued_waiting_receipt'; r.header.adminIssuerName = payload.issuerName; r.header.adminIssuedAt = now;
      r.header.lastUpdatedAt = now; r.header.lastUpdatedBy = payload.issuerName;
      demoSaveDB(db);
      return { status: 'success', message: 'บันทึกการจ่ายของเรียบร้อยแล้ว', data: { requestId: payload.requestId, status: 'issued_waiting_receipt' } };
    }

    case 'confirmWardReceipt': {
      const r = getReq(payload.requestId);
      if (r.header.status !== 'issued_waiting_receipt') throw new Error('ใบเบิกนี้ยังไม่อยู่ในสถานะรอรับของ');
      r.header.status = 'completed'; r.header.wardReceiverName = payload.receiverName; r.header.wardReceivedAt = now;
      r.header.lastUpdatedAt = now; r.header.lastUpdatedBy = payload.receiverName;
      r.lines.forEach(l => {
        const outstanding = demoNum(l.outstandingQty);
        if (outstanding <= 0) return;
        let cf = db.carryForward.find(c => c.ward === r.header.ward && c.itemName === l.itemName);
        if (cf) cf.outstandingQty = demoNum(cf.outstandingQty) + outstanding;
        else db.carryForward.push({ ward: r.header.ward, itemName: l.itemName, mainCategory: l.mainCategory, unit: l.unit, outstandingQty: outstanding });
      });
      demoSaveDB(db);
      return { status: 'success', message: 'รับของและปิดงานเรียบร้อยแล้ว', data: { requestId: payload.requestId, status: 'completed' } };
    }

    default:
      throw new Error('Unknown demo action: ' + action);
  }
}

/* ------------------------------- API WRAPPER ------------------------------- */
async function callApi(action, payload) {
  payload = payload || {};
  if (DEMO_MODE) {
    await new Promise(r => setTimeout(r, 180)); // จำลอง latency เล็กน้อย
    try {
      const res = await demoApi(action, payload);
      if (res.status === 'error') throw new Error(res.message);
      return res.data !== undefined ? res.data : res;
    } catch (err) {
      throw new Error(err.message || String(err));
    }
  }
  const res = await fetch(STERILE_API, {
    method: 'POST',
    body: JSON.stringify(Object.assign({ action }, payload))
  });
  const json = await res.json();
  if (json.status === 'error') throw new Error(json.message || 'เกิดข้อผิดพลาด');
  return json.data;
}

/* --------------------------------- HELPERS --------------------------------- */
function escapeHtml(v) {
  return String(v === null || v === undefined ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}
function parseThaiDateParts(v) {
  if (!v) return null;
  if (v instanceof Date) {
    if (isNaN(v.getTime())) return null;
    return { day: v.getDate(), month: v.getMonth() + 1, year: v.getFullYear(), hour: v.getHours(), minute: v.getMinutes(), second: v.getSeconds() };
  }
  const value = String(v).trim();
  if (/^\d{4}-\d{2}-\d{2}T.*(?:Z|[+-]\d{2}:?\d{2})$/.test(value)) {
    const zonedDate = new Date(value);
    if (!isNaN(zonedDate.getTime())) {
      const zonedParts = new Intl.DateTimeFormat('en-GB', {
        timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit',
        hour: '2-digit', minute: '2-digit', second: '2-digit', hourCycle: 'h23'
      }).formatToParts(zonedDate).reduce((result, part) => {
        if (part.type !== 'literal') result[part.type] = Number(part.value);
        return result;
      }, {});
      return { day: zonedParts.day, month: zonedParts.month, year: zonedParts.year, hour: zonedParts.hour, minute: zonedParts.minute, second: zonedParts.second };
    }
  }
  let match = value.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T ](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (match) return { day: Number(match[3]), month: Number(match[2]), year: Number(match[1]), hour: Number(match[4] || 0), minute: Number(match[5] || 0), second: Number(match[6] || 0) };
  match = value.match(/^(\d{2})\/(\d{2})\/(\d{4})(?:[ T](\d{2}):(\d{2})(?::(\d{2}))?)?/);
  if (match) return { day: Number(match[1]), month: Number(match[2]), year: Number(match[3]), hour: Number(match[4] || 0), minute: Number(match[5] || 0), second: Number(match[6] || 0) };
  return null;
}
function fmtDate(v) {
  const parts = parseThaiDateParts(v);
  return parts ? `${String(parts.day).padStart(2, '0')}/${String(parts.month).padStart(2, '0')}/${parts.year < 2400 ? parts.year + 543 : parts.year}` : '-';
}
function fmtDateTime(v) {
  const parts = parseThaiDateParts(v);
  return parts ? `${fmtDate(v)} ${String(parts.hour).padStart(2, '0')}:${String(parts.minute).padStart(2, '0')}:${String(parts.second || 0).padStart(2, '0')} น.` : '-';
}
const STATUS_LABELS = {
  submitted: 'รอแอดมินรับใบเบิก',
  received: 'แอดมินรับแล้ว รอบันทึกตอบรับ',
  processing: 'กำลังดำเนินการ (นับ/เตรียมจ่าย)',
  awaiting_afternoon: 'รอจ่ายรอบบ่าย',
  awaiting_next_day: 'รอจ่ายวันถัดไป',
  awaiting_scheduled: 'รอจ่ายตามกำหนด',
  awaiting_ward_response: 'ไม่มีในคลัง (ปิดรายการค้างจ่าย)',
  issued_waiting_receipt: 'จ่ายครบแล้ว รอหน่วยงานรับของ',
  completed: 'เสร็จสิ้น',
  cancelled: 'ยกเลิก'
};
function statusTag(status) {
  return `<span class="tag tag-${status}">${STATUS_LABELS[status] || status}</span>`;
}
function toast(icon, title) {
  Swal.fire({ icon, title, timer: 1800, showConfirmButton: false, toast: true, position: 'top-end' });
}
function num(v) { const n = Number(v); return isNaN(n) ? 0 : n; }
function localDateISO(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Bangkok', year: 'numeric', month: '2-digit', day: '2-digit' }).formatToParts(new Date());
  const get = type => Number(parts.find(p => p.type === type)?.value || 0);
  const d = new Date(Date.UTC(get('year'), get('month') - 1, get('day') + offsetDays));
  return d.toISOString().slice(0, 10);
}
function displayScheduleDate(value) {
  return value ? fmtDate(value) : '-';
}


function logoutSystem() {
  sessionStorage.clear();
  document.getElementById('appSidebar')?.classList.add('hidden');
  document.getElementById('appShellOverlay')?.classList.add('hidden');
  window.location.replace(window.location.pathname);
}

/* --------------------------------- BOOTSTRAP --------------------------------- */
const CENTRAL_SUPPLY_WARD = 'จ่ายกลาง';

async function bootstrap() {
  const urlParams = new URLSearchParams(window.location.search);
  if (!urlParams.get('ward') && urlParams.get('role') !== 'admin') {
    window.location.replace('index.html');
    return;
  }

  // หน่วยงาน "จ่ายกลาง" ได้สิทธิ์แอดมินของระบบแลกวัสดุปราศจากเชื้อโดยอัตโนมัติ
  const wardParam = (urlParams.get('ward') || sessionStorage.getItem('aide_ward') || '').trim();
  const isCentralSupply = wardParam === CENTRAL_SUPPLY_WARD;

  if (urlParams.get('role') === 'admin' || isCentralSupply) {
    currentRole = 'admin';
    currentWard = '';
    sessionStorage.setItem('sterile_role', 'admin');
    sessionStorage.removeItem('sterile_ward');
  } else if (urlParams.get('ward')) {
    currentRole = 'user';
    currentWard = urlParams.get('ward');
    sessionStorage.setItem('sterile_role', 'user');
    sessionStorage.setItem('sterile_ward', currentWard);
  }

  if (currentRole === 'user' && currentWard) { enterApp(); return; }
  if (currentRole === 'admin') { enterApp(); return; }
  window.location.replace('index.html');
}

async function enterApp() {
  document.getElementById('page').classList.remove('hidden');
  document.getElementById('appSidebar')?.classList.remove('hidden');
  document.getElementById('appShellOverlay')?.classList.remove('hidden');
  document.getElementById('navRoleText').textContent = 'บทบาท: ' + (currentRole === 'admin' ? 'แอดมิน (หน่วยจ่ายกลาง)' : 'หน่วยงาน');
  document.getElementById('navWardText').textContent = currentRole === 'admin' ? 'หน่วยงาน: ทั้งหมด' : ('หน่วยงาน: ' + currentWard);
  
  if (currentRole === 'admin') {
    document.getElementById('navNotificationBtn').classList.remove('hidden');
  } else {
    document.getElementById('navNotificationBtn').classList.add('hidden');
  }
  
  await refreshWorkspace();
  startAutoRefresh();
}

let refreshTimer = null;
function startAutoRefresh() {
  if (refreshTimer) clearInterval(refreshTimer);
  refreshTimer = setInterval(async () => {
    try {
      if (currentRole === 'admin') {
        const reqs = await callApi('getAdminRequests', { status: '' });
        adminRequests = reqs || [];
        updateAdminNotificationBadge();
        renderAdminQueue();
        renderAdminProcessing();
        renderAdminWaiting();
        renderAdminHistory();
      } else {
        const reqs = await callApi('getWardRequests', { ward: currentWard });
        userRequests = reqs || [];
        renderUserDashboard();
        renderUserList();
      }
    } catch (e) {
      console.warn("Auto-refresh error:", e);
    }
  }, 120000); // ทุก 2 นาที
}

function updateAdminNotificationBadge() {
  const queueCount = adminRequests.filter(r => r.status === 'submitted').length;
  const badge = document.getElementById('navNotificationBadge');
  if (queueCount > 0) {
    badge.textContent = queueCount > 99 ? '99+' : queueCount;
    badge.classList.remove('hidden');
  } else {
    badge.classList.add('hidden');
  }
}

function toggleAdminNotifications() {
  if (currentRole !== 'admin') return;
  const btn = document.querySelector('#adminWorkspace .sidebar button[onclick*="adminQueue"]');
  if(btn) switchPanel('admin', 'adminQueue', btn);
}

async function refreshWorkspace() {
  document.getElementById('loaderSection').classList.remove('hidden');
  document.getElementById('app').classList.add('hidden');
  try {
    if (currentRole === 'admin') {
      document.getElementById('adminWorkspace').classList.remove('hidden');
      document.getElementById('userWorkspace').classList.add('hidden');
      await loadAdminWorkspace();
      updateAdminNotificationBadge();
    } else {
      document.getElementById('userWorkspace').classList.remove('hidden');
      document.getElementById('adminWorkspace').classList.add('hidden');
      await loadUserWorkspace();
    }
    document.getElementById('loaderSection').classList.add('hidden');
    document.getElementById('app').classList.remove('hidden');
  } catch (err) {
    document.getElementById('loaderSection').classList.add('hidden');
    Swal.fire('เกิดข้อผิดพลาด', err.message, 'error');
  }
}

function switchPanel(scope, panelId, btn) {
  const root = scope === 'admin' ? document.getElementById('adminWorkspace') : document.getElementById('userWorkspace');
  root.querySelectorAll('.panel').forEach(p => p.classList.remove('active'));
  root.querySelector('#' + panelId).classList.add('active');
  btn.parentElement.querySelectorAll('.menu-item').forEach(b => b.classList.remove('active'));
  btn.classList.add('active');
}

/* ==================================================================
   USER WORKSPACE
   ================================================================== */
async function loadUserWorkspace() {
  const [master, requests] = await Promise.all([
    callApi('getSterileMaster', { ward: currentWard }),
    callApi('getWardRequests', { ward: currentWard })
  ]);
  masterItems = master || [];
  userRequests = requests || [];
  userListPage = 1;
  masterSearchTerm = '';
  selectedMasterItemIndex = -1;
  draftLines = [];
  const search = document.getElementById('masterItemSearch');
  if (search) search.value = '';
  if (search && !search.dataset.bound) {
    search.addEventListener('input', event => {
      masterSearchTerm = event.target.value.trim().toLocaleLowerCase('th-TH');
      renderMasterSearchResults();
    });
    search.dataset.bound = 'true';
  }
  renderMasterSearchResults();
  renderDraftLines();
  renderUserDashboard();
  renderUserList();
}

function renderUserDashboard() {
  const orderedRequests = userRequests.slice().sort((a, b) => requestSortValue(b) - requestSortValue(a));
  const open = orderedRequests.filter(r => ['submitted', 'received', 'processing', 'awaiting_afternoon', 'awaiting_next_day', 'awaiting_scheduled', 'awaiting_ward_response'].includes(r.status)).length;
  const awaitReceipt = orderedRequests.filter(r => r.status === 'issued_waiting_receipt' || Number(r.totalReadyReceipt || 0) > 0);
  document.getElementById('userOpenMetric').textContent = open;
  document.getElementById('userAwaitMetric').textContent = awaitReceipt.length;
  document.getElementById('dashSubmitted').textContent = orderedRequests.filter(r => r.status === 'submitted').length;
  document.getElementById('dashProcessing').textContent = orderedRequests.filter(r => ['received', 'processing', 'awaiting_afternoon', 'awaiting_next_day', 'awaiting_scheduled', 'awaiting_ward_response'].includes(r.status)).length;
  document.getElementById('dashWaitingReceipt').textContent = awaitReceipt.length;
  document.getElementById('dashCompleted').textContent = orderedRequests.filter(r => r.status === 'completed').length;

  const awaitBody = document.getElementById('userDashAwaitBody');
  awaitBody.innerHTML = awaitReceipt.length
    ? awaitReceipt.map(rowHtmlUser).join('')
    : `<tr class="empty-row"><td colspan="8">ไม่มีรายการรอลงรับของ</td></tr>`;

  const processing = orderedRequests.filter(r => ['submitted', 'received', 'processing', 'awaiting_afternoon', 'awaiting_next_day', 'awaiting_scheduled', 'awaiting_ward_response'].includes(r.status));
  const processingBody = document.getElementById('userDashProcessingBody');
  if (processingBody) {
    processingBody.innerHTML = processing.length
      ? processing.map(rowHtmlUser).join('')
      : `<tr class="empty-row"><td colspan="8">ไม่มีรายการที่กำลังดำเนินการ</td></tr>`;
  }

  const completed = orderedRequests.filter(r => r.status === 'completed');
  const compBody = document.getElementById('userDashCompletedBody');
  compBody.innerHTML = completed.length
    ? completed.map(rowHtmlUser).join('')
    : `<tr class="empty-row"><td colspan="8">ยังไม่มีรายการที่เสร็จสิ้น</td></tr>`;
}

function rowHtmlUser(r) {
  let actionBtn = `<button class="table-btn secondary" onclick="viewRequest('${r.requestId}')"><i class="fas fa-eye"></i> ดู</button>`;
  if (Number(r.totalAwaitingWardResponse || 0) > 0) {
    actionBtn += `<button class="table-btn primary" onclick="viewRequest('${r.requestId}')"><i class="fas fa-reply"></i> ตอบกลับรายการไม่มีของ (${r.totalAwaitingWardResponse})</button>`;
  }
  if (Number(r.totalReadyReceipt || 0) > 0) {
    actionBtn += `<button class="table-btn primary" onclick="openReceiveModal('${r.requestId}')"><i class="fas fa-hand-holding"></i> รับของ/ลงชื่อ (${r.totalReadyReceipt})</button>`;
  }
  if (r.status === 'submitted') {
    actionBtn += `<button class="table-btn primary" onclick="editRequest('${r.requestId}')"><i class="fas fa-pen"></i> แก้ไข</button>`;
    actionBtn += `<button class="table-btn secondary" onclick="printRequest('${r.requestId}','issue')"><i class="fas fa-print"></i> พิมพ์ใบเบิก</button>`;
  }
  if (r.status === 'completed') {
    actionBtn += `<button class="table-btn success" onclick="printRequest('${r.requestId}','summary')"><i class="fas fa-print"></i> พิมพ์ใบสรุป</button>`;
  }
  return `<tr>
<td>${escapeHtml(r.requestNo)}</td><td>${escapeHtml(fmtDateTime(r.updatedAt || r.requestDate))}</td><td>${escapeHtml(r.shift)}</td>
    <td>${statusTag(r.status)}${Number(r.totalReadyReceipt || 0) > 0 ? `<div style="font-size:.72rem;color:#0f766e;margin-top:3px">พร้อมรับของ ${r.totalReadyReceipt} รายการ</div>` : ''}</td><td>${r.totalRequested}</td><td>${r.totalIssued}</td><td>${r.totalOutstanding}</td>
    <td>${actionBtn}</td></tr>`;
}

function renderUserList() {
  const body = document.getElementById('userListBody');
  if (!body) return;
  const sortedRequests = userRequests.slice().sort((a, b) => requestSortValue(b) - requestSortValue(a));
  const totalPages = Math.max(1, Math.ceil(sortedRequests.length / USER_LIST_PAGE_SIZE));
  userListPage = Math.min(Math.max(1, userListPage), totalPages);
  const start = (userListPage - 1) * USER_LIST_PAGE_SIZE;
  const pageRows = sortedRequests.slice(start, start + USER_LIST_PAGE_SIZE);
  body.innerHTML = pageRows.length
    ? pageRows.map(rowHtmlUser).join('')
    : `<tr class="empty-row"><td colspan="8">ยังไม่มีใบเบิก</td></tr>`;
  renderUserListPagination(sortedRequests.length, totalPages);
}

function requestSortValue(request) {
  const parts = parseThaiDateParts(request.updatedAt || request.submittedAt || request.requestDate);
  if (!parts) return 0;
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second);
}

function renderUserListPagination(totalItems, totalPages) {
  const pagination = document.getElementById('userListPagination');
  if (!pagination) return;
  if (totalItems <= USER_LIST_PAGE_SIZE) {
    pagination.innerHTML = '';
    return;
  }
  const buttons = [];
  for (let page = 1; page <= totalPages; page += 1) {
    buttons.push(`<button type="button" class="pagination-btn${page === userListPage ? ' active' : ''}" onclick="goToUserListPage(${page})">${page}</button>`);
  }
  pagination.innerHTML = `
    <span>แสดง ${(userListPage - 1) * USER_LIST_PAGE_SIZE + 1}-${Math.min(userListPage * USER_LIST_PAGE_SIZE, totalItems)} จาก ${totalItems} รายการ</span>
    <div class="pagination-buttons">
      <button type="button" class="pagination-btn" onclick="goToUserListPage(${userListPage - 1})" ${userListPage === 1 ? 'disabled' : ''}>ก่อนหน้า</button>
      ${buttons.join('')}
      <button type="button" class="pagination-btn" onclick="goToUserListPage(${userListPage + 1})" ${userListPage === totalPages ? 'disabled' : ''}>ถัดไป</button>
    </div>`;
}

function goToUserListPage(page) {
  userListPage = Number(page) || 1;
  renderUserList();
}

function renderMasterSearchResults() {
  const box = document.getElementById('masterSearchResults');
  if (!box) return;
  const query = masterSearchTerm;
  if (!query) {
    box.innerHTML = '';
    return;
  }
  const matches = masterItems.filter(item => `${item.itemName} ${item.mainCategory} ${item.unit}`.toLocaleLowerCase('th-TH').includes(query)).slice(0, 20);
  box.innerHTML = matches.length ? matches.map(item => {
    const idx = masterItems.indexOf(item);
    return `<button type="button" class="master-search-result" onclick="selectMasterItem(${idx})"><span>${escapeHtml(item.itemName)}</span><small>${escapeHtml(item.mainCategory)} / ${escapeHtml(item.unit)}</small></button>`;
  }).join('') : '<div class="master-picker-hint">ไม่พบรายการจากฐานข้อมูลกลาง</div>';
}

function selectMasterItem(idx) {
  const item = masterItems[idx];
  if (!item) return;
  selectedMasterItemIndex = idx;
  document.getElementById('customMasterFields')?.classList.add('hidden');
  document.getElementById('selectedMasterItem')?.closest('.field')?.classList.remove('hidden');
  document.getElementById('selectedMasterUnit')?.closest('.field')?.classList.remove('hidden');
  document.getElementById('selectedMasterItem').value = item.itemName;
  document.getElementById('selectedMasterUnit').value = item.unit || '-';
  document.getElementById('masterSearchResults').innerHTML = '';
  document.getElementById('masterItemSearch').value = item.itemName;
  masterSearchTerm = '';
  document.getElementById('builderExchangedQty').focus();
}

function selectOtherMasterItem() {
  selectedMasterItemIndex = -2;
  document.getElementById('masterSearchResults').innerHTML = '';
  document.getElementById('masterItemSearch').value = '';
  document.getElementById('selectedMasterItem').value = 'รายการอื่นๆ (เฉพาะหน่วยงาน)';
  document.getElementById('selectedMasterUnit').value = '-';
  document.getElementById('selectedMasterItem')?.closest('.field')?.classList.add('hidden');
  document.getElementById('selectedMasterUnit')?.closest('.field')?.classList.add('hidden');
  document.getElementById('customMasterFields')?.classList.remove('hidden');
  document.getElementById('customMasterItemName').focus();
}

function saveDraftLine() {
  const isCustom = selectedMasterItemIndex === -2;
  const item = isCustom ? null : masterItems[selectedMasterItemIndex];
  if (!isCustom && !item) return toast('warning', 'กรุณาค้นหาและเลือกรายการวัสดุก่อน');
  const customName = isCustom ? document.getElementById('customMasterItemName').value.trim() : '';
  if (isCustom && !customName) return toast('warning', 'กรุณาระบุชื่อรายการ');
  const exchangedRaw = document.getElementById('builderExchangedQty').value;
  const requestedRaw = document.getElementById('builderRequestedQty').value;
  const exchangedQty = Number(exchangedRaw);
  const requestedQty = Number(requestedRaw);
  const wardNote = document.getElementById('builderWardNote').value.trim();
  if (!Number.isInteger(exchangedQty) || exchangedQty < 0 || !Number.isInteger(requestedQty) || requestedQty < 0) {
    return toast('warning', 'จำนวนส่งแลกและจำนวนขอเบิกต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป');
  }
  if (exchangedQty <= 0 && requestedQty <= 0) return toast('warning', 'กรุณากรอกจำนวนส่งแลกหรือขอเบิก');
  const line = isCustom
    ? { itemName: customName, mainCategory: 'รายการเฉพาะหน่วยงาน', unit: '-', carriedQty: 0, exchangedQty, requestedQty, wardNote }
    : { itemName: item.itemName, mainCategory: item.mainCategory, unit: item.unit, carriedQty: item.carriedQty || 0, exchangedQty, requestedQty, wardNote };
  const existing = draftLines.findIndex(row => row.itemName === line.itemName && row.mainCategory === line.mainCategory && row.unit === line.unit);
  if (existing >= 0) draftLines[existing] = line; else draftLines.push(line);
  selectedMasterItemIndex = -1;
  document.getElementById('selectedMasterItem').value = '';
  document.getElementById('selectedMasterUnit').value = '';
  document.getElementById('masterItemSearch').value = '';
  document.getElementById('customMasterFields')?.classList.add('hidden');
  document.getElementById('selectedMasterItem')?.closest('.field')?.classList.remove('hidden');
  document.getElementById('selectedMasterUnit')?.closest('.field')?.classList.remove('hidden');
  const customNameInput = document.getElementById('customMasterItemName');
  if (customNameInput) customNameInput.value = '';
  document.getElementById('builderExchangedQty').value = 0;
  document.getElementById('builderRequestedQty').value = 0;
  document.getElementById('builderWardNote').value = '';
  renderDraftLines();
}

function renderDraftLines() {
  const body = document.getElementById('requestLineBody');
  if (!body) return;
  body.innerHTML = draftLines.length ? draftLines.map((line, idx) => `
    <tr><td>${escapeHtml(line.itemName)}<div style="color:var(--muted);font-size:.72rem;">${escapeHtml(line.mainCategory)}</div></td>
      <td>${escapeHtml(line.unit)}</td><td>${line.carriedQty || '-'}</td><td>${line.exchangedQty || 0}</td><td>${line.requestedQty || 0}</td>
      <td>${escapeHtml(line.wardNote || '-')}</td><td><button type="button" class="table-btn secondary" onclick="removeDraftLine(${idx})"><i class="fas fa-trash"></i></button></td></tr>`).join('')
    : '<tr><td colspan="7" class="draft-empty">ยังไม่ได้บันทึกรายการ กรอกค้นหาและบันทึกจากด้านบน</td></tr>';
}

function removeDraftLine(idx) { draftLines.splice(idx, 1); renderDraftLines(); }

async function editRequest(requestId) {
  try {
    const detail = await callApi('getRequestDetail', { requestId });
    if (!detail || detail.header.status !== 'submitted') {
      throw new Error('ใบเบิกนี้ถูกรับโดยจ่ายกลางแล้ว จึงไม่สามารถแก้ไขได้');
    }
    editingRequestId = requestId;
    const dateParts = parseThaiDateParts(detail.header.requestDate);
    if (dateParts) {
      const year = dateParts.year > 2400 ? dateParts.year - 543 : dateParts.year;
      document.getElementById('reqDate').value = `${year}-${String(dateParts.month).padStart(2, '0')}-${String(dateParts.day).padStart(2, '0')}`;
    }
    document.getElementById('reqShift').value = detail.header.shift || '';
    document.getElementById('reqRequesterName').value = detail.header.requesterName || '';
    draftLines = detail.lines.map(line => ({
      itemName: line.itemName,
      mainCategory: line.mainCategory,
      unit: line.unit,
      carriedQty: num(line.carriedQty),
      exchangedQty: num(line.exchangedQty),
      requestedQty: num(line.requestedQty),
      wardNote: line.wardNote || ''
    }));
    const submitButton = document.getElementById('submitReqBtn');
    if (submitButton) submitButton.innerHTML = '<i class="fas fa-save"></i> บันทึกการแก้ไข';
    const createButton = document.querySelector('#userSidebar .menu-item[onclick*="startNewRequest"]');
    if (createButton) switchPanel('user', 'userCreate', createButton);
    renderDraftLines();
  } catch (err) {
    Swal.fire('แก้ไขใบเบิกไม่ได้', err.message, 'warning');
  }
}

function startNewRequest() {
  editingRequestId = '';
  draftLines = [];
  const form = document.getElementById('requestForm');
  if (form) form.reset();
  const submitButton = document.getElementById('submitReqBtn');
  if (submitButton) submitButton.innerHTML = '<i class="fas fa-paper-plane"></i> ส่งใบเบิก';
  const createButton = document.querySelector('#userSidebar .menu-item[onclick*="startNewRequest"]');
  if (createButton) switchPanel('user', 'userCreate', createButton);
  renderDraftLines();
}

function collectRequestLines() { return draftLines.slice(); }

async function submitRequest(event) {
  event.preventDefault();
  const requestDate = document.getElementById('reqDate').value;
  const shift = document.getElementById('reqShift').value;
  const requesterName = document.getElementById('reqRequesterName').value.trim();
  if (!requestDate || !shift || !requesterName) { toast('warning', 'กรุณากรอกข้อมูลให้ครบ'); return; }
  const lines = collectRequestLines();
  if (!lines.length) { toast('warning', 'กรุณากรอกจำนวนอย่างน้อย 1 รายการ'); return; }
  if (lines.some(l => !Number.isInteger(Number(l.exchangedQty)) || Number(l.exchangedQty) < 0 || !Number.isInteger(Number(l.requestedQty)) || Number(l.requestedQty) < 0)) {
    toast('warning', 'พบจำนวนส่งแลกหรือขอเบิกที่ไม่ใช่จำนวนเต็ม กรุณาแก้ไขก่อนส่งใบเบิก'); return;
  }

  const btn = document.getElementById('submitReqBtn');
  btn.disabled = true;
  try {
    const action = editingRequestId ? 'updateRequest' : 'submitRequest';
    const data = await callApi(action, { requestId: editingRequestId || undefined, ward: currentWard, requestDate, shift, requesterName, lines });
    toast('success', editingRequestId ? 'แก้ไขใบเบิกเรียบร้อยแล้ว' : 'ส่งใบเบิกเรียบร้อยแล้ว: ' + data.requestNo);
    editingRequestId = '';
    document.getElementById('requestForm').reset();
    btn.innerHTML = '<i class="fas fa-paper-plane"></i> ส่งใบเบิก';
    await loadUserWorkspace();
    const result = await Swal.fire({
      icon: 'success', title: 'สร้างใบเบิกสำเร็จ', text: `เลขที่ใบเบิก ${data.requestNo}`,
      showCancelButton: true, confirmButtonText: 'พิมพ์ใบเบิก', cancelButtonText: 'ปิด'
    });
    if (result.isConfirmed) printRequest(data.requestId, 'issue');
    const listButton = document.querySelector('#userSidebar .menu-item[onclick*="userList"]');
    if (listButton) switchPanel('user', 'userList', listButton);
  } catch (err) {
    Swal.fire('เกิดข้อผิดพลาด', err.message, 'error');
  } finally {
    btn.disabled = false;
  }
}

async function viewRequest(requestId) {
  const detail = await callApi('getRequestDetail', { requestId });
  const rowsHtml = detail.lines.map(l => `
    <tr><td>${escapeHtml(l.itemName)}<div style="font-size:.75rem;color:var(--muted)">${({pending:'รอดำเนินการ',processing:'กำลังเตรียมจ่าย',awaiting_afternoon:'รอจ่ายรอบบ่าย',awaiting_next_day:'รอจ่ายวันถัดไป',awaiting_scheduled:'รอจ่ายตามกำหนด',awaiting_ward_response:'ไม่มีในคลัง (ยกเลิกยอดค้าง)',issued_waiting_receipt:'รอหน่วยงานรับของ',completed:'รับของแล้ว',cancelled:'ยกเลิก'})[l.lineStatus] || ''}${['awaiting_afternoon','awaiting_next_day','awaiting_scheduled'].includes(l.lineStatus) && l.scheduledIssueDate ? ' • กำหนดจ่าย '+displayScheduleDate(l.scheduledIssueDate) : ''}</div></td><td>${l.carriedQty || 0}</td><td>${l.exchangedQty}</td>
    <td>${l.requestedQty}</td><td>${l.countedQty || '-'}</td><td>${l.issuedQty || '-'}</td>
    <td>${l.outstandingQty || '-'}</td><td>${escapeHtml(l.adminNote || l.wardNote || '')}${l.cancelReason ? '<div><b>เหตุผลยกเลิก:</b> '+escapeHtml(l.cancelReason)+'</div>' : ''}${currentRole === 'user' && l.lineStatus === 'awaiting_ward_response' ? `<div style="margin-top:6px"><button class="table-btn primary" onclick="respondUnavailableLineUI('${requestId}',${l.lineNo},'${escapeHtml(l.itemName)}')">เลือก: รอรับภายหลัง / ยกเลิก</button></div>` : ''}</td></tr>`).join('');
openModal(`ใบเบิก ${detail.header.requestNo}`, `${detail.header.ward} • วันที่ใบเบิก ${fmtDate(detail.header.requestDate)} • ทำรายการ ${fmtDateTime(detail.header.submittedAt)} • เวร${detail.header.shift}`, `
    <p style="margin-bottom:12px;">สถานะ: ${statusTag(detail.header.status)}</p>
    <div class="table-wrap"><table>
      <thead><tr><th>รายการ</th><th>ยกมา</th><th>ส่งแลก</th><th>ขอเบิก</th><th>นับได้</th><th>จ่าย</th><th>คงค้าง</th><th>หมายเหตุ / การตอบกลับ</th></tr></thead>
      <tbody>${rowsHtml}</tbody>
    </table></div>
    \${detail.editHistory?.length ? \`<h4 style="margin:16px 0 8px;">ประวัติการแก้ไขใบเบิกโดยจ่ายกลาง</h4><div class="table-wrap"><table><thead><tr><th>วันเวลา</th><th>รายการ</th><th>การแก้ไข</th><th>เดิม</th><th>ใหม่</th><th>เหตุผล</th><th>ผู้ดำเนินการ</th></tr></thead><tbody>\${detail.editHistory.map(x => '<tr><td>'+fmtDateTime(x.createdAt)+'</td><td>'+escapeHtml(x.itemName)+'</td><td>'+(x.action==='line_added'?'เพิ่มรายการ':'แก้จำนวนขอเบิก')+'</td><td>'+escapeHtml(x.oldValue||'-')+'</td><td>'+escapeHtml(x.newValue||'-')+'</td><td>'+escapeHtml(x.reason||'-')+'</td><td>'+escapeHtml(x.changedBy||'-')+'</td></tr>').join('')}</tbody></table></div>\` : ''}
    ${detail.scheduleHistory?.length ? `<h4 style="margin:16px 0 8px;">ประวัติการกำหนด/เปลี่ยนวันจ่าย</h4><div class="table-wrap"><table><thead><tr><th>วันเวลา</th><th>รายการที่</th><th>กำหนดเดิม</th><th>กำหนดใหม่</th><th>ผู้เปลี่ยน</th><th>หมายเหตุ</th></tr></thead><tbody>${detail.scheduleHistory.map(x => `<tr><td>${fmtDateTime(x.createdAt)}</td><td>${x.lineNo}</td><td>${escapeHtml(x.fromScheduleType || '-')} ${x.fromScheduledDate ? ' • '+fmtDate(x.fromScheduledDate) : ''}</td><td>${escapeHtml(x.toScheduleType || '-')} ${x.toScheduledDate ? ' • '+fmtDate(x.toScheduledDate) : ''}</td><td>${escapeHtml(x.changedBy || '-')}</td><td>${escapeHtml(x.note || '-')}</td></tr>`).join('')}</tbody></table></div>` : ''}
  `);
}

async function respondUnavailableLineUI(requestId, lineNo, itemName) {
  const choice = await Swal.fire({
    title: 'รายการไม่มีในคลัง',
    text: itemName + ' — กรุณาเลือกว่าจะรอรับภายหลังหรือยกเลิกรายการ',
    icon: 'question', showDenyButton: true, showCancelButton: true,
    confirmButtonText: 'รอรับภายหลัง', denyButtonText: 'ยกเลิกรายการ', cancelButtonText: 'ปิด',
    confirmButtonColor: '#2563a6', denyButtonColor: '#c44f4f'
  });
  if (choice.isDismissed) return;
  let reason = '';
  if (choice.isDenied) {
    const result = await Swal.fire({ title: 'ยืนยันยกเลิกรายการ', input: 'textarea', inputLabel: 'เหตุผล (ถ้ามี)', inputPlaceholder: 'ระบุเหตุผล...', showCancelButton: true, confirmButtonText: 'ยืนยันยกเลิก', cancelButtonText: 'กลับ', confirmButtonColor: '#c44f4f' });
    if (!result.isConfirmed) return;
    reason = String(result.value || '').trim();
  }
  try {
    const result = await callApi('respondUnavailableLine', { requestId, lineNo, decision: choice.isConfirmed ? 'wait' : 'cancel', reason, ward: currentWard, actorName: currentWard || 'หน่วยงาน' });
    toast('success', choice.isConfirmed ? 'บันทึกแล้ว รอรับภายหลังและส่งกลับเข้าคิวจ่ายกลาง' : 'ยกเลิกรายการแล้ว');
    await loadUserWorkspace();
    if (result.requestId) viewRequest(requestId);
  } catch (err) { Swal.fire('ดำเนินการไม่สำเร็จ', err.message, 'error'); }
}

function openReceiveModal(requestId) {
  callApi('getRequestDetail', { requestId }).then(detail => {
    const readyLines = detail.lines.filter(l => l.lineStatus === 'issued_waiting_receipt');
    if (!readyLines.length) { Swal.fire('ยังไม่มีรายการพร้อมรับ','รายการที่จ่ายครบแล้วจะแสดงให้รับของที่นี่','info'); return; }
    const rowsHtml = readyLines.map(l => `
      <tr><td>${escapeHtml(l.itemName)}</td><td>${l.requestedQty}</td><td>${l.countedQty || 0}</td>
      <td>${l.issuedQty || 0}</td><td>${l.outstandingQty || 0}</td><td>${escapeHtml(l.wardNote || '')}${l.adminNote ? '<div><b>จ่ายกลาง:</b> '+escapeHtml(l.adminNote)+'</div>' : ''}</td></tr>`).join('');
    openModal(`ตรวจสอบและรับของ — ${detail.header.requestNo}`, ['awaiting_afternoon','awaiting_next_day','awaiting_scheduled'].includes(detail.header.status) ? 'รับเฉพาะรายการที่จ่ายครบแล้ว ส่วนรายการที่ยังค้างจ่ายจะอยู่ในใบเบิกเดิมตามวันที่กำหนด' : 'ตรวจสอบรายการให้ครบก่อนลงชื่อผู้รับ', `
      <div class="table-wrap"><table>
        <thead><tr><th>รายการ</th><th>ขอเบิก</th><th>นับได้</th><th>จ่าย</th><th>คงค้าง</th><th>หมายเหตุ</th></tr></thead>
        <tbody>${rowsHtml}</tbody>
      </table></div>
      <div class="field" style="margin-top:16px;max-width:320px;">
        ชื่อผู้รับของ (ลงชื่อ)
        <input type="text" id="wardReceiverName" placeholder="ชื่อ-นามสกุล">
      </div>
    `, [
      { label: 'ยืนยันรับของ / ปิดงาน', cls: 'primary-btn', onClick: () => confirmReceipt(requestId) }
    ]);
  });
}

async function confirmReceipt(requestId) {
  const receiverName = document.getElementById('wardReceiverName').value.trim();
  if (!receiverName) { toast('warning', 'กรุณากรอกชื่อผู้รับของ'); return; }
  try {
    const saved = await callApi('confirmWardReceipt', { requestId, receiverName });
    closeModal();
    toast('success', ['awaiting_afternoon','awaiting_next_day','awaiting_scheduled'].includes(saved.status) ? 'รับรายการที่จ่ายครบแล้ว ส่วนที่เหลือยังอยู่ในคิวจ่ายตามกำหนด' : 'รับของและปิดงานเรียบร้อยแล้ว');
    await loadUserWorkspace();
    if (saved.status === 'completed') {
      const choice = await Swal.fire({ icon: 'success', title: 'ปิดงานเรียบร้อย', showCancelButton: true, confirmButtonText: 'พิมพ์ใบสรุป', cancelButtonText: 'ปิด' });
      if (choice.isConfirmed) printRequest(requestId, 'summary');
    }
  } catch (err) {
    Swal.fire('เกิดข้อผิดพลาด', err.message, 'error');
  }
}

/* ==================================================================
   ADMIN WORKSPACE
   ================================================================== */

let sterileMasterAdminItems = [];
async function loadSterileMasterAdmin() {
  sterileMasterAdminItems = await callApi("getSterileMasterAdmin", { actorWard: "จ่ายกลาง" }) || [];
  renderSterileMasterAdmin();
}
function renderSterileMasterAdmin() {
  const body = document.getElementById("sterileMasterAdminBody");
  if (!body) return;
  const q = (document.getElementById("sterileMasterAdminSearch")?.value || "").trim().toLocaleLowerCase("th-TH");
  const rows = sterileMasterAdminItems.filter(x => (x.itemName + " " + x.mainCategory + " " + x.unit).toLocaleLowerCase("th-TH").includes(q));
  body.innerHTML = rows.length ? rows.map(x => "<tr><td>" + escapeHtml(x.itemName) + "</td><td>" + escapeHtml(x.mainCategory) + "</td><td>" + escapeHtml(x.unit) + "</td><td><span class=\"tag " + (x.isActive ? "tag-completed" : "tag-cancelled") + "\">" + (x.isActive ? "ใช้งาน" : "ปิดใช้งาน") + "</span></td><td><button class=\"table-btn primary\" onclick='openSterileMasterEditor(\"" + x.itemId + "\")'><i class=\"fas fa-pen\"></i> แก้ไข</button> " + (x.isActive ? "<button class=\"table-btn secondary\" onclick='deactivateSterileMaster(\"" + x.itemId + "\")'><i class=\"fas fa-trash\"></i> ลบ</button>" : "") + "</td></tr>").join("") : "<tr class=\"empty-row\"><td colspan=\"5\">ไม่พบรายการคลัง</td></tr>";
}
async function openSterileMasterEditor(itemId) {
  const item = itemId ? sterileMasterAdminItems.find(x => x.itemId === itemId) : null;
  const result = await Swal.fire({
    title: item ? "แก้ไขรายการคลัง" : "เพิ่มรายการคลัง",
    html: "<div style=\"text-align:left;display:grid;gap:10px\"><label class=\"field\">ชื่อรายการ<input id=\"smName\" class=\"swal2-input\" style=\"width:100%;margin:4px 0\" placeholder=\"ชื่อรายการวัสดุ\"></label><label class=\"field\">ประเภท<input id=\"smCategory\" class=\"swal2-input\" style=\"width:100%;margin:4px 0\" placeholder=\"เช่น Set, วัสดุทั่วไป\"></label><label class=\"field\">หน่วยนับ<input id=\"smUnit\" class=\"swal2-input\" style=\"width:100%;margin:4px 0\" placeholder=\"เช่น ชุด, ชิ้น, ห่อ\"></label></div>",
    didOpen: () => { document.getElementById("smName").value = item?.itemName || ""; document.getElementById("smCategory").value = item?.mainCategory || ""; document.getElementById("smUnit").value = item?.unit || ""; },
    showCancelButton: true, confirmButtonText: "บันทึก", cancelButtonText: "ยกเลิก", focusConfirm: false,
    preConfirm: () => { const v = { itemName: document.getElementById("smName").value.trim(), mainCategory: document.getElementById("smCategory").value.trim(), unit: document.getElementById("smUnit").value.trim() }; if (!v.itemName || !v.mainCategory || !v.unit) { Swal.showValidationMessage("กรุณากรอกข้อมูลให้ครบทุกช่อง"); return false; } return v; }
  });
  if (!result.isConfirmed) return;
  try { await callApi("saveSterileMaster", Object.assign({}, result.value, { itemId: item?.itemId, actorWard: "จ่ายกลาง" })); await loadSterileMasterAdmin(); toast("success", "บันทึกรายการคลังเรียบร้อยแล้ว"); } catch (e) { Swal.fire("บันทึกไม่สำเร็จ", e.message, "error"); }
}
async function deactivateSterileMaster(itemId) {
  const item = sterileMasterAdminItems.find(x => x.itemId === itemId); if (!item) return;
  const result = await Swal.fire({ title: "ปิดใช้งานรายการนี้?", text: item.itemName + " จะไม่แสดงให้หน่วยงานเลือกเบิก แต่ข้อมูลใบเบิกเดิมจะไม่ถูกลบ", icon: "warning", showCancelButton: true, confirmButtonText: "ยืนยันปิดใช้งาน", cancelButtonText: "ยกเลิก" });
  if (!result.isConfirmed) return;
  try { await callApi("deactivateSterileMaster", { itemId, actorWard: "จ่ายกลาง" }); await loadSterileMasterAdmin(); toast("success", "ปิดใช้งานรายการแล้ว"); } catch (e) { Swal.fire("ดำเนินการไม่สำเร็จ", e.message, "error"); }
}

async function loadAdminWorkspace() {
  adminRequests = await callApi('getAdminRequests', {});
  renderAdminAll();
  await loadSterileMasterAdmin();
}

function renderAdminAll() {
  const queue = adminRequests.filter(r => r.status === 'submitted');
  const processing = adminRequests.filter(r => ['received', 'processing'].includes(r.status)).sort((a,b) => String(a.nextScheduledIssueDate || '9999-99-99').localeCompare(String(b.nextScheduledIssueDate || '9999-99-99')));
  const dueAfternoon = adminRequests.filter(r => Number(r.totalAwaitingAfternoonToday || 0) > 0);
  const dueToday = adminRequests.filter(r => Number(r.totalDueToday || 0) > 0);
  const dueBacklog = adminRequests.filter(r => Number(r.totalAwaitingBacklog || 0) > 0);
  const waiting = adminRequests.filter(r => Number(r.totalReadyReceipt || 0) > 0);

  document.getElementById('adminQueueMetric').textContent = queue.length;
  document.getElementById('adminProcMetric').textContent = processing.length;

  // Sidebar badges count distinct pending request headers in each queue.
  const menuCounts = {
    adminQueueMenuCount: queue.length,
    adminProcessingMenuCount: processing.length,
    adminDueAfternoonMenuCount: dueAfternoon.length,
    adminDueTodayMenuCount: dueToday.length,
    adminBacklogMenuCount: dueBacklog.length
  };
  Object.entries(menuCounts).forEach(([id, count]) => {
    const badge = document.getElementById(id);
    if (badge) badge.textContent = String(count);
  });

  document.getElementById('adminQueueBody').innerHTML = queue.length ? queue.map(r => `
<tr><td>${escapeHtml(r.requestNo)}</td><td>${escapeHtml(r.ward)}</td><td>${fmtDate(r.updatedAt || r.requestDate)}</td>
    <td>${escapeHtml(r.shift)}</td><td>${escapeHtml(r.requesterName)}</td><td>${r.totalRequested}</td>
    <td><button class="table-btn primary" onclick="adminReceive('${r.requestId}')"><i class="fas fa-inbox"></i> รับใบเบิก</button>
      <button class="table-btn" style="background:#c44f4f;color:#fff" onclick="adminCancelRequestUI('${r.requestId}','all')"><i class="fas fa-trash"></i> ยกเลิกทั้งใบ</button></td></tr>`
  ).join('') : `<tr class="empty-row"><td colspan="7">ไม่มีใบเบิกรอรับ</td></tr>`;

  document.getElementById('adminProcessingBody').innerHTML = processing.length ? processing.map(r => `
<tr><td>${escapeHtml(r.requestNo)}</td><td>${escapeHtml(r.ward)}</td><td>${fmtDate(r.updatedAt || r.requestDate)}</td>
    <td>${escapeHtml(r.shift)}</td><td>${statusTag(r.status)}${(r.totalAwaitingAfternoon || r.totalAwaitingNextDay || r.totalAwaitingScheduled ) ? `<div style="font-size:.72rem;color:var(--muted);margin-top:4px;">ค้างจ่าย ${(r.totalAwaitingAfternoon||0)+(r.totalAwaitingNextDay||0)+(r.totalAwaitingScheduled||0)} รายการ${r.nextScheduledIssueDate ? ' • กำหนด '+fmtDate(r.nextScheduledIssueDate) : ''}${r.overdueScheduledCount ? ' • เกินกำหนด '+r.overdueScheduledCount : ''}</div>` : ''}</td><td>${r.totalRequested}</td>
    <td><button class="table-btn primary" onclick="openAdminWorkModal('${r.requestId}')"><i class="fas fa-clipboard-check"></i> จัดการ</button>
      ${['awaiting_afternoon','awaiting_next_day','awaiting_scheduled'].includes(r.status) ? `<button class="table-btn secondary" onclick="adminCancelRequestUI('${r.requestId}','pending')"><i class="fas fa-ban"></i> ยกเลิกรายการค้างจ่าย</button>` : ''}
      ${Number(r.totalIssued || 0) === 0 ? `<button class="table-btn" style="background:#c44f4f;color:#fff" onclick="adminCancelRequestUI('${r.requestId}','all')"><i class="fas fa-trash"></i> ยกเลิกทั้งใบ</button>` : ''}</td></tr>`
  ).join('') : `<tr class="empty-row"><td colspan="7">ไม่มีงานที่กำลังดำเนินการ</td></tr>`;

  const renderDueRows = (rows, countKey, qtyKey, dateKey, emptyText) => rows.length ? rows.map(r => `
<tr><td>${escapeHtml(r.requestNo)}</td><td>${escapeHtml(r.ward)}</td><td>${r[countKey] || 0} รายการ</td><td>${r[qtyKey] || 0}</td><td>${dateKey === 'today' ? fmtDate(localDateISO()) : (r[dateKey] ? fmtDate(r[dateKey]) : fmtDate(r.requestDate))}<div style="font-size:.72rem;color:var(--muted)">เวร${escapeHtml(r.shift || '-')}</div></td><td><button class="table-btn primary" onclick="openAdminWorkModal('${r.requestId}')"><i class="fas fa-clipboard-check"></i> เปิดจัดการ/บันทึกยอดจ่าย</button><button class="table-btn" style="background:#c44f4f;color:#fff" onclick="adminCancelRequestUI('${r.requestId}','pending')"><i class="fas fa-ban"></i> ปิดงาน (ยกเลิกใบเบิก)</button></td></tr>`).join('') : `<tr class="empty-row"><td colspan="6">${emptyText}</td></tr>`;

  document.getElementById('adminDueAfternoonBody').innerHTML = renderDueRows(
    dueAfternoon, 'totalAwaitingAfternoonToday', 'totalAwaitingAfternoonTodayQty', 'today',
    'ไม่มีรายการที่กำหนดจ่ายรอบบ่ายวันนี้'
  );
  document.getElementById('adminDueTodayBody').innerHTML = renderDueRows(
    dueToday, 'totalDueToday', 'totalDueTodayQty', 'today',
    'ไม่มีรายการที่ครบกำหนดจ่ายวันนี้'
  );
  document.getElementById('adminBacklogBody').innerHTML = renderDueRows(
    dueBacklog, 'totalAwaitingBacklog', 'totalAwaitingBacklogQty', 'nextBacklogIssueDate',
    'ไม่มีรายการค้างจ่าย'
  );
  document.getElementById('adminWaitingBody').innerHTML = waiting.length ? waiting.map(r => `
<tr><td>${escapeHtml(r.requestNo)}</td><td>${escapeHtml(r.ward)}</td><td>${fmtDate(r.updatedAt || r.requestDate)}</td>
    <td>${escapeHtml(r.shift)}</td><td>${r.totalIssued}</td><td>${r.totalOutstanding}</td>
    <td><button class="table-btn secondary" onclick="viewRequest('${r.requestId}')"><i class="fas fa-eye"></i> ดู</button>
        <button class="table-btn primary" onclick="printRequest('${r.requestId}','issue-slip')"><i class="fas fa-print"></i> พิมพ์ใบนำจ่าย</button></td></tr>`
  ).join('') : `<tr class="empty-row"><td colspan="7">ไม่มีรายการรอหน่วยงานรับของ</td></tr>`;

  document.getElementById('adminHistoryBody').innerHTML = adminRequests.length ? adminRequests.map(r => `
<tr><td>${escapeHtml(r.requestNo)}</td><td>${escapeHtml(r.ward)}</td><td>${fmtDate(r.updatedAt || r.requestDate)}</td>
    <td>${escapeHtml(r.shift)}</td><td>${statusTag(r.status)}</td><td>${r.totalRequested}</td><td>${r.totalIssued}</td><td>${r.totalOutstanding}</td>
    <td><button class="table-btn secondary" onclick="viewRequest('${r.requestId}')"><i class="fas fa-eye"></i> ดู</button></td></tr>`
  ).join('') : `<tr class="empty-row"><td colspan="9">ยังไม่มีประวัติ</td></tr>`;
}


let sterileReportData=null,sterileReportInitialized=false;
function initSterileReport(){if(sterileReportInitialized)return;sterileReportInitialized=true;const now=localDateISO();document.getElementById("sterileReportStart").value=now.slice(0,8)+"01";document.getElementById("sterileReportEnd").value=now;}
async function loadSterileReport(){
 const startDate=document.getElementById("sterileReportStart").value,endDate=document.getElementById("sterileReportEnd").value;
 const status=document.getElementById("sterileReportStatus"),runBtn=document.getElementById("sterileReportRunBtn"),exportBtn=document.getElementById("sterileReportExportBtn");
 if(!startDate||!endDate||startDate>endDate){Swal.fire("ช่วงวันที่ไม่ถูกต้อง","กรุณาเลือกวันที่เริ่มต้นและวันที่สิ้นสุดให้ถูกต้อง","warning");return;}
 runBtn.disabled=true;exportBtn.disabled=true;status.textContent="กำลังดึงข้อมูลการจ่าย...";
 try{sterileReportData=await callApi("getSterileReport",{startDate,endDate,actorWard:"จ่ายกลาง"});renderSterileReportPreview();exportBtn.disabled=false;status.textContent=`ข้อมูล ${sterileReportData.rows.length.toLocaleString("th-TH")} รายการ • วันที่ ${fmtDate(startDate)} ถึง ${fmtDate(endDate)}`;}
 catch(err){sterileReportData=null;status.textContent="ไม่สามารถโหลดรายงานได้";Swal.fire("โหลดรายงานไม่สำเร็จ",err.message||String(err),"error");}
 finally{runBtn.disabled=false;}
}
function renderSterileReportPreview(){
 const rows=sterileReportData?.rows||[],totalIssued=rows.reduce((s,r)=>s+num(r.issuedQty),0),totalCancelled=rows.reduce((s,r)=>s+num(r.cancelledQty),0),totalOutstanding=rows.reduce((s,r)=>s+num(r.outstandingQty),0);
 const wards=new Set(rows.map(r=>r.ward)),requests=new Set(rows.map(r=>r.requestId));
 const cards=[["หน่วยงานที่มีรายการ",wards.size],["ใบเบิก",requests.size],["จำนวนจ่ายในช่วงวันที่",totalIssued],["คงค้างปัจจุบัน",totalOutstanding],["จำนวนยกเลิกในช่วงวันที่",totalCancelled]];
 document.getElementById("sterileReportSummary").innerHTML=cards.map(([label,value])=>`<div class="metric metric-blue"><small>${escapeHtml(label)}</small><strong>${Number(value).toLocaleString("th-TH")}</strong></div>`).join("");
 document.getElementById("sterileReportPreviewBody").innerHTML=rows.length?rows.map(r=>`<tr><td>${escapeHtml(r.issueDateDisplay||(r.cancelledAt?fmtDate(r.cancelledAt):"-"))}</td><td>${escapeHtml(r.requestNo)}</td><td>${escapeHtml(r.ward)}</td><td>${escapeHtml(r.itemName)}</td><td>${escapeHtml(r.mainCategory)}</td><td>${num(r.requestedQty)}</td><td>${num(r.issuedQty)}</td><td>${num(r.outstandingQty)}</td><td>${num(r.cancelledQty)}</td></tr>`).join(""):`<tr class="empty-row"><td colspan="9">ไม่พบรายการจ่ายหรือยกเลิกในช่วงวันที่นี้</td></tr>`;
}
function exportSterileReport(){
 if(!sterileReportData||!window.XLSX){Swal.fire("ยังไม่พร้อมส่งออก","ไม่พบข้อมูลรายงานหรือไลบรารี Excel","warning");return;}
 const rows=sterileReportData.rows||[];
 const issuedTotal=rows.reduce((s,r)=>s+num(r.issuedQty),0);
 const requestedTotal=rows.reduce((s,r)=>s+num(r.requestedQty),0);
 const cancelledTotal=rows.reduce((s,r)=>s+num(r.cancelledQty),0);
 const outstandingTotal=rows.reduce((s,r)=>s+num(r.outstandingQty),0);
 const uniqueWards=new Set(rows.map(r=>r.ward)).size;
 const uniqueRequests=new Set(rows.map(r=>r.requestId)).size;
 const wb=XLSX.utils.book_new();
 const navy="17365D",blue="1F4E78",lightBlue="D9EAF7",pale="F3F7FC",white="FFFFFF",textColor="24364B",green="E2F0D9",yellow="FFF2CC",red="FCE4D6",line="D7E1EC";
 const border={top:{style:"thin",color:{rgb:line}},bottom:{style:"thin",color:{rgb:line}},left:{style:"thin",color:{rgb:line}},right:{style:"thin",color:{rgb:line}}};
 const titleStyle={font:{name:"Aptos",sz:16,bold:true,color:{rgb:white}},fill:{fgColor:{rgb:navy}},alignment:{vertical:"center",horizontal:"left"}};
 const subStyle={font:{name:"Aptos",sz:10,italic:true,color:{rgb:"52677F"}},fill:{fgColor:{rgb:"EAF1F8"}},alignment:{vertical:"center",horizontal:"left"}};
 const headerStyle={font:{name:"Aptos",sz:10,bold:true,color:{rgb:white}},fill:{fgColor:{rgb:blue}},alignment:{vertical:"center",horizontal:"center",wrapText:true},border};
 const bodyStyle={font:{name:"Aptos",sz:10,color:{rgb:textColor}},alignment:{vertical:"center",wrapText:true},border};
 const bandStyle={font:{name:"Aptos",sz:10,color:{rgb:textColor}},fill:{fgColor:{rgb:pale}},alignment:{vertical:"center",wrapText:true},border};
 const metricLabelStyle={font:{name:"Aptos",sz:10,bold:true,color:{rgb:blue}},fill:{fgColor:{rgb:lightBlue}},alignment:{vertical:"center"},border};
 const metricValueStyle={font:{name:"Aptos",sz:11,bold:true,color:{rgb:navy}},alignment:{vertical:"center",horizontal:"right"},border,numFmt:"#,##0.##"};
 const numFmt="#,##0.##;[Red]-#,##0.##;-";
 function cell(ws,r,c,value,style){const a=XLSX.utils.encode_cell({r:r,c:c});ws[a]={v:value,t:typeof value==="number"?"n":"s"};if(style)ws[a].s=style;}
 function styleTitle(ws,lastCol,titleRow,subRow){const titleAddr=XLSX.utils.encode_range({s:{r:titleRow,c:0},e:{r:titleRow,c:lastCol}});ws["!merges"]=(ws["!merges"]||[]).concat([{s:{r:titleRow,c:0},e:{r:titleRow,c:lastCol}}]);for(let c=0;c<=lastCol;c++)cell(ws,titleRow,c,c===0?ws[XLSX.utils.encode_cell({r:titleRow,c:0})]?.v||"":"",titleStyle);if(subRow!==undefined){ws["!merges"].push({s:{r:subRow,c:0},e:{r:subRow,c:lastCol}});for(let c=0;c<=lastCol;c++){const a=XLSX.utils.encode_cell({r:subRow,c:c});if(!ws[a])cell(ws,subRow,c,"",subStyle);else ws[a].s=subStyle;}}ws["!rows"]=ws["!rows"]||[];ws["!rows"][titleRow]={hpt:30};if(subRow!==undefined)ws["!rows"][subRow]={hpt:22};}
 function styleTable(ws,headerRows,dataStart,dataEnd,lastCol,numericCols,percentCols){const headers=new Set(headerRows);for(let r=0;r<=dataEnd;r++){for(let c=0;c<=lastCol;c++){const a=XLSX.utils.encode_cell({r:r,c:c});if(!ws[a])continue;if(headers.has(r)){ws[a].s=headerStyle;}else if(r>=dataStart){let st=(r-dataStart)%2===1?bandStyle:bodyStyle;if(numericCols.includes(c)||percentCols.includes(c))st=Object.assign({},st,{alignment:{vertical:"center",horizontal:"right"}});if(percentCols.includes(c))st=Object.assign({},st,{numFmt:"0.00%"});else if(numericCols.includes(c))st=Object.assign({},st,{numFmt:numFmt});ws[a].s=st;}}}ws["!rows"]=ws["!rows"]||[];headerRows.forEach(r=>ws["!rows"][r]={hpt:32});}
 function setFilter(ws,headerRow,lastRow,lastCol){if(lastRow>headerRow)ws["!autofilter"]={ref:XLSX.utils.encode_range({s:{r:headerRow,c:0},e:{r:lastRow,c:lastCol}})};}
 const period="ช่วงวันที่ "+fmtDate(sterileReportData.startDate)+" ถึง "+fmtDate(sterileReportData.endDate);
 const byCategory=new Map();
 rows.forEach(r=>{const k=r.mainCategory||"ไม่ระบุประเภท",x=byCategory.get(k)||{category:k,issued:0,cancelled:0,outstanding:0};x.issued+=num(r.issuedQty);x.cancelled+=num(r.cancelledQty);x.outstanding+=num(r.outstandingQty);byCategory.set(k,x);});
 const summaryData=[
  ["รายงานสรุปการเบิกจ่ายวัสดุปราศจากเชื้อ"],
  [period],
  ["หมายเหตุ: ข้อมูลย้อนหลังที่ยังไม่มีประวัติแยกตามรอบ ใช้เวลานำจ่ายล่าสุดของใบเบิกเป็นวันที่อ้างอิง"],
  ["ตัวชี้วัด","จำนวน"],
  ["หน่วยงานที่มีรายการ",uniqueWards],
  ["จำนวนใบเบิก",uniqueRequests],
  ["จำนวนรายการวัสดุ",rows.length],
  ["จำนวนขอเบิก",requestedTotal],
  ["จำนวนจ่ายจริงในช่วงวันที่",issuedTotal],
  ["จำนวนคงค้างปัจจุบัน",outstandingTotal],
  ["จำนวนยกเลิกในช่วงวันที่",cancelledTotal],
  [],
  ["สรุปตามประเภทวัสดุ"],
  ["ประเภทวัสดุ","จำนวนจ่ายจริง","จำนวนยกเลิก","จำนวนคงค้าง"]
 ];
 Array.from(byCategory.values()).sort((a,b)=>b.issued-a.issued).forEach(x=>summaryData.push([x.category,x.issued,x.cancelled,x.outstanding]));
 const summary=XLSX.utils.aoa_to_sheet(summaryData);
 summary["!cols"]=[{wch:36},{wch:22},{wch:20},{wch:20}];
 styleTitle(summary,3,0,1);
 summary["!merges"]=(summary["!merges"]||[]).concat([{s:{r:2,c:0},e:{r:2,c:3}}]);
 if(summary["A3"])summary["A3"].s={font:{name:"Aptos",sz:9,italic:true,color:{rgb:"66788A"}},fill:{fgColor:{rgb:"F7F9FC"}},alignment:{vertical:"center",wrapText:true}};
 styleTable(summary,[3,13],4,summaryData.length-1,3,[1,2,3],[]);
 for(let r=4;r<=10;r++){const a=XLSX.utils.encode_cell({r:r,c:0}),b=XLSX.utils.encode_cell({r:r,c:1});if(summary[a])summary[a].s=metricLabelStyle;if(summary[b])summary[b].s=metricValueStyle;}
 if(summary["A8"])summary["A8"].s=Object.assign({},metricLabelStyle,{fill:{fgColor:{rgb:green}}});
 if(summary["B8"])summary["B8"].s=Object.assign({},metricValueStyle,{fill:{fgColor:{rgb:green}}});
 if(summary["A9"])summary["A9"].s=Object.assign({},metricLabelStyle,{fill:{fgColor:{rgb:yellow}}});
 if(summary["B9"])summary["B9"].s=Object.assign({},metricValueStyle,{fill:{fgColor:{rgb:yellow}}});
 if(summary["A10"])summary["A10"].s=Object.assign({},metricLabelStyle,{fill:{fgColor:{rgb:red}}});
 if(summary["B10"])summary["B10"].s=Object.assign({},metricValueStyle,{fill:{fgColor:{rgb:red}}});
 XLSX.utils.book_append_sheet(wb,summary,"สรุปภาพรวม");
 const detailRows=rows.map(r=>[r.issueDateDisplay||(r.cancelledAt?fmtDate(r.cancelledAt):"-"),r.requestNo,r.ward,r.itemName,r.mainCategory,num(r.requestedQty),num(r.issuedQty),num(r.outstandingQty),num(r.cancelledQty),r.unit,r.issuerDisplay,r.cancelReason]);
 const detailData=[["รายละเอียดการเบิกจ่ายรายหน่วยงาน"],[period],[],["วันที่จ่าย/ยกเลิก","เลขที่ใบเบิก","หน่วยงาน","รายการวัสดุ","ประเภท","จำนวนขอเบิก","จำนวนจ่ายในช่วงวันที่","คงค้างปัจจุบัน","จำนวนยกเลิก","หน่วยนับ","ผู้จ่าย","เหตุผลยกเลิก"],...detailRows];
 const detail=XLSX.utils.aoa_to_sheet(detailData);
 detail["!cols"]=[{wch:18},{wch:21},{wch:24},{wch:36},{wch:24},{wch:15},{wch:20},{wch:17},{wch:16},{wch:13},{wch:24},{wch:34}];
 styleTitle(detail,11,0,1);styleTable(detail,[3],4,detailData.length-1,11,[5,6,7,8],[]);setFilter(detail,3,detailData.length-1,11);
 XLSX.utils.book_append_sheet(wb,detail,"รายละเอียดการเบิกจ่าย");
 const itemMap=new Map();
 rows.forEach(r=>{const k=[r.itemName,r.mainCategory,r.unit].join("|"),x=itemMap.get(k)||{name:r.itemName,category:r.mainCategory,unit:r.unit,requested:0,issued:0,outstanding:0,cancelled:0};x.requested+=num(r.requestedQty);x.issued+=num(r.issuedQty);x.outstanding+=num(r.outstandingQty);x.cancelled+=num(r.cancelledQty);itemMap.set(k,x);});
 const itemData=[["สรุปปริมาณการเบิกจ่ายแยกรายการวัสดุ"],[period],[],["รายการวัสดุ","ประเภท","หน่วยนับ","จำนวนขอเบิก","จำนวนจ่ายจริง","คงค้างปัจจุบัน","จำนวนยกเลิก"]];
 Array.from(itemMap.values()).sort((a,b)=>b.issued-a.issued).forEach(x=>itemData.push([x.name,x.category,x.unit,x.requested,x.issued,x.outstanding,x.cancelled]));
 const itemSheet=XLSX.utils.aoa_to_sheet(itemData);
 itemSheet["!cols"]=[{wch:38},{wch:25},{wch:14},{wch:17},{wch:17},{wch:19},{wch:17}];
 styleTitle(itemSheet,6,0,1);styleTable(itemSheet,[3],4,itemData.length-1,6,[3,4,5,6],[]);setFilter(itemSheet,3,itemData.length-1,6);
 XLSX.utils.book_append_sheet(wb,itemSheet,"สรุปรายการวัสดุ");
 const wardMap=new Map(),itemWardMap=new Map();
 rows.forEach(r=>{const wk=[r.ward,r.itemName,r.mainCategory,r.unit].join("|"),wx=wardMap.get(wk)||{ward:r.ward,item:r.itemName,category:r.mainCategory,unit:r.unit,qty:0};wx.qty+=num(r.issuedQty);wardMap.set(wk,wx);const ik=[r.itemName,r.mainCategory,r.unit,r.ward].join("|"),ix=itemWardMap.get(ik)||{item:r.itemName,category:r.mainCategory,ward:r.ward,unit:r.unit,qty:0};ix.qty+=num(r.issuedQty);itemWardMap.set(ik,ix);});
 const wardRows=Array.from(wardMap.values()),wardGrand=new Map();wardRows.forEach(x=>wardGrand.set(x.ward,(wardGrand.get(x.ward)||0)+x.qty));wardRows.sort((a,b)=>a.ward.localeCompare(b.ward,"th")||b.qty-a.qty);
 let lastWard="",rank=0;const wardRank=wardRows.map(x=>{if(x.ward!==lastWard){lastWard=x.ward;rank=0;}rank++;return[rank,x.ward,x.item,x.category,x.unit,x.qty,wardGrand.get(x.ward)?x.qty/wardGrand.get(x.ward):0];});
 const itemRows=Array.from(itemWardMap.values()),itemGrand=new Map();itemRows.forEach(x=>itemGrand.set(x.item,(itemGrand.get(x.item)||0)+x.qty));itemRows.sort((a,b)=>a.item.localeCompare(b.item,"th")||b.qty-a.qty);
 let lastItem="",itemRank=0;const itemRankRows=itemRows.map(x=>{if(x.item!==lastItem){lastItem=x.item;itemRank=0;}itemRank++;return[itemRank,x.item,x.category,x.ward,x.unit,x.qty,itemGrand.get(x.item)?x.qty/itemGrand.get(x.item):0];});
 const usageData=[["อัตราการใช้และปริมาณจ่ายแยกตามหน่วยงาน"],[period],[],["ตารางที่ 1 รายการที่แต่ละหน่วยงานได้รับจ่าย เรียงจากมากไปน้อย"],["อันดับ","หน่วยงาน","รายการวัสดุ","ประเภท","หน่วยนับ","จำนวนจ่ายจริง","สัดส่วนของยอดจ่ายหน่วยงาน"],...wardRank,[],["ตารางที่ 2 หน่วยงานที่ได้รับจ่ายของแต่ละรายการ เรียงจากมากไปน้อย"],["อันดับ","รายการวัสดุ","ประเภท","หน่วยงาน","หน่วยนับ","จำนวนจ่ายจริง","สัดส่วนของยอดจ่ายรายการ"]];
 const wardHeader=4,wardDataStart=5;
 const itemTitleRow=usageData.length;
 usageData.push(...itemRankRows);
 const usage=XLSX.utils.aoa_to_sheet(usageData);
 usage["!cols"]=[{wch:10},{wch:25},{wch:38},{wch:25},{wch:14},{wch:17},{wch:25}];
 styleTitle(usage,6,0,1);
 const secondHeader=usageData.findIndex((r,i)=>i>wardDataStart&&r[0]==="อันดับ"&&r[1]==="รายการวัสดุ");
 const secondTitle=secondHeader-1;
 for(let c=0;c<=6;c++){const a=XLSX.utils.encode_cell({r:3,c:c});if(usage[a])usage[a].s={font:{name:"Aptos",sz:11,bold:true,color:{rgb:navy}},fill:{fgColor:{rgb:lightBlue}},alignment:{vertical:"center"}};}
 for(let c=0;c<=6;c++){const a=XLSX.utils.encode_cell({r:secondTitle,c:c});if(!usage[a])cell(usage,secondTitle,c,"",subStyle);else usage[a].s={font:{name:"Aptos",sz:11,bold:true,color:{rgb:navy}},fill:{fgColor:{rgb:lightBlue}},alignment:{vertical:"center"}};}
 styleTable(usage,[wardHeader,secondHeader],wardDataStart,usageData.length-1,6,[0,5],[6]);
 usage["!merges"]=(usage["!merges"]||[]).concat([{s:{r:3,c:0},e:{r:3,c:6}},{s:{r:secondTitle,c:0},e:{r:secondTitle,c:6}}]);
 for(let c=0;c<=6;c++){const a=XLSX.utils.encode_cell({r:3,c:c}),b=XLSX.utils.encode_cell({r:secondTitle,c:c});if(usage[a])usage[a].s={font:{name:"Aptos",sz:11,bold:true,color:{rgb:navy}},fill:{fgColor:{rgb:lightBlue}},alignment:{vertical:"center"}};if(usage[b])usage[b].s={font:{name:"Aptos",sz:11,bold:true,color:{rgb:navy}},fill:{fgColor:{rgb:lightBlue}},alignment:{vertical:"center"}};}
 const wardEnd=wardDataStart+wardRank.length-1;
 for(let r=wardDataStart;r<=wardEnd;r++){for(let c=0;c<=6;c++){const a=XLSX.utils.encode_cell({r:r,c:c});if(usage[a])usage[a].s=Object.assign({},usage[a].s||bodyStyle,{fill:{fgColor:{rgb:(r-wardDataStart)%2?pale:white}}});}}
 for(let r=secondHeader+1;r<usageData.length;r++){for(let c=0;c<=6;c++){const a=XLSX.utils.encode_cell({r:r,c:c});if(usage[a])usage[a].s=Object.assign({},usage[a].s||bodyStyle,{fill:{fgColor:{rgb:(r-secondHeader-1)%2?pale:white}}});}}
 setFilter(usage,wardHeader,wardEnd,6);setFilter(usage,secondHeader,usageData.length-1,6);
 XLSX.utils.book_append_sheet(wb,usage,"อัตราการใช้");
 wb.Props={Title:"รายงานการเบิกจ่ายวัสดุปราศจากเชื้อ",Subject:period,Author:"Nursing Informatics System"};
 XLSX.writeFile(wb,"รายงานการเบิกจ่ายวัสดุปราศจากเชื้อ_"+sterileReportData.startDate+"_ถึง_"+sterileReportData.endDate+".xlsx",{cellStyles:true});
}
async function adminCancelRequestUI(requestId, scope) {
  const title = scope === 'all' ? 'ยืนยันยกเลิกทั้งใบเบิก' : 'ยืนยันปิดงาน (ยกเลิกใบเบิก)';
  const text = scope === 'all' ? 'ทำได้เมื่อยังไม่มีรายการใดจ่ายของออกไปแล้ว' : 'จะยกเลิกยอดค้างจ่ายทั้งหมดของใบเบิกนี้และนำออกจากคิวรอจ่าย รายการที่จ่ายไปแล้วจะคงสถานะรอหน่วยงานลงรับ เพื่อรักษาประวัติการจ่าย';
  const result = await Swal.fire({ title, text, input: 'textarea', inputLabel: 'เหตุผลการยกเลิก', inputPlaceholder: 'ระบุเหตุผล...', showCancelButton: true, confirmButtonText: 'ยืนยันยกเลิก', cancelButtonText: 'กลับ', confirmButtonColor: '#c44f4f', inputValidator: v => v && v.trim() ? undefined : 'กรุณาระบุเหตุผลการยกเลิก' });
  if (!result.isConfirmed) return;
  try {
    const saved = await callApi('adminCancelRequest', { requestId, scope, reason: result.value.trim(), actorName: 'จ่ายกลาง' });
    toast('success', `ยกเลิก ${saved.cancelledCount} รายการแล้ว`);
    await loadAdminWorkspace();
  } catch (err) { Swal.fire('ยกเลิกไม่สำเร็จ', err.message, 'error'); }
}

function adminReceive(requestId) {
  Swal.fire({
    title: 'รับใบเบิกเข้าคิว', html: `<input type="text" id="swalReceiverName" class="swal2-input" placeholder="ชื่อผู้รับใบเบิก">`,
    showCancelButton: true, confirmButtonText: 'ยืนยันรับ', cancelButtonText: 'ยกเลิก',
    preConfirm: () => {
      const v = document.getElementById('swalReceiverName').value.trim();
      if (!v) { Swal.showValidationMessage('กรุณากรอกชื่อผู้รับ'); return false; }
      return v;
    }
  }).then(async result => {
    if (!result.isConfirmed) return;
    try {
      await callApi('adminReceiveRequest', { requestId, receiverName: result.value });
      toast('success', 'รับใบเบิกเรียบร้อยแล้ว');
      await loadAdminWorkspace();
      openAdminWorkModal(requestId);
    } catch (err) {
      Swal.fire('เกิดข้อผิดพลาด', err.message, 'error');
    }
  });
}

let adminAddedLineDrafts=[];
async function openAdminWorkModal(requestId){
 const detail=await callApi('getRequestDetail',{requestId}),isCounting=detail.header.status==='received';adminAddedLineDrafts=[];
 const pendingStates=['awaiting_afternoon','awaiting_next_day','awaiting_scheduled','awaiting_ward_response'];
 const workLines=pendingStates.includes(detail.header.status)||detail.header.status==='awaiting_ward_response'?detail.lines.filter(l=>pendingStates.includes(l.lineStatus)&&num(l.outstandingQty)>0):detail.lines.filter(l=>!['cancelled','completed','issued_waiting_receipt'].includes(l.lineStatus));
 const rowsHtml=workLines.map(l=>{const st=l.issueScheduleType||'afternoon',dt=l.scheduledIssueDate||(st==='next_day'?localDateISO(1):localDateISO(0));let row='<tr data-line="'+l.lineNo+'"><td>'+escapeHtml(l.itemName)+(l.isCentralAdded?'<div class="tag tag-awaiting_scheduled" style="display:inline-block;margin-top:4px">จ่ายกลางเพิ่ม</div>':'')+'<div style="color:var(--muted);font-size:.72rem">'+escapeHtml(l.unit)+'</div></td><td>'+l.exchangedQty+'</td>';if(isCounting)row+='<td><input type="number" min="0" step="1" inputmode="numeric" class="qty-input" id="req_'+l.lineNo+'" value="'+l.requestedQty+'"></td><td><input type="number" min="0" step="1" inputmode="numeric" class="qty-input" id="cnt_'+l.lineNo+'" value="'+(l.countedQty!==''&&l.countedQty!==undefined?l.countedQty:l.requestedQty)+'"></td><td><input type="text" class="note-input" id="editreason_'+l.lineNo+'" placeholder="ระบุเหตุผลเมื่อแก้จำนวน"></td>';else row+='<td>'+l.requestedQty+'</td><td><input type="number" min="0" step="1" inputmode="numeric" class="qty-input" id="cnt_'+l.lineNo+'" value="'+(l.countedQty||l.requestedQty)+'" disabled></td><td><input type="number" min="0" step="1" inputmode="numeric" class="qty-input" id="iss_'+l.lineNo+'" value="'+(l.issuedQty!==null&&l.issuedQty!==undefined&&l.issuedQty!==''?l.issuedQty:(l.countedQty||0))+'"></td>';if(!isCounting)row+='<td><select class="note-input" id="sched_'+l.lineNo+'" data-initial-type="'+escapeHtml(st)+'" data-initial-date="'+escapeHtml(l.scheduledIssueDate||'')+'" onchange="toggleScheduleDate('+l.lineNo+',true)"><option value="afternoon" '+(st==='afternoon'?'selected':'')+'>รอจ่ายรอบบ่ายวันนี้</option><option value="next_day" '+(st==='next_day'?'selected':'')+'>รอจ่ายวันถัดไป</option><option value="scheduled" '+(st==='scheduled'?'selected':'')+'>กำหนดวันจ่ายเอง</option><option value="unavailable" '+(st==='unavailable'?'selected':'')+'>ไม่มีในคลัง — ไม่จ่ายรายการนี้และปิดยอดค้าง</option></select><input type="date" class="note-input" id="sdate_'+l.lineNo+'" value="'+dt+'" style="margin-top:4px;'+(st==='scheduled'?'':'display:none')+'" min="'+localDateISO(0)+'"></td>';row+='<td><input type="text" class="note-input" id="anote_'+l.lineNo+'" value="'+escapeHtml(l.adminNote||l.wardNote||'')+'" placeholder="หมายเหตุจ่ายกลาง"></td>';if(!isCounting)row+='<td><input type="text" class="note-input" id="snote_'+l.lineNo+'" value="'+escapeHtml(l.scheduleNote||'')+'" placeholder="เหตุผล/หมายเหตุการกำหนดวัน"></td>';return row+'</tr>';}).join('');
 const buttons=isCounting?[{label:'บันทึกการตรวจนับและปรับปรุงใบเบิก',cls:'primary-btn',onClick:()=>adminSaveCount(requestId)}]:[{label:'บันทึกยอดจ่ายและกำหนดวันจ่าย',cls:'primary-btn',onClick:()=>adminSaveIssue(requestId)}];
 let body='<p style="margin-bottom:10px">สถานะปัจจุบัน: '+statusTag(detail.header.status)+'</p>';if(isCounting)body+='<p style="color:#64748b;margin:0 0 10px">แก้จำนวนขอเบิกได้โดยระบุเหตุผล และเพิ่มรายการที่จ่ายกลางตรวจนับพบได้ในใบเบิกเลขเดิม</p><button class="table-btn primary" type="button" onclick="addCentralAddedLineDraft()"><i class="fas fa-plus"></i> เพิ่มรายการที่จ่ายกลางนับได้</button>';if(pendingStates.includes(detail.header.status))body+='<p style="color:#64748b;margin:0 0 10px">กำหนดวันจ่ายได้แยกเป็นรายรายการ • วันถัดไปนับตามปฏิทิน แม้ตรงวันหยุด</p>';body+='<div class="table-wrap"><table><thead><tr><th>รายการ</th><th>ส่งแลก</th><th>ขอเบิก'+(isCounting?' (แก้ไขได้)':'')+'</th><th>นับได้</th>'+(isCounting?'<th>เหตุผลการแก้จำนวน</th>':'<th>จ่ายสะสม</th><th>กำหนดจ่าย</th>')+'<th>หมายเหตุจ่ายกลาง</th>'+(isCounting?'':'<th>หมายเหตุกำหนดวัน</th>')+'</tr></thead><tbody id="adminCountRows">'+rowsHtml+'</tbody></table></div>';if(!isCounting)body+='<div class="field" style="margin-top:16px;max-width:320px">ชื่อผู้จ่ายของ (ลงชื่อ)<input type="text" id="adminIssuerName" placeholder="ชื่อ-นามสกุล"></div>';openModal('จัดการใบเบิก — '+detail.header.requestNo,detail.header.ward+' • วันที่ใบเบิก '+fmtDate(detail.header.requestDate)+' • ทำรายการ '+fmtDateTime(detail.header.submittedAt)+' • เวร'+detail.header.shift+' • ผู้เบิก: '+escapeHtml(detail.header.requesterName),body,buttons);
}
async function addCentralAddedLineDraft(){const active=sterileMasterAdminItems.filter(x=>x.isActive);if(!active.length){Swal.fire('ไม่มีรายการในคลัง','กรุณาตรวจสอบรายการมาตรฐานในคลังจ่ายกลางก่อน','warning');return;}const opts=active.map(x=>'<option value="'+escapeHtml(x.itemId)+'">'+escapeHtml(x.itemName)+' — '+escapeHtml(x.unit)+' ('+escapeHtml(x.mainCategory)+')</option>').join('');const r=await Swal.fire({title:'เพิ่มรายการที่จ่ายกลางตรวจนับพบ',html:'<div style="text-align:left"><label>เลือกรายการเครื่องมือ</label><select id="centralAddedItem" class="swal2-select" style="width:100%;margin:6px 0">'+opts+'</select><label>จำนวนที่นับได้</label><input id="centralAddedQty" type="number" min="1" step="1" class="swal2-input" placeholder="จำนวน"><label>เหตุผล/หมายเหตุการเพิ่มรายการ</label><textarea id="centralAddedReason" class="swal2-textarea" placeholder="เช่น ตรวจนับพบเพิ่มเติมจากรายการที่หน่วยงานส่งมา"></textarea></div>',showCancelButton:true,confirmButtonText:'เพิ่มรายการ',cancelButtonText:'ยกเลิก',preConfirm:()=>{const item=active.find(x=>x.itemId===document.getElementById('centralAddedItem').value),qty=Number(document.getElementById('centralAddedQty').value),reason=document.getElementById('centralAddedReason').value.trim();if(!item||!Number.isInteger(qty)||qty<=0||!reason){Swal.showValidationMessage('กรุณาเลือกรายการ ระบุจำนวนเต็มมากกว่า 0 และเหตุผล');return false;}if(adminAddedLineDrafts.some(x=>x.itemId===item.itemId)){Swal.showValidationMessage('เพิ่มรายการนี้ไว้แล้ว');return false;}return{itemId:item.itemId,itemName:item.itemName,mainCategory:item.mainCategory,unit:item.unit,countedQty:qty,reason};}});if(!r.isConfirmed)return;const x=r.value;adminAddedLineDrafts.push(x);const row=document.createElement('tr');row.dataset.added='true';row.innerHTML='<td>'+escapeHtml(x.itemName)+'<div class="tag tag-awaiting_scheduled" style="display:inline-block;margin-top:4px">จ่ายกลางเพิ่ม</div><div style="font-size:.72rem;color:var(--muted)">'+escapeHtml(x.unit)+'</div></td><td>0</td><td>'+x.countedQty+'</td><td>'+x.countedQty+'</td><td>'+escapeHtml(x.reason)+'</td><td><button class="table-btn secondary" type="button">นำออก</button></td>';row.querySelector('button').onclick=()=>{adminAddedLineDrafts=adminAddedLineDrafts.filter(y=>y.itemId!==x.itemId);row.remove();};document.getElementById('adminCountRows').appendChild(row);}
function toggleScheduleDate(lineNo, changed = false) {
  const select = document.getElementById('sched_' + lineNo);
  const type = select?.value;
  const dateInput = document.getElementById('sdate_' + lineNo);
  if (changed && select) select.dataset.changed = 'true';
  if (dateInput) {
    dateInput.style.display = type === 'scheduled' ? '' : 'none';
    if (changed && type === 'next_day') dateInput.value = localDateISO(1);
    if (changed && type === 'afternoon') dateInput.value = localDateISO(0);
    if (type === 'unavailable') dateInput.style.display = 'none';
  }
}

async function adminSaveCount(requestId) {
  const rows = document.querySelectorAll('#adminCountRows tr[data-line]');
  const lines = Array.from(rows).map(row => {
    const n = Number(row.dataset.line);
    return {
      lineNo: n,
      requestedQty: Number(document.getElementById('req_' + n).value),
      countedQty: Number(document.getElementById('cnt_' + n).value),
      editReason: document.getElementById('editreason_' + n).value.trim(),
      adminNote: document.getElementById('anote_' + n).value.trim()
    };
  });
  if (lines.some(l => !Number.isInteger(l.requestedQty) || l.requestedQty < 0 || !Number.isInteger(l.countedQty) || l.countedQty < 0)
      || adminAddedLineDrafts.some(l => !Number.isInteger(Number(l.countedQty)) || Number(l.countedQty) <= 0)) {
    Swal.fire('จำนวนไม่ถูกต้อง', 'จำนวนขอเบิก จำนวนตรวจนับ และจำนวนรายการที่เพิ่ม ต้องเป็นจำนวนเต็มเท่านั้น', 'warning');
    return;
  }
  try {
    const result = await callApi('adminRecordCount', {requestId, actorName:'จ่ายกลาง', lines, addedLines:adminAddedLineDrafts});
    toast('success', 'บันทึกตรวจนับแล้ว เพิ่มรายการ ' + (result.addedCount || 0) + ' รายการ');
    adminAddedLineDrafts = [];
    closeModal();
    await loadAdminWorkspace();
    openAdminWorkModal(requestId);
  } catch (err) { Swal.fire('เกิดข้อผิดพลาด', err.message, 'error'); }
}

async function adminSaveIssue(requestId) {
  const issuerName = document.getElementById('adminIssuerName').value.trim();
  if (!issuerName) { toast('warning', 'กรุณากรอกชื่อผู้จ่ายของ'); return; }
  const rows = document.querySelectorAll('#modalRoot [data-line]');
  const lines = Array.from(rows).map(row => {
    const lineNo = Number(row.getAttribute('data-line'));
    return {
      lineNo,
      requestedQty: undefined,
      issuedQty: Number(document.getElementById('iss_' + lineNo).value),
      issueScheduleType: document.getElementById('sched_' + lineNo)?.value || 'afternoon',
      scheduledIssueDate: (() => {
        const el = document.getElementById('sched_' + lineNo);
        const type = el?.value || 'afternoon';
        if (type === 'scheduled') return document.getElementById('sdate_' + lineNo)?.value || '';
        if (el?.dataset.changed === 'true') return type === 'next_day' ? localDateISO(1) : localDateISO(0);
        return el?.dataset.initialDate || (type === 'next_day' ? localDateISO(1) : localDateISO(0));
      })(),
      scheduleNote: document.getElementById('snote_' + lineNo)?.value.trim() || '',
      adminNote: document.getElementById('anote_' + lineNo).value.trim()
    };
  });
  if (lines.some(l => !Number.isInteger(l.issuedQty) || l.issuedQty < 0)) {
    Swal.fire('จำนวนจ่ายไม่ถูกต้อง', 'จำนวนจ่ายออกต้องเป็นจำนวนเต็มตั้งแต่ 0 ขึ้นไป', 'warning');
    return;
  }
  let printWindow = null;
  try {
    // เปิดหน้าต่างไว้จากการคลิกโดยตรง ป้องกันเบราว์เซอร์บล็อกหน้าพิมพ์หลังรอ API
    printWindow = window.open('', '_blank');
    // ต้องแนบ requestedQty จริงเพื่อคำนวณคงค้างฝั่ง backend (ดึงจาก detail อีกครั้ง)
    const detail = await callApi('getRequestDetail', { requestId });
    lines.forEach(l => {
      const src = detail.lines.find(x => x.lineNo === l.lineNo);
      l.requestedQty = src ? src.requestedQty : 0;
    });
    const result = await callApi('adminIssueRequest', { requestId, issuerName, lines });
    toast('success', result.closed ? 'ปิดใบเบิกเรียบร้อย ไม่มีรายการค้างจ่าย' : result.unavailableCount ? `บันทึกแล้ว ยกเลิกรายการไม่มีในคลัง ${result.unavailableCount} รายการ` : result.pendingNextDay ? `บันทึกแล้ว มีรายการรอจ่ายวันถัดไป ${result.pendingNextDay} รายการ` : result.pendingAfternoon ? `บันทึกแล้ว มีรายการรอจ่ายรอบบ่าย ${result.pendingAfternoon} รายการ` : result.pendingScheduled ? 'บันทึกแล้ว มีรายการรอจ่ายตามกำหนด' : 'จ่ายครบแล้ว รอหน่วยงานรับของ');
    closeModal();
    await loadAdminWorkspace();
    await printRequest(requestId, 'issue-slip', printWindow);
  } catch (err) {
    if (printWindow && !printWindow.closed) printWindow.close();
    Swal.fire('เกิดข้อผิดพลาด', err.message, 'error');
  }
}

/* ==================================================================
   MODAL
   ================================================================== */
function openModal(title, subtitle, bodyHtml, buttons) {
  buttons = buttons || [];
  document.body.classList.add('modal-open');
  document.getElementById('modalRoot').innerHTML = `
    <div class="modal-backdrop" onclick="if(event.target===this) closeModal()">
      <div class="modal-box">
        <div class="modal-head">
          <div><h3>${title}</h3><p>${subtitle || ''}</p></div>
          <button class="modal-close" onclick="closeModal()"><i class="fas fa-xmark"></i></button>
        </div>
        <div class="modal-body">${bodyHtml}</div>
        <div class="modal-foot">
          <button class="ghost-btn" onclick="closeModal()">ปิด</button>
          ${buttons.map((b, i) => `<button class="${b.cls}" id="modalBtn${i}"><i class="fas fa-check"></i> ${b.label}</button>`).join('')}
        </div>
      </div>
    </div>`;
  buttons.forEach((b, i) => document.getElementById('modalBtn' + i).addEventListener('click', b.onClick));
}
function closeModal() {
  document.body.classList.remove('modal-open');
  document.getElementById('modalRoot').innerHTML = '';
}

/* ==================================================================
   PRINT
   ================================================================== */
async function printRequest(requestId, mode, existingWindow) {
  const detail = await callApi('getRequestDetail', { requestId });
  const h = detail.header;
  const isIssueSlip = mode === 'issue-slip';
  const isIssue = mode === 'issue' || isIssueSlip;
  const rowsHtml = detail.lines.map((l, i) => `
    <tr>
      <td style="text-align:center;">${i + 1}</td>
      <td>${escapeHtml(l.itemName)}</td>
      ${isIssue ? `
        <td style="text-align:center;">${l.requestedQty || '-'}${Number(l.carriedQty || 0) > 0 ? `<div class="carry-note">ค้างรอบก่อน ${l.carriedQty}</div>` : ''}</td>
        <td class="write-cell">${isIssueSlip ? (l.countedQty || '-') : '&nbsp;'}</td>
        <td class="write-cell">${isIssueSlip ? (l.issuedQty || '-') : '&nbsp;'}</td>
        <td class="write-cell">${isIssueSlip ? (l.outstandingQty || '-') : '&nbsp;'}</td>
        <td>${escapeHtml(isIssueSlip ? (l.adminNote || l.wardNote || '') : (l.wardNote || ''))}</td>
      ` : `
        <td style="text-align:center;">${escapeHtml(l.unit)}</td>
        <td style="text-align:center;">${l.requestedQty || '-'}</td>
        <td style="text-align:center;">${l.countedQty || '-'}</td>
        <td style="text-align:center;">${l.issuedQty || '-'}</td>
        <td style="text-align:center;">${l.outstandingQty || '-'}</td>
        <td>${escapeHtml(l.adminNote || l.wardNote || '')}</td>
      `}
    </tr>`).join('');

  const headCols = isIssue
    ? `<th>ลำดับที่</th><th>รายการ</th><th>จำนวนขอเบิก</th><th>นับได้</th><th>จ่าย</th><th>ค้าง</th><th>หมายเหตุ</th>`
    : `<th>ลำดับ</th><th>รายการวัสดุ</th><th>หน่วย</th><th>ขอเบิก</th><th>นับได้</th><th>จ่าย</th><th>คงค้าง</th><th>หมายเหตุ</th>`;

  const w = existingWindow || window.open('', '_blank');
  if (!w) throw new Error('ไม่สามารถเปิดหน้าพิมพ์ได้ กรุณาอนุญาตป๊อปอัปของเว็บไซต์');
  w.document.write(`<!DOCTYPE html><html lang="th"><head><meta charset="UTF-8">
  <title>${isIssueSlip ? 'ใบนำจ่ายวัสดุปราศจากเชื้อ' : isIssue ? 'ใบเบิกวัสดุปราศจากเชื้อ' : 'ใบสรุปการรับวัสดุปราศจากเชื้อ'} ${escapeHtml(h.requestNo)}</title>
<link href="https://fonts.googleapis.com/css2?family=Sarabun:wght@400;500;600;700&display=swap" rel="stylesheet">
  <style>
    *{font-family:'Sarabun',sans-serif;box-sizing:border-box;}
    body{padding:30px;color:#193047;}
    h1{font-size:1.3rem;text-align:center;margin-bottom:4px;}
    h1 .org-name{display:block;font-size:1rem;font-weight:500;margin-top:2px;}
    .sub{text-align:center;color:#667789;font-size:.85rem;margin-bottom:18px;}
    .meta{display:flex;justify-content:space-between;font-size:.85rem;margin-bottom:16px;flex-wrap:wrap;gap:6px;}
    .meta-times{text-align:right;margin-left:auto;line-height:1.55;}
    table{width:100%;border-collapse:collapse;font-size:.82rem;margin-bottom:24px;}
    th,td{border:1px solid #c7d6e6;padding:7px 8px;}
    th{background:#eef4fb;}
    .write-cell{min-width:72px;height:34px;text-align:center;}
    .carry-note{font-size:.7rem;color:#667789;font-weight:400;margin-top:2px;}
    .sign-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:24px;margin-top:40px;text-align:center;font-size:.82rem;}
    .sign-line{border-top:1px solid #444;margin-top:46px;padding-top:6px;}
    @media print{ body{padding:10px;} }
  </style></head><body>
    <h1>ใบเบิก-จ่ายเครื่องมือและวัสดุปราศจากเชื้อ<span class="org-name">โรงพยาบาลสมเด็จพระยุพราชสว่างแดนดิน</span></h1>
    <div class="sub">เลขที่ใบเบิก: ${escapeHtml(h.requestNo)}</div>
    <div class="meta">
      <div>
        <div>หน่วยงาน: <strong>${escapeHtml(h.ward)}</strong></div>
        <div>วันที่ใบเบิก: <strong>${fmtDate(h.requestDate)}</strong></div>
        <div>เวร: <strong>${escapeHtml(h.shift)}</strong></div>
        <div>สถานะ: <strong>${STATUS_LABELS[h.status] || h.status}</strong></div>
      </div>
      <div class="meta-times">
        <div>ส่งเบิก: <strong>${fmtDateTime(h.submittedAt)}</strong></div>
        <div>รับใบเบิก: <strong>${fmtDateTime(h.adminReceivedAt)}</strong></div>
        <div>นำจ่าย: <strong>${fmtDateTime(h.adminIssuedAt)}</strong></div>
      </div>
    </div>
    <table><thead><tr>${headCols}</tr></thead><tbody>${rowsHtml}</tbody></table>
    <div class="sign-grid">
      <div>${escapeHtml(h.requesterName || '.......................')}<div class="sign-line">ผู้เบิก</div></div>
      ${isIssue
        ? `<div>.......................<div class="sign-line">ผู้รับใบเบิก (แอดมิน)</div></div>
           <div>.......................<div class="sign-line">ผู้จ่ายของ (แอดมิน)</div></div>`
        : `<div>${escapeHtml(h.adminIssuerName || '.......................')}<div class="sign-line">ผู้จ่ายของ</div></div>
           <div>${escapeHtml(h.wardReceiverName || '.......................')}<div class="sign-line">ผู้รับของ</div></div>`}
    </div>
    <script>window.onload=function(){setTimeout(function(){window.print();},250);}</script>
  </body></html>`);
  w.document.close();
}

/* --------------------------------- INIT --------------------------------- */
bootstrap();
