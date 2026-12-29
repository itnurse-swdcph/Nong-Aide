import { createClient } from "jsr:@supabase/supabase-js@2";

const SUPABASE_URL = Deno.env.get("SUPABASE_URL")!;
const SERVICE_ROLE_KEY = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!;
const APP_VERSION = "2026.12.29.13";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json; charset=utf-8" },
  });
}

function ok(data: unknown, message = "") {
  return jsonResponse({ status: "success", message, data });
}

function fail(message: string, status = 400) {
  return jsonResponse({ status: "error", message }, status);
}

const supabase = createClient(SUPABASE_URL, SERVICE_ROLE_KEY);

function bangkokDate(offsetDays = 0) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Bangkok", year: "numeric", month: "2-digit", day: "2-digit"
  }).formatToParts(new Date());
  const get = (type: string) => Number(parts.find((p) => p.type === type)?.value || 0);
  const date = new Date(Date.UTC(get("year"), get("month") - 1, get("day") + offsetDays));
  return date.toISOString().slice(0, 10);
}

// ---------- Mappers ----------

function mapRequestHeader(row: any) {
  return {
    requestId: row.id,
    requestNo: row.request_no,
    requestDate: row.request_date,
    ward: row.ward,
    shift: row.shift,
    status: row.status,
    requesterName: row.requester_name,
    submittedAt: row.submitted_at,
    adminReceiverName: row.admin_receiver_name,
    adminReceivedAt: row.admin_received_at,
    adminCountedAt: row.admin_counted_at,
    adminIssuerName: row.admin_issuer_name,
    adminIssuedAt: row.admin_issued_at,
    wardReceiverName: row.ward_receiver_name,
    wardReceivedAt: row.ward_received_at,
    lastUpdatedAt: row.last_updated_at,
    lastUpdatedBy: row.last_updated_by,
  };
}

function mapRequestLine(row: any) {
  return {
    rowId: row.id,
    lineNo: row.line_no,
    itemName: row.item_name,
    mainCategory: row.main_category,
    unit: row.unit,
    carriedQty: row.carried_qty,
    exchangedQty: row.exchanged_qty,
    requestedQty: row.requested_qty,
    wardNote: row.ward_note,
    countedQty: row.counted_qty,
    issuedQty: row.issued_qty,
    outstandingQty: row.outstanding_qty,
    adminNote: row.admin_note,
    lineStatus: row.line_status || 'pending', cancelReason: row.cancel_reason || '',
    cancelledAt: row.cancelled_at || null, cancelledBy: row.cancelled_by || '',
    wardReceiverName: row.ward_receiver_name || '', wardReceivedAt: row.ward_received_at || null,
    issueScheduleType: row.issue_schedule_type || '', scheduledIssueDate: row.scheduled_issue_date || '',
    scheduleNote: row.schedule_note || '', scheduleUpdatedAt: row.schedule_updated_at || null,
    scheduleUpdatedBy: row.schedule_updated_by || '',
  };
}

const LINES_PAGE_SIZE = 1000;

async function fetchLineTotalsByRequestId(ward?: string) {
  const totalsByRequestId = new Map<string, { totalRequested: number; totalCounted: number; totalIssued: number; totalOutstanding: number; totalReadyReceipt: number; totalAwaitingAfternoon: number; totalAwaitingAfternoonToday: number; totalAwaitingAfternoonTodayQty: number; totalDueToday: number; totalDueTodayQty: number; totalAwaitingBacklog: number; totalAwaitingBacklogQty: number; totalAwaitingNextDay: number; totalAwaitingScheduled: number; totalAwaitingAfternoonQty: number; nextScheduledIssueDate: string | null; nextBacklogIssueDate: string | null; overdueScheduledCount: number }>();

  let from = 0;
  for (;;) {
    let query = supabase
      .from("sterile_request_lines")
      .select(
        ward
          ? "request_id, requested_qty, counted_qty, issued_qty, outstanding_qty, line_status, scheduled_issue_date, sterile_requests!inner(ward)"
          : "request_id, requested_qty, counted_qty, issued_qty, outstanding_qty, line_status, scheduled_issue_date",
      )
      .order("id", { ascending: true })
      .range(from, from + LINES_PAGE_SIZE - 1);
    
    if (ward) query = query.eq("sterile_requests.ward", ward);

    const { data, error } = await query;
    if (error) throw error;

    for (const line of data || []) {
      const current = totalsByRequestId.get(line.request_id) || {
        totalRequested: 0,
        totalCounted: 0,
        totalIssued: 0,
        totalOutstanding: 0,
        totalReadyReceipt: 0,
        totalAwaitingAfternoon: 0,
        totalAwaitingAfternoonToday: 0,
        totalAwaitingAfternoonTodayQty: 0,
        totalDueToday: 0,
        totalDueTodayQty: 0,
        totalAwaitingBacklog: 0,
        totalAwaitingBacklogQty: 0,
        totalAwaitingNextDay: 0,
        totalAwaitingScheduled: 0,
        nextScheduledIssueDate: null,
        nextBacklogIssueDate: null,
        overdueScheduledCount: 0,
        totalDueToday: 0,
        totalAwaitingAfternoonQty: 0,
        totalDueTodayQty: 0,
      };
      current.totalRequested += Number(line.requested_qty) || 0;
      current.totalCounted += Number(line.counted_qty) || 0;
      current.totalIssued += Number(line.issued_qty) || 0;
      current.totalOutstanding += Number(line.outstanding_qty) || 0;
      if (line.line_status === 'issued_waiting_receipt') current.totalReadyReceipt++;
      const outstanding = Number(line.outstanding_qty) || 0;
      const scheduledDate = line.scheduled_issue_date ? String(line.scheduled_issue_date) : '';
      const today = bangkokDate(0);
      const waitingToIssue = ['awaiting_afternoon','awaiting_next_day','awaiting_scheduled'].includes(line.line_status) && outstanding > 0;
      // Partition every outstanding waiting line into exactly one of the three queues.
      // Afternoon-today: awaiting_afternoon with today's scheduled date.
      // Due-today: next-day / scheduled lines whose scheduled date is today.
      // Backlog: every other waiting line (overdue, future-dated, or missing date).
      if (line.line_status === 'awaiting_afternoon' && waitingToIssue) {
        current.totalAwaitingAfternoon++;
        current.totalAwaitingAfternoonQty += outstanding;
        if (scheduledDate === today) {
          current.totalAwaitingAfternoonToday++;
          current.totalAwaitingAfternoonTodayQty += outstanding;
        }
      }
      if (line.line_status === 'awaiting_next_day' && waitingToIssue) current.totalAwaitingNextDay++;
      if (line.line_status === 'awaiting_scheduled' && waitingToIssue) current.totalAwaitingScheduled++;

      const isAfternoonToday = line.line_status === 'awaiting_afternoon' && scheduledDate === today;
      const isDueToday = ['awaiting_next_day','awaiting_scheduled'].includes(line.line_status) && scheduledDate === today;
      if (isDueToday && waitingToIssue) {
        current.totalDueToday++;
        current.totalDueTodayQty += outstanding;
      }
      if (waitingToIssue && !isAfternoonToday && !isDueToday) {
        current.totalAwaitingBacklog++;
        current.totalAwaitingBacklogQty += outstanding;
        if (scheduledDate && (!current.nextBacklogIssueDate || scheduledDate < current.nextBacklogIssueDate)) {
          current.nextBacklogIssueDate = scheduledDate;
        }
      }
      if (waitingToIssue && scheduledDate) {
        if (!current.nextScheduledIssueDate || scheduledDate < current.nextScheduledIssueDate) {
          current.nextScheduledIssueDate = scheduledDate;
        }
        if (scheduledDate < today) current.overdueScheduledCount++;
      }
      totalsByRequestId.set(line.request_id, current);
    }

    if (!data || data.length < LINES_PAGE_SIZE) break;
    from += LINES_PAGE_SIZE;
  }

  return totalsByRequestId;
}

