import { supabase } from './supabaseClient.js';
import { state } from './state.js';
import { showToast, switchView } from './app.js';
import {
  OPEN_HOUR,
  SLOT_COUNT,
  minutesToHHMM,
  minutesToHHMMSS,
  timeStrToMinutes,
  slotIndexToMinutes,
  todayStr,
  addDays,
  formatDateLabel,
  escapeHtml,
} from './utils.js';

const els = {
  title: document.getElementById('room-title'),
  meta: document.getElementById('room-meta'),
  dateInput: document.getElementById('input-date'),
  btnPrev: document.getElementById('btn-prev-day'),
  btnNext: document.getElementById('btn-next-day'),
  btnToday: document.getElementById('btn-today'),
  grid: document.getElementById('timegrid'),
  dlgReserve: document.getElementById('dlg-reserve'),
  formReserve: document.getElementById('form-reserve'),
  reserveLabel: document.getElementById('reserve-room-date-label'),
  inputTitle: document.getElementById('input-title'),
  selectStart: document.getElementById('select-start'),
  selectEnd: document.getElementById('select-end'),
  reserveUserInfo: document.getElementById('reserve-user-info'),
  reserveError: document.getElementById('reserve-error'),
  btnCancelReserve: document.getElementById('btn-cancel-reserve'),
  dlgDetail: document.getElementById('dlg-detail'),
  detailCode: document.getElementById('detail-code'),
  detailTitle: document.getElementById('detail-title'),
  detailTime: document.getElementById('detail-time'),
  detailReserver: document.getElementById('detail-reserver'),
  detailDept: document.getElementById('detail-dept'),
  detailStatus: document.getElementById('detail-status'),
  btnCloseDetail: document.getElementById('btn-close-detail'),
  btnCancelReservation: document.getElementById('btn-cancel-reservation'),
  dlgConfirm: document.getElementById('dlg-confirm'),
  confirmCode: document.getElementById('confirm-code'),
  btnCloseConfirm: document.getElementById('btn-close-confirm'),
};

let channel = null;
let slotOccupancy = new Array(SLOT_COUNT).fill(null);
let dragging = false;
let dragStartIndex = null;
let dragEndIndex = null;
let suppressNextClick = false;
let activeDetailReservation = null;

function currentRoom() {
  return state.rooms.find((r) => r.id === state.currentRoomId);
}

export async function openRoom(roomId, dateStr) {
  state.currentRoomId = roomId;
  state.currentDate = dateStr || state.currentDate || todayStr();

  if (state.rooms.length === 0) {
    const { data, error } = await supabase.from('rooms').select('*').order('id');
    if (!error) state.rooms = data || [];
  }

  const room = currentRoom();
  if (!room) {
    els.title.textContent = '회의실을 찾을 수 없습니다';
    els.meta.textContent = '';
    els.grid.innerHTML = '';
    return;
  }

  els.title.textContent = room.name;
  const equipment = (room.equipment || []).join(', ') || '-';
  els.meta.textContent = `${room.floor} · 최대 ${room.capacity}명 · 장비: ${equipment}${room.note ? ` · ${room.note}` : ''}`;
  els.dateInput.value = state.currentDate;

  subscribeRoom(roomId);
  await loadReservations();
}

export function teardownRoomView() {
  if (channel) {
    supabase.removeChannel(channel);
    channel = null;
  }
}

function subscribeRoom(roomId) {
  if (channel) {
    supabase.removeChannel(channel);
  }
  channel = supabase
    .channel(`room-${roomId}-reservations`)
    .on(
      'postgres_changes',
      { event: '*', schema: 'public', table: 'reservations', filter: `room_id=eq.${roomId}` },
      () => {
        loadReservations();
      }
    )
    .subscribe();
}

async function loadReservations() {
  els.grid.innerHTML = '<p class="loading-text">예약 현황을 불러오는 중...</p>';
  const { data, error } = await supabase
    .from('reservations')
    .select('id, reservation_code, title, start_time, end_time, status, reserver_id, reserver:profiles(name, department)')
    .eq('room_id', state.currentRoomId)
    .eq('reservation_date', state.currentDate)
    .eq('status', 'confirmed')
    .order('start_time');

  if (error) {
    showToast('예약 현황을 불러오지 못했습니다.', 'error');
    els.grid.innerHTML = '<p class="empty-msg">예약 현황을 불러올 수 없습니다.</p>';
    return;
  }

  state.reservations = data || [];
  buildOccupancy();
  renderGrid();
}

function buildOccupancy() {
  slotOccupancy = new Array(SLOT_COUNT).fill(null);
  state.reservations.forEach((r) => {
    const startIdx = (timeStrToMinutes(r.start_time) - OPEN_HOUR * 60) / 30;
    const endIdx = (timeStrToMinutes(r.end_time) - OPEN_HOUR * 60) / 30;
    for (let i = Math.max(0, startIdx); i < Math.min(SLOT_COUNT, endIdx); i++) {
      slotOccupancy[i] = r;
    }
  });
}

