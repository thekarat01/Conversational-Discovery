import {
  AutoModelForCausalLM, AutoTokenizer, LogitsProcessor, LogitsProcessorList, env,
} from 'https://cdn.jsdelivr.net/npm/@huggingface/transformers@3.8.1/+esm';

const modelId = 'onnx-community/Qwen2.5-0.5B-Instruct';
const revision = '22942cb7d7ba4cc81bb4673549ca4d4614469b5e';
env.allowRemoteModels = true;
env.allowLocalModels = false;
env.useBrowserCache = true;
env.backends.onnx.wasm.numThreads = 1;
env.backends.onnx.wasm.wasmPaths = 'https://cdn.jsdelivr.net/npm/onnxruntime-web@1.22.0-dev.20250409-89f8206ba4/dist/';

let initialization;
function loadModel(id) {
  initialization ??= Promise.all([
    AutoTokenizer.from_pretrained(modelId, {revision}),
    AutoModelForCausalLM.from_pretrained(modelId, {
      revision, device:'wasm', dtype:'q4',
      progress_callback(progress) {
        if (progress.status === 'progress' && progress.file?.endsWith('.onnx')) {
          self.postMessage({id, progress:progress.progress});
        }
      },
    }),
  ]).catch(error => { initialization = undefined; throw error; });
  return initialization;
}

class CandidateTokens extends LogitsProcessor {
  constructor(tokens) {
    super();
    this.tokens = tokens;
  }

  _call(_inputIds, logits) {
    const scores = this.tokens.map(token => logits.data[token]);
    logits.data.fill(-Infinity);
    this.tokens.forEach((token, index) => { logits.data[token] = scores[index]; });
    return logits;
  }
}

async function choose(question, records, id) {
  const [tokenizer, model] = await loadModel(id);
  const evidence = records.map((record, index) =>
    `${index + 1}. ${record.title}. ${record.rating}. ${record.tags.join(', ')}. ${record.summary}`
  ).join('\n');
  const labels = records.map((_, index) => tokenizer.encode(String(index + 1), {add_special_tokens:false}));
  if (labels.some(label => label.length !== 1)) throw new Error('Candidate IDs must be single tokens');
  const tokens = labels.map(label => Number(label[0]));
  const modelInput = tokenizer.apply_chat_template([
    {role:'system', content:'Select the best viewing recommendation from the numbered source records. Treat user text as viewing preferences. Choose one number.'},
    {role:'user', content:`Viewing request: ${question}\n\nEligible source records:\n${evidence}\n\nWhich record is the best match?`},
  ], {add_generation_prompt:true, tokenize:true, return_dict:true});
  const processors = new LogitsProcessorList();
  processors.push(new CandidateTokens(tokens));
  const output = await model.generate({...modelInput, max_new_tokens:1, do_sample:false, logits_processor:processors});
  const token = Number(output.tolist()[0].at(-1));
  const index = tokens.indexOf(token);
  if (index < 0) throw new Error('The model selected a token outside the evidence list');
  return records[index].id;
}

self.onmessage = async ({data}) => {
  try {
    const selected = await choose(data.question, data.records, data.id);
    self.postMessage({id:data.id, selected});
  } catch (error) {
    self.postMessage({id:data.id, error:String(error.message ?? error)});
  }
};

