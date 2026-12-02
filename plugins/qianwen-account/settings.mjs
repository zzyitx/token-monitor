const MESSAGES = {
  'zh-CN': {
    checking: '正在检查千问 CLI 登录状态…',
    cliMissing: '未检测到千问 CLI。请先运行 npm install -g @qianwenai/qianwen-cli 安装后刷新。',
    signedIn: '已登录千问 CLI',
    account: '账号：{id}',
    expiresAt: '有效期至：{time}',
    expired: '千问 CLI 登录凭证已过期，无法查询额度。请重新在浏览器授权登录。',
    notSignedIn: '千问 CLI 尚未登录。请点击下方按钮在浏览器完成授权。',
    statusFailed: '无法读取千问 CLI 登录状态，请稍后重试。',
    note: '千问 CLI 使用设备授权登录，凭证到期后不会自动续期；重新授权后「千问 AI 可用余额」和「千问 Token Plan」会同时恢复。',
    signIn: '打开浏览器登录',
    reauthorize: '打开浏览器重新授权',
    starting: '正在获取授权链接…',
    waiting: '已在浏览器打开授权页，等待确认登录…',
    completed: '授权成功，正在刷新额度…',
    loginExpired: '本次授权链接已超时，请重新点击授权。',
    loginFailed: '授权失败：{message}',
    cancel: '取消',
    refresh: '刷新状态',
    copyUrl: '复制授权链接',
    copied: '已复制授权链接。',
    copyFailed: '复制失败，请手动选中上方链接复制。',
    urlLabel: '如果浏览器未自动打开，请手动访问：'
  },
  'zh-TW': {
    checking: '正在檢查千問 CLI 登入狀態…',
    cliMissing: '未偵測到千問 CLI。請先執行 npm install -g @qianwenai/qianwen-cli 安裝後重新整理。',
    signedIn: '已登入千問 CLI',
    account: '帳號：{id}',
    expiresAt: '有效期至：{time}',
    expired: '千問 CLI 登入憑證已過期，無法查詢額度。請重新在瀏覽器授權登入。',
    notSignedIn: '千問 CLI 尚未登入。請點擊下方按鈕在瀏覽器完成授權。',
    statusFailed: '無法讀取千問 CLI 登入狀態，請稍後重試。',
    note: '千問 CLI 使用裝置授權登入，憑證到期後不會自動續期；重新授權後「千問 AI 可用餘額」與「千問 Token Plan」會同時恢復。',
    signIn: '開啟瀏覽器登入',
    reauthorize: '開啟瀏覽器重新授權',
    starting: '正在取得授權連結…',
    waiting: '已在瀏覽器開啟授權頁，等待確認登入…',
    completed: '授權成功，正在重新整理額度…',
    loginExpired: '本次授權連結已逾時，請重新點擊授權。',
    loginFailed: '授權失敗：{message}',
    cancel: '取消',
    refresh: '重新整理狀態',
    copyUrl: '複製授權連結',
    copied: '已複製授權連結。',
    copyFailed: '複製失敗，請手動選取上方連結複製。',
    urlLabel: '如果瀏覽器未自動開啟，請手動前往：'
  },
  en: {
    checking: 'Checking Qianwen CLI login status…',
    cliMissing: 'Qianwen CLI was not found. Install it with npm install -g @qianwenai/qianwen-cli and refresh.',
    signedIn: 'Signed in to Qianwen CLI',
    account: 'Account: {id}',
    expiresAt: 'Expires: {time}',
    expired: 'Qianwen CLI login has expired. Re-authorize in your browser to resume quota checks.',
    notSignedIn: 'Qianwen CLI is not signed in. Click below to authorize in your browser.',
    statusFailed: 'Unable to read Qianwen CLI login status. Please try again.',
    note: 'Qianwen CLI uses browser device authorization without automatic token refresh. Re-authorizing restores both Balance and Token Plan.',
    signIn: 'Sign in via browser',
    reauthorize: 'Re-authorize in browser',
    starting: 'Starting browser authorization…',
    waiting: 'Authorization page opened. Waiting for browser confirmation…',
    completed: 'Authorized. Refreshing quotas…',
    loginExpired: 'Authorization link expired. Click again to start a new sign-in.',
    loginFailed: 'Authorization failed: {message}',
    cancel: 'Cancel',
    refresh: 'Refresh status',
    copyUrl: 'Copy link',
    copied: 'Authorization link copied.',
    copyFailed: 'Copy failed. Select and copy the URL above manually.',
    urlLabel: 'If your browser did not open automatically, visit:'
  }
};