function slotLabel(index) {
  return minutesToHHMM(slotIndexToMinutes(index));
}

function renderGrid() {
  const rows = [];
  for (let i = 0; i < SLOT_COUNT; i++) {
    const reservation = slotOccupancy[i];
    const label = slotLabel(i);
    if (reservation) {
      const isStart = slotOccupancy[i - 1] !== reservation;
      rows.push(`
        <div class="slot slot-occupied" data-index="${i}" role="button" tabindex="0"
             aria-label="${escapeHtml(label)} ${escapeHtml(reservation.title)} 예약됨">
          <span class="slot-time">${label}</span>
          <span class="slot-content">${
            isStart
              ? `<strong>${escapeHtml(reservation.title)}</strong><span class="slot-sub">${escapeHtml(reservation.reserver?.name || '')}</span>`
              : ''
          }</span>
        </div>
      `);
    } else {
      rows.push(`
        <div class="slot slot-empty" data-index="${i}" role="button" tabindex="0"
             aria-label="${escapeHtml(label)} 예약 가능">
          <span class="slot-time">${label}</span>
          <span class="slot-content slot-empty-label">예약 가능</span>
        </div>
      `);
    }
  }
  els.grid.innerHTML = rows.join('');
  attachSlotHandlers();
}

function attachSlotHandlers() {
  const slotEls = Array.from(els.grid.querySelectorAll('.slot'));

  slotEls.forEach((el) => {
    const index = Number(el.dataset.index);

    el.addEventListener('click', () => {
      if (suppressNextClick) {
        suppressNextClick = false;
        return;
      }
      if (el.classList.contains('slot-occupied')) {
        openDetailModal(slotOccupancy[index]);
      } else {
        openReserveModal(index, index + 1);
      }
    });

    el.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        el.click();
      }
    });

    el.addEventListener('pointerdown', (e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      if (!el.classList.contains('slot-empty')) return;
      dragging = true;
      dragStartIndex = index;
      dragEndIndex = index;
      highlightSelection();
    });

    el.addEventListener('pointerenter', () => {
      if (!dragging) return;
      if (!el.classList.contains('slot-empty')) return;
      dragEndIndex = index;
      highlightSelection();
    });
  });
}

function onPointerUpOnce() {
  if (!dragging) return;
  dragging = false;
  const startIdx = Math.min(dragStartIndex, dragEndIndex);
  const endIdx = Math.max(dragStartIndex, dragEndIndex) + 1;
  clearHighlight();
  suppressNextClick = true;
  openReserveModal(startIdx, endIdx);
  dragStartIndex = null;
  dragEndIndex = null;
}
document.addEventListener('pointerup', onPointerUpOnce);

function highlightSelection() {
  if (dragStartIndex === null || dragEndIndex === null) return;
  const lo = Math.min(dragStartIndex, dragEndIndex);
  const hi = Math.max(dragStartIndex, dragEndIndex);
  els.grid.querySelectorAll('.slot').forEach((el) => {
    const idx = Number(el.dataset.index);
    el.classList.toggle('slot-selecting', idx >= lo && idx <= hi && el.classList.contains('slot-empty'));
  });
}

function clearHighlight() {
  els.grid.querySelectorAll('.slot-selecting').forEach((el) => el.classList.remove('slot-selecting'));
}

function hasOverlap(startIdx, endIdx) {
  for (let i = startIdx; i < endIdx; i++) {
    if (slotOccupancy[i]) return true;
  }
  return false;
}

function populateTimeSelect(selectEl, selectedMinutes) {
  selectEl.innerHTML = '';
  for (let i = 0; i <= SLOT_COUNT; i++) {
    const mins = slotIndexToMinutes(i);
    const opt = document.createElement('option');
    opt.value = String(mins);
    opt.textContent = minutesToHHMM(mins);
    if (mins === selectedMinutes) opt.selected = true;
    selectEl.appendChild(opt);
  }
}

function openReserveModal(startIdx, endIdx) {
  if (hasOverlap(startIdx, endIdx)) {
    showToast('선택한 시간에 이미 예약이 있습니다.', 'error');
    return;
  }
  const startMin = slotIndexToMinutes(startIdx);
  const endMin = slotIndexToMinutes(endIdx);

  els.reserveLabel.textContent = `${currentRoom()?.name || ''} · ${formatDateLabel(state.currentDate)}`;
  els.inputTitle.value = '';
  populateTimeSelect(els.selectStart, startMin);
  populateTimeSelect(els.selectEnd, endMin);
  els.reserveUserInfo.textContent = state.profile ? `${state.profile.name} · ${state.profile.department}` : '';
  els.reserveError.textContent = '';
  els.dlgReserve.showModal();
  els.inputTitle.focus();
}

