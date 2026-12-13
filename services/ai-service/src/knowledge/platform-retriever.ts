import { PLATFORM_DOCUMENTS, type PlatformDocument } from "./platform-documents.js";
import { cosineSimilarity, generateEmbedding } from "../vector/embedding.service.js";

export interface PlatformMatch extends PlatformDocument {
  score: number;
}

const STOP_WORDS = new Set("a an and are as at be by can could did do does for from get how i in is it me my of on or our please should staye ase that the this to us was we what when where which who will with you your".split(" "));
const tokenize = (text: string) => text.toLowerCase().match(/[\p{L}\p{N}]+/gu)?.filter((token) => token.length > 1 && !STOP_WORDS.has(token)) || [];
let documentVectors: Promise<number[][]> | null = null;

function getDocumentVectors() {
  if (!documentVectors) documentVectors = Promise.all(PLATFORM_DOCUMENTS.map((document) => generateEmbedding(`${document.title}\n${document.content}`)));
  return documentVectors;
}

/** Hybrid BM25 and dense retrieval over reviewed product documentation. */
export async function searchPlatformKnowledge(query: string, limit = 4): Promise<PlatformMatch[]> {
  const queryTokens = tokenize(query);
  if (!queryTokens.length) return [];
  const docs = PLATFORM_DOCUMENTS.map((document) => ({ document, tokens: tokenize(`${document.title} ${document.content}`) }));
  const averageLength = docs.reduce((sum, item) => sum + item.tokens.length, 0) / Math.max(docs.length, 1);
  const frequencies = new Map<string, number>();
  for (const term of new Set(queryTokens)) frequencies.set(term, docs.filter((item) => item.tokens.includes(term)).length);

  const lexicalScores = docs.map(({ document, tokens }) => {
    let score = 0;
    for (const term of queryTokens) {
      const tf = tokens.filter((token) => token === term).length;
      if (!tf) continue;
      const df = frequencies.get(term) || 0;
      const idf = Math.log(1 + (docs.length - df + 0.5) / (df + 0.5));
      score += idf * (tf * 2.2) / (tf + 1.2 * (0.25 + 0.75 * tokens.length / Math.max(averageLength, 1)));
    }
    const normalizedQuery = query.toLowerCase().replace(/[\s?!.,]+/g, " ").trim();
    if (normalizedQuery.length > 5 && document.content.toLowerCase().includes(normalizedQuery)) score += 3;
    if (normalizedQuery.length > 5 && document.title.toLowerCase().includes(normalizedQuery)) score += 2;
    return score;
  });

  let vectors: number[][] = [];
  try { vectors = await getDocumentVectors(); } catch { /* lexical search remains available */ }
  let queryVector: number[] = [];
  if (vectors.length) {
    try { queryVector = await generateEmbedding(query); } catch { /* lexical search remains available */ }
  }
  const maxLexical = Math.max(...lexicalScores, 0);
  const ranked = docs.map(({ document }, index) => {
    const lexical = maxLexical > 0 ? lexicalScores[index] / maxLexical : 0;
    const semantic = queryVector.length && vectors[index] ? Math.max(0, cosineSimilarity(queryVector, vectors[index])) : 0;
    return { ...document, score: lexical * 0.78 + semantic * 0.22, hasLexicalMatch: lexicalScores[index] > 0 };
  });
  return ranked
    .filter((item) => item.hasLexicalMatch || item.score >= 0.16)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map(({ hasLexicalMatch: _matched, ...item }) => item);
}
