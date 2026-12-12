"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { api, type DiningFloorFeature, type DiningFloorFeatureType, type DiningFloorPlan, type DiningTable, type Restaurant, type UserSession } from "@/lib/api-client";
import { canPerform } from "@/lib/rbac";
import { Button, Surface } from "@/components/ui";
import { RestaurantFloorPlan } from "@/components/restaurant-floor-plan";

type TablePosition = { x: number; y: number };
type TableDraft = { id: string; table_number: string; capacity: number; shape: DiningTable["shape"] };
const TABLE_LAYOUT_CANDIDATES: TablePosition[] = [10, 22, 34, 46, 58, 70, 82, 94]
  .flatMap((x) => [10, 20, 30, 40, 50, 60, 70, 80, 90].map((y) => ({ x, y })));

function tablePositionsOverlap(first: TablePosition, second: TablePosition) {
  return Math.abs(first.x - second.x) < 11 && Math.abs(first.y - second.y) < 17;
}

function separateOverlappingTables(tables: DiningTable[]) {
  const placed: Array<{ table: DiningTable; position: TablePosition }> = [];
  const moved: Array<{ table: DiningTable; position: TablePosition }> = [];

  for (const table of tables) {
    const position = { x: Number(table.layout_x), y: Number(table.layout_y) };
    if (placed.every((item) => !tablePositionsOverlap(item.position, position))) {
      placed.push({ table, position });
      continue;
    }

    const candidates = [...TABLE_LAYOUT_CANDIDATES].sort((first, second) => {
      const distance = (candidate: TablePosition) =>
        Math.pow((candidate.x - position.x) * 1.8, 2) + Math.pow(candidate.y - position.y, 2);
      return distance(first) - distance(second);
    });
    const available = candidates.find((candidate) =>
      placed.every((item) => !tablePositionsOverlap(item.position, candidate)),
    );
    if (available) {
      placed.push({ table, position: available });
      moved.push({ table, position: available });
    } else {
      placed.push({ table, position });
    }
  }

  return moved;
}

function findOpenTablePosition(tables: DiningTable[]): TablePosition {
  return TABLE_LAYOUT_CANDIDATES.find((position) =>
    tables.every((table) => !tablePositionsOverlap(position, {
      x: Number(table.layout_x),
      y: Number(table.layout_y),
    })),
  ) ?? { x: 50, y: 50 };
}