async function attachRequestTotals(headers: any[], ward?: string) {
  if (headers.length === 0) return headers;
  const totalsByRequestId = await fetchLineTotalsByRequestId(ward);
  return headers.map((h) => ({
    ...h,
    ...(totalsByRequestId.get(h.requestId) || { totalRequested: 0, totalCounted: 0, totalIssued: 0, totalOutstanding: 0, totalReadyReceipt: 0, totalAwaitingAfternoon: 0, totalAwaitingAfternoonToday: 0, totalAwaitingAfternoonTodayQty: 0, totalAwaitingBacklog: 0, totalAwaitingBacklogQty: 0, totalAwaitingNextDay: 0, totalAwaitingScheduled: 0, totalDueToday: 0, totalDueTodayQty: 0, totalAwaitingAfternoonQty: 0, nextScheduledIssueDate: null, nextBacklogIssueDate: null, overdueScheduledCount: 0 }),
  }));
}

async function nextRequestNo(): Promise<string> {
  const d = new Date();
  const pad = (n: number) => String(n).padStart(2, '0');
  const today = `${d.getFullYear()}${pad(d.getMonth() + 1)}${pad(d.getDate())}`;
  const prefix = `ST-REQ-${today}-`;
  
  const { count } = await supabase
    .from("sterile_requests")
    .select("id", { count: "exact", head: true })
    .like("request_no", `${prefix}%`);
  const seq = String((count || 0) + 1).padStart(3, "0");
  return `${prefix}${seq}`;
}

async function logStatus(
  requestId: string,
  requestNo: string,
  fromStatus: string | null,
  toStatus: string,
  actorWard: string | null,
  actorName: string | null,
  action: string,
  note?: string,
) {
  await supabase.from("sterile_status_log").insert({
    request_id: requestId,
    request_no: requestNo,
    from_status: fromStatus,
    to_status: toStatus,
    actor_ward: actorWard,
    actor_name: actorName,
    action,
    note: note || null,
  });
}


const STERILE_CATEGORIES = ["Set", "เครื่องมือเฉพาะ", "เครื่องมือเฉพาะหน่วยงาน", "เครื่องมือแพ็คแยก"];
function normalizeSterileName(value: string) {
  return String(value || "").toLocaleLowerCase("th").normalize("NFKC").replace(/[\s\p{P}\p{S}_]+/gu, "");
}
function editSimilarity(a: string, b: string) {
  if (!a || !b) return 0;
  const aa = Array.from(a), bb = Array.from(b);
  let prev = Array.from({ length: bb.length + 1 }, (_, i) => i);
  for (let i = 1; i <= aa.length; i++) {
    const cur = [i];
    for (let j = 1; j <= bb.length; j++) cur[j] = Math.min(cur[j - 1] + 1, prev[j] + 1, prev[j - 1] + (aa[i - 1] === bb[j - 1] ? 0 : 1));
    prev = cur;
  }
  return 1 - prev[bb.length] / Math.max(aa.length, bb.length);
}
function bigramSimilarity(a: string, b: string) {
  const grams = (s: string) => { const c = Array.from(s), out = new Set<string>(); if (c.length < 2) return new Set(c); for (let i=0;i<c.length-1;i++) out.add(c[i]+c[i+1]); return out; };
  const x=grams(a), y=grams(b); if (!x.size || !y.size) return 0;
  let common=0; for (const g of x) if (y.has(g)) common++;
  return 2*common/(x.size+y.size);
}
function sterileNameScore(a: string, b: string) {
  const x=normalizeSterileName(a), y=normalizeSterileName(b);
  return !x || !y ? 0 : Math.max(editSimilarity(x,y), bigramSimilarity(x,y));
}
async function getSterileWardOptions() {
  const { data, error } = await supabase.from("sterile_requests").select("ward").not("ward","is",null);
  if (error) throw error;
  return Array.from(new Set((data||[]).map((x:any)=>String(x.ward||"").trim()).filter(Boolean))).sort((a,b)=>a.localeCompare(b,"th"));
}
async function checkSterileMasterDuplicates(body: any) {
  const itemName=String(body.itemName||"").trim(); if(itemName.length<2) throw new Error("กรุณากรอกชื่อรายการอย่างน้อย 2 ตัวอักษร");
  const normalized=normalizeSterileName(itemName);
  const {data,error}=await supabase.from("sterile_master").select("id,item_name,main_category,unit,is_active"); if(error) throw error;
  const all=(data||[]).map((x:any)=>({...x,score:sterileNameScore(normalized,normalizeSterileName(x.item_name))}));
  const exact=all.filter((x:any)=>normalizeSterileName(x.item_name)===normalized).map((x:any)=>({itemName:x.item_name,mainCategory:x.main_category,unit:x.unit,isActive:x.is_active}));
  const similar=all.filter((x:any)=>x.score>=0.38&&normalizeSterileName(x.item_name)!==normalized).sort((a:any,b:any)=>b.score-a.score).slice(0,8)
    .map((x:any)=>({itemId:x.id,itemName:x.item_name,mainCategory:x.main_category,unit:x.unit,isActive:x.is_active,similarity:Math.round(x.score*100)}));
  return {exact,similar};
}
async function submitSterileMasterAddition(body: any) {
  const ward=String(body.ward||"").trim(), requesterName=String(body.requesterName||"").trim(), itemName=String(body.itemName||"").trim(), mainCategory=String(body.mainCategory||"").trim(), unit=String(body.unit||"").trim();
  if(!ward||!requesterName||!itemName||!mainCategory||!unit) throw new Error("กรุณากรอกข้อมูลให้ครบทุกช่อง");
  if(!STERILE_CATEGORIES.includes(mainCategory)) throw new Error("หมวดหมู่ไม่ถูกต้อง");
  if(itemName.length>160||unit.length>40||requesterName.length>100) throw new Error("ข้อมูลยาวเกินกำหนด");
  const wards=await getSterileWardOptions(); if(!wards.includes(ward)) throw new Error("ไม่พบหน่วยงานที่เลือก กรุณาเลือกหน่วยงานจากรายการ");
  const duplicates=await checkSterileMasterDuplicates({itemName});
  if(duplicates.exact.length) return {status:"duplicate",exact:duplicates.exact,similar:duplicates.similar};
  if(duplicates.similar.length&&body.confirmedDifferent!==true) return {status:"confirmation_required",similar:duplicates.similar};
  const {data:created,error:createErr}=await supabase.from("sterile_master").insert({item_name:itemName,main_category:mainCategory,unit,is_active:true}).select("id,item_name,main_category,unit,is_active").single();
  if(createErr){if(createErr.code==="23505") throw new Error("มีชื่อรายการนี้ในคลังกลางแล้ว กรุณาค้นหาและใช้รายการเดิม");throw createErr;}
  const {error:logErr}=await supabase.from("sterile_master_add_log").insert({sterile_master_id:created.id,item_name:itemName,main_category:mainCategory,unit,ward,requester_name:requesterName,duplicate_confirmed:duplicates.similar.length>0,similar_items:duplicates.similar});
  if(logErr) throw logErr;
  return {status:"created",item:{itemId:created.id,itemName:created.item_name,mainCategory:created.main_category,unit:created.unit},ward,requesterName};
}

