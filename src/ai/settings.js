// "AI settings": which service answers, with which key and model. One small dialog; everything it knows stays in this browser.
import { PROVIDERS, listModels, ownAI, readSettings, serverConfig, setAccessCode, testSettings, writeSettings } from './client.js';

const el = (tag, props = {}, kids = []) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (k in n) n[k] = v; else n.setAttribute(k, v);
  n.append(...[kids].flat().filter(Boolean));
  return n;
};
/** cause and fix for each way a test can fail */
const FIX = {
  bad_key: 'The key was not accepted. Copy it again, with no spaces.',
  no_credit: 'The key works, but the account has no credit. Add some with the service, then test again.',
  rate_limited: 'The service is getting too many requests. Wait a minute, then test again.',
  model_missing: 'The service does not have this model. Press List models and pick one.',
  unreachable: 'The service did not answer. Check the address, that it is running, and that it allows requests from this page.',
  access_code: 'The access code is wrong. Ask whoever runs this site.',
  empty_completion: 'The model sent an empty answer. Pick another model.',
};

/** open(): resolves when the dialog closes. onChange() runs after every saved change */
export function createAiSettings({ onChange }) {
  let dialog = null;

  async function open() {
    if (dialog) return;
    const server = await serverConfig(), saved = readSettings();
    if (dialog || (!server && !ownAI())) return;
    let own = !server || !!saved, tested = '';

    const service = el('select', { id: 'ai-service' }, PROVIDERS.map((p) => el('option', { value: p.id, textContent: p.label })));
    const key = el('input', { id: 'ai-key', type: 'password', autocomplete: 'off', spellcheck: false });
    const keyLink = el('a', { target: '_blank', rel: 'noreferrer', textContent: 'Get a key' });
    const model = el('input', { id: 'ai-model', type: 'text', autocomplete: 'off', spellcheck: false });
    model.setAttribute('list', 'ai-models');
    const models = el('datalist', { id: 'ai-models' }), list = el('button', { type: 'button', textContent: 'List models' });
    const address = el('input', { id: 'ai-address', type: 'url', autocomplete: 'off', spellcheck: false, placeholder: 'https://example.com/v1' });
    const note = el('p', { className: 'fine' }), status = el('p', { className: 'ai-status', role: 'status' });
    const code = el('input', { id: 'ai-code', type: 'password', autocomplete: 'off' });
    const save = el('button', { type: 'submit', className: 'primary' }), off = el('button', { type: 'button', textContent: 'Remove my key' });
    const field = (label, input, ...more) => el('div', { className: 'ai-field' }, [el('label', { htmlFor: input.id, textContent: label }), el('div', { className: 'row' }, [input, ...more])]);
    const keyField = field('Key', key, keyLink), addressField = field('Address', address), codeField = field('Access code', code);
    const ownBox = el('div', { className: 'ai-own' }, [field('Service', service), addressField, keyField, field('Model', model, list), models, note]);
    const say = (text, bad = false) => { status.textContent = text; status.classList.toggle('bad', bad); };
    const provider = () => PROVIDERS.find((p) => p.id === service.value);
    const values = () => ({ provider: service.value, baseUrl: address.value.trim(), key: key.value.trim(), model: model.value.trim() });

    /* one group of radio buttons, only on your own computer with AI set in .env */
    const choice = server && ownAI() && el('fieldset', { className: 'ai-choice' }, [el('legend', { className: 'hm-sr', textContent: 'Whose AI' }), ...[[false, `The AI in .env (${server.label}${server.model ? `, ${server.model}` : ''})`], [true, 'My own']].map(([mine, text]) => {
      const r = el('input', { type: 'radio', name: 'ai-whose', checked: mine === own });
      r.addEventListener('change', () => { own = mine; paint(); });
      return el('label', {}, [r, text]);
    })]);

    function paint() {
      const p = provider();
      ownBox.hidden = !own; codeField.hidden = own || !server.locked;
      keyField.hidden = p.local; keyLink.hidden = !p.keyUrl; keyLink.href = p.keyUrl || '#';
      addressField.hidden = !p.local && p.id !== 'custom';
      address.placeholder = p.baseUrl || 'https://example.com/v1'; model.placeholder = p.model || 'The first one it lists';
      note.textContent = p.note; off.hidden = !saved; save.textContent = own ? 'Test and save' : 'Use this'; tested = ''; say('');
    }
    if (saved) { service.value = saved.provider; key.value = saved.key; model.value = saved.model; address.value = saved.baseUrl; }
    service.addEventListener('change', () => { key.value = ''; model.value = ''; address.value = ''; models.replaceChildren(); paint(); });

    list.addEventListener('click', async () => {
      list.disabled = true; say('Asking the service for its models');
      try {
        const ids = await listModels(values()); models.replaceChildren(...ids.map((id) => el('option', { value: id })));
        say(ids.length ? `${ids.length} found. Click the model field to choose, or type part of a name.` : 'The service lists no models. Type the name yourself.');
        model.value = ''; model.focus();
      } catch (e) { say(FIX[e.code] || e.message, true); }
      list.disabled = false;
    });

    const form = el('form', { method: 'dialog' }, [
      el('div', { className: 'panel-head' }, [el('h2', { id: 'ai-title', textContent: 'AI settings' }), el('button', { type: 'button', className: 'x', ariaLabel: 'Close', textContent: '×', onclick: () => dialog.close() })]),
      el('p', { textContent: 'With AI you can ask for changes in plain words and have a floor plan read for you. Everything else works without it.' }),
      choice, ownBox, codeField,
      el('p', { className: 'fine', textContent: (ownAI() ? 'A key you enter is kept in this browser, on this computer. To keep it out of the browser, put it in .env instead. ' : '') + 'Your words, a picture of the view and your list of pieces go to the service when you ask; files go only when you press Draw my house. The service may charge you.' }),
      status, el('div', { className: 'row ai-acts' }, [save, off]),
    ]);
    const done = (text) => { onChange(text); dialog.close(); };
    form.addEventListener('submit', async (e) => {
      e.preventDefault();
      if (!own) {
        if (server.locked) setAccessCode(code.value || '');
        writeSettings(null); done('AI is ready'); return;
      }
      const v = values(), same = JSON.stringify(v);
      if (tested === same) { writeSettings(v); done('AI settings saved'); return; } // it failed, and they want it anyway
      save.disabled = true; say('Asking it to say OK');
      const r = await testSettings(v);
      save.disabled = false;
      if (!dialog) return;
      if (r.ok) { writeSettings(v); done('AI is ready'); return; }
      tested = same; save.textContent = 'Save anyway'; say(FIX[r.code] || r.message, true);
    });
    form.addEventListener('input', () => { if (tested) { tested = ''; save.textContent = 'Test and save'; } });
    off.addEventListener('click', () => { writeSettings(null); done('Your key was removed from this browser'); });

    const back = document.activeElement;
    dialog = el('dialog', { id: 'ai-settings' }, form); dialog.setAttribute('aria-labelledby', 'ai-title');
    for (const t of ['keydown', 'keyup', 'keypress', 'paste']) dialog.addEventListener(t, (e) => e.stopPropagation());
    document.body.append(dialog); paint(); dialog.showModal();
    await new Promise((r) => dialog.addEventListener('close', r, { once: true }));
    dialog.remove(); dialog = null;
    if (back && back.isConnected) back.focus({ preventScroll: true });
  }
  return { open };
}
