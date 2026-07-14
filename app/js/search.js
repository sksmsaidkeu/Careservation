import { supabase } from './supabaseClient.js';
import { escapeHtml } from './utils.js';
import { showToast } from './app.js';

const form = document.getElementById('form-search');
const dateInput = document.getElementById('search-date');
const deptInput = document.getElementById('search-department');
const reserverInput = document.getElementById('search-reserver');
const tbody = document.getElementById('search-tbody');
const emptyMsg = document.getElementById('search-empty');
const btnReset = document.getElementById('btn-search-reset');

async function runSearch() {
  let query = supabase
    .from('reservations')
    .select(
      'id, reservation_code, title, reservation_date, start_time, end_time, status, room:rooms(name), reserver:profiles(name, department)'
    )
    .order('reservation_date', { ascending: false })
    .order('start_time', { ascending: true });

  if (dateInput.value) {
    query = query.eq('reservation_date', dateInput.value);
  }

  const { data, error } = await query;
  if (error) {
    showToast('예약 목록을 불러오지 못했습니다.', 'error');
    return;
  }

  const dept = deptInput.value.trim().toLowerCase();
  const reserver = reserverInput.value.trim().toLowerCase();

  const filtered = (data || []).filter((r) => {
    const matchDept = !dept || (r.reserver?.department || '').toLowerCase().includes(dept);
    const matchReserver = !reserver || (r.reserver?.name || '').toLowerCase().includes(reserver);
    return matchDept && matchReserver;
  });

  renderRows(filtered);
}

function renderRows(rows) {
  if (rows.length === 0) {
    tbody.innerHTML = '';
    emptyMsg.classList.remove('hidden');
    return;
  }
  emptyMsg.classList.add('hidden');
  tbody.innerHTML = rows
    .map(
      (r) => `
    <tr class="${r.status === 'cancelled' ? 'row-cancelled' : ''}">
      <td>${escapeHtml(r.reservation_code)}</td>
      <td>${escapeHtml(r.room?.name || '-')}</td>
      <td>${escapeHtml(r.title)}</td>
      <td>${escapeHtml(r.reservation_date)}</td>
      <td>${r.start_time.slice(0, 5)} - ${r.end_time.slice(0, 5)}</td>
      <td>${escapeHtml(r.reserver?.name || '-')}</td>
      <td>${escapeHtml(r.reserver?.department || '-')}</td>
      <td>${r.status === 'confirmed' ? '확정' : '취소'}</td>
    </tr>
  `
    )
    .join('');
}

export function initSearchView() {
  form.addEventListener('submit', (e) => {
    e.preventDefault();
    runSearch();
  });
  btnReset.addEventListener('click', () => {
    form.reset();
    runSearch();
  });
}

export function refreshSearch() {
  runSearch();
}