// ---------- Action handlers: READ ----------

async function getAppMeta() {
  return { checkedAt: new Date().toISOString(), version: APP_VERSION };
}

async function getSterileMaster(ward: string) {
  const { data: masterData, error: masterErr } = await supabase
    .from("sterile_master")
    .select("*")
    .eq("is_active", true)
    .order("main_category")
    .order("item_name");
  if (masterErr) throw masterErr;

  const { data: carryData, error: carryErr } = await supabase
    .from("sterile_carry_forward")
    .select("item_name, outstanding_qty")
    .eq("ward", ward)
    .gt("outstanding_qty", 0);
  if (carryErr) throw carryErr;

  const carryMap = new Map();
  for (const c of carryData || []) {
    carryMap.set(c.item_name, c.outstanding_qty);
  }

  return (masterData || []).map((m: any) => ({
    itemId: m.id,
    itemName: m.item_name,
    mainCategory: m.main_category,
    unit: m.unit,
    carriedQty: carryMap.get(m.item_name) || 0,
  }));
}

async function getWardRequests(ward: string) {
  const { data, error } = await supabase
    .from("sterile_requests")
    .select("*")
    .eq("ward", ward)
    .order("last_updated_at", { ascending: false });
  if (error) throw error;
  return attachRequestTotals((data || []).map(mapRequestHeader), ward);
}

async function getAdminRequests(status?: string) {
  const all: any[] = [];
  const pageSize = 500;
  let from = 0;
  for (;;) {
    let query = supabase.from("sterile_requests").select("*")
      .order("last_updated_at", { ascending: false })
      .order("id", { ascending: true })
      .range(from, from + pageSize - 1);
    if (status) query = query.eq("status", status);
    const { data, error } = await query;
    if (error) throw error;
    all.push(...(data || []));
    if (!data || data.length < pageSize) break;
    from += pageSize;
  }
  return attachRequestTotals(all.map(mapRequestHeader));
}

async function getRequestDetail(requestId: string) {
  const { data: header, error: headerErr } = await supabase
    .from("sterile_requests")
    .select("*")
    .eq("id", requestId)
    .single();
  if (headerErr) throw headerErr;

  const { data: lines, error: lineErr } = await supabase
    .from("sterile_request_lines")
    .select("*")
    .eq("request_id", requestId)
    .order("line_no");
  if (lineErr) throw lineErr;

  const { data: scheduleHistory, error: historyErr } = await supabase
    .from("sterile_issue_schedule_log")
    .select("*")
    .eq("request_id", requestId)
    .order("created_at", { ascending: false });
  if (historyErr) throw historyErr;

  return {
    header: mapRequestHeader(header),
    lines: (lines || []).map(mapRequestLine),
    scheduleHistory: (scheduleHistory || []).map((x: any) => ({
      lineNo: x.line_no,
      fromScheduleType: x.from_schedule_type,
      toScheduleType: x.to_schedule_type,
      fromScheduledDate: x.from_scheduled_date,
      toScheduledDate: x.to_scheduled_date,
      note: x.note,
      changedBy: x.changed_by,
      createdAt: x.created_at,
    })),
  };
}

// ---------- Action handlers: WRITE ----------

function requireWholeQty(value: any, label: string, allowZero = true): number {
  const n = Number(value);
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < 0 || (!allowZero && n === 0)) {
    throw new Error(label + "ต้องเป็นจำนวนเต็ม" + (allowZero ? "ตั้งแต่ 0 ขึ้นไป" : "มากกว่า 0"));
  }
  return n;
}

async function submitRequest(body: any) {
  const { requestId: existingId, ward, requestDate, shift, requesterName, lines } = body;
  if (!ward || !requestDate || !shift || !requesterName || !Array.isArray(lines)) {
    throw new Error("ข้อมูลไม่ครบสำหรับสร้างใบเบิก");
  }
  if (!lines.length) throw new Error("กรุณาเพิ่มรายการวัสดุอย่างน้อย 1 รายการ");
  lines.forEach((l: any, idx: number) => {
    requireWholeQty(l.exchangedQty ?? 0, `จำนวนส่งแลกรายการ ${idx + 1} `);
    requireWholeQty(l.requestedQty ?? 0, `จำนวนขอเบิกรายการ ${idx + 1} `);
  });
  
  if (existingId) {
    // Check if can be updated
    const { data: existing, error: getErr } = await supabase
      .from("sterile_requests")
      .select("*")
      .eq("id", existingId)
      .single();
    if (getErr) throw getErr;
    if (existing.status !== "submitted") throw new Error("ไม่สามารถแก้ไขใบเบิกที่ถูกดำเนินการแล้วได้");
    
    const now = new Date().toISOString();
    await supabase.from("sterile_requests").update({
      ward, request_date: requestDate, shift, requester_name: requesterName,
      last_updated_at: now, last_updated_by: requesterName
    }).eq("id", existingId);
    
    await supabase.from("sterile_request_lines").delete().eq("request_id", existingId);
    
    const lineRows = lines.map((l: any, idx: number) => ({
      request_id: existingId,
      line_no: idx + 1,
      item_name: l.itemName,
      main_category: l.mainCategory,
      unit: l.unit,
      carried_qty: Number(l.carriedQty) || 0,
      exchanged_qty: Number(l.exchangedQty) || 0,
      requested_qty: Number(l.requestedQty) || 0,
      ward_note: l.wardNote || null,
    }));
    await supabase.from("sterile_request_lines").insert(lineRows);
    await logStatus(existingId, existing.request_no, existing.status, existing.status, ward, requesterName, "update_request");
    return { requestId: existingId, requestNo: existing.request_no };
  } else {
    // Create new
    const requestNo = await nextRequestNo();
    const now = new Date().toISOString();
    const { data: header, error: headerErr } = await supabase
      .from("sterile_requests")
      .insert({
        request_no: requestNo,
        request_date: requestDate,
        ward,
        shift,
        status: "submitted",
        requester_name: requesterName,
        submitted_at: now,
        last_updated_at: now,
        last_updated_by: requesterName,
      })
      .select()
      .single();
    if (headerErr) throw headerErr;

    const lineRows = lines.map((l: any, idx: number) => ({
      request_id: header.id,
      line_no: idx + 1,
      item_name: l.itemName,
      main_category: l.mainCategory,
      unit: l.unit,
      carried_qty: Number(l.carriedQty) || 0,
      exchanged_qty: Number(l.exchangedQty) || 0,
      requested_qty: Number(l.requestedQty) || 0,
      ward_note: l.wardNote || null,
    }));
    
    if (lineRows.length > 0) {
      await supabase.from("sterile_request_lines").insert(lineRows);
      
      // Clear carry forward for requested items
      for (const row of lineRows) {
        await supabase.from("sterile_carry_forward")
          .update({ outstanding_qty: 0, updated_at: now })
          .eq("ward", ward)
          .eq("item_name", row.item_name);
      }
    }
    
    await logStatus(header.id, requestNo, null, "submitted", ward, requesterName, "submit_request");
    return { requestId: header.id, requestNo };
  }
}

