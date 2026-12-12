const mongoose = require("../operations-service/node_modules/mongoose");
require("../operations-service/node_modules/dotenv").config({
  path: require("node:path").join(__dirname, "../operations-service/.env"),
});

const catalogUri = process.env.CATALOG_MONGODB_URI || process.env.MONGODB_URI || "mongodb://127.0.0.1:27017/hotel_catalog";
const restaurantUri = process.env.RESTAURANT_MONGODB_URI || "mongodb://127.0.0.1:27017/hotel_restaurants";

const image = (id, width = 900) => `https://images.unsplash.com/${id}?auto=format&fit=crop&w=${width}&q=80`;

const RESTAURANT_IMAGES = [
  image("photo-1517248135467-4c7edcad34c4", 1400),
  image("photo-1514933651103-005eec06c04b", 1400),
  image("photo-1414235077428-338989a2e8c0", 1400),
  image("photo-1559339352-11d035aa65de", 1400),
  image("photo-1555396273-367ea4eb4db5", 1400),
  image("photo-1517248135467-4c7edcad34c4", 1400),
];

const DISH_IMAGES = {
  indian: image("photo-1585937421612-70a008356fbe"),
  curry: image("photo-1631452180519-c014fe946bc7"),
  biryani: image("photo-1565557623262-b51c2513a641"),
  grill: image("photo-1544025162-d76694265947"),
  fish: image("photo-1559737558-2f5a35f4523b"),
  seafood: image("photo-1559737558-2f5a35f4523b"),
  dosa: image("photo-1668236543090-82eba5ee5976"),
  vegetables: image("photo-1546069901-ba9599a7e63c"),
  dessert: image("photo-1488477181946-6428a0291777"),
  pastry: image("photo-1551024506-0bccd828d307"),
  coffee: image("photo-1509042239860-f550ce710b93"),
  noodles: image("photo-1569718212165-3a8278d5f624"),
  drinks: image("photo-1513558161293-cdaf765edfd7"),
};

const dish = (name, category, price, description, photo, dietaryTags = []) => ({
  name,
  category,
  price,
  description,
  image: photo,
  dietaryTags,
  isAvailable: true,
});

