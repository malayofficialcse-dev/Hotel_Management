import { PINECONE_CONFIG, type PineconeMatch, type PineconeRecord } from "../config/pinecone.config.js";
import { localVectorStore } from "./local-vector-store.js";
import { generateEmbedding } from "./embedding.service.js";

export class PineconeCloudClient {
  private apiKey: string;
  private host: string;
  private catalogSynced = false;

  constructor() {
    this.apiKey = PINECONE_CONFIG.API_KEY;
    this.host = PINECONE_CONFIG.HOST.replace(/\/$/, "");
  }

  isConfigured(): boolean {
    return Boolean(this.apiKey && this.host);
  }

  setCatalogSynced(synced: boolean): void { this.catalogSynced = synced; }

  async upsert(records: PineconeRecord[]): Promise<boolean> {
    if (!this.isConfigured()) return false;
    const url = `${this.host}/vectors/upsert`;
    const res = await fetch(url, {
      method: "POST",
      headers: {
        "Api-Key": this.apiKey,
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ vectors: records }),
    });
    return res.ok;
  }

  async delete(ids: string[]): Promise<boolean> {
    if (!this.isConfigured() || ids.length === 0) return true;
    const res = await fetch(`${this.host}/vectors/delete`, {
      method: "POST",
      headers: { "Api-Key": this.apiKey, "Content-Type": "application/json" },
      body: JSON.stringify({ ids }),
    });
    return res.ok;
  }

  async query(
    vector: number[],
    topK = 4,
    filter?: Record<string, unknown>
  ): Promise<PineconeMatch[]> {
    if (!this.isConfigured() || !this.catalogSynced) {
      return localVectorStore.query(vector, topK, filter);
    }

    try {
      const url = `${this.host}/query`;
      const res = await fetch(url, {
        method: "POST",
        headers: {
          "Api-Key": this.apiKey,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({
          vector,
          topK,
          includeMetadata: true,
          filter,
        }),
      });

      if (!res.ok) {
        console.warn(`[Pinecone Client] HTTP ${res.status}, falling back to local vector store`);
        return localVectorStore.query(vector, topK, filter);
      }

      const data = (await res.json()) as { matches?: PineconeMatch[] };
      return data.matches || [];
    } catch (err) {
      console.warn("[Pinecone Client] Connection error, using local vector store fallback:", err);
      return localVectorStore.query(vector, topK, filter);
    }
  }
}

export const pineconeClient = new PineconeCloudClient();

export async function searchHotelCatalogVectors(
  query: string,
  options: {
    topK?: number;
    city?: string;
    maxPrice?: number;
    category?: string;
    amenities?: string[];
  } = {}
): Promise<PineconeMatch[]> {
  const queryVector = await generateEmbedding(query);

  const filter: Record<string, any> = {};
  if (options.city && options.city.toLowerCase() !== "all") {
    filter.city = options.city;
  }
  if (options.maxPrice && options.maxPrice > 0) {
    filter.price = { $lte: options.maxPrice };
  }
  if (options.category && options.category.toLowerCase() !== "all") {
    filter.category = options.category;
  }

  if (localVectorStore.size() === 0) return [];
  const matches = await pineconeClient.query(queryVector, 50, Object.keys(filter).length ? filter : undefined);
  const terms = query.toLowerCase().match(/[\p{L}\p{N}]+/gu) || [];
  const normalize = (value: string) => value.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
  const scored = matches.filter((match) => (options.amenities || []).every((amenity) => {
    const requested = normalize(amenity);
    const text = normalize([match.metadata.features || [], match.metadata.tag || "", match.metadata.description || ""].flat().join(" "));
    if (requested === "beachfront") return /beach|coast|shore|sea access/.test(text);
    if (requested === "pool") return /pool/.test(text);
    if (requested === "private pool") return /private pool|private plunge pool/.test(text);
    if (requested === "quiet") return /quiet|peaceful|calm|serene/.test(text);
    if (requested === "spa") return /spa|wellness|massage|ayurvedic/.test(text);
    if (requested === "breakfast") return /breakfast/.test(text);
    if (requested === "wifi") return /wifi|wi fi|internet/.test(text);
    if (requested === "lake view") return /lake view|lakefront|waterfront/.test(text);
    if (requested === "sea view") return /sea view|ocean view|sea facing|oceanfront/.test(text);
    if (requested === "mountain view") return /mountain view|hill view|mountain/.test(text);
    if (requested === "family friendly") return /family|children|kids/.test(text);
    if (requested === "romantic") return /romantic|honeymoon|couple/.test(text);
    return text.includes(requested);
  })).map((match) => {
    const metadata = match.metadata;
    const text = [metadata.name, metadata.city, metadata.location, metadata.category, metadata.tag, metadata.description, ...(metadata.features || [])].join(" ").toLowerCase();
    const lexical = terms.length ? terms.filter((term) => text.includes(term)).length / terms.length : 0;
    return { ...match, score: match.score * 0.7 + lexical * 0.3 };
  }).sort((first, second) => second.score - first.score);
  return scored.slice(0, options.topK || 4);
}