async function adminReceiveRequest(body: any) {
  const { requestId, receiverName } = body;
  const { data: existing, error: getErr } = await supabase.from("sterile_requests").select("*").eq("id", requestId).single();
  if (getErr) throw getErr;
  if (existing.status !== "submitted") throw new Error("ใบเบิกนี้ถูกรับไปแล้ว");

  const now = new Date().toISOString();
  await supabase.from("sterile_requests").update({
    status: "received",
    admin_receiver_name: receiverName,
    admin_received_at: now,
    last_updated_at: now,
    last_updated_by: receiverName,
  }).eq("id", requestId);
  
  await logStatus(requestId, existing.request_no, existing.status, "received", null, receiverName, "admin_receive_request");
  return { requestId, status: "received" };
}

async function adminRecordCount(body: any) {
  const { requestId, actorName, lines = [], addedLines = [] } = body;
  const { data: existing, error: getErr } = await supabase.from("sterile_requests").select("*").eq("id", requestId).single();
  if (getErr) throw getErr;
  if (existing.status !== "received") throw new Error("ใบเบิกนี้ไม่ได้อยู่ในขั้นตอนตรวจนับ");

  lines.forEach((l: any) => {
    requireWholeQty(l.requestedQty, `จำนวนขอเบิกรายการ ${l.lineNo} `);
    requireWholeQty(l.countedQty, `จำนวนตรวจนับรายการ ${l.lineNo} `);
  });
  addedLines.forEach((l: any, idx: number) => requireWholeQty(l.countedQty, `จำนวนรายการที่จ่ายกลางเพิ่ม ${idx + 1} `, false));
  const now = new Date().toISOString();
  const by = String(actorName || existing.admin_receiver_name || "จ่ายกลาง").trim();
  for (const l of lines) {
    const { data: source, error: sourceErr } = await supabase.from("sterile_request_lines")
      .select("id, item_name, requested_qty, counted_qty")
      .eq("request_id", requestId).eq("line_no", l.lineNo).single();
    if (sourceErr) throw sourceErr;
    const requestedQty = Number(l.requestedQty);
    const countedQty = Number(l.countedQty);
    if (!Number.isFinite(requestedQty) || requestedQty < 0 || !Number.isFinite(countedQty) || countedQty < 0) {
      throw new Error(`จำนวนรายการ ${l.lineNo} ต้องเป็นตัวเลขตั้งแต่ 0 ขึ้นไป`);
    }
    if (requestedQty !== Number(source.requested_qty || 0)) {
      const reason = String(l.editReason || "").trim();
      if (!reason) throw new Error(`กรุณาระบุเหตุผลการแก้จำนวนของรายการ ${l.lineNo}`);
      const { error: logErr } = await supabase.from("sterile_request_edit_log").insert({
        request_id: requestId, line_id: source.id, line_no: l.lineNo,
        action: "change_requested_qty", item_name: source.item_name,
        field_name: "requested_qty", old_value: String(source.requested_qty ?? 0),
        new_value: String(requestedQty), reason, changed_by: by, created_at: now,
      });
      if (logErr) throw logErr;
    }
    const { error: updateErr } = await supabase.from("sterile_request_lines").update({
      requested_qty: requestedQty,
      counted_qty: countedQty,
      admin_note: String(l.adminNote || "").trim() || null,
    }).eq("request_id", requestId).eq("line_no", l.lineNo);
    if (updateErr) throw updateErr;
  }

  let addedCount = 0;
  if (addedLines.length) {
    const { data: current, error: currentErr } = await supabase.from("sterile_request_lines")
      .select("line_no").eq("request_id", requestId).order("line_no", { ascending: false }).limit(1);
    if (currentErr) throw currentErr;
    let nextLineNo = Number(current?.[0]?.line_no || 0) + 1;
    const inserts = [];
    for (const added of addedLines) {
      const qty = Number(added.countedQty);
      if (!added.itemId || !Number.isFinite(qty) || qty <= 0) throw new Error("ข้อมูลรายการที่จ่ายกลางเพิ่มไม่ถูกต้อง");
      const { data: master, error: masterErr } = await supabase.from("sterile_master")
        .select("item_name, main_category, unit").eq("id", added.itemId).eq("is_active", true).single();
      if (masterErr) throw new Error("ไม่พบรายการมาตรฐานที่เลือก หรือรายการถูกปิดใช้งานแล้ว");
      const reason = String(added.reason || "").trim();
      if (!reason) throw new Error(`กรุณาระบุเหตุผลการเพิ่มรายการ ${master.item_name}`);
      inserts.push({
        request_id: requestId, line_no: nextLineNo++, item_name: master.item_name,
        main_category: master.main_category, unit: master.unit,
        carried_qty: 0, exchanged_qty: 0, requested_qty: qty, counted_qty: qty,
        issued_qty: 0, outstanding_qty: 0, admin_note: reason,
        line_status: "pending", is_central_added: true,
      });
    }
    const { data: created, error: insertErr } = await supabase.from("sterile_request_lines").insert(inserts).select("id,line_no,item_name");
    if (insertErr) throw insertErr;
    for (const row of created || []) {
      const added = addedLines.find((x: any) => x.itemName === row.item_name);
      const { error: logErr } = await supabase.from("sterile_request_edit_log").insert({
        request_id: requestId, line_id: row.id, line_no: row.line_no,
        action: "central_add_line", item_name: row.item_name, field_name: "line",
        old_value: null, new_value: String(added?.countedQty ?? ""),
        reason: String(added?.reason || "").trim(), changed_by: by, created_at: now,
      });
      if (logErr) throw logErr;
    }
    addedCount = inserts.length;
  }

  const { error: headerErr } = await supabase.from("sterile_requests").update({
    status: "processing", admin_counted_at: now, last_updated_at: now, last_updated_by: by,
  }).eq("id", requestId);
  if (headerErr) throw headerErr;
  await logStatus(requestId, existing.request_no, existing.status, "processing", null, by, "admin_record_count",
    `ตรวจนับ ${lines.length} รายการ เพิ่มโดยจ่ายกลาง ${addedCount} รายการ`);
  return { requestId, status: "processing", addedCount };
}

