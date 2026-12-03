import { login, signup } from '../api.js';
import { el } from '../ui.js';
import { saveSession } from '../session.js';

const loginForm = document.querySelector('#login-form');
const signupForm = document.querySelector('#signup-form');

function destination() {
  const requested = new URLSearchParams(location.search).get('next');
  return requested?.startsWith('/') && !requested.startsWith('//') ? requested : '/';
}

function setLoading(form, loading, label) {
  const button = form.querySelector('button[type="submit"]');
  button.disabled = loading;
  button.textContent = loading ? 'Please wait...' : label;
}

async function submitForm(form, status, action, label) {
  status.textContent = '';
  setLoading(form, true, label);
  try {
    const result = await action(new FormData(form));
    saveSession(result);
    location.assign(destination());
  } catch (error) {
    status.textContent = error.message;
  } finally {
    setLoading(form, false, label);
  }
}

loginForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const status = document.querySelector('#login-status');
  submitForm(loginForm, status, (data) => login({
    email: data.get('email'),
    password: data.get('password')
  }), 'Log in');
});

signupForm.addEventListener('submit', (event) => {
  event.preventDefault();
  const status = document.querySelector('#signup-status');
  submitForm(signupForm, status, (data) => signup({
    email: data.get('email'),
    password: data.get('password'),
    role: data.get('role')
  }), 'Sign up');
});