const MENUS = {
  coastal: [
    dish("Goan Fish Curry", "Coastal favourites", 680, "Fresh catch simmered with coconut, kokum, and a house-ground spice blend.", DISH_IMAGES.fish, ["gluten-free"]),
    dish("Prawn Xacuti", "Coastal favourites", 760, "Goan prawns in a rich roasted-coconut and aromatic spice curry.", DISH_IMAGES.seafood, ["contains shellfish"]),
    dish("Vegetable Cafreal", "Main course", 520, "Seasonal vegetables marinated with green herbs and pan-roasted spices.", DISH_IMAGES.vegetables, ["vegetarian", "vegan"]),
    dish("Steamed Basmati Rice", "Sides", 220, "Fragrant long-grain rice, steamed to order.", DISH_IMAGES.indian, ["vegan", "gluten-free"]),
    dish("Bebinca", "Desserts", 320, "Traditional layered Goan coconut and egg dessert.", DISH_IMAGES.pastry, ["contains dairy", "contains egg"]),
  ],
  rajasthan: [
    dish("Dal Baati Churma", "Rajasthani classics", 580, "Baked wheat baati served with slow-cooked lentils, ghee, and sweet churma.", DISH_IMAGES.indian, ["vegetarian"]),
    dish("Laal Maas", "Rajasthani classics", 780, "A bold, slow-cooked mutton curry with Mathania chilli.", DISH_IMAGES.curry, ["gluten-free"]),
    dish("Gatte Ki Sabzi", "Main course", 480, "Gram-flour dumplings in a spiced yogurt gravy.", DISH_IMAGES.curry, ["vegetarian"]),
    dish("Bajra Roti", "Sides", 180, "Pearl millet flatbread, served warm with cultured butter.", DISH_IMAGES.indian, ["vegetarian"]),
    dish("Ghevar with Rabri", "Desserts", 320, "Honeycomb-style Rajasthani sweet topped with thickened milk.", DISH_IMAGES.pastry, ["vegetarian", "contains dairy"]),
  ],
  kerala: [
    dish("Appam with Vegetable Stew", "Kerala favourites", 490, "Soft fermented rice hoppers with vegetables simmered in coconut milk.", DISH_IMAGES.vegetables, ["vegetarian", "gluten-free"]),
    dish("Kerala Fish Curry", "Kerala favourites", 680, "Fish cooked with tamarind, curry leaves, and coastal spices.", DISH_IMAGES.fish, ["gluten-free"]),
    dish("Malabar Prawn Curry", "Seafood", 760, "Prawns in a gently spiced coconut gravy.", DISH_IMAGES.seafood, ["contains shellfish", "gluten-free"]),
    dish("Vegetable Thali", "Thalis", 620, "A seasonal selection of Kerala vegetables, rice, pickles, and sides.", DISH_IMAGES.indian, ["vegetarian"]),
    dish("Palada Payasam", "Desserts", 280, "Slow-simmered rice ada pudding with milk and cardamom.", DISH_IMAGES.dessert, ["vegetarian", "contains dairy"]),
  ],
  bengal: [
    dish("Kosha Mangsho", "Bengali favourites", 760, "Slow-braised mutton with caramelized onions and Bengali garam masala.", DISH_IMAGES.curry),
    dish("Shorshe Maach", "Bengali favourites", 690, "Fresh fish in a mustard and green-chilli sauce.", DISH_IMAGES.fish, ["gluten-free"]),
    dish("Cholar Dal with Luchi", "Vegetarian mains", 440, "Bengal-style split chickpeas served with fluffy fried bread.", DISH_IMAGES.indian, ["vegetarian"]),
    dish("Steamed Gobindobhog Rice", "Sides", 220, "Aromatic short-grain rice, steamed and served warm.", DISH_IMAGES.indian, ["vegan", "gluten-free"]),
    dish("Mishti Doi", "Desserts", 240, "Traditional caramelized sweet yogurt, chilled.", DISH_IMAGES.dessert, ["vegetarian", "contains dairy"]),
  ],
  tamil: [
    dish("Chettinad Chicken", "South Indian favourites", 720, "Chicken simmered with pepper, curry leaves, and freshly ground Chettinad spices.", DISH_IMAGES.curry),
    dish("Ghee Roast Dosa", "South Indian favourites", 390, "Crisp rice-and-lentil crepe served with sambar and chutneys.", DISH_IMAGES.dosa, ["vegetarian", "gluten-free"]),
    dish("Milagu Rasam Rice", "Comfort bowls", 380, "Peppery tamarind rasam over steamed rice with a traditional tempering.", DISH_IMAGES.indian, ["vegan", "gluten-free"]),
    dish("Paneer Pepper Fry", "Vegetarian mains", 520, "Paneer tossed with black pepper, curry leaves, and shallots.", DISH_IMAGES.curry, ["vegetarian"]),
    dish("Filter Coffee Crème Brûlée", "Desserts", 290, "A house dessert inspired by South Indian filter coffee.", DISH_IMAGES.dessert, ["vegetarian", "contains dairy"]),
  ],
  coorg: [
    dish("Coorgi Pandi Curry", "Coorg favourites", 760, "Kodava-style pork curry with roasted spices and dark vinegar.", DISH_IMAGES.curry),
    dish("Akki Rotti with Coorgi Beans", "Coorg favourites", 480, "Rice flatbread served with seasonal local beans and coconut.", DISH_IMAGES.indian, ["vegetarian", "gluten-free"]),
    dish("Bamboo Shoot Curry", "Vegetarian mains", 520, "Seasonal bamboo shoots cooked with coconut and regional spices.", DISH_IMAGES.vegetables, ["vegan", "gluten-free"]),
    dish("Estate Vegetable Thali", "Thalis", 620, "A rotating selection of Coorg vegetables, rice, and house-made sides.", DISH_IMAGES.indian, ["vegetarian"]),
    dish("Coorg Arabica Affogato", "Desserts", 300, "Estate coffee poured over vanilla bean ice cream.", DISH_IMAGES.coffee, ["vegetarian", "contains dairy"]),
  ],
  himalayan: [
    dish("Himachali Siddu", "Himalayan favourites", 420, "Steamed wheat dumplings served with walnut and mint chutneys.", DISH_IMAGES.indian, ["vegetarian"]),
    dish("Chana Madra", "Himalayan favourites", 490, "Chickpeas simmered in a lightly spiced yogurt gravy.", DISH_IMAGES.curry, ["vegetarian"]),
    dish("Pahadi Grilled Trout", "From the grill", 780, "Local-style trout with mountain herbs and lemon.", DISH_IMAGES.fish, ["gluten-free"]),
    dish("Mountain Vegetable Pulao", "Main course", 480, "Basmati rice with seasonal vegetables and warming spices.", DISH_IMAGES.biryani, ["vegetarian"]),
    dish("Apple and Walnut Crumble", "Desserts", 320, "Warm local apples baked with oats and toasted walnuts.", DISH_IMAGES.dessert, ["vegetarian"]),
  ],
  mumbai: [
    dish("Bombay Pav Bhaji", "Mumbai favourites", 420, "Slow-cooked vegetables mashed with house pav-bhaji masala and toasted pav.", DISH_IMAGES.indian, ["vegetarian"]),
    dish("Vada Pav", "Mumbai favourites", 290, "Spiced potato fritter in a soft bun with dry garlic chutney.", DISH_IMAGES.grill, ["vegetarian"]),
    dish("Tandoori Paneer Tikka", "From the tandoor", 560, "Paneer marinated with yogurt and spices, charred in the tandoor.", DISH_IMAGES.grill, ["vegetarian"]),
    dish("Fragrant Chicken Biryani", "Main course", 680, "Layered basmati rice with spiced chicken and fried onions.", DISH_IMAGES.biryani),
    dish("Kulfi Falooda", "Desserts", 320, "Traditional pistachio kulfi with rose falooda and basil seeds.", DISH_IMAGES.dessert, ["vegetarian", "contains dairy"]),
  ],
  varanasi: [
    dish("Banarasi Kachori Sabzi", "Varanasi favourites", 390, "Crisp kachoris served with seasonal potato curry.", DISH_IMAGES.indian, ["vegetarian"]),
    dish("Banarasi Tamatar Chaat", "Street-food classics", 320, "A warming tomato chaat with ginger, spices, and crisp toppings.", DISH_IMAGES.curry, ["vegan"]),
    dish("Paneer Dum Biryani", "Main course", 580, "Fragrant rice layered with paneer, herbs, and slow-cooked spices.", DISH_IMAGES.biryani, ["vegetarian"]),
    dish("Seasonal Vegetable Thali", "Thalis", 620, "A generous selection of regional vegetarian dishes with rice and bread.", DISH_IMAGES.indian, ["vegetarian"]),
    dish("Malaiyo", "Desserts", 260, "A light seasonal saffron milk foam, served chilled.", DISH_IMAGES.dessert, ["vegetarian", "contains dairy"]),
  ],
  default: [
    dish("Paneer Tikka", "From the tandoor", 520, "Chargrilled paneer with peppers, yogurt, and house spices.", DISH_IMAGES.grill, ["vegetarian"]),
    dish("Butter Chicken", "North Indian favourites", 680, "Tandoor-roasted chicken in a gently spiced tomato and butter sauce.", DISH_IMAGES.curry),
    dish("Dal Makhani", "Vegetarian mains", 480, "Black lentils simmered overnight with tomato, cream, and spices.", DISH_IMAGES.indian, ["vegetarian"]),
    dish("Vegetable Biryani", "Main course", 520, "Basmati rice layered with seasonal vegetables and aromatic spices.", DISH_IMAGES.biryani, ["vegetarian"]),
    dish("Gulab Jamun", "Desserts", 240, "Warm milk-solid dumplings in cardamom syrup.", DISH_IMAGES.dessert, ["vegetarian", "contains dairy"]),
  ],
};

