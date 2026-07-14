import { supabase } from './supabaseClient.js';
import { state } from './state.js';
import { initAuthView, resetAuthForms } from './auth.js';
import { renderDashboard } from './dashboard.js';
import { openRoom, teardownRoomView } from './roomDetail.js';
import { initSearchView, refreshSearch } from './search.js';

const els = {
  loading: document.getElementById('app-loading'),
  header: document.getElementById('app-header'),
  userInfo: document.getElementById('user-info'),
  btnLogout: document.getElementById('btn-logout'),
  brand: document.getElementById('brand'),
  views: {
    auth: document.getElementById('view-auth'),
    dashboard: document.getElementById('view-dashboard'),
    room: document.getElementById('view-room'),
    search: document.getElementById('view-search'),
  },
  toast: document.getElementById('toast'),
};

let toastTimer = null;
export function showToast(message, type = 'info') {
  els.toast.textContent = message;
  els.toast.className = `toast toast-${type} show`;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    els.toast.classList.remove('show');
  }, 3500);
}

export function switchView(view, options = {}) {
  if (state.currentView === 'room' && view !== 'room') {
    teardownRoomView();
  }
  state.currentView = view;
  Object.entries(els.views).forEach(([key, el]) => {
    el.classList.toggle('hidden', key !== view);
  });

  if (view === 'dashboard') {
    location.hash = '#/dashboard';
    renderDashboard();
  } else if (view === 'room') {
    location.hash = `#/room/${options.roomId}`;
    openRoom(options.roomId, options.date);
  } else if (view === 'search') {
    location.hash = '#/search';
    refreshSearch();
  } else if (view === 'auth') {
    location.hash = '';
  }
}

function updateHeader() {
  const loggedIn = !!state.session;
  els.header.classList.toggle('hidden', !loggedIn);
  if (loggedIn && state.profile) {
    els.userInfo.textContent = `${state.profile.name} · ${state.profile.department}`;
  }
}

async function loadProfile(userId) {
  const { data, error } = await supabase
    .from('profiles')
    .select('id, name, department')
    .eq('id', userId)
    .single();
  if (error) {
    console.error('프로필 조회 실패', error);
    return null;
  }
  return data;
}

function parseHashAndNavigate() {
  const hash = location.hash;
  const roomMatch = hash.match(/^#\/room\/(\d+)/);
  if (roomMatch) {
    switchView('room', { roomId: Number(roomMatch[1]) });
  } else if (hash === '#/search') {
    switchView('search');
  } else {
    switchView('dashboard');
  }
}

let handledInitialSession = false;

async function handleSignedIn(session) {
  const isNewSession = !state.session || state.session.user.id !== session.user.id;
  state.session = session;
  if (isNewSession || !state.profile) {
    state.profile = await loadProfile(session.user.id);
  }
  updateHeader();
  els.loading.classList.add('hidden');
  resetAuthForms();
  if (!handledInitialSession || isNewSession) {
    handledInitialSession = true;
    parseHashAndNavigate();
  }
}

function handleSignedOut() {
  state.session = null;
  state.profile = null;
  state.currentRoomId = null;
  handledInitialSession = false;
  teardownRoomView();
  updateHeader();
  els.loading.classList.add('hidden');
  switchView('auth');
}

async function init() {
  initAuthView();
  initSearchView();

  els.btnLogout.addEventListener('click', async () => {
    await supabase.auth.signOut();
  });

  document.querySelectorAll('[data-nav]').forEach((btn) => {
    btn.addEventListener('click', () => switchView(btn.dataset.nav));
  });
  els.brand.addEventListener('click', (e) => {
    e.preventDefault();
    if (state.session) switchView('dashboard');
  });

  supabase.auth.onAuthStateChange((_event, session) => {
    if (session) {
      handleSignedIn(session);
    } else {
      handleSignedOut();
    }
  });

  const { data } = await supabase.auth.getSession();
  if (!data.session) {
    els.loading.classList.add('hidden');
    switchView('auth');
  }
}

window.addEventListener('hashchange', () => {
  if (state.session) parseHashAndNavigate();
});

init();
