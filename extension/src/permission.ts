/**
 * Asks for the microphone once, in a tab: a side panel cannot show Chrome's
 * permission prompt itself. Once allowed, the permission belongs to the
 * extension's origin, so the side panel can record from then on.
 */
const msg = document.getElementById('perm-msg')!;
const again = document.getElementById('perm-again') as HTMLButtonElement;

async function ask(): Promise<void> {
  again.hidden = true;
  try {
    const s = await navigator.mediaDevices.getUserMedia({ audio: true });
    s.getTracks().forEach(t => t.stop());
    msg.textContent = 'Done — Protron can hear you now. Go back to the side panel and press the mic. This tab closes by itself.';
    setTimeout(() => window.close(), 2500);
  } catch (e) {
    const denied = e instanceof DOMException && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
    msg.textContent = denied
      ? 'The microphone was not allowed. To change that, click the icon at the right of the address bar (or chrome://settings/content/microphone), allow Protron for Chrome, then press Ask again. You can always type instead.'
      : 'No microphone was found on this computer. You can type to Protron instead.';
    again.hidden = false;
  }
}

again.addEventListener('click', () => { void ask(); });
void ask();
