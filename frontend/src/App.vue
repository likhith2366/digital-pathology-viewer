<script setup lang="ts">
import { ref, computed, onMounted, onUnmounted, nextTick, watch } from "vue";
import OpenSeadragon from "openseadragon";
import { toPng, toJpeg } from "html-to-image";
import {
  Layers,
  Microscope,
  Search,
  Activity,
  ChevronRight,
  Play,
  Plus,
  Minus,
  Maximize,
  MousePointer2,
  Pencil,
  Undo2,
  Check,
  X,
  Download,
  LogOut,
  Clock,
  RefreshCw,
  ArrowLeftRight,
} from "lucide-vue-next";
const clone = (value: any) => JSON.parse(JSON.stringify(value));
const role = ref(sessionStorage.getItem("slideflow-role") || "reviewer");
const stateFilter = ref(""),
  priorityFilter = ref(""),
  sortOrder = ref("alias"),
  brushSize = ref(3),
  coordinates = ref(""),
  scalePixels = ref(100),
  scaleWidth = ref(80);
const tool = ref("polygon"),
  color = ref("#008d79"),
  annotationNote = ref(""),
  threshold = ref(0.72),
  caseNotes = ref(""),
  priority = ref("routine"),
  page = ref(1),
  total = ref(0),
  showCompare = ref(false),
  operations = ref<any>(null),
  registry = ref<any[]>([]),
  team = ref<any[]>([]);
const history = ref<any[]>([]),
  future = ref<any[]>([]),
  editing = ref<any>(null),
  redoPoints = ref<number[][]>([]);
let comparisonViewer: OpenSeadragon.Viewer | undefined,
  renewal: ReturnType<typeof setInterval> | undefined,
  searchTimer: ReturnType<typeof setTimeout> | undefined;
const canWrite = computed(() => role.value !== "observer");
const token = ref(sessionStorage.getItem("slideflow-token") || "");
const username = ref("reviewer"),
  password = ref("demo-review-2026"),
  error = ref(""),
  busy = ref(false);
const cases = ref<any[]>([]),
  algorithms = ref<any[]>([]),
  runs = ref<any[]>([]),
  annotations = ref<any[]>([]),
  events = ref<any[]>([]);
const selectedCase = ref<any>(null),
  scan = ref<any>(null),
  selectedRun = ref(""),
  algorithm = ref(""),
  search = ref(""),
  tab = ref("review");
const heatmap = ref(false),
  mask = ref(false),
  opacity = ref(0.55),
  drawing = ref(false),
  points = ref<number[][]>([]),
  reason = ref(""),
  label = ref("Region of interest"),
  compareId = ref("");
let viewer: OpenSeadragon.Viewer | undefined,
  timer: ReturnType<typeof setInterval> | undefined,
  sequence = 0;
