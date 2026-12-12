"use client";

import { useEffect, useMemo, useState } from "react";
import { api, type DiningFloorPlan, type DiningReservation, type DiningTable, type Restaurant, type UserSession } from "@/lib/api-client";
import { canPerform } from "@/lib/rbac";
import { Button, Surface } from "@/components/ui";
import { RestaurantFloorPlan } from "@/components/restaurant-floor-plan";
import { RestaurantQrCamera } from "@/components/admin/restaurant-qr-camera";

const formatDateTime = (value: string) =>
  new Date(value).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" });

const toLocalDateTimeInput = (value: Date) =>
  new Date(value.getTime() - value.getTimezoneOffset() * 60_000).toISOString().slice(0, 16);

export function RestaurantFrontDeskWorkspace() {
  const [user, setUser] = useState<UserSession | null>(null);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [restaurantId, setRestaurantId] = useState("");
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [floorPlan, setFloorPlan] = useState<DiningFloorPlan | null>(null);
  const [reservations, setReservations] = useState<DiningReservation[]>([]);
  const [selectedTableId, setSelectedTableId] = useState("");
  const [selectedReservationId, setSelectedReservationId] = useState("");
  const [reference, setReference] = useState("");
  const [reservationSearch, setReservationSearch] = useState("");
  const [reservationStatusFilter, setReservationStatusFilter] = useState("ALL");
  const [showWalkInForm, setShowWalkInForm] = useState(false);
  const [editingReservation, setEditingReservation] = useState<DiningReservation | null>(null);
  const [editTableId, setEditTableId] = useState("");
  const [editStartsAt, setEditStartsAt] = useState("");
  const [editPartySize, setEditPartySize] = useState(2);
  const [editGuestName, setEditGuestName] = useState("");
  const [editGuestPhone, setEditGuestPhone] = useState("");
  const [editGuestEmail, setEditGuestEmail] = useState("");
  const [editAvailableTables, setEditAvailableTables] = useState<DiningTable[]>([]);
  const [walkInGuestName, setWalkInGuestName] = useState("");
  const [walkInGuestPhone, setWalkInGuestPhone] = useState("");
  const [walkInGuestEmail, setWalkInGuestEmail] = useState("");
  const [walkInPartySize, setWalkInPartySize] = useState(2);
  const [walkInTableId, setWalkInTableId] = useState("");
  const [walkInStartsAt, setWalkInStartsAt] = useState("");
  const [walkInDuration, setWalkInDuration] = useState(90);
  const [walkInNote, setWalkInNote] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const canEditFrontDesk = canPerform(user, "restaurantFrontDesk", "edit");
  const selectedRestaurant = restaurants.find((item) => item._id === restaurantId) || null;

  useEffect(() => {
    if (!editingReservation || !editStartsAt || !restaurantId) { setEditAvailableTables([]); return; }
    let active = true;
    api.getDiningTables(restaurantId, new Date(editStartsAt).toISOString(), 90, editPartySize, editingReservation.id)
      .then((rows) => { if (active) setEditAvailableTables(rows); })
      .catch((cause: unknown) => { if (active) setError(cause instanceof Error ? cause.message : "Could not load available tables."); });
    return () => { active = false; };
  }, [editingReservation?.id, editStartsAt, editPartySize, restaurantId]);

  useEffect(() => {
    let active = true;
    setUser(api.getUser());
    api.getAdminRestaurants()
      .then((rows) => {
        if (!active) return;
        setRestaurants(rows);
        setRestaurantId(rows[0]?._id || "");
      })
      .catch((cause: unknown) => {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load restaurant access.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!restaurantId) {
      setTables([]);
      setReservations([]);
      setFloorPlan(null);
      setSelectedTableId("");
      setSelectedReservationId("");
      return;
    }

    let active = true;
    let inFlight = false;
    const refresh = async (includeLayout = true) => {
      if (inFlight) return;
      inFlight = true;
      try {
        const overview = includeLayout
          ? await Promise.all([
              api.getAdminDiningTables(restaurantId),
              api.getAdminDiningFloorPlan(restaurantId),
              api.getAdminDiningOverview(restaurantId),
            ]).then(([tableRows, plan, overview]) => {
              if (active) {
                const activeTables = tableRows.filter((table) => table.active);
                setTables(activeTables);
                setFloorPlan(plan);
                setSelectedTableId((current) => activeTables.some((table) => table.id === current) ? current : activeTables[0]?.id || "");
              }
              return overview;
            })
          : await api.getAdminDiningOverview(restaurantId);
        if (!active) return;
        setReservations(overview.reservations);
        setSelectedReservationId((current) =>
          overview.reservations.some((reservation) => reservation.id === current) ? current : "",
        );
        setError("");
      } catch (cause) {
        if (active) setError(cause instanceof Error ? cause.message : "Could not load this restaurant's table view.");
      } finally {
        inFlight = false;
        if (active) setLoading(false);
      }
    };

    setLoading(true);
    void refresh();
    const interval = window.setInterval(() => void refresh(false), 3_000);
    const refreshOnFocus = () => void refresh();
    window.addEventListener("focus", refreshOnFocus);
    return () => {
      active = false;
      window.clearInterval(interval);
      window.removeEventListener("focus", refreshOnFocus);
    };
  }, [restaurantId, refreshVersion]);

  const reservationsByTable = useMemo(() => {
    const grouped = new Map<string, DiningReservation[]>();
    for (const reservation of reservations) {
      const current = grouped.get(reservation.table_id) || [];
      current.push(reservation);
      grouped.set(reservation.table_id, current);
    }
    return grouped;
  }, [reservations]);

  const tableLabels = useMemo(() => {
    const labels: Record<string, string> = {};
    for (const table of tables) {
      const activeReservations = (reservationsByTable.get(table.id) || [])
        .filter((reservation) => reservation.status === "CONFIRMED" || reservation.status === "CHECKED_IN")
        .sort((first, second) => new Date(first.starts_at).getTime() - new Date(second.starts_at).getTime());
      const currentReservation = activeReservations.find((reservation) => reservation.status === "CHECKED_IN")
        || activeReservations[0];
      labels[table.id] = currentReservation
        ? `${currentReservation.guest_name}${activeReservations.length > 1 ? ` +${activeReservations.length - 1}` : ""}`
        : "Open";
    }
    return labels;
  }, [reservationsByTable, tables]);

  const floorPlanTables = useMemo(() => tables.map((table) => ({
    ...table,
    available: tableLabels[table.id] === "Open",
  })), [tableLabels, tables]);

  const selectedTable = tables.find((table) => table.id === selectedTableId) || null;
  const selectedTableReservations = (reservationsByTable.get(selectedTableId) || [])
    .slice()
    .sort((first, second) => new Date(second.starts_at).getTime() - new Date(first.starts_at).getTime());
  const availableWalkInTables = useMemo(() => {
    const startsAt = new Date(walkInStartsAt).getTime();
    if (!Number.isFinite(startsAt)) return [];
    const endsAt = startsAt + walkInDuration * 60_000;
    return tables.filter((table) => {
      if (table.capacity < walkInPartySize) return false;
      return !(reservationsByTable.get(table.id) || []).some((reservation) =>
        (reservation.status === "CONFIRMED" || reservation.status === "CHECKED_IN") &&
        new Date(reservation.starts_at).getTime() < endsAt &&
        new Date(reservation.ends_at).getTime() > startsAt,
      );
    });
  }, [reservationsByTable, tables, walkInDuration, walkInPartySize, walkInStartsAt]);
  const filteredReservations = useMemo(() => {
    const query = reservationSearch.trim().toLowerCase();
    return reservations
      .filter((reservation) => {
        if (reservationStatusFilter !== "ALL" && reservation.status !== reservationStatusFilter) return false;
        if (!query) return true;
        return [
          reservation.reservation_code,
          reservation.guest_name,
          reservation.guest_phone,
          reservation.guest_email,
          reservation.restaurant_name,
          reservation.table_number,
        ].some((value) => value?.toLowerCase().includes(query));
      })
      .sort((first, second) => new Date(second.starts_at).getTime() - new Date(first.starts_at).getTime());
  }, [reservationSearch, reservationStatusFilter, reservations]);

  function applyReservation(updated: DiningReservation) {
    setReservations((current) => {
      const existing = current.some((item) => item.id === updated.id);
      return existing
        ? current.map((item) => item.id === updated.id ? updated : item)
        : [updated, ...current];
    });
    setSelectedTableId(updated.table_id);
    setSelectedReservationId(updated.id);
  }

  function startEditingReservation(reservation: DiningReservation) {
    setEditingReservation(reservation);
    setEditTableId(reservation.table_id);
    setEditStartsAt(toLocalDateTimeInput(new Date(reservation.starts_at)));
    setEditPartySize(reservation.party_size);
    setEditGuestName(reservation.guest_name);
    setEditGuestPhone(reservation.guest_phone);
    setEditGuestEmail(reservation.guest_email || "");
    setError("");
    setNotice("");
  }

  async function saveAdminReservation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editingReservation || !restaurantId || !editTableId) return;
    setBusy(`save-${editingReservation.id}`); setError(""); setNotice("");
    try {
      const updated = await api.updateAdminDiningReservation(editingReservation.id, {
        restaurantId, tableId: editTableId, startsAt: new Date(editStartsAt).toISOString(), partySize: editPartySize,
        guestName: editGuestName.trim(), guestPhone: editGuestPhone.trim(), guestEmail: editGuestEmail.trim(),
      });
      applyReservation(updated); setEditingReservation(null); setRefreshVersion((version) => version + 1);
      setNotice(`Reservation ${updated.reservation_code} was updated. Guest availability and the table plan are refreshed.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not update this reservation."); }
    finally { setBusy(""); }
  }

  async function cancelAdminReservation(reservation: DiningReservation) {
    if (!restaurantId || !window.confirm(`Cancel reservation ${reservation.reservation_code} for ${reservation.guest_name}?`)) return;
    setBusy(`cancel-${reservation.id}`); setError(""); setNotice("");
    try {
      const updated = await api.cancelAdminDiningReservation(reservation.id, restaurantId);
      applyReservation(updated); setEditingReservation(null); setRefreshVersion((version) => version + 1);
      setNotice(`Reservation ${updated.reservation_code} was cancelled. Its table is available again.`);
    } catch (cause) { setError(cause instanceof Error ? cause.message : "Could not cancel this reservation."); }
    finally { setBusy(""); }
  }

  async function lookupReservation(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const value = reference.trim();
    if (!value || !restaurantId) return;
    setBusy("lookup");
    setError("");
    setNotice("");
    try {
      const record = await api.lookupAdminDiningReservation(value, restaurantId);
      applyReservation(record);
      setReference(record.reservation_code);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not find this restaurant reservation.");
    } finally {
      setBusy("");
    }
  }

  async function scanReservation(token: string) {
    if (!restaurantId) return;
    setBusy("check-in");
    setError("");
    setNotice("");
    try {
      const record = await api.verifyDiningQr(token, restaurantId);
      applyReservation(record);
      setReference(record.reservation_code);
      setNotice(`${record.guest_name} checked in at table ${record.table_number}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not check in this restaurant pass.");
    } finally {
      setBusy("");
    }
  }

  async function updateReservationStatus(reservation: DiningReservation, action: "check-in" | "check-out") {
    if (!canEditFrontDesk || !restaurantId) return;
    setBusy(`${action}-${reservation.id}`);
    setError("");
    setNotice("");
    try {
      const updated = action === "check-in"
        ? await api.checkInAdminDiningReservation(reservation.id, restaurantId)
        : await api.checkOutAdminDiningReservation(reservation.id, restaurantId);
      applyReservation(updated);
      setNotice(action === "check-in"
        ? `${updated.guest_name} checked in at table ${updated.table_number}.`
        : `${updated.guest_name} checked out. Table ${updated.table_number} is now open unless another reservation is active.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : `Could not ${action} this reservation.`);
    } finally {
      setBusy("");
    }
  }

  function openWalkInForm() {
    setWalkInStartsAt(toLocalDateTimeInput(new Date()));
    setWalkInTableId(selectedTableId);
    setShowWalkInForm(true);
    setError("");
    setNotice("");
  }

  async function createWalkIn(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!restaurantId || !canEditFrontDesk) return;
    const startsAt = new Date(walkInStartsAt);
    if (!Number.isFinite(startsAt.getTime())) {
      setError("Choose a valid walk-in time.");
      return;
    }
    if (startsAt.getTime() > Date.now() + 30 * 60_000) {
      setError("Walk-in start time must be within the next 30 minutes.");
      return;
    }

    setBusy("walk-in");
    setError("");
    setNotice("");
    try {
      const created = await api.createDiningWalkIn({
        restaurantId,
        tableId: walkInTableId,
        startsAt: startsAt.toISOString(),
        durationMinutes: walkInDuration,
        partySize: walkInPartySize,
        guestName: walkInGuestName.trim(),
        guestPhone: walkInGuestPhone.trim(),
        guestEmail: walkInGuestEmail.trim() || undefined,
        note: walkInNote.trim() || undefined,
      });
      applyReservation(created.reservation);
      setShowWalkInForm(false);
      setWalkInGuestName("");
      setWalkInGuestPhone("");
      setWalkInGuestEmail("");
      setWalkInPartySize(2);
      setWalkInTableId("");
      setWalkInNote("");

      try {
        const checkedIn = await api.checkInAdminDiningReservation(created.reservation.id, restaurantId);
        applyReservation(checkedIn);
        setNotice(`Walk-in reservation ${checkedIn.reservation_code} created and checked in at table ${checkedIn.table_number}.`);
      } catch (cause) {
        setError(cause instanceof Error
          ? `Walk-in reservation ${created.reservation.reservation_code} was created, but check-in failed: ${cause.message}`
          : "Walk-in reservation was created, but check-in failed. Use the Check in guest button.");
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not create the walk-in reservation.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-[10px] font-bold tracking-[1.4px] text-forest">RESTAURANT OPERATIONS</p>
          <h1 className="mt-1 text-xl font-bold">Restaurant front desk</h1>
          <p className="mt-1 text-xs text-muted">Saved table layout with live guest reservations, check-in, and checkout.</p>
        </div>
        <Button type="button" variant="outline" disabled={!restaurantId || Boolean(busy)} onClick={() => setRefreshVersion((version) => version + 1)}>
          Refresh
        </Button>
      </header>

      {restaurants.length > 1 && (
        <label className="block max-w-md text-[10px] font-semibold text-muted">
          RESTAURANT
          <select
            value={restaurantId}
            onChange={(event) => {
              setRestaurantId(event.target.value);
              setSelectedTableId("");
              setSelectedReservationId("");
              setReference("");
            }}
            className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink"
          >
            {restaurants.map((item) => (
              <option key={item._id} value={item._id}>{item.name} · {item.hotelId}</option>
            ))}
          </select>
        </label>
      )}
      {!restaurants.length && !loading && (
        <Surface className="p-5 text-sm text-muted">No restaurants are assigned to your account.</Surface>
      )}
      {error && <p role="alert" className="rounded-lg bg-blush p-3 text-xs text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-mint p-3 text-xs text-forest">{notice}</p>}

      {restaurantId && (
        <>
          <div className="grid gap-3 xl:grid-cols-[minmax(0,1fr)_minmax(280px,0.55fr)]">
            <Surface className="p-4">
              <form onSubmit={(event) => void lookupReservation(event)} className="flex gap-2">
                <input
                  required
                  value={reference}
                  onChange={(event) => setReference(event.target.value)}
                  placeholder="Reservation code or booking ID"
                  aria-label="Reservation code or booking ID"
                  className="h-10 min-w-0 flex-1 rounded-lg border border-line bg-white px-3 text-xs"
                />
                <Button type="submit" loading={busy === "lookup"} disabled={!reference.trim()}>Find booking</Button>
              </form>
            </Surface>
            <Surface className="p-4">
              <RestaurantQrCamera
                disabled={!canEditFrontDesk || Boolean(busy) || !restaurantId}
                onScan={(token) => void scanReservation(token)}
              />
            </Surface>
          </div>

          {canEditFrontDesk && (
            <Surface className="p-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">Walk-in customers</h2>
                  <p className="mt-1 text-[10px] text-muted">Create a reservation for arriving guests and check them in at the selected table.</p>
                </div>
                <Button type="button" variant={showWalkInForm ? "outline" : "primary"} onClick={() => {
                  if (showWalkInForm) setShowWalkInForm(false);
                  else openWalkInForm();
                }}>
                  {showWalkInForm ? "Close form" : "Add walk-in"}
                </Button>
              </div>
              {showWalkInForm && (
                <form onSubmit={(event) => void createWalkIn(event)} className="mt-4 grid gap-3 border-t border-line pt-4 sm:grid-cols-2 xl:grid-cols-4">
                  <label className="text-[10px] font-semibold text-muted">
                    GUEST NAME
                    <input required maxLength={120} value={walkInGuestName} onChange={(event) => setWalkInGuestName(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" />
                  </label>
                  <label className="text-[10px] font-semibold text-muted">
                    PHONE
                    <input required type="tel" maxLength={32} value={walkInGuestPhone} onChange={(event) => setWalkInGuestPhone(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" />
                  </label>
                  <label className="text-[10px] font-semibold text-muted">
                    EMAIL (OPTIONAL)
                    <input type="email" maxLength={160} value={walkInGuestEmail} onChange={(event) => setWalkInGuestEmail(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" />
                  </label>
                  <label className="text-[10px] font-semibold text-muted">
                    PARTY SIZE
                    <input required type="number" min={1} max={24} value={walkInPartySize} onChange={(event) => setWalkInPartySize(Number(event.target.value))} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" />
                  </label>
                  <label className="text-[10px] font-semibold text-muted">
                    TABLE
                    <select required value={walkInTableId} onChange={(event) => setWalkInTableId(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink">
                      <option value="">Select available table</option>
                      {availableWalkInTables.map((table) => (
                        <option key={table.id} value={table.id}>{table.table_number} · {table.capacity} seats</option>
                      ))}
                    </select>
                  </label>
                  <label className="text-[10px] font-semibold text-muted">
                    START TIME
                    <input required type="datetime-local" max={toLocalDateTimeInput(new Date(Date.now() + 30 * 60_000))} value={walkInStartsAt} onChange={(event) => setWalkInStartsAt(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" />
                  </label>
                  <label className="text-[10px] font-semibold text-muted">
                    DURATION
                    <select value={walkInDuration} onChange={(event) => setWalkInDuration(Number(event.target.value))} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink">
                      {[60, 90, 120, 180].map((minutes) => <option key={minutes} value={minutes}>{minutes} minutes</option>)}
                    </select>
                  </label>
                  <label className="text-[10px] font-semibold text-muted sm:col-span-2 xl:col-span-3">
                    NOTE (OPTIONAL)
                    <input maxLength={500} value={walkInNote} onChange={(event) => setWalkInNote(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" />
                  </label>
                  <div className="flex items-end sm:col-span-2 xl:col-span-4">
                    {availableWalkInTables.length === 0 && <p className="mr-auto text-[10px] text-red-700">No active table is available for this party and time.</p>}
                    <Button type="submit" className="ml-auto" loading={busy === "walk-in"} disabled={!walkInTableId || !availableWalkInTables.some((table) => table.id === walkInTableId)}>
                      Create and check in
                    </Button>
                  </div>
                </form>
              )}
            </Surface>
          )}

          {editingReservation && canEditFrontDesk && (
            <Surface className="p-4">
              <div className="flex items-center justify-between gap-3 border-b border-line pb-3">
                <div><h2 className="text-sm font-semibold">Edit reservation {editingReservation.reservation_code}</h2><p className="mt-1 text-[10px] text-muted">Changes update the guest booking, table availability, front desk, and QR pass.</p></div>
                <button type="button" onClick={() => setEditingReservation(null)} className="text-xs font-semibold text-muted underline">Close</button>
              </div>
              <form onSubmit={(event) => void saveAdminReservation(event)} className="mt-4 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
                <label className="text-[10px] font-semibold text-muted">GUEST NAME<input required maxLength={120} value={editGuestName} onChange={(event) => setEditGuestName(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" /></label>
                <label className="text-[10px] font-semibold text-muted">PHONE<input required type="tel" maxLength={32} value={editGuestPhone} onChange={(event) => setEditGuestPhone(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" /></label>
                <label className="text-[10px] font-semibold text-muted">EMAIL<input type="email" maxLength={160} value={editGuestEmail} onChange={(event) => setEditGuestEmail(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" /></label>
                <label className="text-[10px] font-semibold text-muted">PARTY SIZE<select value={editPartySize} onChange={(event) => setEditPartySize(Number(event.target.value))} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink">{Array.from({ length: 24 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count} {count === 1 ? "guest" : "guests"}</option>)}</select></label>
                <label className="text-[10px] font-semibold text-muted">DATE &amp; TIME<input required type="datetime-local" min={toLocalDateTimeInput(new Date(Date.now() + 15 * 60_000))} value={editStartsAt} onChange={(event) => setEditStartsAt(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink" /></label>
                <label className="text-[10px] font-semibold text-muted">TABLE<select required value={editTableId} onChange={(event) => setEditTableId(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink"><option value="">Choose available table</option>{editAvailableTables.filter((table) => table.available).map((table) => <option key={table.id} value={table.id}>Table {table.table_number} · {table.capacity} seats</option>)}</select></label>
                <div className="flex items-end gap-2 sm:col-span-2 xl:col-span-2"><Button type="submit" loading={busy === `save-${editingReservation.id}`} disabled={Boolean(busy) || !editAvailableTables.some((table) => table.id === editTableId && table.available)}>Save changes</Button><Button type="button" variant="outline" onClick={() => setEditingReservation(null)} disabled={Boolean(busy)}>Discard</Button></div>
              </form>
              <p className="mt-3 text-[10px] text-muted">The reservation duration remains 90 minutes. Editing refreshes the check-in QR pass.</p>
            </Surface>
          )}

          <Surface className="overflow-hidden">
            <div className="flex flex-wrap items-end justify-between gap-3 border-b border-line p-4">
              <div>
                <h2 className="text-sm font-semibold">Restaurant reservations</h2>
                <p className="mt-1 text-[10px] text-muted">
                  Showing {filteredReservations.length} of {reservations.length} reservations for {selectedRestaurant?.name || "this restaurant"}.
                </p>
              </div>
              <div className="flex w-full flex-wrap gap-2 sm:w-auto">
                <input
                  type="search"
                  value={reservationSearch}
                  onChange={(event) => setReservationSearch(event.target.value)}
                  placeholder="Search code, guest, phone, table"
                  aria-label="Search restaurant reservations"
                  className="h-9 min-w-[220px] flex-1 rounded-lg border border-line bg-white px-3 text-[10px] sm:flex-none"
                />
                <select
                  value={reservationStatusFilter}
                  onChange={(event) => setReservationStatusFilter(event.target.value)}
                  aria-label="Filter restaurant reservations by status"
                  className="h-9 rounded-lg border border-line bg-white px-3 text-[10px]"
                >
                  <option value="ALL">All statuses</option>
                  <option value="CONFIRMED">Confirmed</option>
                  <option value="CHECKED_IN">Checked in</option>
                  <option value="COMPLETED">Completed</option>
                  <option value="CANCELLED">Cancelled</option>
                </select>
              </div>
            </div>
            <div className="max-h-[520px] overflow-auto">
              <table className="min-w-[960px] w-full border-collapse text-left">
                <thead className="sticky top-0 z-10 bg-mist text-[9px] font-bold uppercase tracking-wide text-muted">
                  <tr>
                    <th className="px-4 py-3">Reservation</th>
                    <th className="px-4 py-3">Guest</th>
                    <th className="px-4 py-3">Table</th>
                    <th className="px-4 py-3">Date &amp; time</th>
                    <th className="px-4 py-3">Party</th>
                    <th className="px-4 py-3">Status</th>
                    <th className="px-4 py-3">Action</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-line">
                  {filteredReservations.map((reservation) => (
                    <tr
                      key={reservation.id}
                      className={`text-[10px] transition-colors hover:bg-mist/70 ${reservation.id === selectedReservationId ? "bg-mint/30" : "bg-white"}`}
                    >
                      <td className="px-4 py-3">
                        <button
                          type="button"
                          className="font-semibold text-forest underline-offset-2 hover:underline"
                          onClick={() => {
                            setSelectedTableId(reservation.table_id);
                            setSelectedReservationId(reservation.id);
                          }}
                        >
                          {reservation.reservation_code}
                        </button>
                        {!reservation.user_id && <span className="ml-2 rounded-full bg-butter px-2 py-0.5 text-[8px] font-bold text-charcoal">WALK-IN</span>}
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold text-ink">{reservation.guest_name}</p>
                        <p className="mt-0.5 text-[9px] text-muted">{reservation.guest_phone}</p>
                      </td>
                      <td className="px-4 py-3">
                        <p className="font-semibold">{reservation.table_number}</p>
                        <p className="mt-0.5 text-[9px] text-muted">{reservation.restaurant_name}</p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">
                        <p>{formatDateTime(reservation.starts_at)}</p>
                        <p className="mt-0.5 text-[9px] text-muted">Until {formatDateTime(reservation.ends_at)}</p>
                      </td>
                      <td className="px-4 py-3 whitespace-nowrap">{reservation.party_size} guests</td>
                      <td className="px-4 py-3">
                        <span className={`inline-flex rounded-full px-2 py-1 text-[8px] font-bold ${
                          reservation.status === "CONFIRMED" ? "bg-mint text-forest"
                            : reservation.status === "CHECKED_IN" ? "bg-butter text-charcoal"
                              : reservation.status === "COMPLETED" ? "bg-mist text-muted"
                                : "bg-blush text-red-800"
                        }`}>
                          {reservation.status.replaceAll("_", " ")}
                        </span>
                      </td>
                      <td className="px-4 py-3">
                        {canEditFrontDesk && reservation.status === "CONFIRMED" && new Date(reservation.starts_at).getTime() > Date.now() && (
                          <div className="flex flex-wrap gap-1.5">
                            <Button type="button" variant="outline" className="min-h-8 whitespace-nowrap px-2 text-[9px]" disabled={Boolean(busy)} onClick={() => startEditingReservation(reservation)}>Edit</Button>
                            <Button type="button" variant="outline" className="min-h-8 whitespace-nowrap border-red-300 px-2 text-[9px] text-red-700" disabled={Boolean(busy)} loading={busy === `cancel-${reservation.id}`} onClick={() => void cancelAdminReservation(reservation)}>Cancel</Button>
                          </div>
                        )}
                        {canEditFrontDesk && reservation.status === "CONFIRMED" && (
                          <Button
                            type="button"
                            className="min-h-8 whitespace-nowrap px-2 text-[9px]"
                            disabled={Boolean(busy)}
                            loading={busy === `check-in-${reservation.id}`}
                            onClick={() => void updateReservationStatus(reservation, "check-in")}
                          >
                            Check in
                          </Button>
                        )}
                        {canEditFrontDesk && reservation.status === "CHECKED_IN" && (
                          <Button
                            type="button"
                            variant="outline"
                            className="min-h-8 whitespace-nowrap px-2 text-[9px]"
                            disabled={Boolean(busy)}
                            loading={busy === `check-out-${reservation.id}`}
                            onClick={() => void updateReservationStatus(reservation, "check-out")}
                          >
                            Check out
                          </Button>
                        )}
                      </td>
                    </tr>
                  ))}
                  {!filteredReservations.length && (
                    <tr>
                      <td colSpan={7} className="px-4 py-10 text-center text-xs text-muted">
                        {loading ? "Loading restaurant reservations…" : "No reservations match these filters."}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
          </Surface>

          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.35fr)_minmax(360px,0.8fr)]">
            <Surface className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">{selectedRestaurant?.name || "Restaurant"} · Saved table layout</h2>
                  <p className="mt-1 text-[10px] text-muted">{tables.length} active tables · Reservations appear on their saved tables.</p>
                </div>
                <div className="flex gap-3 text-[9px] text-muted">
                  <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-forest" />Open</span>
                  <span><i className="mr-1 inline-block h-2 w-2 rounded-full bg-gray-400" />Reserved / occupied</span>
                </div>
              </div>
              {loading ? (
                <div role="status" className="mt-4 grid h-[360px] place-items-center rounded-xl border border-line bg-mist text-xs text-muted">Loading saved table layout…</div>
              ) : floorPlan ? (
                tables.length ? (
                  <div className="mt-4">
                    <RestaurantFloorPlan
                      plan={floorPlan}
                      tables={floorPlanTables}
                      tableLabels={tableLabels}
                      selectedTableId={selectedTableId}
                      editable={false}
                      onSelectTable={(tableId) => {
                        setSelectedTableId(tableId);
                        setSelectedReservationId("");
                      }}
                    />
                  </div>
                ) : <p className="mt-4 rounded-lg bg-mist p-5 text-xs text-muted">No active saved tables are available for this restaurant.</p>
              ) : <p className="mt-4 rounded-lg bg-mist p-5 text-xs text-muted">No saved floor plan is available.</p>}
            </Surface>

            <Surface className="p-5">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <h2 className="text-sm font-semibold">{selectedTable ? `Table ${selectedTable.table_number}` : "Table reservations"}</h2>
                  <p className="mt-1 text-[10px] text-muted">
                    {selectedRestaurant?.name || "Restaurant"} · {selectedRestaurant?.hotelId || "Hotel"}
                  </p>
                </div>
                {selectedTable && (
                  <span className={`rounded-full px-2.5 py-1 text-[9px] font-bold ${tableLabels[selectedTable.id] === "Open" ? "bg-mint text-forest" : "bg-butter text-charcoal"}`}>
                    {tableLabels[selectedTable.id] === "Open" ? "OPEN" : "RESERVED / OCCUPIED"}
                  </span>
                )}
              </div>

              {selectedTable ? (
                <div className="mt-4 space-y-3">
                  <div className="rounded-lg bg-mist p-3 text-[10px]">
                    <p className="font-semibold">{selectedTable.capacity} seats · {selectedTable.shape.toLowerCase()} table</p>
                    <p className="mt-1 text-muted">{selectedTableReservations.length} reservation records</p>
                  </div>
                  {selectedTableReservations.length ? selectedTableReservations.map((reservation) => (
                    <article
                      key={reservation.id}
                      className={`rounded-lg border p-3 ${reservation.id === selectedReservationId ? "border-forest bg-mint/20" : "border-line"}`}
                    >
                      <div className="flex flex-wrap items-start justify-between gap-3">
                        <div className="min-w-0">
                          <p className="text-xs font-semibold">{reservation.guest_name} · {reservation.party_size} guests</p>
                          <p className="mt-1 break-all text-[9px] text-muted">{reservation.reservation_code}</p>
                        </div>
                        <span className="rounded-full bg-mist px-2 py-1 text-[8px] font-bold">{reservation.status.replaceAll("_", " ")}</span>
                      </div>
                      <dl className="mt-3 grid gap-2 border-t border-line pt-3 sm:grid-cols-2">
                        <div><dt className="text-[8px] font-bold tracking-wider text-muted">GUEST CONTACT</dt><dd className="mt-1 break-all text-[10px]">{reservation.guest_phone}{reservation.guest_email ? ` · ${reservation.guest_email}` : ""}</dd></div>
                        <div><dt className="text-[8px] font-bold tracking-wider text-muted">GUEST TYPE</dt><dd className="mt-1 text-[10px]">{reservation.guest_type === "INTERNAL" ? "Hotel guest" : "Outside guest"}</dd></div>
                        <div className="sm:col-span-2"><dt className="text-[8px] font-bold tracking-wider text-muted">BOOKING TIME</dt><dd className="mt-1 text-[10px]">{formatDateTime(reservation.starts_at)} – {formatDateTime(reservation.ends_at)}</dd></div>
                        {reservation.checked_in_at && <div><dt className="text-[8px] font-bold tracking-wider text-muted">CHECKED IN</dt><dd className="mt-1 text-[10px]">{formatDateTime(reservation.checked_in_at)}</dd></div>}
                        {reservation.checked_out_at && <div><dt className="text-[8px] font-bold tracking-wider text-muted">CHECKED OUT</dt><dd className="mt-1 text-[10px]">{formatDateTime(reservation.checked_out_at)}</dd></div>}
                        {reservation.room_booking_id && <div className="sm:col-span-2"><dt className="text-[8px] font-bold tracking-wider text-muted">ROOM BOOKING</dt><dd className="mt-1 break-all text-[10px]">{reservation.room_booking_id}</dd></div>}
                        {reservation.note && <div className="sm:col-span-2"><dt className="text-[8px] font-bold tracking-wider text-muted">GUEST NOTE</dt><dd className="mt-1 whitespace-pre-wrap text-[10px]">{reservation.note}</dd></div>}
                      </dl>
                      {reservation.status === "CONFIRMED" && (
                        <Button
                          type="button"
                          className="mt-3 w-full"
                          disabled={!canEditFrontDesk}
                          loading={busy === `check-in-${reservation.id}`}
                          onClick={() => void updateReservationStatus(reservation, "check-in")}
                        >
                          Check in guest
                        </Button>
                      )}
                      {reservation.status === "CHECKED_IN" && (
                        <Button
                          type="button"
                          className="mt-3 w-full"
                          disabled={!canEditFrontDesk}
                          loading={busy === `check-out-${reservation.id}`}
                          onClick={() => void updateReservationStatus(reservation, "check-out")}
                        >
                          Check out guest
                        </Button>
                      )}
                    </article>
                  )) : <p className="rounded-lg bg-mist p-4 text-xs text-muted">No reservations are associated with this table.</p>}
                </div>
              ) : (
                <p className="mt-4 rounded-lg bg-mist p-4 text-xs text-muted">Select a table on the saved floor plan to see its reservation details.</p>
              )}
            </Surface>
          </div>
        </>
      )}
    </div>
  );
}
