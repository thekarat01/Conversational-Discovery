# Netflix Guide

An independent portfolio prototype for conversational movie and TV discovery. Search a curated 20-title catalog using genre, runtime, maturity rating, production country, original language, and available IMDb scores. The project uses public title metadata and has no affiliation with Netflix or IMDb.

## Try the demo

- Ask for **an Indian horror movie above 8 on IMDb**. The sample has no qualifying title. Try **make it above 7** to see the eligible titles sorted by score.
- Ask for **a funny animated family movie under 100 minutes**, then **make it under 90 minutes**. The second request carries forward the earlier preferences.
- Ask for **the rating and runtime of Klaus**. The answer includes the underlying public source.

Catalog search works immediately. Turn on **Use Qwen to rank titles** to try the retrieval-augmented ranking path. On first use it may download about 786 MB from Hugging Face. Inference and prompts stay in the browser. A model download failure falls back to catalog search. Explicit IMDb requests use score sorting directly.

## Design and evaluation

The app parses natural language into filters, retrieves eligible records, and optionally gives a short evidence list to Qwen2.5-0.5B-Instruct. Qwen can emit one of the allowed candidate IDs. The interface renders the approved catalog record and source links. Title availability and audience scores can change. The demo uses a dated snapshot and does not check Netflix playback rights.

The deterministic suite covers source links, strict IMDb and runtime boundaries, maturity filters, no-match behavior, and the handling of model selections outside the retrieved list. Run `node validate.mjs` in the repository root.

To evaluate ranking, compare retrieval and Qwen on the same candidates with blinded reviewers and randomized list order. Measure first-pick relevance and response latency. A product pilot could compare qualified plays, time to first play, and browse exits against standard search.

## Run on your computer

Serve the repository root with a static HTTP server, such as `python -m http.server 8762 --bind 127.0.0.1`, and open `http://127.0.0.1:8762/`. Internet access is needed for the optional model download.

## Sources

- Public Netflix catalog and IMDb title links are recorded in `catalog.json`. The catalog contains manually curated title facts and original summaries.
- [Netflix’s public search beta](https://help.netflix.com/en/node/349963919363172)
- [Qwen model](https://huggingface.co/onnx-community/Qwen2.5-0.5B-Instruct/tree/22942cb7d7ba4cc81bb4673549ca4d4614469b5e), [Transformers.js](https://github.com/huggingface/transformers.js), and [ONNX Runtime Web](https://github.com/microsoft/onnxruntime)

