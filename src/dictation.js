// Speech to text with the browser's own Web Speech API; null where there is none. Chrome sends the sound to Google to do it.
export function createDictation() {
  const Speech = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!Speech) return null;
  const on = { partial: () => {}, final: () => {}, state: () => {} };
  let rec = null;
  return {
    onPartial(f) { on.partial = f; }, onFinal(f) { on.final = f; }, onState(f) { on.state = f; },
    start: () => new Promise((resolve, reject) => {
      rec = new Speech(); rec.continuous = true; rec.interimResults = true; rec.lang = navigator.language;
      rec.onstart = () => { on.state({ state: 'listening' }); resolve(); };
      rec.onerror = (e) => reject(Object.assign(new Error(e.error), { code: ['not-allowed', 'service-not-allowed'].includes(e.error) ? 'not_granted' : e.error }));
      rec.onend = () => { rec = null; on.state({ state: 'idle' }); };
      rec.onresult = (e) => {
        let partial = '';
        for (let i = e.resultIndex; i < e.results.length; i++) { const text = e.results[i][0].transcript; if (e.results[i].isFinal) on.final({ text }); else partial += text; }
        on.partial({ text: partial });
      };
      rec.start();
    }),
    async stop() { if (rec) rec.stop(); },
  };
}