const SERVICE_MENU = [
  dish("Masala Dosa", "Breakfast", 280, "Crisp rice-and-lentil crepe filled with spiced potato, served with sambar and chutneys.", DISH_IMAGES.dosa, ["vegetarian"]),
  dish("Idli and Medu Vada", "Breakfast", 220, "Steamed rice cakes and a crisp lentil fritter served with coconut chutney and sambar.", DISH_IMAGES.indian, ["vegetarian", "gluten-free"]),
  dish("Seasonal Fruit and Yogurt Bowl", "Breakfast", 260, "Fresh seasonal fruit with house-set yogurt, honey, and toasted seeds.", DISH_IMAGES.vegetables, ["vegetarian", "contains dairy"]),
  dish("Crispy Vegetable Pakora", "Snacks", 240, "Seasonal vegetables dipped in spiced gram-flour batter and fried until crisp.", DISH_IMAGES.vegetables, ["vegetarian", "vegan"]),
  dish("Paneer Tikka", "Snacks", 360, "Yogurt-marinated paneer and peppers chargrilled with house spices.", DISH_IMAGES.grill, ["vegetarian", "contains dairy"]),
  dish("Chicken 65", "Snacks", 380, "Crisp chicken bites tossed with curry leaves, chilli, and a tangy spice blend.", DISH_IMAGES.grill),
  dish("Seasonal Vegetarian Thali", "Lunch", 480, "Rice, breads, lentils, seasonal vegetables, pickle, and a small dessert.", DISH_IMAGES.indian, ["vegetarian"]),
  dish("Chicken Dum Biryani", "Lunch", 560, "Fragrant basmati rice layered with spiced chicken, herbs, and fried onions.", DISH_IMAGES.biryani),
  dish("Paneer Butter Masala with Naan", "Lunch", 520, "Tandoor-finished paneer in a creamy tomato gravy, served with butter naan.", DISH_IMAGES.curry, ["vegetarian", "contains dairy"]),
  dish("Pepper Chicken Curry", "Dinner", 590, "Slow-cooked chicken with cracked pepper, curry leaves, and roasted spices.", DISH_IMAGES.curry),
  dish("Grilled Fish with Lemon Rice", "Dinner", 680, "Herb-marinated fish grilled to order with lemon rice and seasonal greens.", DISH_IMAGES.fish, ["gluten-free"]),
  dish("Vegetable Kadai with Jeera Rice", "Dinner", 460, "Seasonal vegetables in a toasted-spice tomato gravy with cumin rice.", DISH_IMAGES.vegetables, ["vegetarian"]),
  dish("Gulab Jamun", "Desserts", 180, "Warm milk-solid dumplings finished with cardamom syrup.", DISH_IMAGES.dessert, ["vegetarian", "contains dairy"]),
  dish("Chocolate Brownie", "Desserts", 240, "Warm chocolate brownie served with vanilla ice cream.", DISH_IMAGES.pastry, ["vegetarian", "contains dairy", "contains gluten"]),
  dish("Virgin Mint Mojito", "Mojitos", 220, "A refreshing non-alcoholic mix of mint, lime, soda, and crushed ice.", DISH_IMAGES.drinks, ["non-alcoholic"]),
  dish("Mango Mojito", "Mojitos", 260, "Ripe mango, mint, lime, and soda served over crushed ice.", DISH_IMAGES.drinks, ["non-alcoholic"]),
  dish("Berry Mojito", "Mojitos", 280, "Mixed berries muddled with mint and lime, topped with chilled soda.", DISH_IMAGES.drinks, ["non-alcoholic"]),
];