async function adminIssueRequest(body: any) {
  const { requestId, issuerName, lines } = body;
  const { data: existing, error: getErr } = await supabase.from("sterile_requests").select("*").eq("id", requestId).single();
  if (getErr) throw getErr;
  if (!["processing", "awaiting_afternoon", "awaiting_next_day", "awaiting_scheduled", "awaiting_ward_response", "issued_waiting_receipt"].includes(existing.status)) {
    throw new Error("ใบเบิกนี้ยังไม่พร้อมสำหรับบันทึกการจ่าย");
  }
  if (!Array.isArray(lines)) throw new Error("ไม่พบข้อมูลจำนวนจ่าย");
  lines.forEach((l: any) => requireWholeQty(l.issuedQty, `จำนวนจ่ายรายการ ${l.lineNo} `));

  const now = new Date().toISOString();
  const today = bangkokDate(0);
  const { error: actorErr } = await supabase.from("sterile_requests")
    .update({ admin_issuer_name: issuerName || "จ่ายกลาง" }).eq("id", requestId);
  if (actorErr) throw actorErr;
  let unavailableCount = 0;
  for (const l of lines || []) {
    const { data: sourceLine, error: lineErr } = await supabase.from("sterile_request_lines")
      .select("id, requested_qty, counted_qty, issued_qty, line_status, issue_schedule_type, scheduled_issue_date, schedule_note")
      .eq("request_id", requestId).eq("line_no", l.lineNo).single();
    if (lineErr) throw lineErr;
    if (["cancelled", "completed"].includes(sourceLine.line_status)) continue;

    const requestedQty = Number(sourceLine.requested_qty) || 0;
    const requestedIssuedQty = Math.max(Number(l.issuedQty) || 0, 0);
    const issuedQty = Math.min(requestedIssuedQty, requestedQty);
    const outstandingQty = Math.max(requestedQty - issuedQty, 0);
    const selectedSchedule = String(l.issueScheduleType || sourceLine.issue_schedule_type || "afternoon");
    let lineStatus = requestedQty > 0 ? "issued_waiting_receipt" : "cancelled";
    let scheduleType = sourceLine.issue_schedule_type || null;
    let scheduledDate = sourceLine.scheduled_issue_date || null;
    let scheduleNote = l.scheduleNote !== undefined ? String(l.scheduleNote || "").trim() || null : sourceLine.schedule_note || null;
    let cancelReason: string | null = requestedQty === 0 ? "ปรับจำนวนขอเบิกเป็น 0 หลังตรวจนับ" : null;
    let cancelledAt: string | null = requestedQty === 0 ? now : null;
    let cancelledBy: string | null = requestedQty === 0 ? (issuerName || "จ่ายกลาง") : null;

    if (requestedQty === 0) {
      lineStatus = "cancelled";
      scheduleType = "unavailable";
      scheduledDate = null;
    } else if (outstandingQty > 0 && selectedSchedule === "unavailable") {
      unavailableCount++;
      lineStatus = issuedQty > 0 ? "issued_waiting_receipt" : "cancelled";
      scheduleType = "unavailable";
      scheduledDate = null;
      cancelReason = String(l.scheduleNote || "").trim() || "ไม่มีในคลังจ่ายกลาง — ยกเลิกเฉพาะจำนวนที่ยังไม่ได้จ่าย";
      cancelledAt = now;
      cancelledBy = issuerName || "จ่ายกลาง";
    } else if (outstandingQty > 0) {
      scheduleType = selectedSchedule;
      if (scheduleType === "afternoon") {
        lineStatus = "awaiting_afternoon"; scheduledDate = today;
      } else if (scheduleType === "next_day") {
        lineStatus = "awaiting_next_day"; scheduledDate = bangkokDate(1);
      } else if (scheduleType === "scheduled") {
        const requestedDate = String(l.scheduledIssueDate || "");
        if (!/^\d{4}-\d{2}-\d{2}$/.test(requestedDate)) throw new Error(`กรุณาระบุวันที่จ่ายของรายการ ${l.lineNo}`);
        scheduledDate = requestedDate; lineStatus = "awaiting_scheduled";
      } else {
        throw new Error("รูปแบบกำหนดวันจ่ายไม่ถูกต้อง");
      }
    }

    const scheduleChanged = scheduleType !== (sourceLine.issue_schedule_type || null)
      || scheduledDate !== (sourceLine.scheduled_issue_date || null)
      || scheduleNote !== (sourceLine.schedule_note || null);
    const updatePayload: any = {
      issued_qty: issuedQty, outstanding_qty: outstandingQty === 0 || selectedSchedule === "unavailable" ? 0 : outstandingQty,
      line_status: lineStatus, admin_note: l.adminNote !== undefined ? l.adminNote : null,
    };
    if ((selectedSchedule === "unavailable" && outstandingQty > 0) || requestedQty === 0) {
      updatePayload.issue_schedule_type = "unavailable";
      updatePayload.scheduled_issue_date = null;
      updatePayload.schedule_note = scheduleNote;
      updatePayload.cancel_reason = cancelReason;
      updatePayload.cancelled_at = cancelledAt;
      updatePayload.cancelled_by = cancelledBy;
    } else if (outstandingQty > 0) {
      updatePayload.issue_schedule_type = scheduleType;
      updatePayload.scheduled_issue_date = scheduledDate;
      updatePayload.schedule_note = scheduleNote;
      if (scheduleChanged) {
        updatePayload.schedule_updated_at = now;
        updatePayload.schedule_updated_by = issuerName;
      }
    }
    const { error: updateErr } = await supabase.from("sterile_request_lines").update(updatePayload)
      .eq("request_id", requestId).eq("line_no", l.lineNo);
    if (updateErr) throw updateErr;

    if (outstandingQty > 0 && scheduleChanged) {
      const { error: historyErr } = await supabase.from("sterile_issue_schedule_log").insert({
        request_id: requestId, line_id: sourceLine.id, request_no: existing.request_no,
        line_no: l.lineNo, from_schedule_type: sourceLine.issue_schedule_type || null,
        to_schedule_type: scheduleType, from_scheduled_date: sourceLine.scheduled_issue_date || null,
        to_scheduled_date: scheduledDate, note: selectedSchedule === "unavailable" ? cancelReason : scheduleNote,
        changed_by: issuerName, created_at: now,
      });
      if (historyErr) throw historyErr;
    }
  }

  const { data: states, error: stateErr } = await supabase.from("sterile_request_lines")
    .select("line_status").eq("request_id", requestId);
  if (stateErr) throw stateErr;
  const values = (states || []).map((x: any) => x.line_status);
  const pendingAfternoon = values.filter((x: string) => x === "awaiting_afternoon").length;
  const pendingNextDay = values.filter((x: string) => x === "awaiting_next_day").length;
  const pendingScheduled = values.filter((x: string) => x === "awaiting_scheduled").length;
  const ready = values.filter((x: string) => x === "issued_waiting_receipt").length;
  const stillProcessing = values.some((x: string) => ["pending", "received", "processing"].includes(x));
  const nextStatus = pendingAfternoon ? "awaiting_afternoon"
    : pendingNextDay ? "awaiting_next_day"
    : pendingScheduled ? "awaiting_scheduled"
    : ready ? "issued_waiting_receipt"
    : stillProcessing ? "processing" : "completed";

  const { error: headerErr } = await supabase.from("sterile_requests").update({
    status: nextStatus, admin_issuer_name: issuerName, admin_issued_at: now,
    last_updated_at: now, last_updated_by: issuerName,
  }).eq("id", requestId);
  if (headerErr) throw headerErr;

  const pendingTotal = pendingAfternoon + pendingNextDay + pendingScheduled;
  await logStatus(requestId, existing.request_no, existing.status, nextStatus, null, issuerName,
    unavailableCount ? "admin_issue_with_unavailable_cancelled" : pendingTotal ? "admin_issue_pending_scheduled" : "admin_issue_request",
    `ค้างจ่าย ${pendingTotal} รายการ • ยกเลิกเพราะไม่มีในคลัง ${unavailableCount} รายการ`);
  return { requestId, status: nextStatus, pendingAfternoon, pendingNextDay, pendingScheduled, readyReceipt: ready, unavailableCount, closed: nextStatus === "completed" };
}

