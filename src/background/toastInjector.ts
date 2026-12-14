import { hasHostPermissionForUrl } from '@/storage/permissions';

export interface SidequestToastPayload {
  toastId: string;
  title: string;
  message: string;
  badgeText: string;
  durationMs: number;
}

export interface ActiveDistractingTabTarget {
  tabId: number;
  url: string;
  domain: string;
  blockedDomain: string;
}

/**
 * Formats friendly, non-intrusive copy for distraction warning toasts.
 */
export function buildDistractionWarningToastCopy(params: {
  warningMinutes: number;
  blockMinutes: number;
  warningIndex: number;
  domain?: string | null;
}): { title: string; message: string; badgeText: string } {
  const { warningMinutes, blockMinutes, warningIndex, domain } = params;
  const unit = warningMinutes === 1 ? 'minute' : 'minutes';
  const remainingMinutes = Math.max(1, blockMinutes - warningMinutes);
  const remUnit = remainingMinutes === 1 ? 'minute' : 'minutes';
  const siteLabel = domain ? domain : 'distracting sites';

  if (warningIndex <= 0) {
    return {
      title: `Time check (${warningMinutes}m)`,
      message: `Your time is ticking! You've spent ${warningMinutes} ${unit} here. Get back to your work.`,
      badgeText: `${warningMinutes}m / ${blockMinutes}m`,
    };
  }

  return {
    title: `Heads up (${warningMinutes}m on ${siteLabel})`,
    message: `You've spent ${warningMinutes} ${unit} on distracting sites. ${remainingMinutes} ${remUnit} left before block at ${blockMinutes}m.`,
    badgeText: `${warningMinutes}m / ${blockMinutes}m`,
  };
}

/**
 * Self-contained DOM injector executed inside the active webpage via chrome.scripting.executeScript.
 * Uses Shadow DOM at top-right, never calls .focus(), allows page interaction behind it,
 * auto-dismisses after a few seconds, and supports manual dismissal.
 */
export function showSidequestInPageToast(payload: SidequestToastPayload): void {
  const HOST_ID = 'sidequest-warning-toast-host';
  const existing = document.getElementById(HOST_ID);
  if (existing) {
    existing.remove();
  }

  const mountTarget = document.body || document.documentElement;
  if (!mountTarget) {
    return;
  }

  const host = document.createElement('div');
  host.id = HOST_ID;
  host.dataset.toastId = payload.toastId;
  host.style.cssText =
    'position:fixed;top:16px;right:16px;z-index:2147483647;pointer-events:none;margin:0;padding:0;border:0;';

  const shadow = host.attachShadow({ mode: 'open' });

  const style = document.createElement('style');
  style.textContent = `
    .sq-toast {
      all: initial;
      box-sizing: border-box;
      display: flex;
      flex-direction: column;
      gap: 6px;
      width: 330px;
      max-width: calc(100vw - 32px);
      padding: 12px 14px;
      border-radius: 12px;
      border: 1px solid #fcd34d;
      border-left: 4px solid #f59e0b;
      background: #fffbeb;
      color: #1e293b;
      box-shadow: 0 12px 28px rgba(15, 23, 42, 0.18), 0 2px 6px rgba(15, 23, 42, 0.08);
      font-family: system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, sans-serif;
      pointer-events: auto;
      opacity: 0;
      transform: translateY(-8px);
      transition: opacity 180ms ease-out, transform 180ms ease-out;
    }
    .sq-toast[data-visible="true"] {
      opacity: 1;
      transform: translateY(0);
    }
    .sq-header {
      display: flex;
      align-items: center;
      justify-content: space-between;
      gap: 8px;
    }
    .sq-brand {
      display: inline-flex;
      align-items: center;
      gap: 6px;
      font-size: 11px;
      font-weight: 700;
      letter-spacing: 0.02em;
      color: #b45309;
      text-transform: uppercase;
    }
    .sq-pill {
      display: inline-block;
      padding: 2px 6px;
      border-radius: 9999px;
      background: #fef3c7;
      border: 1px solid #fde68a;
      color: #92400e;
      font-size: 11px;
      font-weight: 600;
      font-variant-numeric: tabular-nums;
    }
    .sq-close {
      all: unset;
      box-sizing: border-box;
      display: inline-flex;
      align-items: center;
      justify-content: center;
      width: 22px;
      height: 22px;
      border-radius: 6px;
      color: #78716c;
      font-size: 16px;
      line-height: 1;
      cursor: pointer;
    }
    .sq-close:hover {
      background: #fef3c7;
      color: #1c1917;
    }
    .sq-title {
      font-size: 13px;
      font-weight: 700;
      color: #0f172a;
      line-height: 1.3;
    }
    .sq-message {
      font-size: 12.5px;
      font-weight: 400;
      color: #334155;
      line-height: 1.45;
    }
  `;

  const card = document.createElement('div');
  card.className = 'sq-toast';
  card.setAttribute('role', 'status');
  card.setAttribute('aria-live', 'polite');

  const header = document.createElement('div');
  header.className = 'sq-header';

  const left = document.createElement('div');
  left.style.cssText = 'display:flex;align-items:center;gap:6px;';

  const brand = document.createElement('span');
  brand.className = 'sq-brand';
  brand.textContent = 'Sidequest';

  const pill = document.createElement('span');
  pill.className = 'sq-pill';
  pill.textContent = payload.badgeText;

  left.append(brand, pill);

  const closeBtn = document.createElement('button');
  closeBtn.type = 'button';
  closeBtn.className = 'sq-close';
  closeBtn.setAttribute('aria-label', 'Dismiss Sidequest reminder');
  closeBtn.textContent = '×';

  let removed = false;
  const duration = payload.durationMs > 0 ? payload.durationMs : 7000;
  const dismiss = () => {
    if (removed) return;
    removed = true;
    window.clearTimeout(autoTimer);
    card.removeAttribute('data-visible');
    window.setTimeout(() => {
      if (host.isConnected) {
        host.remove();
      }
    }, 200);
  };
  const autoTimer = window.setTimeout(dismiss, duration);

  closeBtn.addEventListener('click', (event) => {
    event.stopPropagation();
    dismiss();
  });

  header.append(left, closeBtn);

  const titleEl = document.createElement('div');
  titleEl.className = 'sq-title';
  titleEl.textContent = payload.title;

  const messageEl = document.createElement('div');
  messageEl.className = 'sq-message';
  messageEl.textContent = payload.message;

  card.append(header, titleEl, messageEl);
  shadow.append(style, card);
  mountTarget.appendChild(host);

  window.requestAnimationFrame(() => {
    card.setAttribute('data-visible', 'true');
  });
}

/**
 * Attempts to inject the top-right warning toast into the specified http(s) tab
 * when optional host permission is available for that site. Returns true if injected.
 */
export async function injectWarningToastInTab(
  target: ActiveDistractingTabTarget | null | undefined,
  payload: SidequestToastPayload,
): Promise<boolean> {
  if (!target || !chrome.scripting?.executeScript) {
    return false;
  }

  if (!target.url.startsWith('http://') && !target.url.startsWith('https://')) {
    return false;
  }

  const permitted = await hasHostPermissionForUrl(target.url, target.blockedDomain);
  if (!permitted) {
    return false;
  }

  try {
    await chrome.scripting.executeScript({
      target: { tabId: target.tabId },
      func: showSidequestInPageToast,
      args: [payload],
    });
    return true;
  } catch {
    return false;
  }
}