const REQUIRED_MENU_CATEGORIES = ["Breakfast", "Snacks", "Lunch", "Dinner", "Desserts", "Mojitos"];

function mergeMenuItems(existingItems, seededItems) {
  let changed = false;
  const seededByName = new Map(seededItems.map((item) => [item.name.trim().toLowerCase(), item]));
  const menuItems = (Array.isArray(existingItems) ? existingItems : [])
    .filter((item) => item && typeof item === "object" && !Array.isArray(item))
    .map((item) => {
      if (!item._id) changed = true;
      const seedItem = seededByName.get(String(item.name || "").trim().toLowerCase());
      const itemImage = item.image || seedItem?.image || DISH_IMAGES.indian;
      if (!item.image) changed = true;
      const isAvailable = typeof item.isAvailable === "boolean" ? item.isAvailable : true;
      if (typeof item.isAvailable !== "boolean") changed = true;
      return {
        ...item,
        _id: item._id || new mongoose.Types.ObjectId(),
        image: itemImage,
        isAvailable,
      };
    });
  const names = new Set(menuItems.map((item) => String(item.name || "").trim().toLowerCase()));

  for (const item of seededItems) {
    const name = item.name.trim().toLowerCase();
    if (names.has(name)) continue;
    menuItems.push({ ...item, _id: new mongoose.Types.ObjectId() });
    names.add(name);
    changed = true;
  }

  return { menuItems, changed };
}

