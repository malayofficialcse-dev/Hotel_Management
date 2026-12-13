import type { Request, Response } from "express";
import { executeLangGraphPipeline } from "../langgraph/workflow.js";
import { pineconeClient } from "../vector/pinecone.client.js";
import { localVectorStore } from "../vector/local-vector-store.js";
import { langsmith } from "../observability/langsmith.tracer.js";
import { env } from "../config/env.js";
import { isPineconeCatalogSynced, refreshHotelCatalog } from "../vector/catalog-sync.service.js";
import { PLATFORM_DOCUMENTS } from "../knowledge/platform-documents.js";

function safeContext(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) return undefined;
  const record = value as Record<string, unknown>;
  const fields = ["currentCity", "currentHotel", "roomNumber", "guestName", "userEmail", "bookingCode"] as const;
  const result: Record<string, string> = {};
  for (const field of fields) {
    const candidate = record[field];
    if (typeof candidate === "string" && candidate.trim()) result[field] = candidate.trim().slice(0, 160);
  }
  return result;
}

function safeHistory(value: unknown) {
  if (!Array.isArray(value)) return [];
  return value.slice(-6).flatMap((entry) => {
    if (!entry || typeof entry !== "object") return [];
    const item = entry as Record<string, unknown>;
    if ((item.role !== "user" && item.role !== "assistant") || typeof item.content !== "string") return [];
    return [{ role: item.role, content: item.content.slice(0, 1200) }];
  });
}

export async function chatHandler(req: Request, res: Response) {
  try {
      const { message, history, context } = req.body || {};
      if (!message || typeof message !== "string" || message.length > 2000) {
        res.status(400).json({ error: "Valid 'message' under 2000 characters is required" });
        return;
      }

      const authorization = req.header("authorization");
      const state = await executeLangGraphPipeline(message.trim(), safeHistory(history), safeContext(context), authorization);
      const trace = langsmith.getTrace(state.traceId);

      res.json({
        reply: state.reply,
        intent: state.intent,
        hotels: state.retrievedHotels.map((h) => ({
          id: h.id,
          score: Number(h.score.toFixed(3)),
          hotelId: h.metadata.id || h.metadata.hotelId,
          name: h.metadata.name || h.metadata.hotelName || "StayEase property",
          city: h.metadata.city,
          location: h.metadata.location || h.metadata.city,
          price: h.metadata.price,
          rating: h.metadata.rating,
          image: h.metadata.image,
          tag: h.metadata.tag || h.metadata.highlights || "",
          description: h.metadata.description || "",
          features: (h.metadata.features as string[]) || (h.metadata.amenities as string[]) || [],
          offer: h.metadata.offer || "",
        })),
        ticket: state.serviceTicket,
        serviceError: state.serviceError,
        guide: state.destinationGuide,
        sources: [
          ...state.retrievedKnowledge.map(({ title, source }) => ({ title, source })),
          ...(state.retrievedHotels.length ? [{ title: "Live active hotel catalog", source: "Operations Service" }] : []),
          ...(state.destinationGuide ? [{ title: `${state.destinationGuide.city} destination guide`, source: "AI Concierge reviewed destination knowledge" }] : []),
          ...(state.serviceTicket ? [{ title: "Submitted guest service request", source: "Booking Service" }] : []),
        ].filter((source, index, list) => list.findIndex((candidate) => candidate.title === source.title && candidate.source === source.source) === index),
        traceId: state.traceId,
        trace: {
          latencyMs: trace?.latencyMs,
          spansCount: trace?.spans.length ?? 0,
          langsmithConfigured: Boolean(env.LANGSMITH.API_KEY),
        },
      });
    } catch (err) {
      console.error("[AI Service] chatHandler failed:", err);
      res.status(500).json({ error: "Internal server error" });
    }
  }

export async function syncVectorsHandler(_req: Request, res: Response) {
    try {
      const refreshed = await refreshHotelCatalog(true);
      if (!refreshed && localVectorStore.size() === 0) {
        throw new Error("Hotel catalog is unavailable from the Operations Service.");
      }
      res.json({
        status: refreshed ? "SUCCESS" : "DEGRADED",
        count: localVectorStore.size(),
        localStoreReady: true,
        liveCatalogSynced: refreshed,
        pineconeCloudSynced: isPineconeCatalogSynced(),
        pineconeConfigured: pineconeClient.isConfigured(),
      });
    } catch (err) {
      console.error("[AI Service] syncVectorsHandler failed:", err);
      res.status(500).json({ error: "Failed to sync vectors" });
    }
  }

  export async function healthHandler(_req: Request, res: Response) {
    const liveCatalogSynced = await refreshHotelCatalog();
    res.json({
      service: "ai-service",
      status: liveCatalogSynced ? "HEALTHY" : "DEGRADED",
      port: env.PORT,
      timestamp: new Date().toISOString(),
      pinecone: {
        configured: pineconeClient.isConfigured(),
        localCatalogCount: localVectorStore.size(),
        liveCatalogSynced,
        catalogSource: "Operations Service live active hotels",
      },
      gemini: {
        configured: Boolean(env.GEMINI_API_KEY),
        model: env.GEMINI_MODEL,
        embeddingModel: env.GEMINI_EMBEDDING_MODEL,
      },
      productKnowledge: { documents: PLATFORM_DOCUMENTS.length, retrieval: "hybrid lexical and dense" },
      langsmith: {
        configured: Boolean(env.LANGSMITH.API_KEY),
        project: env.LANGSMITH.PROJECT,
        recentTracesCount: langsmith.getTraces().length,
      },
    });
  }

  export async function tracesHandler(_req: Request, res: Response) {
    res.json({
      traces: langsmith.getTraces(15),
    });
  }