async function confirmWardReceipt(body: any) {
  const { requestId, receiverName } = body;
  const { data: existing, error } = await supabase.from("sterile_requests").select("*").eq("id", requestId).single();
  if (error) throw error;
  if (!["issued_waiting_receipt", "awaiting_afternoon", "awaiting_next_day", "awaiting_scheduled"].includes(existing.status)) throw new Error("ไม่มีรายการที่พร้อมให้หน่วยงานรับของ");
  const { data: ready, error: readyErr } = await supabase.from("sterile_request_lines").select("line_no")
    .eq("request_id", requestId).eq("line_status", "issued_waiting_receipt");
  if (readyErr) throw readyErr;
  if (!ready?.length) throw new Error("ไม่มีรายการที่จ่ายของแล้วและพร้อมรับ");
  const now = new Date().toISOString();
  const { error: receiveErr } = await supabase.from("sterile_request_lines").update({
    line_status: "completed", ward_receiver_name: receiverName, ward_received_at: now,
  }).eq("request_id", requestId).eq("line_status", "issued_waiting_receipt");
  if (receiveErr) throw receiveErr;
  const { data: after, error: afterErr } = await supabase.from("sterile_request_lines").select("line_status").eq("request_id", requestId);
  if (afterErr) throw afterErr;
  const values = (after || []).map((x: any) => x.line_status);
  const next = values.includes("awaiting_afternoon") ? "awaiting_afternoon"
    : values.includes("awaiting_next_day") ? "awaiting_next_day"
    : values.includes("awaiting_scheduled") ? "awaiting_scheduled"
    : values.includes("issued_waiting_receipt") ? "issued_waiting_receipt"
    : values.some((x: string) => !["completed", "cancelled"].includes(x)) ? "processing"
    : "completed";
  const { error: updateErr } = await supabase.from("sterile_requests").update({
    status: next, ward_receiver_name: receiverName, ward_received_at: now,
    last_updated_at: now, last_updated_by: receiverName,
  }).eq("id", requestId);
  if (updateErr) throw updateErr;
  await logStatus(requestId, existing.request_no, existing.status, next, existing.ward, receiverName,
    "confirm_ward_receipt_partial", `รับของแล้ว ${ready.length} รายการ`);
  return { requestId, status: next, receivedCount: ready.length };
}

async function adminCancelRequest(body: any) {
  const { requestId, scope, reason, actorName } = body;
  const why = String(reason || "").trim();
  if (!why) throw new Error("กรุณาระบุเหตุผลการยกเลิก");
  if (!["all","afternoon","pending"].includes(scope)) throw new Error("ไม่พบขอบเขตการยกเลิก");
  const { data: head, error } = await supabase.from("sterile_requests").select("*").eq("id", requestId).single();
  if (error) throw error;
  if (["completed","cancelled"].includes(head.status)) throw new Error("ใบเบิกนี้ปิดงานแล้ว ไม่สามารถยกเลิกได้");
  const { data: lines, error: lineErr } = await supabase.from("sterile_request_lines").select("line_no, issued_qty, line_status, outstanding_qty").eq("request_id", requestId);
  if (lineErr) throw lineErr;
  let targets: any[];
  if (scope === "all") {
    if ((lines || []).some((x: any) => Number(x.issued_qty) > 0 || ["issued_waiting_receipt","completed"].includes(x.line_status))) throw new Error("มีรายการที่จ่ายของออกไปแล้ว จึงยกเลิกทั้งใบไม่ได้ กรุณายกเลิกเฉพาะรายการรอจ่ายรอบบ่าย");
    if ((lines || []).some((x: any) => x.line_status === "cancelled")) throw new Error("ใบเบิกมีรายการที่ถูกยกเลิกไปแล้ว ไม่สามารถยกเลิกทั้งใบซ้ำได้");
    targets = lines || [];
  } else if (scope === "afternoon") {
    targets = (lines || []).filter((x: any) => x.line_status === "awaiting_afternoon" && Number(x.outstanding_qty) > 0);
    if (!targets.length) throw new Error("ไม่มีรายการรอจ่ายรอบบ่ายที่สามารถยกเลิกได้");
  } else {
    targets = (lines || []).filter((x: any) => ["awaiting_afternoon","awaiting_next_day","awaiting_scheduled"].includes(x.line_status) && Number(x.outstanding_qty) > 0);
    if (!targets.length) throw new Error("ไม่มีรายการค้างจ่ายที่สามารถยกเลิกได้");
  }
  const now = new Date().toISOString(), by = actorName || "จ่ายกลาง";
  for (const line of targets) {
    const { error: updateErr } = await supabase.from("sterile_request_lines").update({ line_status: Number(line.issued_qty) > 0 ? "issued_waiting_receipt" : "cancelled", outstanding_qty: 0, issue_schedule_type: "unavailable", scheduled_issue_date: null, schedule_note: why, cancel_reason: why, cancelled_at: now, cancelled_by: by }).eq("request_id", requestId).eq("line_no", line.line_no);
    if (updateErr) throw updateErr;
  }
  const { data: after, error: afterErr } = await supabase.from("sterile_request_lines").select("line_status").eq("request_id", requestId);
  if (afterErr) throw afterErr;
  const states = (after || []).map((x: any) => x.line_status);
  const next = states.includes("awaiting_afternoon") ? "awaiting_afternoon"
    : states.includes("awaiting_next_day") ? "awaiting_next_day"
    : states.includes("awaiting_scheduled") ? "awaiting_scheduled"
    : states.includes("issued_waiting_receipt") ? "issued_waiting_receipt"
    : states.some((x: string) => !["completed","cancelled"].includes(x)) ? "processing"
    : states.includes("completed") ? "completed" : "cancelled";
  const { error: headErr } = await supabase.from("sterile_requests").update({ status: next, last_updated_at: now, last_updated_by: by }).eq("id", requestId);
  if (headErr) throw headErr;
  await logStatus(requestId, head.request_no, head.status, next, null, by, scope === "all" ? "admin_cancel_request_all" : scope === "afternoon" ? "admin_cancel_afternoon_lines" : "admin_cancel_pending_lines", `ยกเลิก ${targets.length} รายการ: ${why}`);
  return { requestId, status: next, cancelledCount: targets.length };
}