const PROFILES = {
  "palm-house": { name: "Palm & Pepper", cuisine: ["Goan", "Coastal", "Seafood"], menu: "coastal", image: 3, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹180–₹780 per dish" },
  "haveli": { name: "Rang Mahal Kitchen", cuisine: ["Rajasthani", "North Indian"], menu: "rajasthan", image: 2, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹180–₹780 per dish" },
  "lakehouse": { name: "Pichola Terrace Dining", cuisine: ["Rajasthani", "Indian"], menu: "rajasthan", image: 0, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹180–₹780 per dish" },
  "monsoon-grove": { name: "Cardamom Leaf", cuisine: ["Kerala", "South Indian"], menu: "kerala", image: 5, hours: "Daily · 7:00 AM–10:00 PM", priceRange: "₹220–₹760 per dish" },
  "bluewater-cove": { name: "Reef & Palm", cuisine: ["Andaman", "Coastal", "Seafood"], menu: "coastal", image: 3, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹180–₹780 per dish" },
  "amber-courtyard": { name: "Sunehri Courtyard Kitchen", cuisine: ["Rajasthani", "Marwari"], menu: "rajasthan", image: 2, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹180–₹780 per dish" },
  "harborlight-house": { name: "Harbor & Spice", cuisine: ["Kerala", "Coastal"], menu: "kerala", image: 1, hours: "Daily · 7:00 AM–10:00 PM", priceRange: "₹220–₹760 per dish" },
  "brijrama-palace": { name: "Darbhanga Ghat Dining Room", cuisine: ["Banarasi", "North Indian"], menu: "varanasi", image: 2, hours: "Daily · 7:00 AM–10:00 PM", priceRange: "₹260–₹620 per dish" },
  "evolve-back-coorg": { name: "Peppervine Estate Kitchen", cuisine: ["Kodava", "Coorg", "South Indian"], menu: "coorg", image: 5, hours: "Daily · 7:00 AM–10:00 PM", priceRange: "₹300–₹760 per dish" },
  "kumarakom-lake-resort": { name: "Vembanad Lakeside Table", cuisine: ["Kerala", "Seafood"], menu: "kerala", image: 3, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹220–₹760 per dish" },
  "the-leela-palace-bengaluru": { name: "Cedar & Curry Leaf", cuisine: ["Karnataka", "South Indian"], menu: "tamil", image: 0, hours: "Daily · 6:30 AM–10:30 PM", priceRange: "₹290–₹720 per dish" },
  "umaid-bhawan-palace": { name: "Marwar Pavilion", cuisine: ["Rajasthani", "North Indian"], menu: "rajasthan", image: 2, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹180–₹780 per dish" },
  "wildflower-hall-shimla": { name: "Cedar & Snow Dining Room", cuisine: ["Himachali", "Himalayan"], menu: "himalayan", image: 4, hours: "Daily · 7:00 AM–10:00 PM", priceRange: "₹320–₹780 per dish" },
  "itc-grand-chola": { name: "Madras Pavilion Kitchen", cuisine: ["Tamil", "South Indian"], menu: "tamil", image: 0, hours: "Daily · 6:30 AM–10:30 PM", priceRange: "₹290–₹720 per dish" },
  "taj-mahal-palace": { name: "Apollo Bunder Dining Room", cuisine: ["Maharashtrian", "Indian"], menu: "mumbai", image: 2, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹290–₹680 per dish" },
  "itc-royal-bengal": { name: "Sonargaon Table", cuisine: ["Bengali", "Indian"], menu: "bengal", image: 2, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹220–₹760 per dish" },
  "itc-sonar-kolkata": { name: "Eden Pavilion", cuisine: ["Bengali", "Indian"], menu: "bengal", image: 1, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹220–₹760 per dish" },
  "hyatt-regency-kolkata": { name: "Waterside Kitchen", cuisine: ["Bengali", "Indian", "International"], menu: "bengal", image: 0, hours: "Daily · 6:30 AM–10:30 PM", priceRange: "₹220–₹760 per dish" },
  "oberoi-grand-kolkata": { name: "Esplanade Dining Room", cuisine: ["Bengali", "Indian"], menu: "bengal", image: 2, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹220–₹760 per dish" },
  "taj-bengal-kolkata": { name: "The Bengal Verandah", cuisine: ["Bengali", "Indian"], menu: "bengal", image: 4, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹220–₹760 per dish" },
  "the-lalit-great-eastern": { name: "Heritage Table", cuisine: ["Bengali", "Indian"], menu: "bengal", image: 1, hours: "Daily · 6:30 AM–10:30 PM", priceRange: "₹220–₹760 per dish" },
  "hotel": { name: "Bengal Table", cuisine: ["Bengali", "Indian"], menu: "bengal", image: 1, hours: "Daily · 7:00 AM–10:00 PM", priceRange: "₹220–₹760 per dish" },
  "jw-marriot": { name: "JW Garden Kitchen", cuisine: ["Bengali", "Indian", "International"], menu: "bengal", image: 0, hours: "Daily · 6:30 AM–10:30 PM", priceRange: "₹220–₹760 per dish" },
  "oberoi-udaivilas": { name: "Udaipur Courtyard Kitchen", cuisine: ["Rajasthani", "Indian"], menu: "rajasthan", image: 2, hours: "Daily · 7:00 AM–10:30 PM", priceRange: "₹180–₹780 per dish" },
};

function fallbackProfile(hotel) {
  const hash = [...hotel.slug].reduce((value, character) => value + character.charCodeAt(0), 0);
  return {
    name: "The Garden Dining Room",
    cuisine: ["Indian", "Regional"],
    menu: "default",
    image: hash % RESTAURANT_IMAGES.length,
    hours: "Daily · 7:00 AM–10:00 PM",
    priceRange: "₹240–₹680 per dish",
  };
}

async function seedRestaurants() {
  const catalog = await mongoose.createConnection(catalogUri, { serverSelectionTimeoutMS: 8000 }).asPromise();
  const restaurants = await mongoose.createConnection(restaurantUri, { serverSelectionTimeoutMS: 8000 }).asPromise();

  try {
    const hotels = await catalog.collection("hotels")
      .find({ isActive: { $ne: false } }, { projection: { slug: 1, name: 1, city: 1, location: 1 } })
      .sort({ slug: 1 })
      .toArray();
    if (!hotels.length) throw new Error("No hotels found in hotel_catalog.");

    const collection = restaurants.collection("restaurants");
    let inserted = 0;
    let alreadyPresent = 0;

    for (const hotel of hotels) {
      if (!hotel.slug) throw new Error(`Hotel ${hotel.name || hotel._id} has no slug; cannot link a restaurant.`);
      const profile = PROFILES[hotel.slug] || fallbackProfile(hotel);
      const menu = MENUS[profile.menu] || MENUS.default;
      const seededMenu = [...menu, ...SERVICE_MENU];
      const document = {
        hotelId: hotel.slug,
        name: profile.name,
        description: `Sample ${profile.cuisine.join(" and ")} dining concept for ${hotel.name}. Confirm restaurant details, hours, and prices with the property before publishing.`,
        cuisine: profile.cuisine,
        address: hotel.location || `${hotel.name}, ${hotel.city}`,
        phone: "",
        openingHours: profile.hours,
        priceRange: profile.priceRange,
        image: RESTAURANT_IMAGES[profile.image],
        isActive: true,
        menuItems: [],
      };
      const existingRestaurants = await collection.find({ hotelId: hotel.slug, isActive: true }).toArray();
      if (existingRestaurants.length) {
        for (const existing of existingRestaurants) {
          const merged = mergeMenuItems(existing.menuItems, seededMenu);
          const updates = {};
          if (merged.changed) updates.menuItems = merged.menuItems;
          if (!existing.image) updates.image = document.image;
          if (Object.keys(updates).length) {
            updates.updatedAt = new Date();
            await collection.updateOne({ _id: existing._id }, { $set: updates });
          }
        }
        alreadyPresent++;
      } else {
        const merged = mergeMenuItems([], seededMenu);
        await collection.insertOne({
          ...document,
          menuItems: merged.menuItems,
          createdAt: new Date(),
          updatedAt: new Date(),
        });
        inserted++;
      }
    }

    const seededRows = await collection.find({
      hotelId: { $in: hotels.map((hotel) => hotel.slug) },
      isActive: true,
    }, { projection: { hotelId: 1, name: 1, image: 1, menuItems: 1 } }).toArray();
    const activeHotels = new Set(seededRows.map((restaurant) => restaurant.hotelId));
    const missingHotels = hotels.filter((hotel) => !activeHotels.has(hotel.slug)).map((hotel) => hotel.slug);
    const incompleteRestaurants = seededRows.filter((restaurant) =>
      !restaurant.image || !restaurant.menuItems?.length ||
      restaurant.menuItems.some((item) => !item.image || !item._id) ||
      REQUIRED_MENU_CATEGORIES.some((category) => !restaurant.menuItems.some((item) => item.category === category)),
    );
    const menuItemCount = seededRows.reduce((total, restaurant) => total + (restaurant.menuItems?.length || 0), 0);
    if (missingHotels.length || incompleteRestaurants.length) {
      const incompleteNames = incompleteRestaurants.map((restaurant) => `${restaurant.hotelId}/${restaurant.name || "unnamed"}`);
      throw new Error(`Seed verification failed. Missing hotels: ${missingHotels.join(", ") || "none"}. Incomplete restaurants: ${incompleteNames.join(", ") || "none"}.`);
    }
    console.log(JSON.stringify({
      activeHotels: hotels.length,
      restaurantsWithImages: seededRows.filter((restaurant) => Boolean(restaurant.image)).length,
      inserted,
      alreadyPresent,
      menuItemCount,
      menuItemsWithImages: menuItemCount,
      restaurantCount: seededRows.length,
      requiredCategories: REQUIRED_MENU_CATEGORIES,
    }, null, 2));
  } finally {
    await Promise.all([catalog.close(), restaurants.close()]);
  }
}

seedRestaurants().catch((error) => {
  console.error("[Restaurant Seeder] failed", error);
  process.exitCode = 1;
});