async function submitReservation(e) {
  e.preventDefault();
  const title = els.inputTitle.value.trim();
  const startMin = Number(els.selectStart.value);
  const endMin = Number(els.selectEnd.value);

  if (!title) {
    els.reserveError.textContent = '회의 제목을 입력해 주세요.';
    return;
  }
  if (endMin <= startMin) {
    els.reserveError.textContent = '종료 시간은 시작 시간보다 늦어야 합니다.';
    return;
  }

  const startIdx = (startMin - OPEN_HOUR * 60) / 30;
  const endIdx = (endMin - OPEN_HOUR * 60) / 30;
  if (hasOverlap(startIdx, endIdx)) {
    els.reserveError.textContent = '이미 예약된 시간입니다. 화면을 새로고침합니다.';
    await loadReservations();
    return;
  }

  const submitBtn = els.formReserve.querySelector('button[type="submit"]');
  submitBtn.disabled = true;

  const { data, error } = await supabase
    .from('reservations')
    .insert({
      room_id: state.currentRoomId,
      reserver_id: state.session.user.id,
      title,
      reservation_date: state.currentDate,
      start_time: minutesToHHMMSS(startMin),
      end_time: minutesToHHMMSS(endMin),
    })
    .select()
    .single();

  submitBtn.disabled = false;

  if (error) {
    if (error.code === '23P01') {
      els.reserveError.textContent = '이미 예약된 시간입니다. 화면을 새로고침합니다.';
      await loadReservations();
    } else {
      els.reserveError.textContent = `예약에 실패했습니다: ${error.message}`;
    }
    return;
  }

  els.dlgReserve.close();
  await loadReservations();
  els.confirmCode.textContent = data.reservation_code;
  els.dlgConfirm.showModal();
}

function openDetailModal(reservation) {
  activeDetailReservation = reservation;
  els.detailCode.textContent = reservation.reservation_code;
  els.detailTitle.textContent = reservation.title;
  els.detailTime.textContent = `${formatDateLabel(state.currentDate)} ${minutesToHHMM(
    timeStrToMinutes(reservation.start_time)
  )} - ${minutesToHHMM(timeStrToMinutes(reservation.end_time))}`;
  els.detailReserver.textContent = reservation.reserver?.name || '-';
  els.detailDept.textContent = reservation.reserver?.department || '-';
  els.detailStatus.textContent = reservation.status === 'confirmed' ? '확정' : '취소됨';

  const isOwner = state.session && reservation.reserver_id === state.session.user.id;
  els.btnCancelReservation.classList.toggle('hidden', !(isOwner && reservation.status === 'confirmed'));
  els.dlgDetail.showModal();
}

async function cancelReservation() {
  if (!activeDetailReservation) return;
  const ok = confirm('이 예약을 취소하시겠습니까?');
  if (!ok) return;

  const { error } = await supabase
    .from('reservations')
    .update({ status: 'cancelled' })
    .eq('id', activeDetailReservation.id)
    .eq('reserver_id', state.session.user.id);

  if (error) {
    showToast(`예약 취소에 실패했습니다: ${error.message}`, 'error');
    return;
  }
  showToast('예약이 취소되었습니다.', 'success');
  els.dlgDetail.close();
  await loadReservations();
}

function changeDate(newDate) {
  state.currentDate = newDate;
  els.dateInput.value = newDate;
  location.hash = `#/room/${state.currentRoomId}`;
  loadReservations();
}

els.btnPrev.addEventListener('click', () => changeDate(addDays(state.currentDate, -1)));
els.btnNext.addEventListener('click', () => changeDate(addDays(state.currentDate, 1)));
els.btnToday.addEventListener('click', () => changeDate(todayStr()));
els.dateInput.addEventListener('change', () => {
  if (els.dateInput.value) changeDate(els.dateInput.value);
});

els.selectStart.addEventListener('change', () => {
  const startMin = Number(els.selectStart.value);
  if (Number(els.selectEnd.value) <= startMin) {
    const nextIdx = (startMin - OPEN_HOUR * 60) / 30 + 1;
    if (nextIdx <= SLOT_COUNT) {
      els.selectEnd.value = String(slotIndexToMinutes(nextIdx));
    }
  }
});

els.formReserve.addEventListener('submit', submitReservation);
els.btnCancelReserve.addEventListener('click', () => els.dlgReserve.close());
els.btnCloseDetail.addEventListener('click', () => els.dlgDetail.close());
els.btnCancelReservation.addEventListener('click', cancelReservation);
els.btnCloseConfirm.addEventListener('click', () => els.dlgConfirm.close());

document.getElementById('btn-back-dashboard').addEventListener('click', () => switchView('dashboard'));