const current = computed(() =>
  runs.value.find((r) => r.id === selectedRun.value),
);
const comparison = computed(() =>
  runs.value.find((r) => r.id === compareId.value),
);
const filtered = computed(() => cases.value);
async function api(path: string, options: any = {}) {
  const response = await fetch("/api/v1/" + path, {
    ...options,
    headers: {
      "Content-Type": "application/json",
      Authorization: "Token " + token.value,
      ...options.headers,
    },
  });
  if (!response.ok) {
    const body = await response
      .json()
      .catch(() => ({ detail: "Request failed" }));
    throw new Error(body.detail || JSON.stringify(body));
  }
  return response.status === 204 ? null : response.json();
}
async function safely(fn: () => Promise<void>) {
  error.value = "";
  try {
    await fn();
  } catch (e: any) {
    error.value = e.message;
  }
}
async function login() {
  await safely(async () => {
    busy.value = true;
    try {
      const r = await api("login", {
        method: "POST",
        body: JSON.stringify({
          username: username.value,
          password: password.value,
        }),
      });
      role.value = r.role;
      sessionStorage.setItem("slideflow-role", r.role);
      token.value = r.token;
      sessionStorage.setItem("slideflow-token", r.token);
      await load();
    } finally {
      busy.value = false;
    }
  });
}
async function logout() {
  await safely(async () => {
    await api("logout", { method: "POST" });
    token.value = "";
    sessionStorage.removeItem("slideflow-token");
    sessionStorage.removeItem("slideflow-case");
    viewer?.destroy();
    viewer = undefined;
  });
}
async function load() {
  const [c, a] = await Promise.all([api("cases"), api("algorithms")]);
  cases.value = c.results;
  total.value = c.count;
  algorithms.value = a;
  algorithm.value = a[0]?.id || "";
  const last = sessionStorage.getItem("slideflow-case");
  if (last) {
    const saved = await api("cases?search=" + encodeURIComponent(last));
    if (saved.results[0]) {
      await selectCase(saved.results[0]);
      return;
    }
  }
  if (c.results[0]) await selectCase(c.results[0]);
}
async function selectCase(c: any) {
  sessionStorage.setItem("slideflow-case", c.alias);
  selectedCase.value = c;
  caseNotes.value = c.notes || "";
  priority.value = c.priority || "routine";
  await selectScan(c.scans[0]);
}
async function selectScan(s: any) {
  scan.value = s;
  history.value = [];
  future.value = [];
  editing.value = null;
  selectedRun.value = "";
  compareId.value = "";
  points.value = [];
  drawing.value = false;
  heatmap.value = false;
  mask.value = false;
  await nextTick();
  initViewer();
  await refresh();
}
async function refresh() {
  if (!scan.value) return;
  const id = scan.value.id;
  const generation = ++sequence;
  const [r, a, e] = await Promise.all([
    api("analysis-runs?scan=" + id),
    api("scans/" + id + "/annotations"),
    api("activity"),
  ]);
  if (scan.value.id !== id || generation !== sequence) return;
  runs.value = r;
  annotations.value = a;
  events.value = e;
  if (!selectedRun.value && r.length) selectedRun.value = r[0].id;
  renderOverlays();
}
function initViewer() {
  viewer?.destroy();
  const s = scan.value;
  if (!s) return;
  viewer = OpenSeadragon({
    id: "slide-viewer",
    drawer: "canvas",
    maxImageCacheCount: 150,
    showNavigationControl: false,
    showNavigator: true,
    navigatorPosition: "BOTTOM_RIGHT",
    animationTime: 0.35,
    tileSources: {
      width: s.width,
      height: s.height,
      tileSize: 256,
      tileOverlap: 0,
      minLevel: 0,
      maxLevel: Math.ceil(Math.log2(Math.max(s.width, s.height))),
      getTileUrl: (z: number, x: number, y: number) =>
        `/api/v1/scans/${s.id}/tiles/${z}/${x}/${y}?ticket=${encodeURIComponent(s.ticket)}`,
    },
  });
  viewer.addHandler("open", renderOverlays);
  viewer.addHandler("animation", () => {
    syncComparison();
    updateScale();
  });
  viewer.addHandler("open", updateScale);
  viewer.addHandler("canvas-click", (event: any) => {
    if (
      !drawing.value ||
      !event.quick ||
      ["freehand", "rectangle"].includes(tool.value)
    )
      return;
    event.preventDefaultAction = true;
    const p = viewer!.viewport.viewportToImageCoordinates(
      viewer!.viewport.pointFromPixel(event.position),
    );
    if (p.x >= 0 && p.y >= 0 && p.x <= s.width && p.y <= s.height) {
      const normalized = [p.x / s.width, p.y / s.height];
      if (tool.value === "eraser") {
        eraseAt(normalized);
        return;
      }
      if (tool.value === "point") points.value = [];
      points.value.push(normalized);
      redoPoints.value = [];
      renderOverlays();
    }
  });
  installDrawing();
  initComparison();
}
function renderOverlays() {
  if (!viewer?.world.getItemCount() || !scan.value) return;
  viewer.clearOverlays();
  const s = scan.value;
  const bounds = new OpenSeadragon.Rect(0, 0, 1, s.height / s.width);
  if (current.value?.state === "ready")
    for (const [kind, enabled] of [
      ["heatmap", heatmap.value],
      ["mask", mask.value],
    ])
      if (enabled) {
        const image = document.createElement("img");
        image.src = `/api/v1/analysis-runs/${current.value.id}/layers/${kind}?ticket=${encodeURIComponent(s.ticket)}`;
        image.style.opacity = String(opacity.value);
        image.style.pointerEvents = "none";
        viewer.addOverlay({ element: image, location: bounds });
      }
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("viewBox", "0 0 1000 1000");
  svg.setAttribute("preserveAspectRatio", "none");
  svg.style.pointerEvents = "none";
  for (const a of [
    ...annotations.value,
    {
      geometry: { points: points.value, type: tool.value },
      color: color.value,
      draft: true,
    },
  ]) {
    if (!a.geometry.points.length) continue;
    const kind =
      a.geometry.type === "point"
        ? "circle"
        : a.geometry.type === "freehand"
          ? "polyline"
          : "polygon";
    const polygon = document.createElementNS(svg.namespaceURI, kind);
    if (kind === "circle") {
      polygon.setAttribute("cx", String(a.geometry.points[0][0] * 1000));
      polygon.setAttribute("cy", String(a.geometry.points[0][1] * 1000));
      polygon.setAttribute("r", "7");
    } else
      polygon.setAttribute(
        "points",
        a.geometry.points
          .map((p: number[]) => `${p[0] * 1000},${p[1] * 1000}`)
          .join(" "),
      );
    polygon.setAttribute(
      "fill",
      kind === "polyline" ? "none" : (a.color || "#008d79") + "22",
    );
    polygon.setAttribute("stroke", a.color || "#008d79");
    polygon.setAttribute(
      "stroke-width",
      String(a.geometry.stroke_width || brushSize.value),
    );
    svg.appendChild(polygon);
  }
  const wrapper = document.createElement("div");
  wrapper.style.pointerEvents = "none";
  svg.style.width = "100%";
  svg.style.height = "100%";
  wrapper.appendChild(svg);
  viewer.addOverlay({ element: wrapper, location: bounds });
}
async function analyze() {
  await safely(async () => {
    busy.value = true;
    try {
      const r = await api("analysis-runs", {
        method: "POST",
        headers: { "Idempotency-Key": crypto.randomUUID() },
        body: JSON.stringify({
          scan_id: scan.value.id,
          algorithm_id: algorithm.value,
          parameters: { threshold: threshold.value },
        }),
      });
      selectedRun.value = r.id;
      await refresh();
    } finally {
      busy.value = false;
    }
  });
}
async function decide(decision: string) {
  await safely(async () => {
    await api(`analysis-runs/${current.value.id}/review`, {
      method: "POST",
      body: JSON.stringify({
        decision,
        reason: reason.value,
        revision: current.value.revision,
      }),
    });
    reason.value = "";
    await refresh();
  });
}
async function saveAnnotation() {
  await safely(async () => {
    const before = editing.value ? clone(editing.value) : null;
    const payload = {
      ...(editing.value
        ? { id: editing.value.id, version: editing.value.version }
        : {}),
      geometry: {
        type: tool.value,
        points: points.value,
        stroke_width: brushSize.value,
      },
      label: label.value,
      color: color.value,
      notes: annotationNote.value,
    };
    const saved = await api(`scans/${scan.value.id}/annotations`, {
      method: "POST",
      body: JSON.stringify(payload),
    });
    history.value.push({
      kind: before ? "update" : "create",
      before,
      after: saved,
    });
    future.value = [];
    points.value = [];
    editing.value = null;
    drawing.value = false;
    await refresh();
  });
}
async function removeAnnotation(a: any) {
  await safely(async () => {
    await api("annotations/" + a.id, {
      method: "DELETE",
      body: JSON.stringify({ version: a.version }),
    });
    history.value.push({ kind: "delete", before: clone(a) });
    future.value = [];
    await refresh();
  });
}
function editAnnotation(a: any) {
  editing.value = clone(a);
  points.value = clone(a.geometry.points);
  tool.value = a.geometry.type;
  color.value = a.color;
  brushSize.value = a.geometry.stroke_width || 3;
  label.value = a.label;
  annotationNote.value = a.notes;
  drawing.value = true;
  renderOverlays();
}
async function undo() {
  if (points.value.length) {
    redoPoints.value.push(points.value.pop()!);
    renderOverlays();
    return;
  }
  await changeHistory(false);
}
async function redo() {
  if (redoPoints.value.length) {
    points.value.push(redoPoints.value.pop()!);
    renderOverlays();
    return;
  }
  await changeHistory(true);
}
async function changeHistory(forward: boolean) {
  await safely(async () => {
    const from = forward ? future : history,
      to = forward ? history : future;
    const action = from.value.at(-1);
    if (!action) return;
    const create = async (a: any) =>
      api(`scans/${scan.value.id}/annotations`, {
        method: "POST",
        body: JSON.stringify({
          geometry: a.geometry,
          label: a.label,
          color: a.color,
          notes: a.notes,
        }),
      });
    const remove = async (a: any) =>
      api("annotations/" + a.id, {
        method: "DELETE",
        body: JSON.stringify({ version: a.version }),
      });
    if (action.kind === "create") {
      if (forward) action.after = await create(action.after);
      else await remove(action.after);
    } else if (action.kind === "delete") {
      if (forward) await remove(action.before);
      else action.before = await create(action.before);
    } else {
      const target = forward ? action.after : action.before;
      const version = (forward ? action.before : action.after).version;
      const saved = await api(`scans/${scan.value.id}/annotations`, {
        method: "POST",
        body: JSON.stringify({ ...target, version }),
      });
      if (forward) action.after = saved;
      else action.before = saved;
    }
    from.value.pop();
    to.value.push(action);
    await refresh();
  });
}
function eraseAt(point: number[]) {
  const hit = annotations.value.find((a) => {
    const pts = a.geometry.points;
    if (a.geometry.type === "point")
      return Math.hypot(pts[0][0] - point[0], pts[0][1] - point[1]) < 0.025;
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [x, y] = pts[i],
        [xj, yj] = pts[j];
      if (
        y > point[1] !== yj > point[1] &&
        point[0] < ((xj - x) * (point[1] - y)) / (yj - y) + x
      )
        inside = !inside;
      if (Math.hypot(x - point[0], y - point[1]) < 0.02) return true;
    }
    return inside;
  });
  if (hit) removeAnnotation(hit);
}
function installDrawing() {
  const el = document.getElementById("slide-viewer")!;
  let active = false,
    start: number[] = [];
  const position = (e: PointerEvent) => {
    const b = el.getBoundingClientRect();
    const p = viewer!.viewport.viewportToImageCoordinates(
      viewer!.viewport.pointFromPixel(
        new OpenSeadragon.Point(e.clientX - b.left, e.clientY - b.top),
      ),
    );
    return [
      Math.max(0, Math.min(1, p.x / scan.value.width)),
      Math.max(0, Math.min(1, p.y / scan.value.height)),
    ];
  };
  el.onpointerdown = (e) => {
    if (!drawing.value || !["freehand", "rectangle"].includes(tool.value))
      return;
    e.preventDefault();
    active = true;
    start = position(e);
    points.value = [start];
    el.setPointerCapture(e.pointerId);
  };
  el.onpointermove = (e) => {
    const cursor = position(e);
    coordinates.value = `${Math.round(cursor[0] * scan.value.width)}, ${Math.round(cursor[1] * scan.value.height)} px`;
    if (!active) return;
    e.preventDefault();
    const p = position(e);
    if (tool.value === "rectangle")
      points.value = [start, [p[0], start[1]], p, [start[0], p[1]]];
    else if (points.value.length < 2000) points.value.push(p);
    renderOverlays();
  };
  el.onpointerup = (e) => {
    if (active) {
      active = false;
      el.releasePointerCapture(e.pointerId);
    }
  };
}
async function searchCases() {
  await safely(async () => {
    const result = await api(
      `cases?search=${encodeURIComponent(search.value)}&page=${page.value}&state=${stateFilter.value}&priority=${priorityFilter.value}&order=${sortOrder.value}`,
    );
    cases.value = result.results;
    total.value = result.count;
  });
}
async function saveCase() {
  await safely(async () => {
    const result = await api("cases/" + selectedCase.value.id, {
      method: "PATCH",
      body: JSON.stringify({
        notes: caseNotes.value,
        priority: priority.value,
      }),
    });
    Object.assign(selectedCase.value, result);
  });
}
async function refreshOps() {
  await safely(async () => {
    operations.value = await api("operations");
    team.value = await api("team");
    if (role.value === "admin") registry.value = await api("registry");
  });
}
async function changeRole(member: any, event: Event) {
  await safely(async () => {
    await api("team", {
      method: "POST",
      body: JSON.stringify({
        organization_id: member.organization_id,
        username: member.user__username,
        role: (event.target as HTMLSelectElement).value,
      }),
    });
    await refreshOps();
  });
}
async function toggleAlgorithm(a: any) {
  await safely(async () => {
    registry.value = await api("registry", {
      method: "PATCH",
      body: JSON.stringify({ id: a.id, active: !a.active }),
    });
    algorithms.value = await api("algorithms");
  });
}
async function retryRun(id: string) {
  await safely(async () => {
    await api(`analysis-runs/${id}/retry`, { method: "POST" });
    await refreshOps();
  });
}
async function snapshot(format = "png") {
  await safely(async () => {
    const element = document.querySelector(".viewer-wrap") as HTMLElement;
    const url =
      format === "jpeg"
        ? await toJpeg(element, { quality: 0.94 })
        : await toPng(element);
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selectedCase.value.alias}-viewport.${format}`;
    a.click();
  });
}
async function renewTicket() {
  if (!scan.value) return;
  await safely(async () => {
    const renewed = await api(`scans/${scan.value.id}/ticket`);
    scan.value.ticket = renewed.ticket;
    renderOverlays();
  });
}
async function initComparison() {
  await nextTick();
  comparisonViewer?.destroy();
  comparisonViewer = undefined;
  if (!showCompare.value || !comparison.value || !scan.value) return;
  const s = scan.value;
  comparisonViewer = OpenSeadragon({
    id: "compare-viewer",
    drawer: "canvas",
    showNavigationControl: false,
    tileSources: {
      width: s.width,
      height: s.height,
      tileSize: 256,
      tileOverlap: 0,
      minLevel: 0,
      maxLevel: Math.ceil(Math.log2(Math.max(s.width, s.height))),
      getTileUrl: (z: number, x: number, y: number) =>
        `/api/v1/scans/${s.id}/tiles/${z}/${x}/${y}?ticket=${encodeURIComponent(s.ticket)}`,
    },
  });
  comparisonViewer.addHandler("open", () => {
    const image = document.createElement("img");
    image.src = `/api/v1/analysis-runs/${comparison.value.id}/layers/heatmap?ticket=${encodeURIComponent(s.ticket)}`;
    image.style.opacity = String(opacity.value);
    comparisonViewer!.addOverlay({
      element: image,
      location: new OpenSeadragon.Rect(0, 0, 1, s.height / s.width),
    });
    syncComparison();
  });
}
function updateScale() {
  if (!viewer?.world.getItemCount()) return;
  const left = viewer.viewport.imageToViewerElementCoordinates(
    new OpenSeadragon.Point(0, 0),
  );
  const right = viewer.viewport.imageToViewerElementCoordinates(
    new OpenSeadragon.Point(100, 0),
  );
  const perPixel = Math.abs(right.x - left.x) / 100;
  const pixels = Math.max(
    1,
    Math.pow(10, Math.floor(Math.log10(90 / perPixel))),
  );
  scalePixels.value = pixels;
  scaleWidth.value = pixels * perPixel;
}
function syncComparison() {
  if (viewer?.world.getItemCount() && comparisonViewer?.world.getItemCount())
    comparisonViewer.viewport.fitBounds(viewer.viewport.getBounds(), true);
}
async function download(format: string) {
  await safely(async () => {
    const r = await fetch(
      `/api/v1/analysis-runs/${current.value.id}/export/${format}`,
      { headers: { Authorization: "Token " + token.value } },
    );
    if (!r.ok) throw new Error("Export failed");
    const url = URL.createObjectURL(await r.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = `${selectedCase.value.alias}-${current.value.version}.${format}`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  });
}
watch([heatmap, mask, opacity, selectedRun], renderOverlays);
watch([showCompare, compareId], initComparison);
watch(search, () => {
  clearTimeout(searchTimer);
  page.value = 1;
  searchTimer = setTimeout(searchCases, 250);
});
watch(page, searchCases);
watch([stateFilter, priorityFilter, sortOrder], () => {
  page.value = 1;
  searchCases();
});
watch(tab, (value) => {
  if (value === "operations") refreshOps();
});
watch(drawing, (value) => {
  if (viewer) {
    const gestures = viewer.gestureSettingsByDeviceType("mouse");
    gestures.dragToPan = !value;
    gestures.clickToZoom = !value;
  }
});
onMounted(() => {
  if (token.value) safely(load);
  timer = setInterval(() => {
    if (token.value && scan.value) safely(refresh);
  }, 2000);
  renewal = setInterval(renewTicket, 30 * 60 * 1000);
});
onUnmounted(() => {
  clearInterval(timer);
  clearInterval(renewal);
  clearTimeout(searchTimer);
  viewer?.destroy();
  comparisonViewer?.destroy();
});
</script>

<template>
  <div v-if="!token" class="login-shell">
    <div class="login-art">
      <div class="brand"><Microscope /> SlideFlow</div>
      <span class="eyebrow">A CLOSER LOOK. A CLEARER WORKFLOW.</span>
      <h1>From slide<br />to shared insight.</h1>
      <p>
        A focused workspace for image exploration,<br />versioned analysis, and
        thoughtful review.
      </p>
      <div class="specimen">
        <i
          v-for="n in 30"
          :key="n"
          :style="{
            left: ((n * 37) % 90) + '%',
            top: ((n * 23) % 80) + '%',
            transform: `rotate(${n * 29}deg)`,
          }"
        ></i>
      </div>
      <small>Synthetic research workspace · Not for diagnostic use</small>
    </div>
    <form class="login-card" @submit.prevent="login">
      <span class="eyebrow">YOUR REVIEW WORKSPACE</span>
      <h2>Welcome back</h2>
      <p>Sign in to pick up where you left off.</p>
      <label>Username<input v-model="username" autocomplete="username" /></label
      ><label
        >Password<input
          v-model="password"
          type="password"
          autocomplete="current-password" /></label
      ><button class="primary" :disabled="busy">
        {{ busy ? "Signing in…" : "Open workspace" }}
        <ChevronRight :size="18" />
      </button>
      <p class="demo-note">
        Local demo credentials are prefilled.<br />All specimens and analysis
        results are synthetic.
      </p>
      <p v-if="error" role="alert" class="error">{{ error }}</p>
    </form>
  </div>
  <div v-else class="app-shell">
    <aside class="rail">
      <div class="logo"><Microscope :size="25" /></div>
      <button
        :class="{ active: tab === 'review' }"
        title="Review workspace"
        @click="tab = 'review'"
      >
        <Layers /></button
      ><button
        :class="{ active: tab === 'activity' }"
        title="Audit history"
        @click="tab = 'activity'"
      >
        <Activity /></button
      ><button
        title="Operations and team"
        :class="{ active: tab === 'operations' }"
        @click="tab = 'operations'"
      >
        <RefreshCw />
      </button>
      <div class="rail-bottom">
        <span class="avatar">DR</span
        ><button title="Sign out" @click="logout"><LogOut :size="19" /></button>
      </div>
    </aside>
    <aside class="inbox">
      <div class="brand">SlideFlow<span class="version">LAB</span></div>
      <div class="inbox-heading">
        <h2>Case inbox</h2>
        <span class="count">{{ total }}</span>
      </div>
      <p class="muted">Your next discovery starts here.</p>
      <div class="search">
        <Search :size="16" /><input
          v-model="search"
          aria-label="Search cases"
          placeholder="Search case ID…"
        />
      </div>
      <div class="inbox-filters">
        <select v-model="stateFilter" aria-label="Filter run status">
          <option value="">All states</option>
          <option>queued</option>
          <option>running</option>
          <option>ready</option>
          <option>failed</option></select
        ><select v-model="priorityFilter" aria-label="Filter priority">
          <option value="">All priorities</option>
          <option>routine</option>
          <option>urgent</option>
          <option>secondary</option></select
        ><select v-model="sortOrder" aria-label="Sort cases">
          <option value="alias">Case ID</option>
          <option value="-created_at">Newest first</option>
          <option value="created_at">Oldest first</option>
        </select>
      </div>
      <div class="section-label">
        SYNTHETIC COLLECTION <span>{{ total }} CASES</span>
      </div>
      <div class="case-list">
        <button
          v-for="c in filtered"
          :key="c.id"
          class="case-card"
          :class="{ selected: selectedCase?.id === c.id }"
          @click="safely(() => selectCase(c))"
        >
          <div>
            <span class="case-icon"><Layers :size="18" /></span
            ><strong>{{ c.alias }}</strong
            ><ChevronRight :size="14" />
          </div>
          <p>{{ c.scans.length }} slide · Research specimen</p>
          <span class="case-tag">Available for review</span>
        </button>
        <p v-if="!filtered.length" class="muted">No matching cases.</p>
      </div>
      <div class="pagination">
        <button :disabled="page <= 1" @click="page--">Previous</button
        ><span>{{ page }}</span
        ><button :disabled="page * 50 >= total" @click="page++">Next</button>
      </div>
      <div class="inbox-foot">
        <span class="live-dot"></span> Local workspace <span>v0.1</span>
      </div>
    </aside>
    <main>
      <header>
        <div class="breadcrumb">
          Workspace <ChevronRight :size="13" /> Case review
          <ChevronRight :size="13" /><strong>{{ selectedCase?.alias }}</strong>
        </div>
        <div class="header-right">
          <span class="synthetic">SYNTHETIC DATA</span
          ><span class="avatar small">DR</span><span>{{ role }}</span>
        </div>
      </header>
      <div v-if="error" role="alert" class="error banner">
        {{ error }}<button @click="error = ''">Dismiss</button>
      </div>
      <div v-show="tab === 'review'" class="review-page">
        <section class="title-row">
          <div>
            <div class="eyebrow">DIGITAL SLIDE WORKSPACE</div>
            <h1>
              {{ selectedCase?.alias }} <span class="pill">Research</span>
            </h1>
            <p>
              {{ scan?.name }} <span class="dot-separator">·</span>
              {{ scan?.width }} × {{ scan?.height }} px
            </p>
          </div>
          <button class="subtle" @click="safely(refresh)">
            <RefreshCw :size="16" /> Refresh
          </button>
        </section>
        <div class="case-controls">
          <label
            >Slide<select
              :value="scan?.id"
              @change="
                safely(() =>
                  selectScan(
                    selectedCase.scans.find(
                      (s: any) =>
                        s.id === ($event.target as HTMLSelectElement).value,
                    ),
                  ),
                )
              "
            >
              <option v-for="s in selectedCase?.scans" :value="s.id">
                {{ s.name }}
              </option>
            </select></label
          ><label
            >Priority<select v-model="priority" :disabled="!canWrite">
              <option>routine</option>
              <option>urgent</option>
              <option>secondary</option>
            </select></label
          ><input
            v-model="caseNotes"
            aria-label="Case notes"
            placeholder="Case notes…"
            :disabled="!canWrite"
          /><button :disabled="!canWrite" @click="saveCase">Save case</button>
        </div>
        <div class="workspace">
          <section class="viewer-card">
            <div class="viewer-top">
              <span
                ><span class="live-dot"></span>
                {{ scan?.name?.split(" · ")[0] }}
                <span class="muted">/ Brightfield simulation</span></span
              ><span class="muted">Pyramidal view</span>
            </div>
            <div class="viewer-wrap">
              <div id="slide-viewer"></div>
              <div class="viewer-tools">
                <button
                  title="Pan"
                  :class="{ chosen: !drawing }"
                  @click="drawing = false"
                >
                  <MousePointer2 :size="18" /></button
                ><button
                  title="Draw polygon"
                  :class="{ chosen: drawing }"
                  :disabled="!canWrite"
                  @click="
                    tool = 'polygon';
                    drawing = !drawing;
                  "
                >
                  <Pencil :size="18" /></button
                ><span></span
                ><button title="Zoom in" @click="viewer?.viewport.zoomBy(1.5)">
                  <Plus :size="18" /></button
                ><button
                  title="Zoom out"
                  @click="viewer?.viewport.zoomBy(0.67)"
                >
                  <Minus :size="18" /></button
                ><button title="Fit slide" @click="viewer?.viewport.goHome()">
                  <Maximize :size="17" />
                </button>
              </div>
              <div v-if="drawing" class="draw-hint">
                {{ tool }} · {{ points.length }} points
                <button
                  @click="
                    points.pop();
                    renderOverlays();
                  "
                >
                  <Undo2 :size="15" /></button
                ><button
                  :disabled="
                    points.length <
                    (tool === 'point' ? 1 : tool === 'freehand' ? 2 : 3)
                  "
                  @click="saveAnnotation"
                >
                  Save region
                </button>
              </div>
              <span class="viewer-caption"
                >SYNTHETIC SPECIMEN / NO CLINICAL INFERENCE</span
              >
            </div>
            <div v-if="showCompare && comparison" class="comparison-surface">
              <div class="section-heading">
                Comparison · v{{ comparison.version }} ·
                {{ comparison.id.slice(0, 8) }}
              </div>
              <div id="compare-viewer"></div>
            </div>
            <div class="viewer-bottom">
              <span
                ><MousePointer2 :size="14" /> Scroll to zoom · Drag to
                explore</span
              ><span>{{ annotations.length }} saved regions</span>
            </div>
            <div class="layer-strip">
              <div><Layers :size="18" /><strong>Display layers</strong></div>
              <label
                ><input
                  type="checkbox"
                  v-model="heatmap"
                  :disabled="current?.state !== 'ready'"
                />
                Heatmap</label
              ><label
                ><input
                  type="checkbox"
                  v-model="mask"
                  :disabled="current?.state !== 'ready'"
                />
                Mask</label
              ><label class="opacity"
                >Opacity
                <input
                  type="range"
                  min="0"
                  max="1"
                  step=".05"
                  v-model.number="opacity"
                />{{ Math.round(opacity * 100) }}%</label
              >
            </div>
            <div class="annotation-tools">
              <select
                v-model="tool"
                aria-label="Drawing tool"
                :disabled="!canWrite"
                @change="
                  drawing = true;
                  points = [];
                "
              >
                <option value="polygon">Polygon</option>
                <option value="freehand">Freehand brush</option>
                <option value="rectangle">Rectangle</option>
                <option value="point">Point</option>
                <option value="eraser">Eraser</option></select
              ><label class="brush-size"
                >Stroke
                <input
                  type="range"
                  v-model.number="brushSize"
                  min="1"
                  max="20"
                  aria-label="Brush size" /></label
              ><input
                type="color"
                v-model="color"
                aria-label="Annotation color"
              /><button
                :disabled="!canWrite || (!points.length && !history.length)"
                @click="undo"
              >
                Undo</button
              ><button
                :disabled="!canWrite || (!redoPoints.length && !future.length)"
                @click="redo"
              >
                Redo</button
              ><button @click="snapshot('png')">Viewport PNG</button
              ><button @click="snapshot('jpeg')">JPEG</button>
            </div>
            <div class="annotations-panel">
              <div class="section-heading">
                <h3>
                  Annotations
                  <span class="count">{{ annotations.length }}</span>
                </h3>
                <button
                  class="text-button"
                  :disabled="!canWrite"
                  @click="drawing = true"
                >
                  <Plus :size="15" /> Add region
                </button>
              </div>
              <label v-if="drawing" class="annotation-label"
                >Region label <input v-model="label" maxlength="120" /><input
                  v-model="annotationNote"
                  placeholder="Annotation note"
                  aria-label="Annotation note"
              /></label>
              <p v-if="!annotations.length" class="muted">
                Mark a region to add your perspective. Annotations are saved
                independently of model results.
              </p>
              <div v-for="a in annotations" :key="a.id" class="annotation-row">
                <span class="annotation-swatch"></span
                ><strong>{{ a.label }}</strong
                ><span class="muted"
                  >{{ a.geometry.points.length }} vertices · v{{
                    a.version
                  }}</span
                ><button
                  title="Edit annotation"
                  :disabled="!canWrite"
                  @click="editAnnotation(a)"
                >
                  <Pencil :size="14" /></button
                ><button
                  title="Delete annotation"
                  :disabled="!canWrite"
                  @click="removeAnnotation(a)"
                >
                  <X :size="14" />
                </button>
              </div>
            </div>
          </section>
          <aside class="analysis-panel">
            <div class="panel-heading">
              <div class="analysis-icon"><Activity :size="20" /></div>
              <div>
                <h2>Analysis studio</h2>
                <p>Reproducible. Versioned. Traceable.</p>
              </div>
            </div>
            <label class="field-label"
              >ALGORITHM<select v-model="algorithm">
                <option v-for="a in algorithms" :value="a.id">
                  {{ a.name }} · v{{ a.version }}
                </option>
              </select></label
            ><label class="field-label"
              >THRESHOLD
              <input
                type="number"
                min=".1"
                max=".99"
                step=".01"
                v-model.number="threshold"
                :disabled="!canWrite"
                aria-label="Algorithm threshold"
            /></label>
            <div class="model-note">
              <span class="live-dot"></span> CPU-ready
              <span>Pixel-derived features</span>
            </div>
            <button
              class="primary"
              :disabled="busy || !scan || !algorithm || !canWrite"
              @click="analyze"
            >
              <Play :size="16" /> Run analysis
            </button>
            <div class="divider"></div>
            <div class="section-heading">
              <h3>Run history</h3>
              <span class="count">{{ runs.length }}</span>
            </div>
            <select v-if="runs.length" v-model="selectedRun">
              <option v-for="r in runs" :value="r.id">
                v{{ r.version }} · {{ r.state }} · {{ r.id.slice(0, 8) }}
              </option>
            </select>
            <div v-if="!current" class="empty-state">
              <Activity :size="28" />
              <h3>A fresh perspective awaits</h3>
              <p>
                Run an algorithm to explore synthetic metrics and image
                overlays.
              </p>
            </div>
            <template v-else
              ><div class="run-status">
                <span :class="['status', current.state]">{{
                  current.state
                }}</span><span class="muted"
                  >Attempt {{ current.attempt }}</span
                >
              </div>
              <p v-if="current.error" class="error">{{ current.error }}</p>
              <p
                v-if="current.state === 'queued' || current.state === 'running'"
                class="muted progress-note"
              >
                <Clock :size="16" /> {{ current.stage }} · This panel updates
                automatically.
              </p>
              <template v-if="current.state === 'ready'"
                ><div class="metric-grid">
                  <div>
                    <span>Mask coverage</span
                    ><strong
                      >{{ current.metrics.coverage?.toFixed(1)
                      }}<small>%</small></strong
                    >
                  </div>
                  <div>
                    <span>{{ current.algorithm_id.startsWith("image-") ? "Image contrast" : "Synthetic quality" }}</span
                    ><strong
                      >{{ current.metrics.quality?.toFixed(1)
                      }}<small>/100</small></strong
                    >
                  </div>
                </div>
                <div class="metric-line">
                  <span>{{ current.algorithm_id.startsWith("image-") ? "Mask components" : "Generated regions" }}</span
                  ><strong>{{ current.metrics.regions }}</strong>
                </div>
                <div
                  class="compare"
                  v-if="runs.filter((r) => r.state === 'ready').length > 1"
                >
                  <label
                    ><ArrowLeftRight :size="15" /> Compare with<select
                      v-model="compareId"
                    >
                      <option value="">Select a previous run</option>
                      <option
                        v-for="r in runs.filter(
                          (r) => r.state === 'ready' && r.id !== current.id,
                        )"
                        :value="r.id"
                      >
                        v{{ r.version }} · {{ r.id.slice(0, 8) }}
                      </option>
                    </select></label
                  ><label v-if="comparison" class="compare-toggle"
                    ><input type="checkbox" v-model="showCompare" /> Aligned
                    image comparison</label
                  >
                  <p v-if="comparison">
                    Coverage delta:
                    <strong
                      >{{
                        (
                          current.metrics.coverage - comparison.metrics.coverage
                        ).toFixed(2)
                      }}
                      percentage points</strong
                    >
                  </p>
                </div>
                <div class="divider"></div>
                <h3>Review decision</h3>
                <p v-if="current.decisions.length" class="decision-note">
                  Latest: {{ current.decisions.at(-1).decision }} · revision
                  {{ current.revision }}
                </p>
                <textarea
                  v-model="reason"
                  placeholder="Review notes (required to reject)"
                  aria-label="Review reason"
                ></textarea>
                <div class="review-buttons">
                  <button
                    class="accept"
                    :disabled="!canWrite"
                    @click="decide('accepted')"
                  >
                    <Check :size="16" /> Accept</button
                  ><button
                    class="reject"
                    :disabled="!canWrite"
                    @click="decide('rejected')"
                  >
                    <X :size="16" /> Reject
                  </button>
                </div>
                <div class="divider"></div>
                <h3>Export this version</h3>
                <div class="export-buttons">
                  <button
                    v-for="f in ['csv', 'json', 'h5', 'pdf', 'png']"
                    @click="download(f)"
                  >
                    <Download :size="14" />{{ f.toUpperCase() }}
                  </button>
                </div></template
              >
              <p class="provenance">
                Run {{ current.id.slice(0, 8) }}<br />Model v{{
                  current.version
                }}
                · Original results preserved
              </p></template
            >
          </aside>
        </div>
        <footer>
          <span>Designed for careful review.</span
          ><span>Research demonstration · Synthetic data only</span>
        </footer>
      </div>
      <section v-if="tab === 'activity'" class="activity-page">
        <span class="eyebrow">EVERY ACTION HAS A HISTORY</span>
        <h1>Workspace activity</h1>
        <p class="muted">
          An append-only record of analysis, annotation, review, and export
          actions.
        </p>
        <div v-for="e in events" class="event">
          <Activity :size="17" />
          <div>
            <strong>{{ e.action }}</strong>
            <p>{{ e.target }}</p>
          </div>
          <time>{{ new Date(e.created_at).toLocaleString() }}</time>
        </div>
        <p v-if="!events.length">
          No activity yet. Start by analyzing a slide.
        </p>
      </section>
      <section v-if="tab === 'operations'" class="activity-page">
        <span class="eyebrow">SYSTEM HEALTH AND GOVERNANCE</span>
        <h1>Operations</h1>
        <button @click="refreshOps">Refresh status</button>
        <div v-if="operations" class="operations-grid">
          <div class="card">
            <h3>Queue</h3>
            <p v-for="(count, state) in operations.states">
              {{ state }}: {{ count }}
            </p>
            <p>{{ operations.mode }}</p>
          </div>
          <div class="card">
            <h3>Storage</h3>
            <p>
              {{ (operations.storage_bytes / 1024 / 1024).toFixed(1) }} MB used
              /
              {{ (operations.quota_bytes / 1024 / 1024 / 1024).toFixed(1) }} GB
              quota
            </p>
            <p>{{ operations.outbox_pending }} events awaiting delivery</p>
          </div>
          <div class="card">
            <h3>Workers</h3>
            <p v-for="w in operations.workers">
              {{ w.name }} · {{ new Date(w.seen_at).toLocaleTimeString() }}
            </p>
          </div>
        </div>
        <h2>Failed runs</h2>
        <div v-for="r in operations?.dead_letters" class="event">
          <div>
            {{ r.id }}
            <p>{{ r.error }}</p>
          </div>
          <button :disabled="!canWrite" @click="retryRun(r.id)">
            Create retry
          </button>
        </div>
        <h2>Team access</h2>
        <div v-for="m in team" class="event">
          <strong>{{ m.user__username }}</strong><select
            v-if="role === 'admin'"
            :value="m.role"
            :aria-label="'Role for ' + m.user__username"
            @change="changeRole(m, $event)"
          >
            <option>admin</option>
            <option>reviewer</option>
            <option>observer</option></select
          ><span v-else>{{ m.role }}</span
          ><span>{{ m.organization__name }}</span>
        </div>
        <template v-if="role === 'admin'"
          ><h2>Algorithm registry</h2>
          <div v-for="a in registry" class="event">
            <strong>{{ a.name }} v{{ a.version }}</strong
            ><span>{{ a.active ? "Active" : "Archived" }}</span
            ><button @click="toggleAlgorithm(a)">
              {{ a.active ? "Archive" : "Activate" }}
            </button>
          </div></template
        >
      </section>
    </main>
  </div>
</template>

