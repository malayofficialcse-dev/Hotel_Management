import { langsmith } from "../../observability/langsmith.tracer.js";
import { searchPlatformKnowledge } from "../../knowledge/platform-retriever.js";
import type { ConciergeState } from "../state.js";

export async function knowledgeRetrievalNode(state: ConciergeState): Promise<Partial<ConciergeState>> {
  const spanId = langsmith.startSpan(state.traceId, "stay_ease_product_knowledge_retriever", "retriever", { query: state.query });
  const matches = await searchPlatformKnowledge(state.query);
  langsmith.endSpan(state.traceId, spanId, { matches: matches.map(({ id, title, score, source }) => ({ id, title, score: Number(score.toFixed(3)), source })) });
  return { retrievedKnowledge: matches };
}
