import { supabase } from './supabaseClient.js';
import { state } from './state.js';
import { switchView, showToast } from './app.js';
import { escapeHtml, todayStr, timeStrToMinutes } from './utils.js';

const roomCardsEl = document.getElementById('room-cards');

export async function loadRoomsAndCounts() {
  if (state.rooms.length === 0) {
    const { data, error } = await supabase.from('rooms').select('*').order('id');
    if (error) {
      showToast('회의실 정보를 불러오지 못했습니다.', 'error');
      return;
    }
    state.rooms = data || [];
  }

  const today = todayStr();
  const { data: todayReservations, error: resError } = await supabase
    .from('reservations')
    .select('room_id, start_time, end_time')
    .eq('reservation_date', today)
    .eq('status', 'confirmed');

  const counts = {};
  const activeRooms = new Set();
  if (!resError && todayReservations) {
    const now = new Date();
    const nowMin = now.getHours() * 60 + now.getMinutes();
    todayReservations.forEach((r) => {
      counts[r.room_id] = (counts[r.room_id] || 0) + 1;
      const start = timeStrToMinutes(r.start_time);
      const end = timeStrToMinutes(r.end_time);
      if (nowMin >= start && nowMin < end) {
        activeRooms.add(r.room_id);
      }
    });
  }
  state.todayCounts = counts;
  state.activeRooms = activeRooms;
}

function roomCardHtml(room) {
  const count = state.todayCounts[room.id] || 0;
  const inUse = state.activeRooms.has(room.id);
  const equipment = (room.equipment || []).join(', ') || '-';
  return `
    <article class="room-card" data-room-id="${room.id}" tabindex="0" role="button"
      aria-label="${escapeHtml(room.name)} 예약 현황 보기">
      <div class="room-card-head">
        <h3>${escapeHtml(room.name)}</h3>
        ${inUse ? '<span class="badge badge-inuse">사용 중</span>' : ''}
      </div>
      <p class="room-meta">${escapeHtml(room.floor)} · 최대 ${room.capacity}명</p>
      <p class="room-equipment">장비: ${escapeHtml(equipment)}</p>
      ${room.note ? `<p class="room-note">${escapeHtml(room.note)}</p>` : ''}
      <p class="room-count">오늘 예약 ${count}건</p>
    </article>
  `;
}

export async function renderDashboard() {
  roomCardsEl.innerHTML = '<p class="loading-text">회의실 정보를 불러오는 중...</p>';
  await loadRoomsAndCounts();

  if (state.rooms.length === 0) {
    roomCardsEl.innerHTML = '<p class="empty-msg">등록된 회의실이 없습니다.</p>';
    return;
  }

  roomCardsEl.innerHTML = state.rooms.map(roomCardHtml).join('');
  roomCardsEl.querySelectorAll('.room-card').forEach((card) => {
    const goToRoom = () => switchView('room', { roomId: Number(card.dataset.roomId) });
    card.addEventListener('click', goToRoom);
    card.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        goToRoom();
      }
    });
  });
}
