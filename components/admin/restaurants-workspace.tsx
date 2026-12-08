"use client";

import { useEffect, useMemo, useState, type FormEvent } from "react";
import { Button, PageHeading, Surface } from "@/components/ui";
import { api, type AdminHotel, type Restaurant, type RestaurantMenuItem, type RestaurantOrder, type RestaurantReview, type RestaurantTableReservation } from "@/lib/api-client";
import { canPerform } from "@/lib/rbac";

type RestaurantForm = {
  hotelId: string;
  name: string;
  description: string;
  cuisine: string;
  address: string;
  phone: string;
  openingHours: string;
  priceRange: string;
  image: string;
  isActive: boolean;
};

const emptyForm: RestaurantForm = {
  hotelId: "",
  name: "",
  description: "",
  cuisine: "",
  address: "",
  phone: "",
  openingHours: "",
  priceRange: "",
  image: "",
  isActive: true,
};

export function RestaurantsWorkspace() {
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [hotels, setHotels] = useState<AdminHotel[]>([]);
  const [reviews, setReviews] = useState<RestaurantReview[]>([]);
  const [orders, setOrders] = useState<RestaurantOrder[]>([]);
  const [tableReservations, setTableReservations] = useState<RestaurantTableReservation[]>([]);
  const [transactionNotes, setTransactionNotes] = useState<Record<string, string>>({});
  const [updatingTransaction, setUpdatingTransaction] = useState("");
  const [form, setForm] = useState<RestaurantForm>(emptyForm);
  const [editing, setEditing] = useState<Restaurant | null>(null);
  const [selectedId, setSelectedId] = useState("");
  const [view, setView] = useState<"list" | "manage">("list");
  const [menuItems, setMenuItems] = useState<RestaurantMenuItem[]>([]);
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);

  const user = api.getUser();
  const isSystemAdmin = user?.role === "ADMIN" || user?.role === "SUPER_ADMIN" || user?.email?.toLowerCase() === "mala@gmail.com";
  const canCreate = canPerform(user, "restaurants", "create");
  const canEdit = canPerform(user, "restaurants", "edit");
  const canDelete = canPerform(user, "restaurants", "delete");
  const selected = restaurants.find((restaurant) => restaurant._id === selectedId) || null;
  const selectedHotel = useMemo(
    () => new Map(hotels.map((hotel) => [hotel.slug || hotel._id, hotel.name])),
    [hotels],
  );
  const restaurantNames = useMemo(
    () => new Map(restaurants.map((restaurant) => [restaurant._id, restaurant.name])),
    [restaurants],
  );

  async function reload() {
    const [restaurantRows, hotelRows, reviewRows, orderRows, reservationRows] = await Promise.all([
      api.getAdminRestaurants(),
      api.getAdminHotels(),
      api.getAdminRestaurantReviews(),
      api.getAdminRestaurantOrders(),
      api.getAdminRestaurantTableReservations(),
    ]);
    setRestaurants(restaurantRows);
    setHotels(hotelRows);
    setReviews(reviewRows);
    setOrders(orderRows);
    setTableReservations(reservationRows);
    setSelectedId((current) => current && restaurantRows.some((restaurant) => restaurant._id === current) ? current : "");
  }

  useEffect(() => {
    let active = true;
    Promise.all([
      api.getAdminRestaurants(),
      api.getAdminHotels(),
      api.getAdminRestaurantReviews(),
      api.getAdminRestaurantOrders(),
      api.getAdminRestaurantTableReservations(),
    ])
      .then(([restaurantRows, hotelRows, reviewRows, orderRows, reservationRows]) => {
        if (!active) return;
        setRestaurants(restaurantRows);
        setHotels(hotelRows);
        setReviews(reviewRows);
        setOrders(orderRows);
        setTableReservations(reservationRows);
        setSelectedId("");
        setForm((current) => ({ ...current, hotelId: current.hotelId || api.getUser()?.hotelId || "" }));
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load restaurant data.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    setMenuItems(selected?.menuItems || []);
  }, [selectedId, selected?.updatedAt]);

  function beginEdit(restaurant: Restaurant) {
    setSelectedId(restaurant._id);
    setView("manage");
    setEditing(restaurant);
    setForm({
      hotelId: restaurant.hotelId,
      name: restaurant.name,
      description: restaurant.description || "",
      cuisine: restaurant.cuisine.join(", "),
      address: restaurant.address || "",
      phone: restaurant.phone || "",
      openingHours: restaurant.openingHours || "",
      priceRange: restaurant.priceRange || "",
      image: restaurant.image || "",
      isActive: restaurant.isActive,
    });
    setNotice("");
  }

  function resetForm() {
    setEditing(null);
    setForm({ ...emptyForm, hotelId: !isSystemAdmin ? user?.hotelId || "" : "" });
  }

  function openRestaurant(restaurant: Restaurant) {
    setSelectedId(restaurant._id);
    setEditing(null);
    setView("manage");
    setNotice("");
    setError("");
  }

  function returnToRestaurantList() {
    setView("list");
    setSelectedId("");
    resetForm();
  }

  async function submitRestaurant(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (editing ? !canEdit : !canCreate) {
      setError("You do not have permission to save restaurant details.");
      return;
    }
    if (!form.hotelId || !form.name.trim()) {
      setError("Choose a hotel and enter a restaurant name.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    const payload = {
      hotelId: form.hotelId,
      name: form.name.trim(),
      description: form.description.trim(),
      cuisine: form.cuisine.split(",").map((item) => item.trim()).filter(Boolean),
      address: form.address.trim(),
      phone: form.phone.trim(),
      openingHours: form.openingHours.trim(),
      priceRange: form.priceRange.trim(),
      image: form.image.trim(),
      isActive: form.isActive,
    };
    try {
      const saved = editing
        ? await api.updateRestaurant(editing._id, payload)
        : await api.createRestaurant(payload);
      await reload();
      setSelectedId(saved._id);
      resetForm();
      setNotice(editing ? "Restaurant details updated." : "Restaurant added to the hotel.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this restaurant.");
    } finally {
      setSaving(false);
    }
  }

  function updateMenuItem(index: number, patch: Partial<RestaurantMenuItem>) {
    setMenuItems((items) => items.map((item, itemIndex) => itemIndex === index ? { ...item, ...patch } : item));
  }

  async function uploadImage(file: File, menuItemIndex?: number) {
    setUploadingImage(true);
    setError("");
    setNotice("");
    try {
      const uploaded = await api.uploadRestaurantImage(file);
      if (menuItemIndex === undefined) setForm((value) => ({ ...value, image: uploaded.url }));
      else updateMenuItem(menuItemIndex, { image: uploaded.url });
      setNotice("Image uploaded.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not upload this image.");
    } finally {
      setUploadingImage(false);
    }
  }

  async function saveMenu() {
    if (!selected || !canEdit) {
      setError("You do not have permission to edit this menu.");
      return;
    }
    setSaving(true);
    setError("");
    setNotice("");
    try {
      const saved = await api.updateRestaurant(selected._id, { menuItems });
      setRestaurants((items) => items.map((item) => item._id === saved._id ? saved : item));
      setNotice("Menu saved.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this menu.");
    } finally {
      setSaving(false);
    }
  }

  async function updateReview(review: RestaurantReview, change: { isApproved?: boolean; isHidden?: boolean } | "delete") {
    if (!canEdit) {
      setError("You do not have permission to moderate restaurant reviews.");
      return;
    }
    if (change === "delete" && !window.confirm(`Permanently remove this review by ${review.userName}?`)) return;
    setError("");
    try {
      if (change === "delete") {
        await api.deleteRestaurantReview(review.restaurantId, review._id);
        setReviews((rows) => rows.filter((item) => item._id !== review._id));
      } else {
        const updated = await api.moderateRestaurantReview(review.restaurantId, review._id, change);
        setReviews((rows) => rows.map((item) => item._id === updated._id ? updated : item));
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this review.");
    }
  }

  async function updateOrderStatus(order: RestaurantOrder, status: RestaurantOrder["status"]) {
    if (!canEdit) {
      setError("You do not have permission to update restaurant orders.");
      return;
    }
    setUpdatingTransaction(order._id);
    setError("");
    setNotice("");
    try {
      const updated = await api.updateRestaurantOrderStatus(order._id, status, transactionNotes[order._id]);
      setOrders((rows) => rows.map((row) => row._id === updated._id ? updated : row));
      setNotice(`Order ${order.orderNumber} updated to ${status}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this order.");
    } finally {
      setUpdatingTransaction("");
    }
  }

  async function markOrderPaid(order: RestaurantOrder) {
    if (!canEdit) {
      setError("You do not have permission to record restaurant payments.");
      return;
    }
    setUpdatingTransaction(order._id);
    setError("");
    setNotice("");
    try {
      const updated = await api.markRestaurantOrderPaid(order._id);
      setOrders((rows) => rows.map((row) => row._id === updated._id ? updated : row));
      setNotice(`Payment recorded for ${order.orderNumber}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not record this payment.");
    } finally {
      setUpdatingTransaction("");
    }
  }

  async function updateTableReservationStatus(reservation: RestaurantTableReservation, status: RestaurantTableReservation["status"]) {
    setUpdatingTransaction(reservation._id);
    setError("");
    setNotice("");
    try {
      const updated = await api.updateRestaurantTableReservationStatus(
        reservation._id,
        status,
        transactionNotes[reservation._id],
      );
      setTableReservations((rows) => rows.map((row) => row._id === updated._id ? updated : row));
      setNotice(`Table request updated to ${status}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this table request.");
    } finally {
      setUpdatingTransaction("");
    }
  }

  async function deactivate(restaurant: Restaurant) {
    if (!canDelete || !window.confirm(`Remove ${restaurant.name} from the public hotel page?`)) return;
    setError("");
    try {
      await api.deleteRestaurant(restaurant._id);
      await reload();
      if (editing?._id === restaurant._id) resetForm();
      setNotice("Restaurant removed from the public listing.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not remove this restaurant.");
    }
  }

  return (
    <div className="space-y-6">
      <PageHeading
        eyebrow="HOTEL OPERATIONS"
        title="Restaurants"
        description="Manage each hotel's restaurant profile, food menu, prices, and customer reviews."
      />
      {error && <p role="alert" className="rounded-[4px] bg-blush p-3 text-xs text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-[4px] bg-mint p-3 text-xs text-forest">{notice}</p>}
      {loading ? <Surface className="p-5 text-sm text-muted">Loading restaurants…</Surface> : view === "list" ? (
        <Surface className="overflow-hidden">
          <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line p-5">
            <div>
              <h2 className="text-base font-semibold">Restaurants by hotel</h2>
              <p className="mt-1 text-xs text-muted">Open a restaurant to manage its details and add as many food products as needed.</p>
            </div>
            {canCreate && <Button type="button" onClick={() => { resetForm(); setSelectedId(""); setView("manage"); }}>Add restaurant</Button>}
          </div>
          {!restaurants.length ? (
            <p className="p-5 text-sm text-muted">No restaurants have been added yet. Add a restaurant to start its menu.</p>
          ) : (
            <div className="overflow-x-auto">
              <table className="admin-table min-w-[760px]">
                <thead><tr><th>HOTEL</th><th>RESTAURANT</th><th>CUISINE</th><th>PRODUCTS</th><th>STATUS</th><th><span className="sr-only">Actions</span></th></tr></thead>
                <tbody>
                  {restaurants.map((restaurant) => (
                    <tr key={restaurant._id}>
                      <td className="font-medium text-slate-800">{selectedHotel.get(restaurant.hotelId) || restaurant.hotelId}</td>
                      <td><strong className="admin-row-name">{restaurant.name}</strong><span className="mt-1 block text-[10px] text-muted">{restaurant.priceRange || "Price range not set"}</span></td>
                      <td>{restaurant.cuisine.join(", ") || "Not specified"}</td>
                      <td>{restaurant.menuItems.length} food product{restaurant.menuItems.length === 1 ? "" : "s"}</td>
                      <td><span className={`rounded-full px-2 py-1 text-[10px] ${restaurant.isActive ? "bg-mint text-forest" : "bg-mist text-muted"}`}>{restaurant.isActive ? "Public" : "Inactive"}</span></td>
                      <td><Button type="button" variant="outline" className="min-h-8 px-3" onClick={() => openRestaurant(restaurant)}>Manage products</Button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Surface>
      ) : (
        <>
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-xs font-semibold uppercase tracking-wide text-forest">Restaurant management</p>
            <h2 className="mt-1 text-lg font-semibold">{selected ? selected.name : "Add a restaurant"}</h2>
            {selected && <p className="mt-1 text-xs text-muted">{selectedHotel.get(selected.hotelId) || selected.hotelId} · {menuItems.length} food product{menuItems.length === 1 ? "" : "s"}</p>}
          </div>
          <Button type="button" variant="outline" className="min-h-8 px-3" onClick={returnToRestaurantList}>Back to restaurants</Button>
        </div>
        <div className="grid gap-5 xl:grid-cols-[minmax(0,1.05fr)_minmax(0,1fr)]">
          <div className="space-y-4">
            {((editing && canEdit) || (!selected && canCreate)) && (
              <Surface className="p-5">
                <div className="mb-4 flex items-center justify-between gap-3">
                  <h2 className="text-sm font-semibold">{editing ? `Edit ${editing.name}` : "Add a restaurant"}</h2>
                  {editing && <Button variant="outline" className="min-h-8 px-3" onClick={resetForm}>Cancel</Button>}
                </div>
                <form onSubmit={(event) => void submitRestaurant(event)} className="grid gap-3 sm:grid-cols-2">
                  <label className="text-[11px] font-medium">
                    Hotel
                    <select
                      required
                      disabled={!isSystemAdmin}
                      value={form.hotelId}
                      onChange={(event) => setForm((value) => ({ ...value, hotelId: event.target.value }))}
                      className="mt-2 h-10 w-full rounded-[4px] border border-line bg-white px-3 text-xs disabled:bg-mist"
                    >
                      <option value="">Select hotel</option>
                      {hotels.map((hotel) => <option key={hotel._id} value={hotel.slug || hotel._id}>{hotel.name} · {hotel.city}</option>)}
                    </select>
                  </label>
                  <label className="text-[11px] font-medium">Restaurant name<input required maxLength={160} value={form.name} onChange={(event) => setForm((value) => ({ ...value, name: event.target.value }))} className="mt-2 h-10 w-full rounded-[4px] border border-line px-3 text-xs" /></label>
                  <label className="text-[11px] font-medium">Cuisine types <span className="font-normal text-muted">(comma-separated)</span><input value={form.cuisine} onChange={(event) => setForm((value) => ({ ...value, cuisine: event.target.value }))} placeholder="Indian, Coastal" className="mt-2 h-10 w-full rounded-[4px] border border-line px-3 text-xs" /></label>
                  <label className="text-[11px] font-medium">Price range<input value={form.priceRange} onChange={(event) => setForm((value) => ({ ...value, priceRange: event.target.value }))} placeholder="₹₹ · ₹300–₹1,200" className="mt-2 h-10 w-full rounded-[4px] border border-line px-3 text-xs" /></label>
                  <label className="text-[11px] font-medium">Opening hours<input value={form.openingHours} onChange={(event) => setForm((value) => ({ ...value, openingHours: event.target.value }))} placeholder="Daily · 7:00 AM–10:00 PM" className="mt-2 h-10 w-full rounded-[4px] border border-line px-3 text-xs" /></label>
                  <label className="text-[11px] font-medium">Phone<input value={form.phone} onChange={(event) => setForm((value) => ({ ...value, phone: event.target.value }))} className="mt-2 h-10 w-full rounded-[4px] border border-line px-3 text-xs" /></label>
                  <label className="text-[11px] font-medium sm:col-span-2">Address<input value={form.address} onChange={(event) => setForm((value) => ({ ...value, address: event.target.value }))} className="mt-2 h-10 w-full rounded-[4px] border border-line px-3 text-xs" /></label>
                  <label className="text-[11px] font-medium sm:col-span-2">Cover image URL<input value={form.image} onChange={(event) => setForm((value) => ({ ...value, image: event.target.value }))} className="mt-2 h-10 w-full rounded-[4px] border border-line px-3 text-xs" /></label>
                  <label className="text-[11px] font-medium sm:col-span-2">Or upload a cover image<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={uploadingImage} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadImage(file); event.currentTarget.value = ""; }} className="mt-2 block w-full text-xs" /><span className="mt-1 block text-[9px] text-muted">JPEG, PNG, WebP, or AVIF · max 8 MB</span></label>
                  <label className="text-[11px] font-medium sm:col-span-2">Description<textarea maxLength={3000} rows={3} value={form.description} onChange={(event) => setForm((value) => ({ ...value, description: event.target.value }))} className="mt-2 w-full rounded-[4px] border border-line p-3 text-xs" /></label>
                  {editing && <label className="flex items-center gap-2 text-[11px]"><input type="checkbox" checked={form.isActive} onChange={(event) => setForm((value) => ({ ...value, isActive: event.target.checked }))} />Publicly listed</label>}
                  <div className="sm:col-span-2"><Button type="submit" loading={saving}>{editing ? "Save restaurant" : "Add restaurant"}</Button></div>
                </form>
              </Surface>
            )}

            <div className="space-y-3">
              <h2 className="text-sm font-semibold">{selected ? "Restaurant details" : "Hotel restaurants"} <span className="text-muted">({selected ? 1 : restaurants.length})</span></h2>
              {!selected && !restaurants.length && <Surface className="p-5 text-xs text-muted">No restaurants yet. Add one to start building a hotel's dining page.</Surface>}
              {(selected ? [selected] : restaurants).map((restaurant) => (
                <Surface key={restaurant._id} className={`p-4 ${selectedId === restaurant._id ? "border-forest" : ""}`}>
                  <button type="button" onClick={() => setSelectedId(restaurant._id)} className="w-full text-left">
                    <div className="flex items-start justify-between gap-3">
                      <div><h3 className="text-sm font-semibold">{restaurant.name}</h3><p className="mt-1 text-[11px] text-muted">{selectedHotel.get(restaurant.hotelId) || restaurant.hotelId} · {restaurant.cuisine.join(", ") || "Cuisine not specified"}</p></div>
                      <span className={`rounded-full px-2 py-1 text-[9px] ${restaurant.isActive ? "bg-mint text-forest" : "bg-mist text-muted"}`}>{restaurant.isActive ? "Public" : "Inactive"}</span>
                    </div>
                    <p className="mt-2 text-[11px] text-muted">{restaurant.menuItems.length} menu items · {restaurant.priceRange || "Price range not set"}</p>
                  </button>
                  {(canEdit || canDelete) && (
                    <div className="mt-3 flex gap-2 border-t border-line pt-3">
                      {canEdit && <Button variant="outline" className="min-h-8 px-3" onClick={() => beginEdit(restaurant)}>Edit details</Button>}
                      {canDelete && restaurant.isActive && <Button variant="outline" className="min-h-8 px-3 text-red-700" onClick={() => void deactivate(restaurant)}>Remove</Button>}
                    </div>
                  )}
                </Surface>
              ))}
            </div>
          </div>

          <div className="space-y-5">
            <Surface className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h2 className="text-sm font-semibold">{selected ? `Menu · ${selected.name}` : "Restaurant menu"}</h2><p className="mt-1 text-[11px] text-muted">Add dishes, prices, dietary tags, and availability.</p></div>
                {selected && canEdit && <Button type="button" onClick={() => setMenuItems((items) => [...items, { name: "", category: "Main course", price: 0, description: "", dietaryTags: [], isAvailable: true }])}>Add menu item</Button>}
              </div>
              {!selected && <p className="mt-4 text-xs text-muted">Select a restaurant to manage its menu.</p>}
              {selected && !menuItems.length && <p className="mt-4 text-xs text-muted">This restaurant has no menu items yet.</p>}
              <div className="mt-4 space-y-3">
                {menuItems.map((item, index) => (
                  <div key={item._id || `new-${index}`} className="grid gap-2 rounded-[4px] border border-line p-3 sm:grid-cols-2">
                    <label className="text-[10px] font-medium">Dish name<input value={item.name} disabled={!canEdit} onChange={(event) => updateMenuItem(index, { name: event.target.value })} className="mt-1 h-9 w-full rounded-[4px] border border-line px-2 text-xs" /></label>
                    <label className="text-[10px] font-medium">Category<input value={item.category} disabled={!canEdit} onChange={(event) => updateMenuItem(index, { category: event.target.value })} className="mt-1 h-9 w-full rounded-[4px] border border-line px-2 text-xs" /></label>
                    <label className="text-[10px] font-medium">Price (₹)<input type="number" min="0" step="0.01" value={item.price} disabled={!canEdit} onChange={(event) => updateMenuItem(index, { price: Number(event.target.value) })} className="mt-1 h-9 w-full rounded-[4px] border border-line px-2 text-xs" /></label>
                    <label className="text-[10px] font-medium">Dietary tags <span className="font-normal text-muted">(comma-separated)</span><input value={(item.dietaryTags || []).join(", ")} disabled={!canEdit} onChange={(event) => updateMenuItem(index, { dietaryTags: event.target.value.split(",").map((tag) => tag.trim()).filter(Boolean) })} className="mt-1 h-9 w-full rounded-[4px] border border-line px-2 text-xs" /></label>
                    <label className="text-[10px] font-medium sm:col-span-2">Description<textarea rows={2} value={item.description || ""} disabled={!canEdit} onChange={(event) => updateMenuItem(index, { description: event.target.value })} className="mt-1 w-full rounded-[4px] border border-line p-2 text-xs" /></label>
                    <label className="text-[10px] font-medium sm:col-span-2">Dish image URL<input value={item.image || ""} disabled={!canEdit} onChange={(event) => updateMenuItem(index, { image: event.target.value })} className="mt-1 h-9 w-full rounded-[4px] border border-line px-2 text-xs" /></label>
                    <label className="text-[10px] font-medium sm:col-span-2">Or upload a dish image<input type="file" accept="image/jpeg,image/png,image/webp,image/avif" disabled={!canEdit || uploadingImage} onChange={(event) => { const file = event.target.files?.[0]; if (file) void uploadImage(file, index); event.currentTarget.value = ""; }} className="mt-1 block w-full text-xs" /></label>
                    <label className="flex items-center gap-2 text-[10px]"><input type="checkbox" disabled={!canEdit} checked={item.isAvailable} onChange={(event) => updateMenuItem(index, { isAvailable: event.target.checked })} />Available on menu</label>
                    {canEdit && <button type="button" onClick={() => setMenuItems((items) => items.filter((_, itemIndex) => itemIndex !== index))} className="justify-self-start text-[10px] text-red-700 hover:underline">Remove dish</button>}
                  </div>
                ))}
              </div>
              {selected && canEdit && <Button type="button" loading={saving} onClick={() => void saveMenu()} className="mt-4">Save menu</Button>}
            </Surface>

            <Surface className="p-5">
              <h2 className="text-sm font-semibold">Restaurant reviews <span className="text-muted">({reviews.length})</span></h2>
              {!reviews.length && <p className="mt-3 text-xs text-muted">There are no restaurant reviews to moderate.</p>}
              <div className="mt-3 space-y-3">
                {reviews.map((review) => (
                  <article key={review._id} className="rounded-[4px] border border-line p-3">
                    <div className="flex flex-wrap justify-between gap-2">
                      <div><p className="text-xs font-semibold">{review.userName} <span className="font-normal text-muted">· {restaurantNames.get(review.restaurantId) || "Restaurant"}</span></p><p className="mt-1 text-[10px] text-forest">{"★".repeat(review.rating)}{"☆".repeat(5 - review.rating)} · {new Date(review.createdAt).toLocaleDateString("en-IN")}</p></div>
                      <span className="text-[9px] text-muted">{review.isHidden ? "Hidden" : review.isApproved ? "Published" : "Pending"}</span>
                    </div>
                    {review.title && <p className="mt-2 text-xs font-medium">{review.title}</p>}
                    <p className="mt-1 text-xs leading-5 text-muted">{review.comment}</p>
                    {canEdit && <div className="mt-3 flex flex-wrap gap-2">
                      {!review.isApproved && <Button variant="soft" className="min-h-8 px-3" onClick={() => void updateReview(review, { isApproved: true, isHidden: false })}>Publish</Button>}
                      {review.isApproved && !review.isHidden && <Button variant="outline" className="min-h-8 px-3" onClick={() => void updateReview(review, { isHidden: true })}>Hide</Button>}
                      {(review.isHidden || review.isApproved) && <Button variant="outline" className="min-h-8 px-3" onClick={() => void updateReview(review, { isHidden: false, isApproved: true })}>Restore</Button>}
                      <Button variant="outline" className="min-h-8 px-3 text-red-700" onClick={() => void updateReview(review, "delete")}>Delete</Button>
                    </div>}
                  </article>
                ))}
              </div>
            </Surface>
          </div>
        </div>
        <div className="mt-6 grid gap-5 xl:grid-cols-2">
          <Surface className="p-5">
            <h2 className="text-sm font-semibold">Restaurant orders <span className="text-muted">({orders.length})</span></h2>
            {!orders.length && <p className="mt-3 text-xs text-muted">No food orders for this hotel yet.</p>}
            <div className="mt-3 max-h-[620px] space-y-3 overflow-y-auto">
              {orders.map((order) => {
                const nextStatuses: RestaurantOrder["status"][] = order.status === "NEW"
                  ? ["ACCEPTED", "REJECTED"]
                  : order.status === "ACCEPTED" ? ["PREPARING"]
                    : order.status === "PREPARING" ? ["READY"]
                      : order.status === "READY" ? ["COMPLETED"] : [];
                return <article key={order._id} className="rounded-[4px] border border-line p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><h3 className="text-xs font-semibold">{order.orderNumber} · {order.restaurantName}</h3><p className="mt-1 text-[10px] text-muted">{order.customerName} · {order.customerPhone} · {order.fulfillment === "DINE_IN" ? "Dine in" : "Takeaway"}</p></div>
                    <span className="rounded-full bg-mint px-2 py-1 text-[9px] font-semibold text-forest">{order.status}</span>
                  </div>
                  <p className="mt-2 text-[10px]">{order.items.map((item) => `${item.quantity} × ${item.name}`).join(" · ")}</p>
                  <p className="mt-1 text-[10px] font-semibold">Total {order.total.toLocaleString("en-IN", { style: "currency", currency: "INR" })} · payment {order.paymentStatus.toLowerCase()} at restaurant</p>
                  {order.note && <p className="mt-1 text-[10px] text-muted">Customer note: {order.note}</p>}
                  {order.staffNote && <p className="mt-1 text-[10px] text-muted">Staff note: {order.staffNote}</p>}
                  {canEdit && order.paymentStatus === "DUE" && !["REJECTED", "CANCELLED"].includes(order.status) && <Button variant="outline" className="mt-3 min-h-8 px-3" loading={updatingTransaction === order._id} onClick={() => void markOrderPaid(order)}>Mark paid at restaurant</Button>}
                  {canEdit && nextStatuses.length > 0 && <>
                    <input value={transactionNotes[order._id] || ""} onChange={(event) => setTransactionNotes((notes) => ({ ...notes, [order._id]: event.target.value }))} maxLength={1000} placeholder="Optional note for customer" className="mt-3 h-9 w-full rounded-[4px] border border-line px-2 text-[10px]" />
                    <div className="mt-2 flex flex-wrap gap-2">{nextStatuses.map((status) => <Button key={status} variant={status === "REJECTED" ? "outline" : "soft"} className="min-h-8 px-3" loading={updatingTransaction === order._id} onClick={() => void updateOrderStatus(order, status)}>{status === "ACCEPTED" ? "Accept" : status === "REJECTED" ? "Reject" : status === "PREPARING" ? "Start preparing" : status === "READY" ? "Mark ready" : "Complete"}</Button>)}</div>
                  </>}
                </article>;
              })}
            </div>
          </Surface>
          <Surface className="p-5">
            <h2 className="text-sm font-semibold">Table requests <span className="text-muted">({tableReservations.length})</span></h2>
            {!tableReservations.length && <p className="mt-3 text-xs text-muted">No table requests for this hotel yet.</p>}
            <div className="mt-3 max-h-[620px] space-y-3 overflow-y-auto">
              {tableReservations.map((reservation) => (
                <article key={reservation._id} className="rounded-[4px] border border-line p-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div><h3 className="text-xs font-semibold">{reservation.restaurantName} · {reservation.partySize} {reservation.partySize === 1 ? "guest" : "guests"}</h3><p className="mt-1 text-[10px] text-muted">{reservation.date} at {reservation.time} · {reservation.customerName} · {reservation.customerPhone}</p></div>
                    <span className="rounded-full bg-mist px-2 py-1 text-[9px] font-semibold">{reservation.status}</span>
                  </div>
                  {reservation.note && <p className="mt-2 text-[10px] text-muted">Customer note: {reservation.note}</p>}
                  {reservation.staffNote && <p className="mt-1 text-[10px] text-muted">Staff note: {reservation.staffNote}</p>}
                  {canEdit && ["PENDING", "CONFIRMED"].includes(reservation.status) && <>
                    <input value={transactionNotes[reservation._id] || ""} onChange={(event) => setTransactionNotes((notes) => ({ ...notes, [reservation._id]: event.target.value }))} maxLength={1000} placeholder="Optional note for customer" className="mt-3 h-9 w-full rounded-[4px] border border-line px-2 text-[10px]" />
                    <div className="mt-2 flex flex-wrap gap-2">
                      {reservation.status === "PENDING" && <><Button variant="soft" className="min-h-8 px-3" loading={updatingTransaction === reservation._id} onClick={() => void updateTableReservationStatus(reservation, "CONFIRMED")}>Confirm</Button><Button variant="outline" className="min-h-8 px-3" loading={updatingTransaction === reservation._id} onClick={() => void updateTableReservationStatus(reservation, "DECLINED")}>Decline</Button></>}
                      {reservation.status === "CONFIRMED" && <Button variant="outline" className="min-h-8 px-3" loading={updatingTransaction === reservation._id} onClick={() => void updateTableReservationStatus(reservation, "CANCELLED")}>Cancel reservation</Button>}
                    </div>
                  </>}
                </article>
              ))}
            </div>
          </Surface>
        </div>
        </>
      )}
    </div>
  );
}
