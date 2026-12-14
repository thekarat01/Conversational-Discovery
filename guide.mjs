import {retrieve, rankedResponse} from './retrieval.mjs';

const form = document.querySelector('#chat');
const questionField = document.querySelector('#question');
const profile = document.querySelector('#profile');
const useModel = document.querySelector('#use-model');
const transcript = document.querySelector('#transcript');
const status = document.querySelector('#model-status');
const submit = document.querySelector('#ask');
const clear = document.querySelector('#clear');
const examples = [...document.querySelectorAll('.example')];
const catalog = fetch('./catalog.json').then(async response => {
  if (!response.ok) throw new Error('Public title snapshot could not be loaded.');
  const snapshot = await response.json();
  document.querySelector('#catalog-scope').textContent = `${snapshot.titles.length} sampled titles. IMDb scores are from ${snapshot.imdbSnapshot}. Check Netflix for current availability.`;
  return snapshot;
});

let worker;
let requestId = 0;
let previous;
let waiting = false;

function make(tag, text, cls) {
  const element = document.createElement(tag);
  element.textContent = text;
  if (cls) element.className = cls;
  return element;
}

function sourceLink(url, text) {
  const link = make('a', text);
  link.href = url;
  link.target = '_blank';
  link.rel = 'noopener noreferrer';
  return link;
}

function pick(question, records) {
  worker ??= new Worker('./model.mjs', {type:'module'});
  const id = ++requestId;
  return new Promise((resolve, reject) => {
    let timeout;
    let lastProgress = -1;
    function resetTimeout() {
      clearTimeout(timeout);
      timeout = setTimeout(() => failed(new Error('Model download or inference timed out')), 300000);
    }
    function close() {
      clearTimeout(timeout);
      worker.removeEventListener('message', received);
      worker.removeEventListener('error', failed);
    }
    function failed(error) {
      close();
      worker.terminate();
      worker = undefined;
      reject(new Error(error.message || 'The browser could not start the model worker.'));
    }
    function received({data}) {
      if (data.id !== id) return;
      if (Number.isFinite(data.progress)) {
        if (data.progress > lastProgress) {
          lastProgress = data.progress;
          resetTimeout();
        }
        status.textContent = `Downloading Qwen for browser inference: ${Math.floor(data.progress)}%.`;
        if (data.progress >= 100) status.textContent = 'Initializing Qwen for browser inference.';
        return;
      }
      if (data.error) return failed(new Error(data.error));
      close();
      resolve(data.selected);
    }
    worker.addEventListener('message', received);
    worker.addEventListener('error', failed);
    resetTimeout();
    worker.postMessage({id, question, records});
  });
}

function display(output, pending) {
  pending.textContent = output.message;
  const parent = pending.parentElement;
  if (output.url) parent.append(sourceLink(output.url, 'Netflix Help Center ↗'));
  output.results?.forEach((record, index) => {
    const result = make('article', '', 'result');
    const duration = Number.isFinite(record.minutes) ? `${record.minutes} min` : record.kind;
    const title = record.year ? `${record.title} (${record.year})` : record.title;
    const maturity = record.ratingMarket ? `${record.rating} (${record.ratingMarket})` : record.rating;
    const metadata = [maturity, duration, record.country, record.originalLanguage, record.tags.join(', ')].filter(Boolean);
    result.append(make('h3', `${index === 0 && output.code === 'matches' ? 'First pick · ' : ''}${title}`));
    result.append(make('p', metadata.join(' · '), 'meta'));
    if (Number.isFinite(record.imdbScore) && record.imdbUrl) {
      result.append(sourceLink(record.imdbUrl, `IMDb ${record.imdbScore.toFixed(1)}/10 · score and runtime ↗`));
    }
    result.append(make('p', record.summary), sourceLink(record.url, 'Public Netflix source ↗'));
    parent.append(result);
  });
}

async function ask(question) {
  if (waiting || !question.trim()) return;
  waiting = true;
  [submit, clear, profile, useModel, ...examples].forEach(button => {button.disabled = true;});
  const turn = make('section', '', 'turn');
  const pending = make('p', 'Checking the title sample…');
  turn.append(make('span','You','speaker'), make('p',question,'prompt'), make('span','Guide','speaker'), pending);
  transcript.querySelector('.welcome')?.remove();
  transcript.append(turn);
  transcript.scrollTop = Math.max(0, turn.offsetTop - 12);
  questionField.value = '';
  try {
    const snapshot = await catalog;
    const evidence = retrieve(snapshot, question, {profile:profile.value, previous});
    let selected;
    if (evidence.scoreRanked) {
      status.textContent = 'Matched titles are ranked by verified snapshot scores.';
    } else if (useModel.checked && evidence.candidates.length > 1) {
      status.textContent = 'Starting Qwen in the browser. The first request may take longer.';
      try {
        selected = await pick(question, evidence.candidates);
        status.textContent = 'Qwen ranked the retrieved titles locally.';
      } catch (error) {
        console.warn('Model unavailable', error);
        const details = new URLSearchParams(location.search).has('debug') ? ` ${error.message}` : '';
        status.textContent = `Model unavailable. Showing verified retrieval results.${details}`;
      }
    } else {
      status.textContent = evidence.candidates.length > 1
        ? 'Catalog matches ranked by search relevance.' : 'Response checked against the public-source snapshot.';
    }
    const output = rankedResponse(snapshot, evidence, selected, Boolean(selected));
    display(output, pending);
    if (output.constraints && (output.code === 'matches' || output.code === 'no-match')) previous = output.constraints;
  } catch (error) {
    pending.textContent = error.message;
  } finally {
    waiting = false;
    [submit, clear, profile, useModel, ...examples].forEach(button => {button.disabled = false;});
    questionField.focus({preventScroll:true});
    transcript.scrollTop = Math.max(0, turn.offsetTop - 12);
  }
}

form.addEventListener('submit', event => {event.preventDefault(); void ask(questionField.value);});
examples.forEach(example => example.addEventListener('click', () => void ask(example.textContent)));
clear.addEventListener('click', () => {
  previous = undefined;
  transcript.replaceChildren(make('p','What are you in the mood for?','welcome'));
  questionField.focus();
});
