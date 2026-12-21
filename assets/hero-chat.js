export function initHeroChat() {
  const root = document.documentElement;
  const list = document.querySelector('.hero-chat');
  if (!list || !root.classList.contains('chat-intro-pending')) return;
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) {
    root.classList.remove('chat-intro-pending');
    return;
  }
  const lines = [...list.children].map(item => {
    const original = item.innerHTML;
    item.setAttribute('aria-label', item.textContent);
    const placeholder = document.createElement('span');
    placeholder.className = 'hero-chat-placeholder';
    placeholder.setAttribute('aria-hidden', 'true');
    placeholder.innerHTML = original;
    const message = document.createElement('span');
    message.className = 'hero-chat-message';
    message.setAttribute('aria-hidden', 'true');
    message.innerHTML = original;
    const typing = message.firstElementChild?.textContent.startsWith('[팀]');
    const textNodes = [...message.childNodes].filter(node => node.nodeType === Node.TEXT_NODE);
    const fragments = textNodes.map(node => ({ node, characters: Array.from(node.data) }));
    if (typing) textNodes.forEach(node => { node.data = ''; });
    item.replaceChildren(placeholder, message);
    return { message, typing, fragments };
  });
  root.classList.remove('chat-intro-pending');
  const wait = ms => new Promise(resolve => setTimeout(resolve, ms));
  const play = async () => {
    await wait(350);
    for (const { message, typing, fragments } of lines) {
      message.classList.add('chat-visible');
      if (typing) {
        message.classList.add('chat-typing');
        for (const { node, characters } of fragments) {
          for (let index = 1; index <= characters.length; index++) {
            node.data = characters.slice(0, index).join('');
            await wait(24);
          }
        }
        message.classList.remove('chat-typing');
      }
      await wait(typing ? 450 : 300);
    }
    list.dataset.typingComplete = 'true';
  };
  if ('IntersectionObserver' in window) {
    const observer = new IntersectionObserver(entries => {
      if (!entries.some(entry => entry.isIntersecting)) return;
      observer.disconnect();
      play();
    }, { threshold: .15 });
    observer.observe(list);
  } else play();
}