async function getSterileMasterAdmin() {
  const { data, error } = await supabase.from('sterile_master').select('*').order('is_active', { ascending: false }).order('main_category').order('item_name');
  if (error) throw error;
  return (data || []).map((m: any) => ({ itemId: m.id, itemName: m.item_name, mainCategory: m.main_category, unit: m.unit, isActive: m.is_active, createdAt: m.created_at }));
}
async function saveSterileMaster(body: any) {
  if (body.actorWard !== 'จ่ายกลาง') throw new Error('ไม่มีสิทธิ์จัดการรายการคลัง');
  const itemName = String(body.itemName || '').trim(), mainCategory = String(body.mainCategory || '').trim(), unit = String(body.unit || '').trim();
  if (!itemName || !mainCategory || !unit) throw new Error('กรุณากรอกชื่อรายการ ประเภท และหน่วยนับให้ครบ');
  const payload = { item_name: itemName, main_category: mainCategory, unit, is_active: true };
  const result = body.itemId ? await supabase.from('sterile_master').update(payload).eq('id', body.itemId).select().single() : await supabase.from('sterile_master').insert(payload).select().single();
  if (result.error) throw result.error;
  return { itemId: result.data.id };
}
async function deactivateSterileMaster(body: any) {
  if (body.actorWard !== 'จ่ายกลาง') throw new Error('ไม่มีสิทธิ์จัดการรายการคลัง');
  if (!body.itemId) throw new Error('ไม่พบรหัสรายการคลัง');
  const { error } = await supabase.from('sterile_master').update({ is_active: false }).eq('id', body.itemId);
  if (error) throw error;
  return { itemId: body.itemId, isActive: false };
}

