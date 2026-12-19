/* Bind the original page before the editor inserts project names, notes or map data. */
(function () {
  'use strict';
  const english = globalThis.SolarEnglish;
  const bindings = [];
  const liveText = new Map();
  const selector = document.getElementById('ui-language');
  let language = new URL(location.href).searchParams.get('lang') === 'en' ? 'en' : 'fr';

  function t(source, value) {
    const template = language === 'en' && Object.hasOwn(english, source) ? english[source] : source;
    return value === undefined ? template : template.replace('{}', () => value);
  }

  // French punctuation must not start a line: keep it with the word before it.
  function typeset(text) {
    return language === 'fr' ? text.replace(/ (?=[:;?!»])/g, '\u00a0').replace(/« /g, '«\u00a0') : text;
  }

  // Keep status messages bound to the event that produced them during a language switch.
  function status(element, format) {
    liveText.set(element, format);
    element.textContent = format();
  }

  for (const node of document.querySelectorAll('*')) {
    for (const child of node.childNodes) {
      if (child.nodeType !== Node.TEXT_NODE) continue;
      const original = child.data;
      const key = original.trim();
      if (Object.hasOwn(english, key)) {
        bindings.push(() => { child.data = original.replace(key, () => typeset(t(key))); });
      }
    }
    for (const attribute of ['aria-label', 'placeholder', 'title', 'alt', 'content']) {
      const key = node.getAttribute(attribute);
      if (key && Object.hasOwn(english, key)) bindings.push(() => node.setAttribute(attribute, t(key)));
    }
    if (node.hasAttribute('data-href-en')) {
      const original = node.getAttribute('href');
      bindings.push(() => node.setAttribute('href', language === 'en' ? node.dataset.hrefEn : original));
    }
  }

  function apply() {
    document.documentElement.lang = language;
    selector.value = language;
    for (const update of bindings) update();
    for (const [element, format] of liveText) element.textContent = format();
  }
  globalThis.SolarI18n = Object.freeze({ t, status, get language() { return language; } });
  apply();
  selector.addEventListener('change', () => {
    language = selector.value === 'en' ? 'en' : 'fr';
    const url = new URL(location.href);
    url.searchParams.set('lang', language);
    // Some browsers restrict history changes on file URLs. The editor still works offline.
    try { history.replaceState(history.state, '', url); } catch (_) {}
    apply();
    window.dispatchEvent(new Event('solar-languagechange'));
  });
})();
