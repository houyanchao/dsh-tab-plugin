window.__ModuleLoader__.load({
	id: "dsh-tab-plugin",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react = require("react");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		let react_jsx_runtime = require("react/jsx-runtime");
		let react_dom = require("react-dom");
		// src/client/controller.ts
		const EMPTY_PANEL_ID = "dsh-tab-plugin-empty";
		const STORAGE_KEY = "dsh-tab-plugin.window.v1";
		function readWindow() {
			try {
				const saved = sessionStorage.getItem(STORAGE_KEY);
				const value = JSON.parse(saved ?? "null");
				if (value && typeof value === "object" && "ids" in value && Array.isArray(value.ids)) {
					const ids = [...new Set(value.ids.filter((id) => typeof id === "string" && id !== ""))];
					const scope = "scope" in value && typeof value.scope === "string" ? value.scope : null;
					const recent = "recent" in value && Array.isArray(value.recent) ? [...new Set(value.recent.filter((id) => ids.includes(id)))] : [];
					const pendingOwners = /* @__PURE__ */ new Map();
					if ("pendingOwners" in value && Array.isArray(value.pendingOwners)) {
						for (const entry of value.pendingOwners) if (Array.isArray(entry) && ids.includes(entry[0]) && typeof entry[1] === "string" && entry[1]) pendingOwners.set(entry[0], entry[1]);
					}
					return {
						ids,
						empty: "empty" in value && value.empty === true,
						scope,
						recent,
						pendingOwners
					};
				}
			} catch {}
			return {
				ids: [],
				empty: false,
				scope: null,
				recent: [],
				pendingOwners: /* @__PURE__ */ new Map()
			};
		}
		function currentSession(list, previous) {
			if ("current" in list) return list.current ?? null;
			if (previous && list.byId[previous]?.retainedBy?.mainView) return previous;
			return Object.values(list.byId).find((row) => row.retainedBy?.mainView)?.id ?? null;
		}
		function recentWorkspace(items, list) {
			let latest;
			let latestTime = -Infinity;
			for (const item of items) {
				let time = -Infinity;
				for (const id of item.sessionIds) {
					const row = list.byId[id];
					if (row) time = Math.max(time, row.updatedAt);
				}
				if (time === -Infinity) time = Date.parse(item.createdAt);
				if (!latest || time > latestTime) {
					latest = item;
					latestTime = time;
				}
			}
			return latest;
		}
		function createTabController(ctx) {
			const { sessions, workspaces, uiWorkspace, layout } = ctx;
			const saved = readWindow();
			let { ids, empty, scope, recent } = saved;
			const { pendingOwners } = saved;
			let restoring = scope !== null;
			let restoreEmpty = empty;
			let hostActive = null;
			let observedPanel = empty ? EMPTY_PANEL_ID : void 0;
			let lastOwner;
			let lastLooseCwd;
			let disposed = false;
			let queued = false;
			let request = null;
			let stored;
			const listeners = /* @__PURE__ */ new Set();
			const references = /* @__PURE__ */ new Map();
			let sourceItems;
			const owners = /* @__PURE__ */ new Map();
			let choices = [];
			let snapshot = {
				tabs: [],
				activeId: null,
				creating: false,
				scope,
				workspaces: choices,
				hasUngrouped: false,
				createWorkspaceName: null
			};
			function indexWorkspaces(items) {
				if (items === sourceItems) return;
				sourceItems = items;
				owners.clear();
				for (const workspace of items) for (const id of workspace.sessionIds) if (!owners.has(id)) owners.set(id, workspace.workspaceId);
				const next = items.map(({ workspaceId: id, title, path }) => ({
					id,
					name: title?.trim() || path.split(/[/\\]/).filter(Boolean).pop() || path,
					path
				}));
				if (next.length !== choices.length || next.some((item, index) => {
					const other = choices[index];
					return other?.id !== item.id || other.name !== item.name || other.path !== item.path;
				})) choices = next;
			}
			function ownerOf(id, list) {
				let key = id;
				let visited;
				while (key) {
					const owner = owners.get(key) ?? pendingOwners.get(key);
					if (owner !== void 0) return owner;
					const row = list.byId[key];
					if (row?.origin !== "subagent" || visited?.has(key)) break;
					visited ??= /* @__PURE__ */ new Set();
					visited.add(key);
					key = row.parentId;
				}
				return "";
			}
			function choose(eligible, selected) {
				if (selected && eligible.includes(selected)) return selected;
				return recent.find((id) => eligible.includes(id)) ?? eligible[0] ?? null;
			}
			function navigate(id) {
				if (id !== null) {
					uiWorkspace.openSession(id);
					observedPanel = null;
					empty = false;
				} else {
					layout.selectPanel(EMPTY_PANEL_ID);
					observedPanel = EMPTY_PANEL_ID;
					empty = true;
					sessions.clear?.();
				}
			}
			function creationLocation(list, items, selected) {
				const owner = scope ?? (selected ? ownerOf(selected, list) : lastOwner);
				if (owner) return { workspaceId: owner };
				if (owner === "") {
					const recentLoose = recent.find((id) => ownerOf(id, list) === "" && list.byId[id]?.cwd);
					const cwd = (selected && ownerOf(selected, list) === "" ? list.byId[selected]?.cwd : void 0) ?? (recentLoose ? list.byId[recentLoose]?.cwd : void 0) ?? lastLooseCwd;
					return cwd ? { cwd } : {};
				}
				const workspace = recentWorkspace(items, list);
				return workspace ? { workspaceId: workspace.workspaceId } : {};
			}
			function sync() {
				if (disposed) return;
				const list = sessions.list.getSnapshot();
				const work = workspaces.list.getSnapshot();
				const workspaceReady = work.phase === void 0 || work.phase === "ready";
				const ready = list.phase === "ready" && workspaceReady;
				indexWorkspaces(work.items);
				const removedScope = Boolean(scope && workspaceReady && !choices.some((item) => item.id === scope));
				if (removedScope) scope = null;
				if (lastOwner && workspaceReady && !choices.some((item) => item.id === lastOwner)) lastOwner = void 0;
				const archived = new Set(work.archivedSessionIds);
				if (list.phase === "ready") ids = ids.filter((id) => list.byId[id] && !archived.has(id));
				const openIds = new Set(ids);
				recent = recent.filter((id) => openIds.has(id));
				for (const [id, owner] of pendingOwners) if (owners.has(id) || !openIds.has(id) || workspaceReady && !choices.some((item) => item.id === owner)) pendingOwners.delete(id);
				const current = currentSession(list, hostActive);
				hostActive = current;
				const panel = layout.panelInfo ? layout.panelInfo.getSnapshot().activePanelId : observedPanel;
				if (empty && current && panel === null) empty = false;
				const selected = !empty && current && list.byId[current] && !archived.has(current) ? current : null;
				const lostSelection = scope !== null && !empty && !selected && snapshot.activeId && !openIds.has(snapshot.activeId);
				if (ready && (restoring || removedScope || lostSelection)) {
					const keepEmpty = restoring && restoreEmpty && empty && !removedScope;
					restoring = false;
					if (!keepEmpty) {
						const eligible = scope === null ? ids : ids.filter((id) => ownerOf(id, list) === scope);
						const next = selected && (scope === null || ownerOf(selected, list) === scope) ? selected : choose(eligible, null);
						if (next !== selected || !next && !empty) {
							navigate(next);
							sync();
							return;
						}
					}
				}
				if (selected && !restoring) {
					const owner = ownerOf(selected, list);
					if (scope !== null && workspaceReady) scope = owner;
					if (!openIds.has(selected)) {
						ids.push(selected);
						openIds.add(selected);
					}
					if (recent[0] !== selected) recent = [selected, ...recent.filter((id) => id !== selected)];
					lastOwner = owner;
					if (!owner && list.byId[selected]?.cwd) lastLooseCwd = list.byId[selected].cwd;
				}
				if (selected && sessions.retain && !references.has(selected)) {
					const ref = sessions.retain(selected, { source: "dsh-tab-plugin" });
					references.set(selected, ref);
					ref.ready.catch(() => {});
				}
				for (const [id, ref] of references) if (!openIds.has(id)) {
					references.delete(id);
					ref.release();
				}
				const serialized = JSON.stringify({
					ids,
					empty,
					...scope !== null && { scope },
					...recent.length && { recent },
					...pendingOwners.size && { pendingOwners: [...pendingOwners] }
				});
				if (serialized !== stored) {
					stored = serialized;
					try {
						sessionStorage.setItem(STORAGE_KEY, serialized);
					} catch {}
				}
				let hasUngrouped = false;
				const tabs = [];
				for (const id of ids) {
					const owner = ownerOf(id, list);
					if (owner === "") hasUngrouped = true;
					if (scope !== null && owner !== scope) continue;
					const row = list.byId[id];
					const title = row?.title?.trim() || (!row?.blank && row?.displayTitle !== id ? row?.displayTitle ?? "" : "");
					tabs.push({
						id,
						title,
						workspaceId: owner,
						running: row?.running === true
					});
				}
				const activeId = selected && (scope === null || ownerOf(selected, list) === scope) ? selected : null;
				const target = creationLocation(list, work.items, activeId);
				const createWorkspaceName = target.workspaceId ? choices.find((item) => item.id === target.workspaceId)?.name ?? null : null;
				const creating = request !== null;
				const sameTabs = tabs.length === snapshot.tabs.length && tabs.every((tab, index) => {
					const previous = snapshot.tabs[index];
					return previous?.id === tab.id && previous.title === tab.title && previous.running === tab.running && previous.workspaceId === tab.workspaceId;
				});
				if (sameTabs && snapshot.activeId === activeId && snapshot.creating === creating && snapshot.scope === scope && snapshot.workspaces === choices && snapshot.createWorkspaceName === createWorkspaceName && snapshot.hasUngrouped === hasUngrouped) return;
				snapshot = {
					tabs: sameTabs ? snapshot.tabs : tabs,
					activeId,
					creating,
					scope,
					workspaces: choices,
					hasUngrouped,
					createWorkspaceName
				};
				for (const notify of listeners) notify();
			}
			function schedule() {
				if (queued || disposed) return;
				queued = true;
				queueMicrotask(() => {
					queued = false;
					sync();
				});
			}
			const stops = [sessions.list.subscribe(schedule), workspaces.list.subscribe(schedule)];
			if (layout.panelInfo) stops.push(layout.panelInfo.subscribe(schedule));
			if (empty) navigate(null);
			sync();
			function open(id) {
				if (disposed) return;
				navigate(id);
				sync();
			}
			function setScope(next) {
				if (disposed) return;
				sync();
				if (scope === next || next && !choices.some((item) => item.id === next)) return;
				const list = sessions.list.getSnapshot();
				layout.beginNavigation();
				const phase = workspaces.list.getSnapshot().phase;
				if (list.phase !== "ready" || phase !== void 0 && phase !== "ready") {
					scope = next;
					restoring = true;
					restoreEmpty = false;
					sync();
					return;
				}
				const target = choose(next === null ? ids : ids.filter((id) => ownerOf(id, list) === next), snapshot.activeId);
				if (target !== snapshot.activeId || !target && !empty) navigate(target);
				scope = next;
				restoring = false;
				sync();
			}
			function close(id) {
				if (disposed) return;
				sync();
				const visible = snapshot.tabs;
				const index = visible.findIndex((tab) => tab.id === id);
				if (index < 0) return;
				if (id === snapshot.activeId || visible.length === 1) navigate(visible[index + 1]?.id ?? visible[index - 1]?.id ?? null);
				ids = ids.filter((candidate) => candidate !== id);
				sync();
			}
			function move(id, toIndex) {
				if (disposed || !Number.isInteger(toIndex)) return;
				sync();
				const visible = snapshot.tabs.map((tab) => tab.id);
				const from = visible.indexOf(id);
				const to = Math.max(0, Math.min(visible.length - 1, toIndex));
				if (from < 0 || from === to) return;
				const slots = new Set(visible);
				visible.splice(from, 1);
				visible.splice(to, 0, id);
				let index = 0;
				ids = ids.map((key) => slots.has(key) ? visible[index++] : key);
				sync();
			}
			async function createSession(signal) {
				const location = creationLocation(sessions.list.getSnapshot(), workspaces.list.getSnapshot().items, snapshot.activeId);
				const id = await sessions.create(location);
				if (disposed) return;
				if (!ids.includes(id)) ids.push(id);
				if (location.workspaceId) pendingOwners.set(id, location.workspaceId);
				if (!signal.aborted) navigate(id);
				sync();
			}
			return {
				getSnapshot: () => snapshot,
				subscribe: (notify) => {
					if (disposed) return () => {};
					listeners.add(notify);
					return () => {
						listeners.delete(notify);
					};
				},
				observePanel(id) {
					if (layout.panelInfo || observedPanel === id) return;
					observedPanel = id;
					schedule();
				},
				open,
				close,
				move,
				setScope,
				create() {
					if (disposed) return Promise.resolve();
					if (request) return request;
					sync();
					request = createSession(layout.beginNavigation()).finally(() => {
						request = null;
						sync();
					});
					sync();
					return request;
				},
				dispose() {
					if (disposed) return;
					disposed = true;
					for (const stop of stops) stop();
					listeners.clear();
					for (const ref of references.values()) ref.release();
					references.clear();
				}
			};
		}
		// \0dsh-css:src/client/empty.module.css?484b51d7cf.mjs
		const css$2 = ".JPyonW_panel{flex-direction:column;min-width:0;height:100%;min-height:0;display:flex}.JPyonW_content{text-align:center;flex-direction:column;flex:1;justify-content:center;align-items:center;padding:24px;display:flex}.JPyonW_title{color:var(--dsw-alias-label-primary,inherit);margin:0;font-size:18px;font-weight:600}.JPyonW_hint{color:var(--dsw-alias-label-secondary,GrayText);margin:6px 0 0;font-size:14px;line-height:1.5}.JPyonW_actions{justify-items:center;gap:6px;margin-top:14px;display:grid}";
		const tagId$2 = "dsh-tab-plugin/empty.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$2) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-tab-plugin";
			tag.dataset.pluginCss = tagId$2;
			tag.textContent = css$2;
			document.head.appendChild(tag);
		}
		var empty_module_css_484b51d7cf_default = {
			"actions": "JPyonW_actions",
			"content": "JPyonW_content",
			"hint": "JPyonW_hint",
			"panel": "JPyonW_panel",
			"title": "JPyonW_title"
		};
		// src/client/EmptyPanel.tsx
		function EmptyPanel({ t, controller }) {
			const { scope, creating } = (0, react.useSyncExternalStore)(controller.subscribe, controller.getSnapshot);
			const [failedScope, setFailedScope] = (0, react.useState)();
			async function create() {
				setFailedScope(void 0);
				try {
					await controller.create();
				} catch {
					if (scope !== null) setFailedScope(scope);
				}
			}
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				"data-dsh-tab-plugin-empty": "",
				className: empty_module_css_484b51d7cf_default.panel,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: empty_module_css_484b51d7cf_default.content,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
						className: empty_module_css_484b51d7cf_default.title,
						children: t(scope === null ? "empty.title" : "empty.filtered")
					}), scope === null ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: empty_module_css_484b51d7cf_default.hint,
						children: t("empty.hint")
					}) : /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
						className: empty_module_css_484b51d7cf_default.actions,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Button, {
							variant: "outline",
							disabled: creating,
							onClick: () => void create(),
							children: t("empty.create")
						}), failedScope === scope && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
							className: empty_module_css_484b51d7cf_default.hint,
							role: "alert",
							children: t("error.create")
						})]
					})]
				})
			});
		}
		// \0dsh-css:src/client/tabs.module.css?cd3456580b.mjs
		const css$1 = ".-xCQiq_mount{pointer-events:auto;flex:none;width:100%;min-width:0;container-type:inline-size}.-xCQiq_strip{--tabs-page:var(--dsw-alias-bg-base,Canvas);--tabs-text:var(--dsw-alias-label-primary,CanvasText);--tabs-frame:var(--dsw-specific-sidebar-fill,ButtonFace);--tabs-ink:var(--dsw-alias-label-secondary,CanvasText);--tabs-muted:var(--dsw-alias-label-tertiary,GrayText);--tabs-edge:var(--dsw-alias-border-l3,ButtonBorder);--tabs-divider:var(--dsw-alias-border-l2,ButtonBorder);--tabs-hover:var(--dsw-alias-interactive-bg-hover,color-mix(in srgb, currentColor 8%, transparent));--tabs-pressed:var(--dsw-alias-interactive-bg-active,var(--tabs-hover));--tabs-focus:var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,Highlight));--tabs-wing:8px;isolation:isolate;box-sizing:border-box;min-width:0;height:38px;padding-inline:max(0px, var(--dsh-frame-leading-clearance,0px)) 8px;background:var(--tabs-frame);color:var(--tabs-ink);font:inherit;align-items:flex-end;display:flex;position:relative}.-xCQiq_strip:before{content:\"\";z-index:-1;inset-inline:0;background:var(--tabs-edge);pointer-events:none;height:1px;position:absolute;bottom:0}.-xCQiq_list{box-sizing:border-box;min-width:0;height:100%;padding-inline:10px var(--tabs-wing);overscroll-behavior-x:contain;scrollbar-width:none;-webkit-app-region:no-drag;flex:0 auto;align-items:flex-end;display:flex;overflow:auto hidden}.-xCQiq_list::-webkit-scrollbar,.-xCQiq_list:empty{display:none}.-xCQiq_list[data-overflow-start]{--tabs-fade-left:transparent}.-xCQiq_list[data-overflow-end]{--tabs-fade-right:transparent}.-xCQiq_list:is([data-overflow-start],[data-overflow-end]){mask-image:linear-gradient(to right, var(--tabs-fade-left,black), black 10px, black calc(100% - 10px), var(--tabs-fade-right,black))}.-xCQiq_item{isolation:isolate;--tabs-ideal-width:176px;flex:0 1 var(--tabs-close-width,var(--tabs-ideal-width));box-sizing:border-box;width:var(--tabs-close-width,var(--tabs-ideal-width));user-select:none;min-width:88px;height:32px;display:flex;position:relative;container:-xCQiq_dsh-session-tab/inline-size}.-xCQiq_item[data-active]{z-index:1;color:var(--tabs-text)}.-xCQiq_item[data-settling]{z-index:2}.-xCQiq_item[data-dragging]{z-index:3;will-change:transform}.-xCQiq_list[data-reordering],.-xCQiq_list[data-reordering] button{cursor:grabbing}.-xCQiq_item[data-dragging]:not([data-active]) .-xCQiq_tab{background:var(--tabs-page);color:var(--tabs-text);box-shadow:inset 0 0 0 1px var(--tabs-edge);border-radius:8px 8px 0 0}.-xCQiq_item[data-dragging]:before,.-xCQiq_item[data-dragging]+.-xCQiq_item:before{visibility:hidden}@media (prefers-reduced-motion:no-preference){.-xCQiq_list[data-reordering] .-xCQiq_item:not([data-dragging]){transition:transform .14s cubic-bezier(.2,.7,.2,1)}}.-xCQiq_surface{bottom:0;left:calc(0px - var(--tabs-wing));width:calc(100% + 2 * var(--tabs-wing));background:linear-gradient(to top, var(--tabs-frame) 1px, transparent 1px);z-index:-1;pointer-events:none;height:100%;display:flex;position:absolute}.-xCQiq_surface svg{flex:none;height:100%;display:block}.-xCQiq_surface svg:last-child{transform:scaleX(-1)}.-xCQiq_surfaceCenter{border-top:1px solid var(--tabs-edge);background:var(--tabs-page);flex:1}.-xCQiq_item:not([data-active])+.-xCQiq_item:not([data-active]):before{content:\"\";inset-inline-start:0;background:var(--tabs-divider);pointer-events:none;width:1px;height:14px;position:absolute;top:9px}.-xCQiq_strip button{appearance:none;color:inherit;font:inherit;cursor:pointer;-webkit-app-region:no-drag;background:0 0;border:0}.-xCQiq_strip button:focus-visible{outline:2px solid var(--tabs-focus);outline-offset:-2px}.-xCQiq_filter{box-sizing:border-box;-webkit-app-region:no-drag;flex:none;align-self:center;min-width:0;max-width:min(172px,36%);margin-inline:8px;padding-inline-end:11px;display:flex;position:relative}.-xCQiq_filter:after{content:\"\";background:var(--tabs-edge);pointer-events:none;width:1px;height:16px;position:absolute;inset-block-start:50%;inset-inline-end:0;transform:translateY(-50%)}.-xCQiq_filter>span{max-width:100%}.-xCQiq_filter+.-xCQiq_list{padding-inline-start:var(--tabs-wing)}.-xCQiq_filter+.-xCQiq_list:empty+.-xCQiq_add{margin-inline-start:6px}.-xCQiq_strip .-xCQiq_filterButton{--filter-accent:var(--dsw-alias-state-business-primary,Highlight);--filter-fill:var(--tabs-hover);--filter-hover:var(--tabs-pressed);--filter-pressed:var(--dsw-alias-interactive-bg-hover-accent,var(--tabs-pressed));box-sizing:border-box;border:1px solid var(--tabs-divider);corner-shape:round;background:var(--filter-fill);min-width:0;max-width:100%;height:26px;font-size:var(--dsh-content-font-size-secondary,13px);color:var(--tabs-text);border-radius:999px;align-items:center;gap:5px;padding-inline:9px 7px;line-height:1.4;display:flex}.-xCQiq_strip .-xCQiq_filterButton[data-filtered]{--filter-fill:color-mix(in srgb, var(--filter-accent) 9%, var(--tabs-frame));--filter-hover:color-mix(in srgb, var(--filter-accent) 15%, var(--tabs-frame));--filter-pressed:color-mix(in srgb, var(--filter-accent) 20%, var(--tabs-frame));border-color:color-mix(in srgb, var(--filter-accent) 26%, var(--tabs-divider))}.-xCQiq_filterButton[data-filtered] .-xCQiq_filterIcon{color:var(--filter-accent)}.-xCQiq_strip .-xCQiq_filterButton[aria-expanded=true]{background:var(--filter-hover)}.-xCQiq_strip .-xCQiq_filterButton:focus-visible{outline-offset:1px}.-xCQiq_filterButton .-xCQiq_filterIcon,.-xCQiq_filterButton .-xCQiq_chevron{fill:none;stroke:currentColor;stroke-width:1.3px;stroke-linecap:round;stroke-linejoin:round;flex:none;display:block}.-xCQiq_filterIcon{width:14px;height:14px;color:var(--tabs-ink)}.-xCQiq_chevron{width:11px;height:11px;color:var(--tabs-ink)}.-xCQiq_filterName,.-xCQiq_qualifier{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}.-xCQiq_qualifier{max-width:48%;color:var(--tabs-ink);margin-inline-start:5px;font-size:.85em;font-weight:400}.-xCQiq_strip .-xCQiq_tab{text-align:start;min-width:0;height:100%;font-size:var(--dsh-content-font-size-secondary,13px);border-radius:8px;flex:auto;align-items:center;padding-block:0;padding-inline:12px 31px;font-weight:400;line-height:1.4;display:flex}.-xCQiq_item[data-active] .-xCQiq_tab{font-weight:500}.-xCQiq_title{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}.-xCQiq_status,.-xCQiq_strip .-xCQiq_close{position:absolute;top:50%;transform:translateY(-50%)}.-xCQiq_item[data-running] .-xCQiq_tab{padding-inline-end:52px}.-xCQiq_status{pointer-events:none;inset-inline-end:34px}.-xCQiq_strip .-xCQiq_close,.-xCQiq_strip .-xCQiq_add{corner-shape:round;color:var(--tabs-muted);border-radius:50%;flex:none;place-items:center;padding:0;display:inline-grid}.-xCQiq_strip .-xCQiq_close{width:24px;height:24px;inset-inline-end:5px}.-xCQiq_strip .-xCQiq_add{width:28px;height:28px;color:var(--tabs-ink);border-radius:12px;align-self:flex-end;margin-block-end:2px}.-xCQiq_list:empty+.-xCQiq_add{margin-inline-start:12px}.-xCQiq_close svg,.-xCQiq_add svg{fill:none;stroke:currentColor;stroke-width:1.5px;stroke-linecap:round;width:14px;height:14px;display:block}.-xCQiq_add svg{width:16px;height:16px}.-xCQiq_strip .-xCQiq_add:disabled{opacity:.45;cursor:progress}.-xCQiq_error{inset-inline-end:8px;box-sizing:border-box;border:1px solid var(--tabs-edge);background:var(--dsw-alias-bg-layer-2,Canvas);max-width:calc(100% - 16px);color:var(--tabs-text);font-size:var(--dsh-content-font-size-secondary,13px);border-radius:8px;padding:6px 10px;line-height:1.4;position:absolute;top:calc(100% + 4px)}@media (hover:hover) and (pointer:fine){.-xCQiq_strip .-xCQiq_tab{padding-block-end:4px}.-xCQiq_status,.-xCQiq_strip .-xCQiq_close{top:calc(50% - 2px)}.-xCQiq_strip .-xCQiq_add{margin-block-end:4px}.-xCQiq_item:not([data-active])+.-xCQiq_item:not([data-active]):before{top:7px}.-xCQiq_item:not([data-active]):after{content:\"\";z-index:-1;background:var(--tabs-hover);opacity:0;pointer-events:none;border-radius:10px;position:absolute;inset:0 3px 4px}.-xCQiq_list:not([data-reordering]) .-xCQiq_item:not([data-active],[data-settling]):hover:after{opacity:1}.-xCQiq_item:has(>.-xCQiq_tab:active):after{background:var(--tabs-pressed)}.-xCQiq_item:hover:before,.-xCQiq_item:hover+.-xCQiq_item:before{opacity:0}.-xCQiq_strip .-xCQiq_close:before{content:\"\";z-index:-1;corner-shape:round;pointer-events:none;border-radius:50%;position:absolute;inset:2px}.-xCQiq_list:not([data-reordering]) .-xCQiq_close:hover:before{background:var(--tabs-pressed)}.-xCQiq_list:not([data-reordering]) .-xCQiq_close:active:before{background:var(--dsw-alias-interactive-bg-hover-accent,var(--tabs-pressed))}.-xCQiq_strip .-xCQiq_add:hover:enabled{background:var(--tabs-hover)}.-xCQiq_strip .-xCQiq_filterButton:hover{background:var(--filter-hover)}.-xCQiq_strip .-xCQiq_filterButton:active{background:var(--filter-pressed)}.-xCQiq_strip .-xCQiq_add:active:enabled{background:var(--tabs-pressed)}.-xCQiq_strip .-xCQiq_close:hover,.-xCQiq_strip .-xCQiq_add:hover:enabled{color:var(--tabs-text)}@container -xCQiq_dsh-session-tab (width<=103px){.-xCQiq_item:not([data-active]) .-xCQiq_close{visibility:hidden}.-xCQiq_item:not([data-active]) .-xCQiq_tab{padding-inline-end:12px}.-xCQiq_item:not([data-active])[data-running] .-xCQiq_tab{padding-inline-end:31px}.-xCQiq_item:not([data-active]) .-xCQiq_status{inset-inline-end:12px}}@media (prefers-reduced-motion:no-preference){.-xCQiq_item:before,.-xCQiq_item:after{transition:opacity var(--ds-transition-duration-fast,.1s) ease-out}}}@media (hover:none),(pointer:coarse){.-xCQiq_strip{height:44px}.-xCQiq_strip .-xCQiq_filterButton{height:36px}.-xCQiq_item{height:40px}.-xCQiq_strip .-xCQiq_close{width:32px;height:32px;inset-inline-end:0}.-xCQiq_strip .-xCQiq_add{width:36px;height:36px}.-xCQiq_item:not([data-active])+.-xCQiq_item:not([data-active]):before{top:13px}.-xCQiq_item[data-running] .-xCQiq_tab{padding-inline-end:50px}}@media (prefers-reduced-motion:reduce){.-xCQiq_status rect{opacity:1;animation:none}}@container (width<=520px){.-xCQiq_item{--tabs-ideal-width:150px;min-width:84px}}@container (width<=360px){.-xCQiq_filter{max-width:41%;margin-inline:4px;padding-inline-end:7px}.-xCQiq_strip .-xCQiq_filterButton{gap:3px;padding-inline:6px}}@media (forced-colors:active){.-xCQiq_strip{--tabs-frame:Canvas;--tabs-page:Canvas;--tabs-edge:ButtonText;--tabs-divider:ButtonBorder;--tabs-focus:Highlight}.-xCQiq_surface{forced-color-adjust:none}.-xCQiq_filter:after{background:buttontext}.-xCQiq_strip .-xCQiq_filterButton,.-xCQiq_strip .-xCQiq_filterButton[data-filtered]{border-color:buttontext}}";
		const tagId$1 = "dsh-tab-plugin/tabs.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$1) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-tab-plugin";
			tag.dataset.pluginCss = tagId$1;
			tag.textContent = css$1;
			document.head.appendChild(tag);
		}
		var tabs_module_css_cd3456580b_default = {
			"add": "-xCQiq_add",
			"chevron": "-xCQiq_chevron",
			"close": "-xCQiq_close",
			"dsh-session-tab": "-xCQiq_dsh-session-tab",
			"error": "-xCQiq_error",
			"filter": "-xCQiq_filter",
			"filterButton": "-xCQiq_filterButton",
			"filterIcon": "-xCQiq_filterIcon",
			"filterName": "-xCQiq_filterName",
			"item": "-xCQiq_item",
			"list": "-xCQiq_list",
			"mount": "-xCQiq_mount",
			"qualifier": "-xCQiq_qualifier",
			"status": "-xCQiq_status",
			"strip": "-xCQiq_strip",
			"surface": "-xCQiq_surface",
			"surfaceCenter": "-xCQiq_surfaceCenter",
			"tab": "-xCQiq_tab",
			"title": "-xCQiq_title"
		};
		// src/client/TabSurface.tsx
		const shoulder = "M0 31.5 A8.5 8.5 0 0 0 8.5 23 V9 A8.5 8.5 0 0 1 17 .5 H18";
		function Shoulder() {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
				width: "18",
				height: "32",
				viewBox: "0 0 18 32",
				preserveAspectRatio: "none",
				focusable: "false",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					d: `${shoulder} V32 H0 Z`,
					fill: "var(--tabs-page)"
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					d: shoulder,
					fill: "none",
					stroke: "var(--tabs-edge)",
					vectorEffect: "non-scaling-stroke"
				})]
			});
		}
		function TabSurface() {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: tabs_module_css_cd3456580b_default.surface,
				"aria-hidden": "true",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Shoulder, {}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: tabs_module_css_cd3456580b_default.surfaceCenter }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Shoulder, {})
				]
			});
		}
		// src/client/tabDrag.ts
		const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
		/** Start tracking one tab press. A tap or a touch gesture keeps its browser behavior. */
		function startTabPointerDrag(event, list, item, options) {
			if (!event.isPrimary || event.button !== 0 || !["mouse", "pen"].includes(event.pointerType) || event.ctrlKey || item.parentElement !== list || list.children.length < 2) return () => {};
			const nodes = Array.from(list.children);
			const from = nodes.indexOf(item);
			const pointer = event.pointerId;
			const startX = event.clientX;
			const startY = event.clientY;
			const initialBox = item.getBoundingClientRect();
			const grabFraction = clamp((startX - initialBox.left) / initialBox.width, 0, 1);
			const listeners = new AbortController();
			const clickGuard = new AbortController();
			const capture = {
				capture: true,
				signal: listeners.signal
			};
			const animations = [];
			let x = startX;
			let y = event.clientY;
			let grabbing = false;
			let finished = false;
			let frame = 0;
			let previousTime = 0;
			let viewportWidth = 0;
			let maxScroll = 0;
			let slots = [];
			let destination = from;
			const sameList = () => list.isConnected && list.children.length === nodes.length && nodes.every((node, index) => list.children[index] === node);
			const overRail = (clientY, rail = list.getBoundingClientRect()) => clientY >= rail.top - 24 && clientY <= rail.bottom + 24;
			function schedule() {
				if (!frame && grabbing && !finished) frame = requestAnimationFrame(update);
			}
			function update(time, scroll = true) {
				frame = 0;
				if (!sameList() || list.clientWidth !== viewportWidth) {
					finish(false);
					return;
				}
				const rail = list.getBoundingClientRect();
				if (scroll && maxScroll && overRail(y, rail)) {
					const edge = Math.min(44, rail.width / 4);
					const strength = clamp((x - (rail.right - edge)) / edge, 0, 1) - clamp((rail.left + edge - x) / edge, 0, 1);
					const elapsed = clamp(time - previousTime, 1, 32);
					if (strength) {
						const distance = Math.sign(strength) * Math.max(1, strength ** 2 * elapsed * .85);
						const next = clamp(list.scrollLeft + distance, 0, maxScroll);
						if (Math.abs(next - list.scrollLeft) >= .5) {
							list.scrollLeft = next;
							schedule();
						}
					}
				}
				previousTime = time;
				const source = slots[from];
				const left = clamp(x - rail.left + list.scrollLeft - grabFraction * source.width, slots[0].landing, slots[slots.length - 1].landing);
				item.style.transform = `translateX(${left - source.left}px)`;
				let next = 0;
				while (next + 1 < slots.length && left > (slots[next].landing + slots[next + 1].landing) / 2) next++;
				if (next === destination) return;
				destination = next;
				for (let i = 0; i < nodes.length; i++) {
					if (i === from) continue;
					let shift = 0;
					if (i > from && i <= next) shift = source.left - slots[from + 1].left;
					if (i < from && i >= next) shift = source.left + source.width - slots[from - 1].left - slots[from - 1].width;
					nodes[i].style.transform = shift ? `translateX(${shift}px)` : "";
				}
			}
			function guardClick() {
				const guard = {
					capture: true,
					signal: clickGuard.signal
				};
				document.addEventListener("click", (click) => {
					if (!click.detail || click.button !== 0 || !(click.target instanceof Node) || !list.contains(click.target)) return;
					if ("pointerId" in click && click.pointerId !== pointer) return;
					click.preventDefault();
					click.stopImmediatePropagation();
					clickGuard.abort();
				}, guard);
				document.addEventListener("pointerdown", () => clickGuard.abort(), {
					...guard,
					once: true
				});
			}
			function begin() {
				guardClick();
				options.onStart();
				if (!sameList()) {
					finish(false);
					return false;
				}
				const rail = list.getBoundingClientRect();
				viewportWidth = list.clientWidth;
				maxScroll = Math.max(0, list.scrollWidth - viewportWidth);
				const width = item.getBoundingClientRect().width;
				slots = nodes.map((node, index) => {
					const rect = node.getBoundingClientRect();
					const left = rect.left - rail.left + list.scrollLeft;
					return {
						left,
						width: rect.width,
						landing: index > from ? left + rect.width - width : left
					};
				});
				grabbing = true;
				list.dataset.reordering = "";
				item.dataset.dragging = "";
				previousTime = performance.now();
				try {
					item.setPointerCapture(pointer);
				} catch {
					finish(false, false);
					return false;
				}
				resize.observe(list);
				return true;
			}
			function finish(commit, animate = true) {
				if (finished) return;
				finished = true;
				listeners.abort();
				structure.disconnect();
				resize.disconnect();
				cancelAnimationFrame(frame);
				if (item.hasPointerCapture(pointer)) item.releasePointerCapture(pointer);
				if (!grabbing) return;
				const settle = animate && list.isConnected && !matchMedia("(prefers-reduced-motion: reduce)").matches;
				const before = settle ? nodes.map((node) => node.getBoundingClientRect().left) : [];
				try {
					if (commit && sameList()) options.onCommit(destination);
				} finally {
					delete list.dataset.reordering;
					delete item.dataset.dragging;
					for (const node of nodes) node.style.removeProperty("transform");
					const after = settle ? nodes.map((node) => node.getBoundingClientRect().left) : [];
					for (let i = 0; i < after.length; i++) {
						const delta = before[i] - after[i];
						const node = nodes[i];
						if (Math.abs(delta) < .5 || !node.isConnected || node.parentElement !== list) continue;
						const animation = node.animate([{ transform: `translateX(${delta}px)` }, { transform: "translateX(0)" }], {
							duration: 145,
							easing: "cubic-bezier(.2,.75,.25,1)"
						});
						animations.push(animation);
						if (node === item) {
							item.dataset.settling = "";
							animation.onfinish = animation.oncancel = () => {
								delete item.dataset.settling;
							};
						}
					}
				}
			}
			const structure = new MutationObserver(() => {
				if (!sameList()) finish(false, false);
			});
			const resize = new ResizeObserver(() => {
				if (list.clientWidth !== viewportWidth) finish(false, false);
			});
			for (let ancestor = list; ancestor; ancestor = ancestor.parentElement) structure.observe(ancestor, { childList: true });
			window.addEventListener("pointermove", (move) => {
				if (move.pointerId !== pointer) return;
				if (!(move.buttons & 1)) return finish(false);
				x = move.clientX;
				y = move.clientY;
				if (!grabbing) {
					const horizontal = Math.abs(x - startX);
					if (horizontal < 5 || horizontal < Math.abs(y - startY) || !overRail(y) || !begin()) return;
				}
				move.preventDefault();
				schedule();
			}, capture);
			window.addEventListener("pointerup", (up) => {
				if (up.pointerId !== pointer || up.button !== 0) return;
				if (grabbing) {
					if (!overRail(up.clientY)) return finish(false);
					x = up.clientX;
					y = up.clientY;
					cancelAnimationFrame(frame);
					update(performance.now(), false);
				}
				finish(grabbing);
			}, capture);
			window.addEventListener("pointercancel", (cancel) => {
				if (cancel.pointerId === pointer) finish(false);
			}, capture);
			window.addEventListener("lostpointercapture", (lost) => {
				if (lost.pointerId === pointer && (lost.target === item || lost.target === document)) finish(false);
			}, capture);
			window.addEventListener("blur", () => finish(false), { signal: listeners.signal });
			document.addEventListener("visibilitychange", () => {
				if (document.hidden) finish(false);
			}, capture);
			document.addEventListener("keydown", (key) => {
				if (key.key !== "Escape") return;
				if (grabbing) {
					key.preventDefault();
					key.stopImmediatePropagation();
				}
				finish(false);
			}, capture);
			list.addEventListener("scroll", schedule, {
				passive: true,
				signal: listeners.signal
			});
			return () => {
				finish(false, false);
				clickGuard.abort();
				for (const animation of animations) animation.cancel();
			};
		}
		// src/client/WorkspaceFilter.tsx
		const optionId = (scope) => scope === null ? "all" : "workspace:" + scope;
		function WorkspaceFilter({ scope, workspaces, hasUngrouped, t, onChange }) {
			const [open, setOpen] = (0, react.useState)(false);
			const trigger = (0, react.useRef)(null);
			const selectedLabel = (0, react.useRef)(null);
			(0, react.useEffect)(() => {
				setOpen(false);
			}, [scope]);
			(0, react.useEffect)(() => {
				if (!open) return;
				const frame = requestAnimationFrame(() => {
					selectedLabel.current?.closest("button[role=\"menuitem\"]")?.focus();
				});
				return () => cancelAnimationFrame(frame);
			}, [open]);
			const all = t("filter.all");
			const ungrouped = t("filter.ungrouped");
			const name = scope === null ? all : workspaces.find((workspace) => workspace.id === scope)?.name ?? ungrouped;
			const label = t("filter.label", { name });
			const option = (value, title, path) => ({
				id: optionId(value),
				label: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					ref: value === scope ? selectedLabel : void 0,
					"aria-current": value === scope || void 0,
					title: path,
					children: title
				})
			});
			const items = [
				option(null, all),
				{
					type: "separator",
					id: "separator"
				},
				...workspaces.map((workspace) => option(workspace.id, workspace.name, workspace.path))
			];
			if (hasUngrouped || scope === "") items.push(option("", ungrouped));
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
				className: tabs_module_css_cd3456580b_default.filter,
				onKeyDownCapture: (event) => {
					if (open && event.key === "Tab") {
						trigger.current?.focus({ preventScroll: true });
						setOpen(false);
					}
				},
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Menu, {
					open,
					portal: true,
					dense: true,
					autoFocus: true,
					items,
					selectedId: optionId(scope),
					onClose: () => setOpen(false),
					onSelect: (id) => {
						setOpen(false);
						onChange(id === optionId(null) ? null : id.slice(10));
						requestAnimationFrame(() => trigger.current?.focus({ preventScroll: true }));
					},
					anchor: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
						ref: trigger,
						className: tabs_module_css_cd3456580b_default.filterButton,
						type: "button",
						"data-filtered": scope !== null || void 0,
						"data-dsh-tab-plugin": "workspace-filter",
						"aria-haspopup": "menu",
						"aria-expanded": open,
						"aria-label": label,
						title: label,
						onClick: () => setOpen((value) => !value),
						onKeyDown: (event) => {
							if (event.key === "ArrowDown" && !open) {
								event.preventDefault();
								event.stopPropagation();
								setOpen(true);
							}
						},
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
								className: tabs_module_css_cd3456580b_default.filterIcon,
								"aria-hidden": "true",
								viewBox: "0 0 16 16",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M2 3h12L9.4 8.4v3.7l-2.8 1.3v-5Z" })
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
								className: tabs_module_css_cd3456580b_default.filterName,
								children: name
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
								className: tabs_module_css_cd3456580b_default.chevron,
								"aria-hidden": "true",
								viewBox: "0 0 12 12",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m3 4.75 3 3 3-3" })
							})
						]
					})
				})
			});
		}
		// src/client/TabStrip.tsx
		const panelSelector = "[data-slot=\"main.conversation\"] > [data-phase], [data-dsh-tab-plugin-empty]";
		function revealTab(list, item) {
			const area = list.getBoundingClientRect();
			const tab = item.getBoundingClientRect();
			const padding = getComputedStyle(list);
			const left = area.left + parseFloat(padding.paddingLeft);
			const right = area.right - parseFloat(padding.paddingRight);
			if (tab.left < left) list.scrollLeft += tab.left - left;
			else if (tab.right > right) list.scrollLeft += tab.right - right;
		}
		function markOverflow(list) {
			list.toggleAttribute("data-overflow-start", list.scrollLeft > 1);
			list.toggleAttribute("data-overflow-end", list.scrollWidth - list.clientWidth - list.scrollLeft > 1);
		}
		function isMouseClick(event) {
			if (!event.detail) return false;
			if ("pointerType" in event.nativeEvent) return event.nativeEvent.pointerType === "mouse";
			return matchMedia("(hover: hover) and (pointer: fine)").matches;
		}
		function useTabMount() {
			const [mount, setMount] = (0, react.useState)(null);
			(0, react.useLayoutEffect)(() => {
				const seat = document.createElement("div");
				seat.dataset.dshTabPlugin = "mount";
				seat.className = tabs_module_css_cd3456580b_default.mount;
				const locate = () => {
					if (seat.isConnected) return;
					observer.disconnect();
					const panel = document.querySelector(panelSelector);
					if (panel) {
						panel.prepend(seat);
						for (let node = panel; node; node = node.parentElement) observer.observe(node, { childList: true });
						setMount(seat);
					} else {
						setMount(null);
						observer.observe(document.body, {
							childList: true,
							subtree: true
						});
					}
				};
				const observer = new MutationObserver(locate);
				locate();
				return () => {
					observer.disconnect();
					seat.remove();
				};
			}, []);
			return mount;
		}
		function TabStrip({ controller, t, usePanelInfo }) {
			const panelId = usePanelInfo((panel) => panel.activePanelId);
			(0, react.useLayoutEffect)(() => {
				controller.observePanel(panelId);
			}, [controller, panelId]);
			const mount = useTabMount();
			const { tabs, activeId, creating, scope, workspaces, hasUngrouped, createWorkspaceName } = (0, react.useSyncExternalStore)(controller.subscribe, controller.getSnapshot);
			const scroller = (0, react.useRef)(null);
			const createButton = (0, react.useRef)(null);
			const tabButtons = (0, react.useRef)(/* @__PURE__ */ new Map());
			const pendingFocus = (0, react.useRef)(null);
			const widthAtClose = (0, react.useRef)(null);
			const stopDrag = (0, react.useRef)(void 0);
			const [error, setError] = (0, react.useState)(null);
			(0, react.useLayoutEffect)(() => () => {
				stopDrag.current?.();
			}, [mount]);
			const releaseWidth = () => {
				widthAtClose.current = null;
				scroller.current?.style.removeProperty("--tabs-close-width");
			};
			(0, react.useLayoutEffect)(() => {
				stopDrag.current?.();
				stopDrag.current = void 0;
				pendingFocus.current = null;
				releaseWidth();
				if (scroller.current) scroller.current.scrollLeft = 0;
			}, [scope]);
			(0, react.useEffect)(() => {
				if (!error) return;
				const timer = window.setTimeout(() => setError(null), 5e3);
				return () => window.clearTimeout(timer);
			}, [error]);
			(0, react.useLayoutEffect)(() => {
				const list = scroller.current;
				if (!mount || !list) return;
				const reveal = () => {
					if (widthAtClose.current !== null && widthAtClose.current !== mount.clientWidth) releaseWidth();
					const item = activeId ? tabButtons.current.get(activeId)?.parentElement : null;
					if (item && !list.hasAttribute("data-reordering")) revealTab(list, item);
					markOverflow(list);
				};
				reveal();
				const observer = new ResizeObserver(reveal);
				observer.observe(list);
				observer.observe(mount);
				return () => observer.disconnect();
			}, [
				activeId,
				mount,
				scope
			]);
			(0, react.useEffect)(() => {
				const list = scroller.current;
				if (!list) return;
				const measure = () => markOverflow(list);
				const wheel = (event) => {
					if (list.hasAttribute("data-reordering")) return;
					if (event.defaultPrevented || event.ctrlKey || event.shiftKey || event.metaKey || event.altKey || event.deltaX || !event.deltaY) return;
					const step = event.deltaMode === WheelEvent.DOM_DELTA_LINE ? 16 : event.deltaMode === WheelEvent.DOM_DELTA_PAGE ? list.clientWidth : 1;
					const target = Math.max(0, Math.min(list.scrollWidth - list.clientWidth, list.scrollLeft + event.deltaY * step));
					if (Math.abs(target - list.scrollLeft) < .5) return;
					event.preventDefault();
					list.scrollLeft = target;
				};
				list.addEventListener("scroll", measure, { passive: true });
				list.addEventListener("wheel", wheel, { passive: false });
				return () => {
					list.removeEventListener("scroll", measure);
					list.removeEventListener("wheel", wheel);
				};
			}, [mount]);
			(0, react.useLayoutEffect)(() => {
				if (scroller.current) markOverflow(scroller.current);
				if (pendingFocus.current === null || !mount) return;
				const frame = requestAnimationFrame(() => {
					const id = pendingFocus.current;
					pendingFocus.current = null;
					if (id === null) return;
					const button = tabButtons.current.get(id) ?? createButton.current;
					button?.focus({ preventScroll: true });
					if (id && scroller.current && button?.parentElement) revealTab(scroller.current, button.parentElement);
				});
				return () => cancelAnimationFrame(frame);
			}, [tabs, mount]);
			const open = (id) => {
				setError(null);
				if (controller.getSnapshot().activeId === id) return;
				try {
					controller.open(id);
				} catch {
					pendingFocus.current = null;
					setError("error.open");
				}
			};
			const close = (id, index, mouse = false) => {
				setError(null);
				const item = tabButtons.current.get(id)?.parentElement;
				if (mouse && tabs[index + 1] && item && mount && scroller.current) {
					scroller.current.style.setProperty("--tabs-close-width", item.getBoundingClientRect().width + "px");
					widthAtClose.current = mount.clientWidth;
				} else releaseWidth();
				if (tabs.length === 1 || item?.contains(document.activeElement)) pendingFocus.current = (activeId !== id ? activeId : null) ?? tabs[index + 1]?.id ?? tabs[index - 1]?.id ?? "";
				try {
					controller.close(id);
				} catch {
					releaseWidth();
					pendingFocus.current = null;
					setError("error.close");
				}
			};
			const create = async () => {
				releaseWidth();
				setError(null);
				try {
					await controller.create();
				} catch {
					setError("error.create");
				}
			};
			const navigate = (event, index) => {
				if (event.defaultPrevented || event.metaKey || event.altKey) return;
				if (event.ctrlKey) {
					const previous = event.shiftKey ? "PageUp" : "ArrowLeft";
					const next = event.shiftKey ? "PageDown" : "ArrowRight";
					if (event.key !== previous && event.key !== next) return;
					event.preventDefault();
					event.stopPropagation();
					const to = index + (event.key === previous ? -1 : 1);
					if (to >= 0 && to < tabs.length) {
						const id = tabs[index].id;
						pendingFocus.current = id;
						controller.move(id, to);
					}
					return;
				}
				if (event.shiftKey) return;
				let target;
				switch (event.key) {
					case "ArrowLeft":
						target = (index + tabs.length - 1) % tabs.length;
						break;
					case "ArrowRight":
						target = (index + 1) % tabs.length;
						break;
					case "Home":
						target = 0;
						break;
					case "End":
						target = tabs.length - 1;
						break;
					case "Delete":
						event.preventDefault();
						event.stopPropagation();
						close(tabs[index].id, index);
						return;
					default: return;
				}
				event.preventDefault();
				event.stopPropagation();
				const id = tabs[target].id;
				tabButtons.current.get(id)?.focus({ preventScroll: true });
				if (id !== activeId) pendingFocus.current = id;
				open(id);
			};
			const startDrag = (event, id) => {
				const list = scroller.current;
				const item = event.currentTarget.parentElement;
				if (!list || !item || !event.isPrimary || event.button !== 0 || event.pointerType === "touch") return;
				stopDrag.current?.();
				stopDrag.current = startTabPointerDrag(event.nativeEvent, list, item, {
					onStart: releaseWidth,
					onCommit(toIndex) {
						if (!controller.getSnapshot().tabs.some((tab) => tab.id === id)) return;
						(0, react_dom.flushSync)(() => {
							controller.move(id, toIndex);
							open(id);
						});
					}
				});
			};
			if (!mount) return null;
			const focusable = tabs.some((tab) => tab.id === activeId) ? activeId : tabs[0]?.id;
			const createsUngrouped = scope === "" || scope === null && hasUngrouped && tabs.some((tab) => tab.id === activeId && tab.workspaceId === "");
			const createTarget = createWorkspaceName ?? (createsUngrouped ? t("filter.ungrouped") : null);
			const createLabel = creating ? t("tab.creating") : createTarget ? t("tab.createIn", { name: createTarget }) : t("tab.create");
			const workspaceNames = new Map(workspaces.map((workspace) => [workspace.id, workspace.name]));
			workspaceNames.set("", t("filter.ungrouped"));
			const firstOwner = /* @__PURE__ */ new Map();
			const ambiguous = /* @__PURE__ */ new Set();
			if (scope === null) for (const tab of tabs) {
				const title = tab.title.trim() || t("tab.untitled");
				const previous = firstOwner.get(title);
				if (previous !== void 0 && previous !== tab.workspaceId) ambiguous.add(title);
				else firstOwner.set(title, tab.workspaceId);
			}
			return (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: tabs_module_css_cd3456580b_default.strip,
				"data-dsh-tab-plugin": "strip",
				"data-window-drag": "",
				onPointerLeave: (event) => {
					if (event.pointerType === "mouse" && !scroller.current?.hasAttribute("data-reordering")) releaseWidth();
				},
				onKeyDownCapture: releaseWidth,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(WorkspaceFilter, {
						scope,
						workspaces,
						hasUngrouped,
						t,
						onChange: (next) => {
							setError(null);
							try {
								controller.setScope(next);
							} catch {
								setError("error.filter");
							}
						}
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						ref: scroller,
						className: tabs_module_css_cd3456580b_default.list,
						role: "tablist",
						"aria-label": t("tabs.label"),
						children: tabs.map((tab, index) => {
							const active = activeId === tab.id;
							const title = tab.title.trim() || t("tab.untitled");
							const workspaceName = workspaceNames.get(tab.workspaceId);
							const qualifier = ambiguous.has(title) ? workspaceName : void 0;
							const accessibleTitle = qualifier ? `${title} · ${qualifier}` : title;
							const closeLabel = `${t("tab.close")} · ${accessibleTitle}`;
							const label = tab.running ? `${accessibleTitle} · ${t("tab.running")}` : accessibleTitle;
							const tooltip = scope === null && workspaceName && !qualifier ? `${label} · ${workspaceName}` : label;
							return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
								className: tabs_module_css_cd3456580b_default.item,
								role: "presentation",
								"data-active": active || void 0,
								"data-running": tab.running || void 0,
								onMouseDown: (event) => {
									if (event.button === 1) event.preventDefault();
								},
								onAuxClick: (event) => {
									if (event.button !== 1) return;
									event.preventDefault();
									event.stopPropagation();
									close(tab.id, index, isMouseClick(event));
								},
								children: [
									active && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TabSurface, {}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
										ref: (node) => {
											if (node) tabButtons.current.set(tab.id, node);
											else tabButtons.current.delete(tab.id);
										},
										className: tabs_module_css_cd3456580b_default.tab,
										type: "button",
										role: "tab",
										"aria-selected": active,
										"data-dsh-tab-plugin": "tab",
										"data-session-id": tab.id,
										tabIndex: tab.id === focusable ? 0 : -1,
										title: tooltip,
										"aria-label": label,
										"aria-posinset": index + 1,
										"aria-setsize": tabs.length,
										"aria-keyshortcuts": "Delete Control+ArrowLeft Control+ArrowRight Control+Shift+PageUp Control+Shift+PageDown",
										onPointerDown: (event) => startDrag(event, tab.id),
										onClick: () => open(tab.id),
										onKeyDown: (e) => navigate(e, index),
										children: [
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: tabs_module_css_cd3456580b_default.title,
												children: title
											}),
											qualifier && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
												className: tabs_module_css_cd3456580b_default.qualifier,
												children: qualifier
											}),
											tab.running && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
												className: tabs_module_css_cd3456580b_default.status,
												state: "ongoing",
												size: 10
											})
										]
									}),
									/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
										className: tabs_module_css_cd3456580b_default.close,
										type: "button",
										title: closeLabel,
										"aria-label": closeLabel,
										"data-dsh-tab-plugin": "close",
										"data-session-id": tab.id,
										tabIndex: tab.id === focusable ? 0 : -1,
										onMouseDown: (event) => {
											if (event.button === 0) event.preventDefault();
										},
										onClick: (event) => close(tab.id, index, isMouseClick(event)),
										children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
											"aria-hidden": "true",
											viewBox: "0 0 16 16",
											children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m4.5 4.5 7 7m0-7-7 7" })
										})
									})
								]
							}, tab.id);
						})
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
						ref: createButton,
						className: tabs_module_css_cd3456580b_default.add,
						type: "button",
						disabled: creating,
						"aria-label": createLabel,
						title: createLabel,
						"data-dsh-tab-plugin": "new",
						onClick: () => {
							create();
						},
						children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
							"aria-hidden": "true",
							viewBox: "0 0 16 16",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 2.5v11M2.5 8h11" })
						})
					}),
					error && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
						className: tabs_module_css_cd3456580b_default.error,
						role: "alert",
						children: t(error)
					})
				]
			}), mount);
		}
		// \0dsh-css:src/client/workspaceLabel.module.css?0452af6988.mjs
		const css = ".Hazdrq_label{min-width:0;max-width:min(16ch,16vw);color:var(--dsw-alias-label-secondary,GrayText);align-items:center;gap:5px;font-size:12px;line-height:1.4;display:inline-flex}.Hazdrq_label svg{flex:none}.Hazdrq_label span{text-overflow:ellipsis;white-space:nowrap;overflow:hidden}";
		const tagId = "dsh-tab-plugin/workspaceLabel.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-tab-plugin";
			tag.dataset.pluginCss = tagId;
			tag.textContent = css;
			document.head.appendChild(tag);
		}
		var workspaceLabel_module_css_0452af6988_default = { "label": "Hazdrq_label" };
		// src/client/WorkspaceLabel.tsx
		function WorkspaceLabel({ sessionId, controller, t }) {
			const { activeId, tabs, workspaces } = (0, react.useSyncExternalStore)(controller.subscribe, controller.getSnapshot);
			if (activeId !== sessionId) return null;
			const tab = tabs.find((item) => item.id === sessionId);
			if (!tab) return null;
			const workspace = workspaces.find((item) => item.id === tab.workspaceId);
			const name = workspace?.name ?? t("filter.ungrouped");
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: workspaceLabel_module_css_0452af6988_default.label,
				title: workspace?.path || name,
				"data-dsh-tab-plugin": "workspace-label",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.ReferenceIcon, {
					kind: "folder",
					size: 14
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { children: name })]
			});
		}
		// src/client/locales.ts
		const NS = "dsh-tab-plugin";
		const zh = {
			"tabs.label": "会话标签页",
			"empty.title": "没有打开的会话",
			"empty.hint": "从左侧打开会话，或点「＋」新建会话。",
			"empty.filtered": "这里还没有打开的标签页",
			"empty.create": "新建会话",
			"filter.all": "全部工作区",
			"filter.ungrouped": "未分组",
			"filter.label": "筛选工作区（{name}）",
			"tab.untitled": "新会话页",
			"tab.running": "进行中",
			"tab.close": "关闭标签页",
			"tab.create": "新建标签页",
			"tab.createIn": "在「{name}」中新建会话",
			"tab.creating": "正在新建标签页",
			"error.create": "未能新建会话，请重试。",
			"error.open": "未能打开会话，请重试。",
			"error.close": "未能关闭标签页，请重试。",
			"error.filter": "未能切换工作区，请重试。"
		};
		const en = {
			"tabs.label": "Conversation tabs",
			"empty.title": "No open conversations",
			"empty.hint": "Open a conversation from the sidebar or select + to start one.",
			"empty.filtered": "No open tabs here",
			"empty.create": "New conversation",
			"filter.all": "All workspaces",
			"filter.ungrouped": "Ungrouped",
			"filter.label": "Filter by workspace ({name})",
			"tab.untitled": "New conversation",
			"tab.running": "In progress",
			"tab.close": "Close tab",
			"tab.create": "New tab",
			"tab.createIn": "New conversation in {name}",
			"tab.creating": "Creating tab",
			"error.create": "Could not create the conversation. Try again.",
			"error.open": "Could not open the conversation. Try again.",
			"error.close": "Could not close the tab. Try again.",
			"error.filter": "Could not switch workspaces. Try again."
		};
		// src/client/index.ts
		const inject = [
			"slots",
			"locale",
			"sessions",
			"workspaces",
			"uiWorkspace",
			"layout"
		];
		function apply(ctx) {
			ctx.effect(() => ctx.locale.register(NS, {
				zh,
				en
			}), "dsh-tab-plugin: locale");
			ctx.slots.inject("main", () => {
				const removeEmptyPanel = ctx.slots.register({
					name: "main",
					key: EMPTY_PANEL_ID,
					locale: NS
				}, ({ t }) => (0, react.createElement)(EmptyPanel, {
					t,
					controller
				}));
				const controller = createTabController(ctx);
				const removeWorkspaceLabel = ctx.slots.inject("conversation.session.header.actions", () => ctx.slots.register({
					name: "conversation.session.header.actions",
					id: "dsh-tab-plugin-workspace",
					order: -20,
					locale: NS,
					inject: () => ({ controller })
				}, WorkspaceLabel));
				const removeTabStrip = ctx.slots.inject("shell.overlay", () => ctx.slots.register({
					name: "shell.overlay",
					id: "dsh-tab-plugin",
					locale: NS,
					inject: () => ({ controller })
				}, TabStrip));
				return () => {
					removeTabStrip();
					removeWorkspaceLabel();
					controller.dispose();
					removeEmptyPanel();
				};
			});
		}
		exports.apply = apply;
		exports.inject = inject;
		return module.exports;
	}
});