function resolveLocale(lang) {
  const value = String(lang || '').toLowerCase();
  if (value.startsWith('zh-tw') || value.startsWith('zh-hk') || value.startsWith('zh-hant')) return 'zh-TW';
  if (value.startsWith('zh')) return 'zh-CN';
  return 'en';
}

function formatExpiry(iso) {
  if (!iso) return '';
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return String(iso);
  return new Date(time).toLocaleString();
}

export function activate(ctx) {
  return {
    async mount(container, context) {
      let locale = resolveLocale(document.documentElement.lang);
      const t = (key, vars = {}) => {
        let text = MESSAGES[locale]?.[key] || MESSAGES.en[key] || key;
        for (const [name, value] of Object.entries(vars)) text = text.replace(`{${name}}`, String(value ?? ''));
        return text;
      };

      const root = document.createElement('div');
      root.className = 'cursor-settings-details-inner qianwen-auth-settings';

      const statusText = document.createElement('p');
      statusText.className = 'settings-note';
      statusText.setAttribute('role', 'status');
      statusText.setAttribute('aria-live', 'polite');

      const detailText = document.createElement('p');
      detailText.className = 'settings-note';
      detailText.hidden = true;

      const actions = document.createElement('div');
      actions.className = 'settings-actions';

      const loginBtn = document.createElement('button');
      loginBtn.type = 'button';
      loginBtn.className = 'settings-button';

      const cancelBtn = document.createElement('button');
      cancelBtn.type = 'button';
      cancelBtn.className = 'settings-button';
      cancelBtn.hidden = true;

      const refreshBtn = document.createElement('button');
      refreshBtn.type = 'button';
      refreshBtn.className = 'settings-button';

      actions.append(loginBtn, cancelBtn, refreshBtn);

      const urlBox = document.createElement('label');
      urlBox.className = 'settings-field';
      urlBox.hidden = true;
      const urlLabel = document.createElement('span');
      urlLabel.className = 'settings-field-label';
      const urlInput = document.createElement('input');
      urlInput.type = 'url';
      urlInput.readOnly = true;
      urlInput.className = 'credential-input';
      urlInput.addEventListener('click', () => urlInput.select());
      const copyRow = document.createElement('div');
      copyRow.className = 'settings-actions';
      const copyBtn = document.createElement('button');
      copyBtn.type = 'button';
      copyBtn.className = 'settings-button';
      copyRow.append(copyBtn);
      urlBox.append(urlLabel, urlInput, copyRow);

      const feedback = document.createElement('p');
      feedback.className = 'settings-note';
      feedback.setAttribute('role', 'status');
      feedback.hidden = true;

      const note = document.createElement('p');
      note.className = 'settings-note';

      root.append(statusText, detailText, actions, urlBox, feedback, note);
      container.append(root);

      let disposed = false;
      let visible = context?.visible !== false;
      let loading = false;
      let starting = false;
      let auth = null;
      let login = { state: 'idle', verificationUrl: '', error: '' };
      let feedbackMsg = '';

      function render() {
        locale = resolveLocale(document.documentElement.lang);
        note.textContent = t('note');
        refreshBtn.textContent = t('refresh');
        cancelBtn.textContent = t('cancel');
        urlLabel.textContent = t('urlLabel');
        copyBtn.textContent = t('copyUrl');

        if (loading && !auth) {
          statusText.textContent = t('checking');
          detailText.hidden = true;
        } else if (!auth) {
          statusText.textContent = t('statusFailed');
          detailText.hidden = true;
        } else if (!auth.cliFound) {
          statusText.textContent = t('cliMissing');
          detailText.hidden = true;
        } else if (auth.authenticated) {
          statusText.textContent = t('signedIn');
          const parts = [];
          if (auth.user?.aliyunId) parts.push(t('account', { id: auth.user.aliyunId }));
          if (auth.expiresAt) parts.push(t('expiresAt', { time: formatExpiry(auth.expiresAt) }));
          detailText.textContent = parts.join(' · ');
          detailText.hidden = parts.length === 0;
        } else if (auth.reason === 'token_expired') {
          statusText.textContent = t('expired');
          detailText.hidden = true;
        } else {
          statusText.textContent = t('notSignedIn');
          detailText.hidden = true;
        }

        const pending = login?.state === 'pending';
        loginBtn.textContent = starting
          ? t('starting')
          : auth?.authenticated || auth?.reason === 'token_expired'
            ? t('reauthorize')
            : t('signIn');
        loginBtn.disabled = starting || pending || loading || auth?.cliFound === false;
        cancelBtn.hidden = !pending;
        cancelBtn.disabled = starting;
        refreshBtn.disabled = loading || starting;

        if (pending && login.verificationUrl) {
          urlInput.value = login.verificationUrl;
          urlBox.hidden = false;
        } else {
          urlBox.hidden = true;
        }

        const message = feedbackMsg
          || (pending ? t('waiting')
            : login?.state === 'completed' ? t('completed')
              : login?.state === 'expired' ? t('loginExpired')
                : login?.state === 'error' ? t('loginFailed', { message: login.error || 'unknown' })
                  : '');
        feedback.textContent = message;
        feedback.hidden = !message;
      }

      async function loadStatus({ triggerQuotaRefresh = false } = {}) {
        if (disposed) return;
        loading = true;
        render();
        try {
          const next = await ctx.backend.call('auth.status');
          if (disposed) return;
          auth = next;
          if (next?.login) login = next.login;
          if (triggerQuotaRefresh && next?.authenticated) {
            void ctx.app?.getStats?.({ force: true, feedback: true });
          }
        } catch (_) {
          if (!disposed) auth = null;
        } finally {
          if (!disposed) {
            loading = false;
            render();
          }
        }
      }

      loginBtn.addEventListener('click', async () => {
        if (starting || disposed) return;
        starting = true;
        feedbackMsg = '';
        render();
        try {
          const result = await ctx.backend.call('auth.startLogin');
          if (disposed) return;
          if (result?.alreadyAuthenticated) {
            login = { state: 'completed', verificationUrl: '', error: '' };
            await loadStatus({ triggerQuotaRefresh: true });
            return;
          }
          if (result?.verificationUrl) {
            login = { state: 'pending', verificationUrl: result.verificationUrl, error: '' };
            render();
            try { await ctx.app?.openExternal?.(result.verificationUrl); } catch (_) {}
          }
        } catch (error) {
          if (!disposed) {
            login = { state: 'error', verificationUrl: '', error: String(error?.message || error) };
          }
        } finally {
          if (!disposed) {
            starting = false;
            render();
          }
        }
      });

      cancelBtn.addEventListener('click', async () => {
        feedbackMsg = '';
        try { await ctx.backend.call('auth.cancelLogin'); } catch (_) {}
        if (!disposed) {
          login = { state: 'idle', verificationUrl: '', error: '' };
          render();
        }
      });

      refreshBtn.addEventListener('click', () => {
        feedbackMsg = '';
        void loadStatus({ triggerQuotaRefresh: true });
      });

      copyBtn.addEventListener('click', async () => {
        if (!urlInput.value) return;
        try {
          await ctx.app?.copyText?.(urlInput.value);
          feedbackMsg = t('copied');
        } catch (_) {
          feedbackMsg = t('copyFailed');
        }
        if (!disposed) render();
      });

      const unsubscribe = ctx.backend.subscribe((payload) => {
        if (disposed || !payload?.authLogin) return;
        const prevState = login?.state;
        login = payload.authLogin;
        feedbackMsg = '';
        render();
        if (login.state === 'completed' && prevState !== 'completed') {
          void loadStatus({ triggerQuotaRefresh: true });
        }
      });

      render();
      if (visible) await loadStatus();

      return {
        update(next) {
          const wasVisible = visible;
          visible = next?.visible !== false;
          render();
          if (visible && !wasVisible) void loadStatus();
        },
        dispose() {
          disposed = true;
          unsubscribe?.();
          root.remove();
        }
      };
    }
  };
}