export function RestaurantDiningWorkspace() {
  const [user, setUser] = useState<UserSession | null>(null);
  const [restaurants, setRestaurants] = useState<Restaurant[]>([]);
  const [restaurantId, setRestaurantId] = useState("");
  const [restaurant, setRestaurant] = useState<Restaurant | null>(null);
  const [floorPlan, setFloorPlan] = useState<DiningFloorPlan | null>(null);
  const [tables, setTables] = useState<DiningTable[]>([]);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [tableNumber, setTableNumber] = useState("");
  const [capacity, setCapacity] = useState(2);
  const [shape, setShape] = useState<"ROUND" | "SQUARE">("ROUND");
  const [savingFloorPlan, setSavingFloorPlan] = useState(false);
  const [tableDraft, setTableDraft] = useState<TableDraft | null>(null);
  const canEdit = canPerform(user, "restaurants", "edit");

  async function loadDiningTables(nextRestaurantId: string) {
    const rows = await api.getAdminDiningTables(nextRestaurantId);
    const overlaps = canEdit ? separateOverlappingTables(rows.filter((table) => table.active)) : [];
    if (!overlaps.length) return rows;
    const updated = await Promise.all(overlaps.map(({ table, position }) =>
      api.updateAdminDiningTable(table.id, {
        restaurantId: table.restaurant_id,
        hotelId: table.hotel_id,
        tableNumber: table.table_number,
        capacity: table.capacity,
        shape: table.shape,
        layoutX: position.x,
        layoutY: position.y,
        active: table.active,
      }),
    ));
    const updatedById = new Map(updated.map((table) => [table.id, table]));
    return rows.map((table) => updatedById.get(table.id) ?? table);
  }

  async function refresh(nextRestaurantId = restaurantId) {
    if (!nextRestaurantId) return;
    const tableRows = await loadDiningTables(nextRestaurantId);
    setTables(tableRows);
  }

  useEffect(() => {
    setUser(api.getUser());
    let active = true;
    api.getAdminRestaurants().then((rows) => {
      if (!active) return;
      setRestaurants(rows);
      setRestaurantId(rows[0]?._id || "");
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Could not load restaurant access.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    if (!restaurantId) {
      setRestaurant(null);
      setFloorPlan(null);
      setTables([]);
      return;
    }
    let active = true;
    setLoading(true);
    setError("");
    setFloorPlan(null);
    Promise.all([
      api.getRestaurantById(restaurantId),
      loadDiningTables(restaurantId),
      api.getDiningFloorPlan(restaurantId),
    ]).then(([record, tableRows, plan]) => {
      if (!active) return;
      setRestaurant(record);
      setFloorPlan(plan);
      setTables(tableRows);
    }).catch((cause: unknown) => {
      if (active) setError(cause instanceof Error ? cause.message : "Could not load restaurant dining records.");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [restaurantId]);

  const activeTables = useMemo(() => tables.filter((table) => table.active), [tables]);

  async function persistFloorPlan(nextPlan: DiningFloorPlan) {
    if (!restaurant) return;
    setSavingFloorPlan(true);
    setError("");
    try {
      const saved = await api.updateAdminDiningFloorPlan({
        restaurantId: restaurant._id,
        hotelId: restaurant.hotelId,
        floorLabel: nextPlan.floor_label,
        setting: nextPlan.setting,
        viewLabel: nextPlan.view_label,
        widthM: Number(nextPlan.width_m),
        lengthM: Number(nextPlan.length_m),
        walkwayStart: { x: Number(nextPlan.walkway_start_x), y: Number(nextPlan.walkway_start_y) },
        walkwayEnd: { x: Number(nextPlan.walkway_end_x), y: Number(nextPlan.walkway_end_y) },
        features: nextPlan.features,
      });
      setFloorPlan(saved);
      setNotice("Restaurant floor plan saved for guests and staff.");
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the restaurant floor plan.");
    } finally {
      setSavingFloorPlan(false);
    }
  }

  async function moveDiningTable(table: DiningTable, position: TablePosition) {
    if (!restaurant) return;
    try {
      const updated = await api.updateAdminDiningTable(table.id, {
        restaurantId: restaurant._id,
        hotelId: restaurant.hotelId,
        tableNumber: table.table_number,
        capacity: table.capacity,
        shape: table.shape,
        layoutX: position.x,
        layoutY: position.y,
        active: table.active,
      });
      setTables((current) => current.map((item) => item.id === updated.id ? updated : item));
      setNotice(`Saved the position of table ${table.table_number}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save the table position.");
    }
  }

  async function moveFloorFeatures(features: DiningFloorFeature[]) {
    if (!floorPlan) return;
    const entrance = features.find((feature) => feature.type === "ENTRANCE");
    await persistFloorPlan({
      ...floorPlan,
      features,
      ...(entrance ? { walkway_start_x: entrance.x, walkway_start_y: entrance.y } : {}),
    });
  }

  async function moveWalkwayEndpoint(endpoint: "start" | "end", position: TablePosition) {
    if (!floorPlan) return;
    const features = endpoint === "start"
      ? floorPlan.features.map((feature) => feature.type === "ENTRANCE" ? { ...feature, ...position } : feature)
      : floorPlan.features;
    await persistFloorPlan({
      ...floorPlan,
      features,
      ...(endpoint === "start"
        ? { walkway_start_x: position.x, walkway_start_y: position.y }
        : { walkway_end_x: position.x, walkway_end_y: position.y }),
    });
  }

  function selectDiningTable(tableId: string) {
    const table = activeTables.find((item) => item.id === tableId);
    if (!table) {
      setTableDraft(null);
      return;
    }
    setTableDraft({
      id: table.id,
      table_number: table.table_number,
      capacity: table.capacity,
      shape: table.shape,
    });
  }

  async function saveDiningTable(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!restaurant || !tableDraft) return;
    const table = activeTables.find((item) => item.id === tableDraft.id);
    if (!table) return;
    setBusy("edit-table");
    setError("");
    try {
      const updated = await api.updateAdminDiningTable(table.id, {
        restaurantId: restaurant._id,
        hotelId: restaurant.hotelId,
        tableNumber: tableDraft.table_number.trim(),
        capacity: tableDraft.capacity,
        shape: tableDraft.shape,
        layoutX: Number(table.layout_x),
        layoutY: Number(table.layout_y),
        active: table.active,
      });
      setTables((current) => current.map((item) => item.id === updated.id ? updated : item));
      setTableDraft({ id: updated.id, table_number: updated.table_number, capacity: updated.capacity, shape: updated.shape });
      setNotice(`Updated table ${updated.table_number}.`);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update this table.");
    } finally {
      setBusy("");
    }
  }

  function addFloorFeature(type: DiningFloorFeatureType) {
    if (!floorPlan || floorPlan.features.length >= 30) return;
    const waypoints = floorPlan.features.filter((feature) => feature.type === "WAYPOINT");
    const previousPoint = waypoints.at(-1) ?? { x: Number(floorPlan.walkway_start_x), y: Number(floorPlan.walkway_start_y) };
    const labels: Record<DiningFloorFeatureType, string> = {
      ENTRANCE: "Entrance",
      FRONT_DESK: "Front desk",
      RESTROOM: "Restrooms",
      KITCHEN: "Kitchen",
      WINDOW: "Window view",
      WAYPOINT: `Walkway point ${waypoints.length + 1}`,
      EXIT: "Exit",
      STAIRS: "Stairs",
      ELEVATOR: "Elevator",
      BAR: "Bar",
    };
    const index = floorPlan.features.length;
    setFloorPlan({
      ...floorPlan,
      features: [...floorPlan.features, {
        id: `${type.toLowerCase()}-${Date.now()}-${index}`,
        type,
        label: labels[type],
        x: type === "WAYPOINT" ? (previousPoint.x + Number(floorPlan.walkway_end_x)) / 2 : 16 + (index % 5) * 16,
        y: type === "WAYPOINT" ? (previousPoint.y + Number(floorPlan.walkway_end_y)) / 2 : 30 + (Math.floor(index / 5) % 4) * 14,
      }],
    });
  }

  async function saveTable(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!restaurant) return;
    setBusy("table");
    setError("");
    setNotice("");
    try {
      const position = findOpenTablePosition(activeTables);
      await api.createAdminDiningTable({
        restaurantId: restaurant._id,
        hotelId: restaurant.hotelId,
        tableNumber: tableNumber.trim(),
        capacity,
        shape,
        layoutX: position.x,
        layoutY: position.y,
      });
      setTableNumber("");
      setNotice("Table added to the restaurant plan.");
      await refresh(restaurant._id);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not save this table.");
    } finally {
      setBusy("");
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div><p className="text-[10px] font-bold tracking-[1.4px] text-forest">RESTAURANT OPERATIONS</p><h1 className="mt-1 text-xl font-bold">Restaurant table setup</h1><p className="mt-1 text-xs text-muted">Create tables and arrange the restaurant floor plan.</p></div>
        <Link href="/admin/restaurants" className="text-xs font-semibold text-forest underline">Restaurant menu & details</Link>
      </header>

      {restaurants.length > 1 && (
        <label className="block max-w-md text-[10px] font-semibold text-muted">RESTAURANT
          <select value={restaurantId} onChange={(event) => setRestaurantId(event.target.value)} className="mt-1.5 h-10 w-full rounded-lg border border-line bg-white px-3 text-xs text-ink">
            {restaurants.map((item) => <option key={item._id} value={item._id}>{item.name} · {item.hotelId}</option>)}
          </select>
        </label>
      )}
      {!restaurants.length && !loading && <Surface className="p-5 text-sm text-muted">No restaurants are available for your assigned property. Create or assign a restaurant first.</Surface>}
      {error && <p role="alert" className="rounded-lg bg-blush p-3 text-xs text-red-800">{error}</p>}
      {notice && <p role="status" className="rounded-lg bg-mint p-3 text-xs text-forest">{notice}</p>}

      {restaurant && (
        <>
          <div className="grid gap-5 xl:grid-cols-[minmax(0,1.3fr)_minmax(320px,0.7fr)]">
            <Surface className="p-5">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div><h2 className="text-sm font-semibold">{restaurant.name} · Floor plan</h2><p className="mt-1 text-[10px] text-muted">{activeTables.length} active tables · Drag tables and room features to arrange the space.</p></div>
              </div>
              {floorPlan ? (
                <div className="mt-4">
                  <RestaurantFloorPlan plan={floorPlan} tables={activeTables} selectedTableId={tableDraft?.id} editable={canEdit} onSelectTable={selectDiningTable} onMoveTable={moveDiningTable} onMoveFeatures={moveFloorFeatures} onMoveWalkway={moveWalkwayEndpoint} />
                  {!activeTables.length && <p className="mt-2 text-[10px] text-muted">Add tables to complete the seating plan. Drag tables or room features to arrange the space.</p>}
                </div>
              ) : <div className="mt-4 grid h-[360px] place-items-center rounded-xl border border-line bg-mist text-xs text-muted">Loading restaurant floor plan…</div>}

              {floorPlan && (
                <div className="mt-4 rounded-xl border border-line bg-white/80 p-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div><h3 className="text-xs font-semibold">Restaurant setting & wayfinding</h3><p className="mt-1 text-[9px] text-muted">Drag IN and OUT to set the full entrance-to-exit route. Add and move walkway points to shape the path; guests move both ways.</p></div>
                    <Button type="button" variant="outline" loading={savingFloorPlan} disabled={!canEdit} onClick={() => void persistFloorPlan(floorPlan)}>Save floor setup</Button>
                  </div>
                  <fieldset disabled={!canEdit || savingFloorPlan} className="mt-3 grid gap-2 sm:grid-cols-3 disabled:opacity-60">
                    <label className="text-[9px] font-medium text-muted">FLOOR / LEVEL
                      <input maxLength={40} required value={floorPlan.floor_label} onChange={(event) => setFloorPlan({ ...floorPlan, floor_label: event.target.value })} placeholder="Ground floor" className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-[10px] text-ink" />
                    </label>
                    <label className="text-[9px] font-medium text-muted">SETTING
                      <select value={floorPlan.setting} onChange={(event) => setFloorPlan({ ...floorPlan, setting: event.target.value as DiningFloorPlan["setting"] })} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-[10px] text-ink">
                        <option value="INDOOR">Indoor dining</option><option value="ROOFTOP">Rooftop</option><option value="TERRACE">Terrace</option><option value="GARDEN">Garden</option><option value="OUTDOOR">Outdoor</option><option value="BASEMENT">Basement</option>
                      </select>
                    </label>
                    <label className="text-[9px] font-medium text-muted">SIDE / WINDOW VIEW
                      <input maxLength={64} required value={floorPlan.view_label} onChange={(event) => setFloorPlan({ ...floorPlan, view_label: event.target.value })} placeholder="Courtyard view" className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-[10px] text-ink" />
                    </label>
                  </fieldset>
                  <fieldset disabled={!canEdit || savingFloorPlan} className="mt-3 grid gap-2 sm:grid-cols-2 disabled:opacity-60">
                    <label className="text-[9px] font-medium text-muted">AREA WIDTH (METRES)
                      <input type="number" min={4} max={60} step={0.5} required value={floorPlan.width_m} onChange={(event) => setFloorPlan({ ...floorPlan, width_m: Number(event.target.value) })} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-[10px] text-ink" />
                    </label>
                    <label className="text-[9px] font-medium text-muted">AREA LENGTH (METRES)
                      <input type="number" min={4} max={60} step={0.5} required value={floorPlan.length_m} onChange={(event) => setFloorPlan({ ...floorPlan, length_m: Number(event.target.value) })} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-[10px] text-ink" />
                    </label>
                  </fieldset>
                  <div className="mt-3">
                    <p className="text-[9px] font-semibold text-muted">ENTRY TO EXIT ROUTE · DRAG IN/OUT OR SET EXACT COORDINATES</p>
                    <fieldset disabled={!canEdit || savingFloorPlan} className="mt-1.5 grid grid-cols-2 gap-2 sm:grid-cols-4 disabled:opacity-60">
                      <label className="text-[9px] text-muted">Start X<input type="number" min={0} max={100} step={1} value={floorPlan.walkway_start_x} onChange={(event) => setFloorPlan({ ...floorPlan, walkway_start_x: Number(event.target.value) })} className="mt-1 h-8 w-full rounded-lg border border-line bg-white px-2 text-[10px] text-ink" /></label>
                      <label className="text-[9px] text-muted">Start Y<input type="number" min={0} max={100} step={1} value={floorPlan.walkway_start_y} onChange={(event) => setFloorPlan({ ...floorPlan, walkway_start_y: Number(event.target.value) })} className="mt-1 h-8 w-full rounded-lg border border-line bg-white px-2 text-[10px] text-ink" /></label>
                      <label className="text-[9px] text-muted">End X<input type="number" min={0} max={100} step={1} value={floorPlan.walkway_end_x} onChange={(event) => setFloorPlan({ ...floorPlan, walkway_end_x: Number(event.target.value) })} className="mt-1 h-8 w-full rounded-lg border border-line bg-white px-2 text-[10px] text-ink" /></label>
                      <label className="text-[9px] text-muted">End Y<input type="number" min={0} max={100} step={1} value={floorPlan.walkway_end_y} onChange={(event) => setFloorPlan({ ...floorPlan, walkway_end_y: Number(event.target.value) })} className="mt-1 h-8 w-full rounded-lg border border-line bg-white px-2 text-[10px] text-ink" /></label>
                    </fieldset>
                  </div>
                  <div className="mt-3 flex flex-wrap gap-1.5">
                    {([
                      ["ENTRANCE", "＋ Entrance"],
                      ["FRONT_DESK", "＋ Front desk"],
                      ["RESTROOM", "＋ Restroom"],
                      ["KITCHEN", "＋ Kitchen"],
                      ["WINDOW", "＋ View / window"],
                      ["WAYPOINT", "＋ Walkway point"],
                      ["EXIT", "＋ Exit"],
                      ["STAIRS", "＋ Stairs"],
                      ["ELEVATOR", "＋ Elevator"],
                      ["BAR", "＋ Bar"],
                    ] as Array<[DiningFloorFeatureType, string]>).map(([type, label]) => (
                      <button key={type} type="button" disabled={!canEdit || floorPlan.features.length >= 30} onClick={() => addFloorFeature(type)} className="rounded-full border border-line px-2 py-1 text-[9px] font-medium text-muted hover:border-forest hover:text-forest disabled:opacity-40">{label}</button>
                    ))}
                  </div>
                  <div className="mt-3 grid gap-2 sm:grid-cols-2">
                    {floorPlan.features.map((feature) => (
                      <div key={feature.id} className="flex items-center gap-2 rounded-lg bg-mist px-2 py-1.5">
                        <span className="min-w-0 flex-1 truncate text-[9px] font-medium">{feature.type.replaceAll("_", " ")}</span>
                        <input aria-label={`${feature.type} label`} maxLength={32} value={feature.label} onChange={(event) => setFloorPlan({ ...floorPlan, features: floorPlan.features.map((item) => item.id === feature.id ? { ...item, label: event.target.value } : item) })} className="h-7 w-28 rounded border border-line bg-white px-1.5 text-[9px]" />
                        <button type="button" disabled={!canEdit} aria-label={`Remove ${feature.label}`} onClick={() => setFloorPlan({ ...floorPlan, features: floorPlan.features.filter((item) => item.id !== feature.id) })} className="rounded px-1.5 py-1 text-[10px] text-red-700 hover:bg-red-50 disabled:opacity-40">×</button>
                      </div>
                    ))}
                  </div>
                  {tableDraft && (
                    <form onSubmit={(event) => void saveDiningTable(event)} className="mt-4 rounded-lg border border-forest/20 bg-mint/30 p-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-[10px] font-semibold">Edit selected table</h4>
                        <button type="button" onClick={() => setTableDraft(null)} className="text-[9px] text-muted underline">Close</button>
                      </div>
                      <fieldset disabled={!canEdit || Boolean(busy)} className="mt-2 grid grid-cols-3 gap-2 disabled:opacity-60">
                        <label className="text-[9px] text-muted">TABLE LABEL
                          <input required maxLength={32} value={tableDraft.table_number} onChange={(event) => setTableDraft({ ...tableDraft, table_number: event.target.value })} className="mt-1 h-8 w-full rounded border border-line bg-white px-2 text-[10px] text-ink" />
                        </label>
                        <label className="text-[9px] text-muted">SEATS
                          <select value={tableDraft.capacity} onChange={(event) => setTableDraft({ ...tableDraft, capacity: Number(event.target.value) })} className="mt-1 h-8 w-full rounded border border-line bg-white px-2 text-[10px] text-ink">{Array.from({ length: 24 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}</select>
                        </label>
                        <label className="text-[9px] text-muted">SHAPE
                          <select value={tableDraft.shape} onChange={(event) => setTableDraft({ ...tableDraft, shape: event.target.value as DiningTable["shape"] })} className="mt-1 h-8 w-full rounded border border-line bg-white px-2 text-[10px] text-ink"><option value="ROUND">Round</option><option value="SQUARE">Square</option></select>
                        </label>
                      </fieldset>
                      <Button type="submit" variant="outline" className="mt-2 w-full" loading={busy === "edit-table"} disabled={!canEdit}>Save table changes</Button>
                    </form>
                  )}
                </div>
              )}
            </Surface>

            <Surface className="p-5">
              <h2 className="text-sm font-semibold">Add a restaurant table</h2>
              {!canEdit && <p className="mt-2 text-[10px] text-muted">Your role can view dining operations but cannot edit the floor plan.</p>}
              <form onSubmit={(event) => void saveTable(event)} className="mt-3 space-y-3">
                <fieldset disabled={!canEdit || Boolean(busy)} className="space-y-3 disabled:opacity-60">
                  <div className="grid grid-cols-2 gap-2">
                    <label className="text-[10px] font-medium">Table number<input required maxLength={32} value={tableNumber} onChange={(event) => setTableNumber(event.target.value)} placeholder="T1" className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs" /></label>
                    <label className="text-[10px] font-medium">Seats<select value={capacity} onChange={(event) => setCapacity(Number(event.target.value))} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs">{Array.from({ length: 24 }, (_, index) => index + 1).map((count) => <option key={count} value={count}>{count}</option>)}</select></label>
                  </div>
                  <label className="block text-[10px] font-medium">Shape<select value={shape} onChange={(event) => setShape(event.target.value as "ROUND" | "SQUARE")} className="mt-1 h-9 w-full rounded-lg border border-line bg-white px-2 text-xs"><option value="ROUND">Round</option><option value="SQUARE">Square</option></select></label>
                  <p className="text-[9px] text-muted">New tables are placed in an open spot. Drag them on the floor plan to fine-tune the layout.</p>
                  <Button type="submit" className="w-full" loading={busy === "table"}>Add table</Button>
                </fieldset>
              </form>

            </Surface>
          </div>

        </>
      )}
    </div>
  );
}
