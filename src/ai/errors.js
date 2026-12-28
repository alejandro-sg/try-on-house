// Every failure leaves the AI layer as an AiError with one of the codes in docs/ai.md.
const SAY = {
  cancelled: 'Stopped.',
  bad_key: 'The AI service did not accept the key.',
  no_credit: 'The AI account has no credit left.',
  rate_limited: 'Too many requests for now.',
  model_missing: 'The AI service does not have this model.',
  unreachable: 'The AI service could not be reached.',
  image_rejected: 'The model could not read the picture.',
  prompt_too_large: 'The request is too long for this model.',
  refused: 'The model declined the request.',
  tools_unavailable: 'This model cannot use tools here.',
  empty_completion: 'The model sent an empty answer.',
  invalid_json: 'The answer was not valid JSON.',
  access_code: 'This site asks for an access code.',
  upstream_error: 'The AI service had a problem.',
};

export class AiError extends Error {
  constructor(code, detail = '', text = '') {
    super(detail ? `${SAY[code]} ${detail}` : SAY[code]);
    this.name = 'AiError'; this.code = code;
    if (text) this.text = text;
  }
}

/** the vendor's own words, short, with anything that looks like a key taken out */
export const scrub = (s, key) => (key ? String(s).split(key).join('[key]') : String(s))
  .replace(/\b(sk|AIza|key)[-_A-Za-z0-9*.]{12,}/g, '[key]').replace(/\s+/g, ' ').trim().slice(0, 240);

/** vendor status + body -> code. had: { tools, images } says what the request carried */
export function codeOf(status, body, had = {}) {
  const e = (body && body.error) || body || {}, inner = e.metadata && e.metadata.raw;
  const type = `${e.code || ''} ${e.type || ''} ${e.status || ''}`;
  const msg = `${typeof e === 'string' ? e : e.message || e.detail || body.message || body.detail || ''} ${typeof inner === 'string' ? inner : ''}`;
  const is = (re) => re.test(msg), typed = (re) => re.test(type);

  if (typed(/access_code/)) return 'access_code';
  if (status === 401 || typed(/authentication_error|invalid_api_key/) || is(/api.?key.{0,20}(not valid|invalid|incorrect|missing|expired)|(invalid|incorrect|missing).{0,12}api.?key/i)) return 'bad_key';
  if (status === 402 || typed(/insufficient_quota|billing/) || is(/credit balance|insufficient (credit|fund|balance)|credits? .{0,20}(depleted|exhausted)|key limit exceeded/i)) return 'no_credit';
  if (is(/exceeded your current quota/i) && !is(/retry in|per ?(minute|day)|free_?tier/i)) return 'no_credit';
  if (typed(/content_(filter|policy)/) || (status === 403 && is(/moderat|flagged|guardrail|content policy/i))) return 'refused';
  if (status === 413 || typed(/context_length|request_too_large/) || is(/context.?(length|window|size)|prompt is too long|too many (input )?tokens|input token count|request too large/i)) return 'prompt_too_large';
  if (status === 429 || typed(/rate_limit/)) return 'rate_limited';
  if (typed(/model_not_found/) || is(/model.{0,120}(not found|not exist)/i)) return 'model_missing';
  if (had.images && (typed(/image/) || is(/\bimages?\b|\bvision\b|multi.?modal|modalit|content must be a string|expected a string/i))) return 'image_rejected';
  if (had.tools && status !== 503 && is(/tool|function.?call/i) && is(/not support|n't support|unsupported|support tool|not available|not enabled|requires --|v1\/responses|responses api/i)) return 'tools_unavailable';
  if (typed(/not_found_error/) || (status < 500 && is(/model/i) && is(/no models? loaded|not a valid model|invalid model|unknown model|not have access/i)) || is(/no endpoints/i)) return 'model_missing';
  if (status === 403 || typed(/permission_error/)) return 'bad_key';
  if (status === 404 || status === 405) return 'unreachable'; // no such address: the base URL is wrong
  return 'upstream_error';
}

export function httpError(status, body, { key, ...had } = {}) {
  const code = codeOf(status, body, had), e = (body && body.error) || body || {};
  const words = typeof e === 'string' ? e : e.message || e.detail || '';
  return new AiError(code, code === 'bad_key' || code === 'access_code' ? '' : scrub(typeof words === 'string' ? words : '', key));
}
