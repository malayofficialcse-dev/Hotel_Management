import { generateEmbedding, cosineSimilarity } from "./embedding.service.js";
import type { PineconeMatch, PineconeRecord } from "../config/pinecone.config.js";
import type { CatalogHotel } from "./catalog-data.js";

class LocalVectorDatabase {
  private records: PineconeRecord[] = [];
  private initialized = false;

  async init(): Promise<void> {
    // Hotel records are populated only from the live Operations Service catalog.
    this.initialized = true;
  }

  async query(queryVector: number[], topK = 4, filter?: Record<string, any>): Promise<PineconeMatch[]> {
    await this.init();
    let candidates = this.records;
    if (filter) {
      candidates = candidates.filter((record) => {
        const metadata = record.metadata;
        if (filter.city && filter.city !== "All" && metadata.city.toLowerCase() !== String(filter.city).toLowerCase()) return false;
        if (filter.category && filter.category !== "All" && metadata.category.toLowerCase() !== String(filter.category).toLowerCase()) return false;
        if (filter.price && typeof filter.price === "object") {
          if (filter.price.$lte !== undefined && metadata.price > filter.price.$lte) return false;
          if (filter.price.$gte !== undefined && metadata.price < filter.price.$gte) return false;
        }
        return true;
      });
    }
    return candidates
      .map((record) => ({ id: record.id, score: cosineSimilarity(queryVector, record.values), metadata: record.metadata }))
      .sort((a, b) => b.score - a.score)
      .slice(0, topK);
  }

  getRecords(): PineconeRecord[] { return this.records; }

  load(records: PineconeRecord[]): void {
    this.records = records;
    this.initialized = true;
  }

  async replaceHotels(hotels: CatalogHotel[]): Promise<PineconeRecord[]> {
    const records: PineconeRecord[] = [];
    for (const hotel of hotels) {
      const text = [hotel.name, hotel.city, hotel.location, hotel.category, hotel.tag, hotel.description, hotel.features.join(" ")].join(" ");
      records.push({
        id: `hotel_${hotel.id}`,
        values: await generateEmbedding(text),
        metadata: {
          id: hotel.id, name: hotel.name, city: hotel.city, location: hotel.location,
          price: hotel.price, rating: Number(hotel.rating) || 0, reviews: hotel.reviews,
          category: hotel.category, tag: hotel.tag, features: hotel.features,
          description: hotel.description, image: hotel.image, offer: hotel.offer,
        },
      });
    }
    this.load(records);
    return records;
  }

  size(): number { return this.records.length; }
}

export const localVectorStore = new LocalVectorDatabase();
