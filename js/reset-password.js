import { createAcademyClient } from './academy-api.js';

const status = document.querySelector('#password-reset-status');
const emailForm = document.querySelector('#password-reset-email');
const passwordForm = document.querySelector('#password-reset-change');
const incoming = new URLSearchParams(location.hash.slice(1));
const linkExpired = incoming.has('error') || new URLSearchParams(location.search).has('error');

function handleSubmit(form, run) {
  form.onsubmit = async event => {
    event.preventDefault();
    const button = form.querySelector('button');
    button.disabled = true;
    try { await run(); }
    catch { status.textContent = '요청을 처리하지 못했습니다. 잠시 후 다시 시도해 주세요.'; }
    finally { button.disabled = false; }
  };
}

async function start() {
  const client = await createAcademyClient({ confirmEmail: true });
  let recoveryUser = null;
  client.auth.onAuthStateChange((event, session) => {
    if (event === 'PASSWORD_RECOVERY' && session?.user) {
      recoveryUser = session.user.id;
      passwordForm.hidden = false;
      emailForm.hidden = true;
      status.textContent = '새 비밀번호를 입력해 주세요.';
    } else if (event === 'INITIAL_SESSION' && !recoveryUser) {
      emailForm.hidden = false;
      status.textContent = linkExpired || incoming.get('type') === 'recovery'
        ? '재설정 링크를 확인하지 못했습니다. 새 링크를 요청해 주세요.'
        : '가입한 이메일로 비밀번호 재설정 링크를 받을 수 있습니다.';
    }
  });

  handleSubmit(emailForm, async () => {
    const { error } = await client.auth.resetPasswordForEmail(emailForm.elements.email.value.trim(), {
      redirectTo: new URL('../reset-password.html', import.meta.url).href
    });
    if (error?.status === 429) {
      status.textContent = '메일 발송 횟수 제한에 도달했습니다. 잠시 후 다시 시도해 주세요.';
      return;
    }
    if (error && !['user_not_found','email_not_confirmed'].includes(error.code)) throw error;
    status.textContent = '등록된 이메일이면 재설정 링크가 전송됩니다. 받은편지함을 확인해 주세요.';
  });

  handleSubmit(passwordForm, async () => {
    const { password, confirmation } = passwordForm.elements;
    if (password.value !== confirmation.value) {
      status.textContent = '두 비밀번호가 일치하지 않습니다.';
      confirmation.focus();
      return;
    }
    const { data, error: sessionError } = await client.auth.getSession();
    if (sessionError || !recoveryUser || data.session?.user.id !== recoveryUser) {
      throw new Error('Recovery session unavailable');
    }
    const { error } = await client.auth.updateUser({ password: password.value });
    if (error?.code === 'same_password') {
      status.textContent = '이전과 다른 비밀번호를 입력해 주세요.';
      return;
    }
    if (error) throw error;
    recoveryUser = null;
    passwordForm.reset();
    passwordForm.hidden = true;
    await client.auth.signOut({ scope: 'local' });
    status.textContent = '비밀번호를 변경했습니다. 새 비밀번호로 로그인하세요.';
  });
}

void start().catch(() => { status.textContent = '비밀번호 재설정에 연결하지 못했습니다. 잠시 후 다시 시도해 주세요.'; });
