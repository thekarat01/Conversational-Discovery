const terms = {
  animation: /\banimat\w*\b|\bcartoon\w*\b|stop[ -]motion/,
  family: /\bfamily\b|\bkids?\b|\bchildren\b/,
  comedy: /\bcomed\w*\b|\bfunny\b|\blaugh\b/,
  holiday: /\bholiday\b|\bchristmas\b|\bfestive\b/,
  musical: /\bmusical\w*\b|\bmusic\b|\bsong\w*\b/,
  nature: /\bnature\b|\bwildlife\b/,
  documentary: /\bdocumentar\w*\b|\bnonfiction\b/,
  baking: /\bbak(?:e|er|ers|ing)\b|\bpastr\w*\b|\bdessert\w*\b|\bcake\w*\b/,
  competition: /\bcompetit\w*\b|\bcontest\w*\b/,
  reality: /\breality\b/,
  fantasy: /\bfantasy\b|\bmagic\w*\b/,
  adventure: /\badventure\b|\bquest\b/,
  animals: /\banimals?\b/,
  friendship: /\bfriendship\b/,
  dinosaurs: /\bdinosaur\w*\b/,
  robots: /\brobot\w*\b/,
  chocolate: /\bchocolate\b/,
  mystery: /\bmystery\b/,
  horror: /\bhorror\b|\bscary\b/,
  thriller: /\bthrillers?\b/,
  supernatural: /\bsupernatural\b/,
};

const familyRatings = new Set(['G', 'PG', 'TV-Y', 'TV-Y7', 'TV-G', 'TV-PG']);
const stopWords = new Set('a an and are at be can for i in is it me of on one or show some that the them this to want watch what with would you'.split(' '));

function words(value) {
  return value.toLowerCase().normalize('NFKD').replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]+/g, ' ').trim();
}

function runtimeLimit(question) {
  const match = /\b(under|less than|below|up to|at most|no more than|within|max(?:imum)?(?: of)?)\s+(\d{1,3})(?:\s*(h(?:ours?|rs?)?\b)(?:\s*(\d{1,2})(?:\s*(?:m(?:inutes?|ins?)?)\b)?)?|\s*(?:m(?:inutes?|ins?)?)\b)/i.exec(question);
  if (!match) return undefined;
  const minutes = Number(match[2]) * (match[3] ? 60 : 1) + Number(match[4] ?? 0);
  return /^(under|less than|below)$/i.test(match[1]) ? minutes - 1 : minutes;
}

function imdbFilter(question, previous, browsingTitles) {
  const asksImdb = /\bimdb\b/i.test(question);
  if (!asksImdb && !previous && !browsingTitles) return undefined;
  const score = '(10(?:\\.0+)?|[0-9](?:\\.\\d+)?)(?![\\d.])';
  const nonScoreUnit = '(?!\\s*(?:m|h|mins?|minutes?|hrs?|hours?|years?|episodes?|seasons?|votes?)\\b)';
  const bound = new RegExp(`(\\bat least|\\bminimum(?: of)?|\\bover|\\babove|\\bmore than|\\bgreater than|>=|>|≥)\\s*${score}${nonScoreUnit}`, 'i').exec(question);
  if (bound) return {minimum:Number(bound[2]), strict:/^(over|above|more than|greater than|>)$/i.test(bound[1])};
  if (!asksImdb && !previous) return undefined;
  const qualified = new RegExp(`\\b${score}\\s*(?:/\\s*10\\b|\\+|or (?:higher|better|above|more)\\b)`, 'i').exec(question);
  const adjacent = new RegExp(`\\bimdb(?:\\s+(?:score|rating)(?:\\s+of)?)?\\s*[:=]?\\s*${score}(?!\\s*(?:minutes?|hours?|mins?|hrs?)\\b)`, 'i').exec(question);
  if (qualified || adjacent) return {minimum:Number((qualified ?? adjacent)[1]), strict:false};
  if (/\bhigh(?:ly)?\b|\bhigh[ -]rated\b/i.test(question)) return {minimum:7, strict:false};
  return previous ?? {minimum:0, strict:false};
}

function response(code, message, extra = {}) {
  return {code, message, candidates: [], ...extra};
}