async function getSterileReport(body: any) {
  const startDate = String(body.startDate || "");
  const endDate = String(body.endDate || "");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !/^\d{4}-\d{2}-\d{2}$/.test(endDate) || startDate > endDate) throw new Error("กรุณาระบุช่วงวันที่ให้ถูกต้อง");
  const startAt = new Date(`${startDate}T00:00:00+07:00`).toISOString();
  const endExclusive = new Date(new Date(`${endDate}T00:00:00+07:00`).getTime() + 86400000).toISOString();
  const fetchAll = async (table: string, select: string, dateColumn: string) => {
    const rows: any[] = []; let from = 0; const pageSize = 500;
    for (;;) {
      const { data, error } = await supabase.from(table).select(select).gte(dateColumn, startAt).lt(dateColumn, endExclusive).order(dateColumn,{ascending:true}).range(from,from+pageSize-1);
      if (error) throw error; rows.push(...(data||[])); if (!data || data.length < pageSize) break; from += pageSize;
    }
    return rows;
  };
  const [events,cancelledLines,editLogs] = await Promise.all([
    fetchAll("sterile_issue_events","*","issued_at"),
    fetchAll("sterile_request_lines","id, request_id, line_no, item_name, main_category, unit, requested_qty, issued_qty, outstanding_qty, cancelled_at, cancelled_by, cancel_reason, sterile_requests!inner(request_no, ward, request_date)","cancelled_at"),
    fetchAll("sterile_request_edit_log","id, request_id, line_id, line_no, action, field_name, old_value, new_value, reason, changed_by, created_at","created_at")
  ]);
  const reductions=new Map<string,any>();
  for(const log of editLogs){
    if(log.field_name!=="requested_qty"||log.action!=="change_requested_qty"||!log.line_id)continue;
    const oldQty=Number(log.old_value),newQty=Number(log.new_value);
    if(!Number.isFinite(oldQty)||!Number.isFinite(newQty)||oldQty<=newQty)continue;
    const item=reductions.get(log.line_id)||{qty:0,oldMax:0,latestAt:null,reason:"",actors:[]};
    item.qty+=oldQty-newQty;item.oldMax=Math.max(item.oldMax,oldQty);
    if(!item.latestAt||String(log.created_at)>String(item.latestAt)){item.latestAt=log.created_at;item.reason=log.reason||"";}
    if(log.changed_by&&!item.actors.includes(log.changed_by))item.actors.push(log.changed_by);
    reductions.set(log.line_id,item);
  }
  const lineIds=Array.from(new Set([...events.map((x:any)=>x.line_id),...cancelledLines.map((x:any)=>x.id),...reductions.keys()]));
  const lineMap=new Map<string,any>();
  for(let offset=0;offset<lineIds.length;offset+=200){
    const ids=lineIds.slice(offset,offset+200);
    const {data,error}=await supabase.from("sterile_request_lines")
      .select("id, request_id, line_no, item_name, main_category, unit, requested_qty, issued_qty, outstanding_qty, cancelled_at, cancelled_by, cancel_reason, sterile_requests!inner(request_no, ward, request_date)")
      .in("id",ids);
    if(error)throw error; for(const row of data||[])lineMap.set(row.id,row);
  }
  const grouped=new Map<string,any>();
  for(const event of events){
    const line=lineMap.get(event.line_id),header=line?.sterile_requests||{},key=event.line_id;
    if(!grouped.has(key))grouped.set(key,{
      requestId:event.request_id,lineId:event.line_id,requestNo:event.request_no||header.request_no||"",lineNo:event.line_no,
      ward:event.ward||header.ward||"",requestDate:header.request_date||"",itemName:event.item_name||line?.item_name||"",
      mainCategory:event.main_category||line?.main_category||"",unit:event.unit||line?.unit||"",
      requestedQty:Number(line?.requested_qty??0),issuedQty:0,outstandingQty:Number(line?.outstanding_qty??0),
      cancelledQty:0,issueDates:[],issuers:[],cancelledAt:null,cancelReason:""
    });
    const row=grouped.get(key);row.issuedQty+=Number(event.issued_qty)||0;row.issueDates.push(event.issued_at);
    if(event.issuer_name&&!row.issuers.includes(event.issuer_name))row.issuers.push(event.issuer_name);
  }
  for(const cancelled of cancelledLines){
    const header=cancelled.sterile_requests||{},key=cancelled.id;
    let row=grouped.get(key);
    if(!row){row={
      requestId:cancelled.request_id,lineId:cancelled.id,requestNo:header.request_no||"",lineNo:cancelled.line_no,
      ward:header.ward||"",requestDate:header.request_date||"",itemName:cancelled.item_name||"",
      mainCategory:cancelled.main_category||"",unit:cancelled.unit||"",requestedQty:Number(cancelled.requested_qty)||0,
      issuedQty:0,outstandingQty:Number(cancelled.outstanding_qty)||0,cancelledQty:0,issueDates:[],issuers:[],
      cancelledAt:cancelled.cancelled_at,cancelReason:cancelled.cancel_reason||""
    };grouped.set(key,row);}
    row.requestedQty=Number(cancelled.requested_qty)||row.requestedQty;
    row.outstandingQty=Number(cancelled.outstanding_qty)||0;
    row.cancelledQty=Math.max(row.requestedQty-(Number(cancelled.issued_qty)||0)-row.outstandingQty,0);
    row.cancelledAt=cancelled.cancelled_at;row.cancelReason=cancelled.cancel_reason||"";
  }
  for(const [lineId,reduction] of reductions){
    const line=lineMap.get(lineId);
    if(!line)continue;
    const header=line.sterile_requests||{};
    let row=grouped.get(lineId);
    if(!row){row={
      requestId:line.request_id,lineId,requestNo:header.request_no||"",lineNo:line.line_no,
      ward:header.ward||"",requestDate:header.request_date||"",itemName:line.item_name||"",
      mainCategory:line.main_category||"",unit:line.unit||"",requestedQty:Number(line.requested_qty)||0,
      issuedQty:0,outstandingQty:Number(line.outstanding_qty)||0,cancelledQty:0,issueDates:[],issuers:[],
      cancelledAt:line.cancelled_at||reduction.latestAt,cancelReason:line.cancel_reason||reduction.reason||""
    };grouped.set(lineId,row);}
    const currentRequested=Number(line.requested_qty)||0,currentIssued=Number(line.issued_qty)||0;
    row.requestedQty=currentRequested+reduction.qty;
    row.cancelledQty=Math.max(Math.min(reduction.qty,Math.max(reduction.oldMax-currentIssued,0)),0);
    row.outstandingQty=Number(line.outstanding_qty)||0;
    row.cancelledAt=line.cancelled_at||reduction.latestAt;
    row.cancelReason=line.cancel_reason||reduction.reason||row.cancelReason||"";
    if(reduction.actors.length)row.issuers=Array.from(new Set([...row.issuers,...reduction.actors]));
  }
  const rows=Array.from(grouped.values()).map((row:any)=>({
    ...row,issueDates:row.issueDates.sort(),
    issueDateDisplay:row.issueDates.map((v:string)=>new Intl.DateTimeFormat("en-CA",{timeZone:"Asia/Bangkok",year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(v))).join(", "),
    issuerDisplay:row.issuers.join(", ")
  })).sort((a:any,b:any)=>a.ward.localeCompare(b.ward,"th")||a.itemName.localeCompare(b.itemName,"th"));
  return {startDate,endDate,rows,issueEventCount:events.length,generatedAt:new Date().toISOString()};
}

// ---------- Router ----------

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  try {
    const url = new URL(req.url);

    if (req.method === "POST") {
      const body = await req.json();
      switch (body.action) {
        case "getAppMeta":
          return ok(await getAppMeta());
        case "getSterileWardOptions":
          return ok(await getSterileWardOptions());
        case "checkSterileMasterDuplicates":
          return ok(await checkSterileMasterDuplicates(body));
        case "submitSterileMasterAddition":
          return fail("ยังไม่เปิดรับการบันทึกอัตโนมัติ เนื่องจากต้องกำหนดการยืนยันสิทธิ์หน่วยงานก่อน", 403);
        case "getSterileMaster":
          return ok(await getSterileMaster(body.ward));
        case "getSterileMasterAdmin":
          if (body.actorWard !== "จ่ายกลาง") return fail("ไม่มีสิทธิ์จัดการรายการคลัง", 403);
          return ok(await getSterileMasterAdmin());
        case "saveSterileMaster":
          return ok(await saveSterileMaster(body), "บันทึกรายการคลังสำเร็จ");
        case "deactivateSterileMaster":
          return ok(await deactivateSterileMaster(body), "ปิดใช้งานรายการคลังสำเร็จ");
        case "getWardRequests":
          return ok(await getWardRequests(body.ward));
        case "getAdminRequests":
          return ok(await getAdminRequests(body.status));
        case "getSterileReport":
          if (body.actorWard !== "จ่ายกลาง") return fail("ไม่มีสิทธิ์ดูรายงาน", 403);
          return ok(await getSterileReport(body));
        case "getRequestDetail":
          return ok(await getRequestDetail(body.requestId));
        case "submitRequest":
        case "updateRequest":
          return ok(await submitRequest(body), "สร้างใบเบิกสำเร็จ");
        case "adminReceiveRequest":
          return ok(await adminReceiveRequest(body), "รับใบเบิกสำเร็จ");
        case "adminRecordCount":
          return ok(await adminRecordCount(body), "บันทึกรายการตอบรับสำเร็จ");
        case "adminIssueRequest":
          return ok(await adminIssueRequest(body), "บันทึกการจ่ายของสำเร็จ");
        case "confirmWardReceipt":
          return ok(await confirmWardReceipt(body), "รับของสำเร็จ");
        case "adminCancelRequest":
          return ok(await adminCancelRequest(body), "ยกเลิกรายการสำเร็จ");
        default:
          return fail(`ไม่รู้จัก action: ${body.action}`, 404);
      }
    }

    return fail("Method not allowed", 405);
  } catch (err) {
    console.error(err);
    return fail(err instanceof Error ? err.message : String(err), 500);
  }
});
