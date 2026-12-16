(() => {
  let installPrompt;

  const style = document.createElement('style');
  style.textContent = `
    #kcInstallApp{position:fixed;right:18px;bottom:18px;z-index:9999;display:none;align-items:center;gap:9px;
      padding:12px 17px;border:1px solid #ead6a5;border-radius:999px;background:#101d31;color:#fff;
      box-shadow:0 8px 28px #0005;font:600 14px/1.2 system-ui,sans-serif;cursor:pointer}
    #kcInstallApp:hover{background:#1d304b}#kcInstallApp:focus-visible{outline:3px solid #c9a45c;outline-offset:3px}
    @media(max-width:480px){#kcInstallApp{right:12px;bottom:12px}}
  `;
  document.head.append(style);

  const button = document.createElement('button');
  button.id = 'kcInstallApp';
  button.type = 'button';
  button.setAttribute('aria-label', 'Install K&C Royal Suites app');
  button.textContent = 'Install app';
  document.body.append(button);

  const isInstalled = () => matchMedia('(display-mode: standalone)').matches || navigator.standalone === true;
  const hideButton = () => { button.style.display = 'none'; };
  if (isInstalled()) hideButton();

  window.addEventListener('beforeinstallprompt', event => {
    event.preventDefault();
    installPrompt = event;
    if (!isInstalled()) button.style.display = 'inline-flex';
  });

  button.addEventListener('click', async () => {
    if (!installPrompt) return;
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
    hideButton();
  });

  window.addEventListener('appinstalled', () => {
    installPrompt = null;
    hideButton();
  });
})();