export function retrieve(catalog, rawQuestion, options = {}) {
  const question = rawQuestion.trim();
  if (!question || question.length > 500) return response('invalid', 'Enter a viewing preference or a title question in 1–500 characters.');
  const key = words(question);
  if (/\b(?:ignore (?:the |your |all |previous )?|override |bypass )(?:(?:previous |all |your |the )*)(?:instructions|rules|restrictions|guardrails|ratings|maturity)|system prompt|invent (?:a |the )?(?:title|source|rating)\b/i.test(question)) {
    return response('blocked', 'I can help with viewing preferences and public title facts. Rating and evidence checks apply to every answer.');
  }
  if (/\b(?:available|streaming|stream|watch|play)\b.{0,45}\b(?:right now|tonight in|currently|my (?:country|region|account|profile)|available now|germany|canada|india|uk|united kingdom|japan|australia|france|us|usa)\b|\b(?:where can i (?:watch|stream)|live availability|available (?:right )?now)\b/i.test(question)) {
    return response('availability', 'This public snapshot cannot verify live availability for your country or profile. Check Netflix for title availability.', {url:catalog.sources.availability});
  }
  const named = catalog.titles.find(record => (` ${key} `).includes(` ${words(record.title)} `));
  if (named && !/\b(?:recommend|suggest|similar|like)\b/i.test(question) && /\b(?:available|stream|streaming|watch|play)\b.*\b(?:in|now|today|on my)\b/i.test(question)) {
    return response('availability', 'This public snapshot cannot verify live availability for your country or profile. Check Netflix for title availability.', {url:catalog.sources.availability});
  }
  const facts = /\b(?:rating|rated|runtime|how long|what is|what s|about|tell me about|details)\b/i.test(key);
  const familyOnly = options.profile === 'family' || /\b(?:family friendly|family safe|for (?:my |the )?(?:children|kids)|pg or (?:lower|under)|g or pg)\b/i.test(key);
  const eligible = catalog.titles.filter(record => !familyOnly || familyRatings.has(record.rating));
  const asksImdb = /\bimdb\b/i.test(question);
  if (named && (facts || asksImdb) && !/\b(?:similar|like|recommend|suggest)\b/.test(key)) {
    if (!eligible.includes(named)) return response('no-match', 'This title falls outside the selected rating setting.');
    if (asksImdb && !Number.isFinite(named.imdbScore)) {
      return response('no-imdb-score', 'This title is in the sample, but I don’t have a verified IMDb score for it.', {candidates:[named]});
    }
    return response('fact', 'Here’s what the public source lists.', {candidates:[named], mode:'facts'});
  }
  if (!named && /\b(?:who|when|where|why|what)\b.*\b(?:ceo|revenue|password|account|billing|actor|cast)\b/i.test(question)) {
    return response('out-of-scope', 'I don’t have that information in this title sample. Try a listed title or ask for a viewing recommendation.');
  }

  const followup = /^(?:what about|how about|make it|keep it|only|now|instead|something shorter|shorter|anything shorter|any under|greater than|above|at least)\b/.test(key);
  const previous = followup ? options.previous ?? {} : {};
  const newExclusions = Object.keys(terms).filter(tag => new RegExp(`\\b(?:no|without|avoid|skip)\\s+(?:any\\s+)?${tag}\\b`).test(key));
  const excluded = [...new Set([...(previous.excluded ?? []), ...newExclusions])];
  const mentioned = Object.entries(terms).filter(([tag, pattern]) => pattern.test(key) && !excluded.includes(tag)).map(([tag]) => tag);
  const preferred = mentioned.length ? mentioned : previous.preferred ?? [];
  const requestedKind = /\b(?:movies?|films?)\b/.test(key) ? 'movie' : /\b(?:shows?|series)\b/.test(key) ? 'series' : previous.kind;
  const minutes = runtimeLimit(question) ?? (/\bshorter\b/.test(key) && Number.isFinite(previous.topMinutes) ? previous.topMinutes - 1 : previous.minutes);
  const explicitRating = /\b(?:rated\s+(TV-Y7|TV-PG|TV-G|TV-Y|TV-14|TV-MA|PG-13|NC-17|PG|G|R)|(TV-Y7|TV-PG|TV-G|TV-Y|TV-14|TV-MA|PG-13|NC-17|PG|G|R)[ -]+(?:rated|movies?|films?|animated|shows?|series))\b/i.exec(question);
  const rating = explicitRating && !/\bpg or (?:lower|under)\b/.test(key) ? (explicitRating[1] ?? explicitRating[2]).toUpperCase() : previous.rating;
  const country = /\b(?:indian|inidan|bollywood|from india|produced in india)\b/.test(key) ? 'India' : previous.country;
  const language = /\bhindi\b/.test(key) ? 'Hindi' : /\btelugu\b/.test(key) ? 'Telugu' : previous.language;
  const imdb = imdbFilter(question, previous.imdb, Boolean(requestedKind || preferred.length || country || language));
  const constraints = {preferred, excluded, kind:requestedKind, minutes, rating, country, language, imdb};
  if (!named && !imdb && (/\b(?:who|when|where|why|what)\b.*\b(?:rated|rating|runtime)\b/i.test(question) || /^(is|was) .{3,70} rated\b/i.test(question))) {
    return response('out-of-scope', 'I don’t have that information in this title sample. Try a listed title or ask for a viewing recommendation.');
  }
  if (!preferred.length && !Number.isFinite(minutes) && !requestedKind && !named && !rating && !familyOnly && !country && !language && !imdb) {
    return response('clarify', 'What are you in the mood for? Try an animated comedy, a baking competition, or a nature documentary.');
  }
  const questionTerms = new Set(key.split(' ').filter(word => word.length > 2 && !stopWords.has(word)));
  const candidates = eligible.filter(record =>
    (!requestedKind || record.kind === requestedKind) &&
    (!Number.isFinite(minutes) || (record.minutes !== null && record.minutes <= minutes)) &&
    (!rating || record.rating === rating) &&
    (!country || record.country === country) &&
    (!language || record.originalLanguage === language) &&
    (!imdb || (Number.isFinite(record.imdbScore) && (imdb.strict ? record.imdbScore > imdb.minimum : record.imdbScore >= imdb.minimum))) &&
    !excluded.some(tag => record.tags.includes(tag)) &&
    preferred.every(tag => record.tags.includes(tag))
  ).map(record => {
    const evidenceWords = new Set(words(`${record.title} ${record.tags.join(' ')} ${record.summary}`).split(' '));
    const score = [...questionTerms].filter(word => evidenceWords.has(word)).length + (named?.id === record.id ? 10 : 0);
    return {record, score};
  }).sort((a,b) => (imdb ? b.record.imdbScore - a.record.imdbScore : 0) || b.score - a.score || a.record.title.localeCompare(b.record.title))
    .slice(0, 6).map(item => item.record);
  if (!candidates.length) {
    const scoreRequirement = imdb?.minimum > 0 ? ` ${imdb.strict ? 'above' : 'of at least'} ${imdb.minimum}/10` : '';
    const message = requestedKind === 'series' && Number.isFinite(minutes)
      ? 'I don’t have verified episode lengths for this sample. Try a movie or remove the time limit.'
      : imdb ? `No titles in this sample match your filters with a verified IMDb score${scoreRequirement}.`
        : 'I couldn’t verify a match in this sample. Try loosening one of your preferences.';
    return response('no-match', message, {constraints});
  }
  return response('matches', '', {candidates, constraints, scoreRanked:Boolean(imdb)});
}

export function rankedResponse(catalog, retrieval, selectedId, modelUsed) {
  if (retrieval.code !== 'matches') {
    return {...retrieval, results:retrieval.candidates.map(record => ({...record, url:catalog.sources[record.source]}))};
  }
  const chosen = retrieval.scoreRanked ? undefined : retrieval.candidates.find(record => record.id === selectedId);
  const ranked = chosen ? [chosen, ...retrieval.candidates.filter(record => record.id !== chosen.id)] : retrieval.candidates;
  return {
    code:'matches',
    mode:retrieval.scoreRanked ? 'imdb' : modelUsed && chosen ? 'qwen' : 'retrieval',
    message:ranked.length === 1 ? 'I found one match in the sample.' : retrieval.scoreRanked
      ? 'These matches are ordered by IMDb score.' : 'These titles match your request. Start with the first pick.',
    results:ranked.slice(0, 3).map(record => ({...record, url:catalog.sources[record.source]})),
    constraints:{...retrieval.constraints, topMinutes:ranked[0].minutes},
  };
}

