/** Shape of a hotel row synchronized from the live Operations Service catalog. */
export interface CatalogHotel {
  id: string;
  name: string;
  city: string;
  location: string;
  image: string;
  price: number;
  rating: string;
  reviews: number;
  description: string;
  tag: string;
  features: string[];
  offer: string;
  category: string;
}
