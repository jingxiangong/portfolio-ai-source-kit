# Third-party notices

The source kit relies on separately installed third-party packages. No dependency packages are bundled in this repository. Their maintainers retain their copyrights; consult each installed package's license and notices and audit transitive dependencies before redistributing a bundle. The Kit and Atlas lockfiles record the tested versions.

| Direct dependency | Declared license |
| --- | --- |
| `@ai-sdk/openai`, `@ai-sdk/openai-compatible`, `ai` | Apache-2.0 |
| `@huggingface/tokenizers` | Apache-2.0 |
| `@vercel/firewall` | Apache-2.0 |
| `@orama/orama`, `@orama/tokenizers` | Apache-2.0 |
| `puppeteer`, `typescript` | Apache-2.0 |
| `lucide-react` | ISC |
| `next`, `react`, `react-dom`, `react-markdown` | MIT |
| `onnxruntime-node` | MIT |
| `postgres` | Unlicense |
| `remark-gfm`, `remark-parse`, `remark-mdx`, `unified`, `zod` | MIT |
| `tsx`, `@types/node`, `@types/react`, `@types/react-dom` | MIT |

Hosted builds on Vercel download Google Chrome Stable from Google's Linux package repository. Browser binaries and their bundled components can have additional terms. Check the exact versions and licenses in the host's installed dependency tree. This list is an inventory, not a substitute for the original license texts or a complete transitive audit. [Google Chrome terms](https://www.google.com/chrome/terms/)

The embedded chat serves Geist from the installed Next.js package under the SIL Open Font License 1.1. [Geist license](components/portfolio-chat/widget/geist-OFL.txt)

Hybrid retrieval uses an ONNX conversion of the Apache-2.0 multilingual MiniLM model. The Kit downloads the model files at build or preview startup. [Original model](https://huggingface.co/sentence-transformers/paraphrase-multilingual-MiniLM-L12-v2) · [ONNX conversion](https://huggingface.co/Xenova/paraphrase-multilingual-MiniLM-L12-v2)
