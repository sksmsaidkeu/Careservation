import { supabase } from './supabaseClient.js';

const tabButtons = document.querySelectorAll('.tab-btn');
const formLogin = document.getElementById('form-login');
const formSignup = document.getElementById('form-signup');
const loginError = document.getElementById('login-error');
const signupError = document.getElementById('signup-error');

function showTab(tab) {
  tabButtons.forEach((btn) => {
    const active = btn.dataset.tab === tab;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-selected', String(active));
  });
  formLogin.classList.toggle('hidden', tab !== 'login');
  formSignup.classList.toggle('hidden', tab !== 'signup');
  loginError.textContent = '';
  signupError.textContent = '';
}

export function resetAuthForms() {
  formLogin.reset();
  formSignup.reset();
  loginError.textContent = '';
  signupError.textContent = '';
  showTab('login');
}

function translateAuthError(message) {
  if (/already registered/i.test(message)) return '이미 가입된 이메일입니다.';
  if (/invalid login credentials/i.test(message)) return '이메일 또는 비밀번호가 올바르지 않습니다.';
  if (/password/i.test(message) && /(6|at least)/i.test(message)) return '비밀번호는 6자 이상이어야 합니다.';
  return message;
}

export function initAuthView() {
  tabButtons.forEach((btn) => btn.addEventListener('click', () => showTab(btn.dataset.tab)));

  formLogin.addEventListener('submit', async (e) => {
    e.preventDefault();
    loginError.textContent = '';
    const email = document.getElementById('login-email').value.trim();
    const password = document.getElementById('login-password').value;
    const submitBtn = formLogin.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    const { error } = await supabase.auth.signInWithPassword({ email, password });
    submitBtn.disabled = false;
    if (error) {
      loginError.textContent = translateAuthError(error.message);
    }
  });

  formSignup.addEventListener('submit', async (e) => {
    e.preventDefault();
    signupError.textContent = '';
    const name = document.getElementById('signup-name').value.trim();
    const department = document.getElementById('signup-department').value.trim();
    const email = document.getElementById('signup-email').value.trim();
    const password = document.getElementById('signup-password').value;

    if (!name || !department) {
      signupError.textContent = '이름과 부서를 입력해 주세요.';
      return;
    }

    const submitBtn = formSignup.querySelector('button[type="submit"]');
    submitBtn.disabled = true;
    const { error } = await supabase.auth.signUp({
      email,
      password,
      options: { data: { name, department } },
    });
    submitBtn.disabled = false;
    if (error) {
      signupError.textContent = translateAuthError(error.message);
    }
  });
}
