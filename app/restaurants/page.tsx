import { RestaurantsDirectory } from "@/components/restaurants-directory";

export default async function RestaurantsPage({
  searchParams,
}: {
  searchParams: Promise<{ hotel?: string }>;
}) {
  const { hotel } = await searchParams;
  return <RestaurantsDirectory initialHotelId={hotel || ""} />;
}
