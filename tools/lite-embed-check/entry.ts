// Exercises Memory Lite's real embedder (src/rag/local/embedder.ts) in a browser, outside Foundry.
import { embedTexts, EMBED_DIM } from "../../src/rag/local/embedder";

const cos = (a: number[], b: number[]): number => a.reduce((s, x, i) => s + x * b[i], 0);

(window as unknown as { runCheck: () => Promise<unknown> }).runCheck = async () => {
  const t0 = performance.now();
  const [a, b, c] = await embedTexts([
    "The dragon hoards gold.",
    "A dragon guards treasure.",
    "Pumpkin soup recipe.",
  ]);
  return {
    dims: a.length,
    expectedDims: EMBED_DIM,
    norm: Math.sqrt(cos(a, a)),
    related: cos(a, b),
    unrelated: cos(a, c),
    ms: Math.round(performance.now() - t0),
  };
};
