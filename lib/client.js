window.__ModuleLoader__.load({
	id: "dsh-tab-plugin",
	factory: (require) => {
		var module = { exports: {} };
		var exports = module.exports;
		Object.defineProperty(exports, Symbol.toStringTag, { value: "Module" });
		let react_jsx_runtime = require("react/jsx-runtime");
		let react = require("react");
		let react_dom = require("react-dom");
		let _deepseek_ai_dsh_client_ui_primitives = require("@deepseek-ai/dsh-client-ui-primitives");
		let _deepseek_ai_dsh_client_ui_slots = require("@deepseek-ai/dsh-client-ui-slots");
		// src/client/controller.ts
		const EMPTY_PANEL_ID = "dsh-tab-plugin-empty";
		const STORAGE_KEY = "dsh-tab-plugin.window.v1";
		function readWindow() {
			try {
				const saved = sessionStorage.getItem(STORAGE_KEY);
				const value = JSON.parse(saved ?? "null");
				if (value && typeof value === "object" && "ids" in value && Array.isArray(value.ids)) {
					const ids = [...new Set(value.ids.filter((id) => typeof id === "string" && id !== ""))];
					const restoreSelection = ids.length > 0 && "scope" in value && typeof value.scope === "string";
					const recent = "recent" in value && Array.isArray(value.recent) ? [...new Set(value.recent.filter((id) => ids.includes(id)))] : [];
					const collapsedWorkspaceIds = "collapsedWorkspaceIds" in value && Array.isArray(value.collapsedWorkspaceIds) ? [...new Set(value.collapsedWorkspaceIds.filter((id) => typeof id === "string" && id !== ""))] : [];
					const pendingOwners = /* @__PURE__ */ new Map();
					if ("pendingOwners" in value && Array.isArray(value.pendingOwners)) {
						for (const entry of value.pendingOwners) if (Array.isArray(entry) && ids.includes(entry[0]) && typeof entry[1] === "string" && entry[1]) pendingOwners.set(entry[0], entry[1]);
					}
					const unread = new Set("unread" in value && Array.isArray(value.unread) ? value.unread.filter((id) => ids.includes(id)) : []);
					return {
						ids,
						empty: "empty" in value && value.empty === true,
						restoreSelection,
						recent,
						collapsedWorkspaceIds,
						pendingOwners,
						unread
					};
				}
			} catch {}
			return {
				ids: [],
				empty: false,
				restoreSelection: false,
				recent: [],
				collapsedWorkspaceIds: [],
				pendingOwners: /* @__PURE__ */ new Map(),
				unread: /* @__PURE__ */ new Set()
			};
		}
		function currentSession(list, previous) {
			if ("current" in list) return list.current ?? null;
			if (previous && list.byId[previous]?.retainedBy?.mainView) return previous;
			return Object.values(list.byId).find((row) => row.retainedBy?.mainView)?.id ?? null;
		}
		function defaultWorkspace(current, list, work) {
			const currentWorkspace = current && work.items.find((item) => item.sessionIds.includes(current));
			if (currentWorkspace) return currentWorkspace.workspaceId;
			if (list.phase !== "ready" || work.phase !== "ready") return void 0;
			let selected;
			let selectedTime = -Infinity;
			for (const item of work.items) {
				let latest = -Infinity;
				for (const id of item.sessionIds) {
					const row = list.byId[id];
					if (row) latest = Math.max(latest, row.updatedAt);
				}
				if (latest === -Infinity) latest = Date.parse(item.createdAt);
				if (selected === void 0 || latest > selectedTime) {
					selected = item.workspaceId;
					selectedTime = latest;
				}
			}
			return selected;
		}
		function createTabController(ctx) {
			const host = ctx;
			const { sessions, workspaces, uiWorkspace, layout } = host;
			const conversationService = () => ctx.get ? ctx.get("conversation") : host.conversation;
			const saved = readWindow();
			let { ids, empty, restoreSelection, recent, collapsedWorkspaceIds } = saved;
			let workspaceColorSlots = /* @__PURE__ */ new Map();
			const { pendingOwners } = saved;
			const finishedUnseen = saved.unread;
			let statusSource;
			let hostActive = null;
			let previousGroupSelection = empty ? null : recent[0] ?? null;
			let observedPanel = empty ? EMPTY_PANEL_ID : void 0;
			let revealWorkspaceFor;
			let disposed = false;
			let queued = false;
			let nextCreation = 0;
			let pendingCreations = 0;
			const creationOrder = /* @__PURE__ */ new Map();
			let stored;
			const listeners = /* @__PURE__ */ new Set();
			const references = /* @__PURE__ */ new Map();
			const movingBlanks = /* @__PURE__ */ new Set();
			const refreshes = /* @__PURE__ */ new Map();
			let refreshWatch;
			let sourceItems;
			const owners = /* @__PURE__ */ new Map();
			const groupOrder = /* @__PURE__ */ new Map();
			let choices = [];
			let snapshot = {
				tabs: [],
				activeId: null,
				refreshableId: null,
				workspaces: choices,
				workspaceColorSlots,
				collapsedWorkspaceIds
			};
			function indexWorkspaces(items) {
				if (items === sourceItems) return;
				sourceItems = items;
				owners.clear();
				groupOrder.clear();
				for (const [index, workspace] of items.entries()) {
					groupOrder.set(workspace.workspaceId, index);
					for (const id of workspace.sessionIds) if (!owners.has(id)) owners.set(id, workspace.workspaceId);
				}
				groupOrder.set("", items.length + 1);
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
			function activePanel() {
				return layout.panelInfo ? layout.panelInfo.getSnapshot().activePanelId : observedPanel;
			}
			function navigate(id, keepPage = false) {
				const page = keepPage ? activePanel() : null;
				restoreSelection = false;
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
				if (page && page !== "dsh-tab-plugin-empty") {
					layout.selectPanel(page);
					observedPanel = page;
				}
			}
			function sync() {
				if (disposed) return;
				const list = sessions.list.getSnapshot();
				const work = workspaces.list.getSnapshot();
				const workspaceReady = work.phase === void 0 || work.phase === "ready";
				const ready = list.phase === "ready" && workspaceReady;
				indexWorkspaces(work.items);
				if (workspaceReady && collapsedWorkspaceIds.some((id) => !groupOrder.has(id))) collapsedWorkspaceIds = collapsedWorkspaceIds.filter((id) => groupOrder.has(id));
				const archived = new Set(work.archivedSessionIds);
				if (list.phase === "ready") ids = ids.filter((id) => list.byId[id] && !archived.has(id));
				const openIds = new Set(ids);
				recent = recent.filter((id) => openIds.has(id));
				for (const [id, owner] of pendingOwners) if (owners.has(id) || !openIds.has(id) || workspaceReady && !choices.some((item) => item.id === owner)) pendingOwners.delete(id);
				const current = currentSession(list, hostActive);
				hostActive = current;
				const panel = activePanel();
				if (empty && current && panel === null && !restoreSelection) empty = false;
				const selected = !empty && current && list.byId[current] && !archived.has(current) ? current : null;
				if (restoreSelection && ready) {
					restoreSelection = false;
					const next = selected ?? recent[0] ?? ids[0] ?? null;
					previousGroupSelection = next;
					if (next === null || next !== selected) {
						navigate(next);
						sync();
						return;
					}
				}
				if (selected && !restoreSelection) {
					const owner = ownerOf(selected, list);
					if (ready) {
						const changed = selected !== previousGroupSelection;
						const ownerArrived = revealWorkspaceFor === selected && owners.has(selected);
						if (changed || ownerArrived) {
							const previousOwner = ownerArrived ? snapshot.tabs.find((tab) => tab.id === selected)?.workspaceId : void 0;
							if ((changed || owner !== previousOwner) && collapsedWorkspaceIds.includes(owner)) collapsedWorkspaceIds = collapsedWorkspaceIds.filter((id) => id !== owner);
						}
						if (changed) revealWorkspaceFor = owners.has(selected) ? void 0 : selected;
						else if (ownerArrived || revealWorkspaceFor !== selected) revealWorkspaceFor = void 0;
						previousGroupSelection = selected;
					}
					if (!openIds.has(selected)) {
						ids.push(selected);
						openIds.add(selected);
					}
					if (recent[0] !== selected) recent = [selected, ...recent.filter((id) => id !== selected)];
				} else if (ready && empty) previousGroupSelection = null;
				if (selected && sessions.retain && !references.has(selected)) {
					const ref = sessions.retain(selected, { source: "dsh-tab-plugin" });
					references.set(selected, ref);
					ref.ready.catch(() => {});
				}
				for (const [id, ref] of references) if (!openIds.has(id)) {
					references.delete(id);
					ref.release();
				}
				const status = statusSource?.getSnapshot();
				const wasRunning = new Set(snapshot.tabs.filter((tab) => tab.running).map((tab) => tab.id));
				for (const id of finishedUnseen) if (!openIds.has(id)) finishedUnseen.delete(id);
				const tabs = [];
				for (const id of ids) {
					const owner = ownerOf(id, list);
					const row = list.byId[id];
					const title = row?.title?.trim() || (!row?.blank && row?.displayTitle !== id ? row?.displayTitle ?? "" : "");
					const running = row?.running === true;
					if (status || running || id === selected) finishedUnseen.delete(id);
					else if (row && (row.completed || wasRunning.has(id))) finishedUnseen.add(id);
					let unread;
					const host = status?.get(id);
					if (!running && host?.completionUnread) unread = host.completionFailed ? "failed" : "done";
					else if (finishedUnseen.has(id)) unread = "done";
					tabs.push({
						id,
						title,
						workspaceId: owner,
						running,
						...unread && { unread }
					});
				}
				tabs.sort((a, b) => (groupOrder.get(a.workspaceId) ?? choices.length) - (groupOrder.get(b.workspaceId) ?? choices.length));
				const slots = /* @__PURE__ */ new Map();
				for (const { workspaceId } of tabs) if (workspaceId && !slots.has(workspaceId)) slots.set(workspaceId, slots.size);
				if (slots.size !== workspaceColorSlots.size || [...slots].some(([id, slot]) => workspaceColorSlots.get(id) !== slot)) workspaceColorSlots = slots;
				if (!restoreSelection) {
					const state = {
						ids,
						empty,
						...recent.length && { recent },
						...collapsedWorkspaceIds.length && { collapsedWorkspaceIds },
						...pendingOwners.size && { pendingOwners: [...pendingOwners] },
						...finishedUnseen.size && { unread: [...finishedUnseen] }
					};
					const serialized = JSON.stringify(state);
					if (serialized !== stored) try {
						sessionStorage.setItem(STORAGE_KEY, serialized);
						stored = serialized;
					} catch {}
				}
				const activeId = selected;
				const target = refreshTarget(activeId, list, work, panel);
				watchRefreshTarget(activeId, target);
				const refreshableId = activeId && !refreshes.has(activeId) && refreshAllowed(activeId, target) ? activeId : null;
				const sameTabs = tabs.length === snapshot.tabs.length && tabs.every((tab, index) => {
					const previous = snapshot.tabs[index];
					return previous?.id === tab.id && previous.title === tab.title && previous.running === tab.running && previous.workspaceId === tab.workspaceId && previous.unread === tab.unread;
				});
				if (sameTabs && snapshot.activeId === activeId && snapshot.refreshableId === refreshableId && snapshot.workspaces === choices && snapshot.collapsedWorkspaceIds === collapsedWorkspaceIds && snapshot.workspaceColorSlots === workspaceColorSlots) return;
				snapshot = {
					tabs: sameTabs ? snapshot.tabs : tabs,
					activeId,
					refreshableId,
					workspaces: choices,
					collapsedWorkspaceIds,
					workspaceColorSlots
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
			if (empty && !restoreSelection) navigate(null);
			sync();
			function open(id, forkedFrom) {
				if (disposed) return;
				navigate(id);
				if (forkedFrom && forkedFrom !== id) {
					const others = ids.filter((other) => other !== id);
					const sourceIndex = others.indexOf(forkedFrom);
					if (sourceIndex >= 0) {
						others.splice(sourceIndex + 1, 0, id);
						ids = others;
						const workspace = ownerOf(forkedFrom, sessions.list.getSnapshot());
						if (workspace) pendingOwners.set(id, workspace);
					}
				}
				sync();
			}
			function refreshTarget(id, list, work, panel) {
				if (disposed || id === null || panel != null) return;
				const row = list.byId[id];
				if (!row || row.running || work.archivedSessionIds.includes(id)) return;
				const binding = sessions.binding?.(id);
				const resync = binding?.session.resync;
				if (!binding || typeof resync !== "function") return;
				return {
					session: binding.session,
					input: conversationService()?.input.for(binding.ctx).state,
					resync
				};
			}
			function activeRefreshTarget(id) {
				if (snapshot.activeId !== id) return;
				const list = sessions.list.getSnapshot();
				if (currentSession(list, hostActive) !== id) return;
				return refreshTarget(id, list, workspaces.list.getSnapshot(), activePanel());
			}
			function refreshAllowed(id, target) {
				if (!target || movingBlanks.has(id)) return false;
				const state = target.session.getSnapshot();
				const phase = target.input?.getSnapshot().phase;
				return !state.running && !state.removed && !state.awaitingFirstTurn && !state.pendingSubmissions?.length && (state.openState === "open" || state.openState === "error") && phase !== "adjudicating" && phase !== "submitting" && phase !== "sending";
			}
			function watchRefreshTarget(id, target) {
				if (refreshWatch?.id === id && refreshWatch.target.session === target?.session && refreshWatch.target.input === target?.input) return;
				refreshWatch?.stop();
				refreshWatch = void 0;
				if (id === null || !target) return;
				const update = () => {
					if ((!refreshes.has(id) && refreshAllowed(id, target)) !== (snapshot.refreshableId === id)) schedule();
				};
				const stopSession = target.session.subscribe?.(update);
				const stopInput = target.input?.subscribe(update);
				refreshWatch = {
					id,
					target,
					stop() {
						stopSession?.();
						stopInput?.();
					}
				};
			}
			function canRefresh(id) {
				return !refreshes.has(id) && refreshAllowed(id, activeRefreshTarget(id));
			}
			function refresh(id) {
				const pending = refreshes.get(id);
				if (pending) return pending;
				const attempt = Promise.resolve().then(async () => {
					const target = activeRefreshTarget(id);
					if (!target || !refreshAllowed(id, target)) throw new Error("The conversation is unavailable for refresh.");
					const { session, resync } = target;
					await resync.call(session);
					if (session.getSnapshot().openState !== "open") throw new Error("Could not refresh the conversation.");
				}).finally(() => {
					refreshes.delete(id);
					schedule();
				});
				refreshes.set(id, attempt);
				schedule();
				return attempt;
			}
			function close(id) {
				if (disposed) return;
				sync();
				const { tabs } = snapshot;
				const index = tabs.findIndex((tab) => tab.id === id);
				if (index < 0) return;
				if (id === snapshot.activeId || tabs.length === 1) {
					const owner = tabs[index].workspaceId;
					const neighbors = [...tabs.slice(index + 1), ...tabs.slice(0, index).reverse()];
					const target = (neighbors.find((tab) => tab.workspaceId === owner) ?? neighbors.find((tab) => !collapsedWorkspaceIds.includes(tab.workspaceId)) ?? neighbors[0])?.id ?? null;
					previousGroupSelection = target;
					navigate(target, true);
				}
				ids = ids.filter((candidate) => candidate !== id);
				sync();
			}
			function closeToRight(id, sameGroup) {
				if (disposed) return;
				sync();
				const { tabs, activeId } = snapshot;
				const index = tabs.findIndex((tab) => tab.id === id);
				if (index < 0) return;
				const owner = tabs[index].workspaceId;
				const closing = new Set(tabs.slice(index + 1).filter((tab) => !sameGroup || tab.workspaceId === owner).map((tab) => tab.id));
				if (!closing.size) return;
				if (activeId !== null && closing.has(activeId)) {
					previousGroupSelection = id;
					navigate(id, true);
				}
				ids = ids.filter((candidate) => !closing.has(candidate));
				sync();
			}
			function move(id, toIndex) {
				if (disposed || !Number.isInteger(toIndex)) return;
				sync();
				const source = snapshot.tabs.find((tab) => tab.id === id);
				const target = snapshot.tabs[Math.max(0, Math.min(snapshot.tabs.length - 1, toIndex))];
				if (!source || !target || source.id === target.id || source.workspaceId !== target.workspaceId) return;
				const group = snapshot.tabs.filter((tab) => tab.workspaceId === source.workspaceId).map((tab) => tab.id);
				const slots = new Set(group);
				const to = group.indexOf(target.id);
				group.splice(group.indexOf(id), 1);
				group.splice(to, 0, id);
				let index = 0;
				ids = ids.map((key) => slots.has(key) ? group[index++] : key);
				sync();
			}
			function blankDropAllowed(id, workspaceId) {
				const list = sessions.list.getSnapshot();
				const row = list.byId[id];
				const work = workspaces.list.getSnapshot();
				const owner = ownerOf(id, list);
				return !disposed && !!conversationService()?.input && ids.includes(id) && row?.blank === true && !row.running && row.origin !== "subagent" && !work.archivedSessionIds.includes(id) && work.items.some((workspace) => workspace.workspaceId !== owner && (workspaceId === void 0 || workspace.workspaceId === workspaceId));
			}
			function canMoveBlank(id, workspaceId) {
				return !movingBlanks.has(id) && blankDropAllowed(id, workspaceId);
			}
			function readBlankDraft(id) {
				const scope = sessions.scope?.(id);
				const state = scope && sessions.sessionOf?.(scope)?.getSnapshot();
				const input = scope && conversationService()?.input.for(scope);
				const draft = input?.state.getSnapshot();
				if (!state?.blank || state.running || state.removed || state.awaitingFirstTurn || state.pendingSubmissions?.length || !input || !draft || draft.phase !== "plain" && draft.phase !== "claimed" || draft.queue.length) throw new Error("The conversation is no longer available as a blank draft.");
				const draftDocument = input.draftSnapshot;
				if (!draftDocument && (draft.occurrences?.length || draft.phase === "claimed")) throw new Error("The host cannot transfer a structured draft.");
				return {
					input,
					draftDocument,
					text: draftDocument?.text ?? draft.draft,
					hasStructure: !!draftDocument && Boolean(draftDocument.references.length || draftDocument.quotes?.length || draftDocument.command !== void 0),
					attachmentIds: draft.attachmentIds
				};
			}
			async function moveBlank(id, workspaceId, beforeLanding, beforeId) {
				if (!canMoveBlank(id, workspaceId)) return;
				movingBlanks.add(id);
				schedule();
				let sourceRef;
				let targetRef;
				try {
					sourceRef = sessions.retain?.(id, { source: "dsh-tab-plugin" });
					await sourceRef?.ready;
					if (!blankDropAllowed(id, workspaceId)) return;
					readBlankDraft(id);
					const targetId = await sessions.create({ workspaceId });
					if (!blankDropAllowed(id, workspaceId)) return;
					targetRef = sessions.retain?.(targetId, { source: "dsh-tab-plugin" });
					await targetRef?.ready;
					if (!blankDropAllowed(id, workspaceId)) return;
					const from = readBlankDraft(id);
					const to = readBlankDraft(targetId);
					if (to.text || to.hasStructure || to.attachmentIds.length) throw new Error("The destination already has a draft.");
					if (from.hasStructure && !to.draftDocument) throw new Error("The host cannot transfer a structured draft.");
					const { attachmentIds } = from;
					const draft = to.draftDocument ? from.draftDocument ?? from.text : from.text;
					const hasDraft = Boolean(from.text || from.hasStructure);
					const conversation = conversationService();
					if (attachmentIds.length && !conversation?.rebindDraftFiles) throw new Error("The host cannot transfer draft attachments.");
					const activate = snapshot.activeId === id;
					let attachmentsAdded = false;
					let draftAttempted = false;
					try {
						if (attachmentIds.length) {
							if (!to.input.addAttachments(attachmentIds)) throw new Error("The destination refused the attachments.");
							attachmentsAdded = true;
							conversation?.rebindDraftFiles?.(targetId, attachmentIds, true);
						}
						if (hasDraft) {
							draftAttempted = true;
							to.input.setDraft(draft);
						}
						beforeLanding?.(targetId);
						if (activate) navigate(targetId, true);
					} catch (error) {
						try {
							if (draftAttempted) to.input.setDraft("");
						} finally {
							if (attachmentsAdded) try {
								conversation?.rebindDraftFiles?.(id, attachmentIds, true);
							} finally {
								for (const attachment of attachmentIds) to.input.removeAttachment(attachment);
							}
						}
						throw error;
					}
					if (hasDraft) from.input.setDraft("");
					for (const attachment of attachmentIds) from.input.removeAttachment(attachment);
					pendingOwners.set(targetId, workspaceId);
					if (beforeId === void 0) ids = ids.map((open) => open === id ? targetId : open);
					else {
						ids = ids.filter((open) => open !== id && open !== targetId);
						const anchor = beforeId && ownerOf(beforeId, sessions.list.getSnapshot()) === workspaceId ? ids.indexOf(beforeId) : -1;
						ids.splice(anchor >= 0 ? anchor : ids.length, 0, targetId);
					}
					recent = recent.map((open) => open === id ? targetId : open);
					if (targetRef && !references.has(targetId)) {
						references.set(targetId, targetRef);
						targetRef = void 0;
					}
					sync();
				} finally {
					sourceRef?.release();
					targetRef?.release();
					movingBlanks.delete(id);
					schedule();
				}
			}
			function toggleGroup(workspaceId) {
				if (disposed) return;
				sync();
				if (!workspaceId || !groupOrder.has(workspaceId)) return;
				if (collapsedWorkspaceIds.includes(workspaceId)) collapsedWorkspaceIds = collapsedWorkspaceIds.filter((id) => id !== workspaceId);
				else collapsedWorkspaceIds = [...collapsedWorkspaceIds, workspaceId];
				sync();
			}
			async function create() {
				if (disposed) return;
				const list = sessions.list.getSnapshot();
				const target = defaultWorkspace(currentSession(list, hostActive), list, workspaces.list.getSnapshot());
				const navigation = layout.beginNavigation();
				const order = ++nextCreation;
				pendingCreations++;
				try {
					const id = await sessions.create(target ? { workspaceId: target } : {});
					if (disposed) return;
					if (target) pendingOwners.set(id, target);
					if (!ids.includes(id)) {
						const after = ids.findIndex((other) => (creationOrder.get(other) ?? -1) > order);
						if (after < 0) ids.push(id);
						else ids.splice(after, 0, id);
					}
					creationOrder.set(id, order);
					if (!navigation.aborted) navigate(id);
					sync();
				} finally {
					if (--pendingCreations === 0) creationOrder.clear();
				}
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
				canRefresh,
				refresh,
				close,
				closeToRight,
				move,
				canMoveBlank,
				moveBlank,
				toggleGroup,
				create,
				followStatus(source) {
					if (disposed) return () => {};
					statusSource = source;
					const stop = source.subscribe(schedule);
					sync();
					return () => {
						stop();
						if (statusSource !== source) return;
						statusSource = void 0;
						schedule();
					};
				},
				dispose() {
					if (disposed) return;
					disposed = true;
					refreshWatch?.stop();
					refreshWatch = void 0;
					for (const stop of stops) stop();
					listeners.clear();
					for (const ref of references.values()) ref.release();
					references.clear();
				}
			};
		}
		// \0dsh-css:src/client/empty.module.css?748e7b2abf.mjs
		const css$4 = ".JPyonW_panel{flex-direction:column;min-width:0;height:100%;min-height:0;display:flex}.JPyonW_content{text-align:center;flex-direction:column;flex:1;justify-content:center;align-items:center;padding:24px;display:flex}.JPyonW_title{color:var(--dsw-alias-label-primary,inherit);margin:0;font-size:18px;font-weight:600}.JPyonW_hint{color:var(--dsw-alias-label-secondary,GrayText);margin:6px 0 0;font-size:14px;line-height:1.5}";
		const tagId$4 = "dsh-tab-plugin/empty.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$4) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-tab-plugin";
			tag.dataset.pluginCss = tagId$4;
			tag.textContent = css$4;
			document.head.appendChild(tag);
		}
		var empty_module_css_748e7b2abf_default = {
			"content": "JPyonW_content",
			"hint": "JPyonW_hint",
			"panel": "JPyonW_panel",
			"title": "JPyonW_title"
		};
		// src/client/EmptyPanel.tsx
		function EmptyPanel({ t }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
				"data-dsh-tab-plugin-empty": "",
				className: empty_module_css_748e7b2abf_default.panel,
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: empty_module_css_748e7b2abf_default.content,
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
						className: empty_module_css_748e7b2abf_default.title,
						children: t("empty.title")
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: empty_module_css_748e7b2abf_default.hint,
						children: t("empty.hint")
					})]
				})
			});
		}
		// src/client/tabMenu.ts
		/** Bridges the tab strip to the 0.2 shared context menu, whose session items match the sidebar's. */
		const SOURCE = "dsh-tab-plugin";
		const PIN_KEYS = ["menu.pinSession", "menu.unpinSession"];
		/** Pin and unpin labels in the active language. An untranslated key is left out. */
		function workspacePinLabels(translate) {
			return PIN_KEYS.flatMap((key) => {
				const label = translate(key);
				return label === key ? [] : [label];
			});
		}
		/** Visible label of one menu row, skipping its icon and shortcut keycaps. */
		function menuRowLabel(button) {
			for (const child of button.children) {
				if (child.tagName !== "SPAN") continue;
				if (child.querySelector("svg, kbd")) continue;
				const text = child.textContent?.trim();
				if (text) return text;
			}
			return "";
		}
		/** Hide the host's pin actions and keep keyboard focus on a usable menu item. */
		function concealSessionPin(menu, labels) {
			if (!labels.length) return;
			const focused = menu.ownerDocument.activeElement;
			let moveFocus = false;
			for (const button of menu.querySelectorAll("button[role=\"menuitem\"]")) {
				if (!labels.includes(menuRowLabel(button))) continue;
				if (button === focused) moveFocus = true;
				const row = button.parentElement;
				if (row && row.getAttribute("role") !== "menu" && !row.hidden) row.hidden = true;
				if (!button.disabled) button.disabled = true;
			}
			if (moveFocus) menu.querySelector("button[role=\"menuitem\"]:not(:disabled)")?.focus({ preventScroll: true });
		}
		/**
		* The shared popup cannot drop another plugin's item, and action ids never reach the DOM.
		* Hide pin by the label the host rendered. The body observer lives only while a tab menu is
		* the active popup: the menu mounts a moment later, and a later render replaces its node.
		*/
		function watchSessionPin(labels) {
			if (typeof document === "undefined" || document.body === null) return () => {};
			let current;
			let rows;
			let frame = 0;
			const apply = () => {
				const menu = document.querySelector("[role=\"menu\"][data-context-menu]");
				if (menu !== current) {
					rows?.disconnect();
					rows = void 0;
					current = menu ?? void 0;
					if (menu) {
						rows = new MutationObserver(apply);
						rows.observe(menu, {
							attributes: true,
							subtree: true,
							attributeFilter: ["disabled", "hidden"]
						});
					}
				}
				if (menu) concealSessionPin(menu, labels());
			};
			const schedule = () => {
				if (!current?.isConnected) {
					if (frame) cancelAnimationFrame(frame);
					frame = 0;
					apply();
					return;
				}
				if (frame) return;
				frame = requestAnimationFrame(() => {
					frame = 0;
					apply();
				});
			};
			apply();
			const structure = new MutationObserver(schedule);
			structure.observe(document.body, {
				childList: true,
				subtree: true
			});
			return () => {
				if (frame) cancelAnimationFrame(frame);
				structure.disconnect();
				rows?.disconnect();
			};
		}
		/** The host owns the menu row and its permissions. Only a tab-originated activation opens the result. */
		function listenForTabFork(sourceId, fork, menus, lifetime) {
			if (typeof document === "undefined") return () => {};
			const opener = document.activeElement;
			const select = (event) => {
				const button = event.target instanceof Element ? event.target.closest("button[role=\"menuitem\"]") : null;
				const menu = button?.closest("[role=\"menu\"]");
				if (!button || !menu?.hasAttribute("data-context-menu") || button.disabled || button.getAttribute("aria-disabled") === "true" || button.closest("[hidden], [inert]")) return;
				const label = fork.translate("menu.fork");
				if (menuRowLabel(button) !== label || !fork.allowed(sourceId)) return;
				const candidates = [...menu.querySelectorAll("button[role=\"menuitem\"]")].filter((row) => {
					if (menuRowLabel(row) !== label || row.hasAttribute("aria-haspopup") || row.closest("[data-slot=\"contextMenu.content\"]")) return false;
					const icon = row.querySelector("[data-slot=\"contextMenu.icon\"]");
					if (!icon?.querySelector("svg[data-icon=\"dsw-icon-branch-outline-regular\"]")) return false;
					const owner = icon.getAttribute("data-plugin");
					return owner === null || owner === "@deepseek-ai/dsh-client-ui-workspace";
				});
				if (candidates.length !== 1 || candidates[0] !== button) return;
				event.preventDefault();
				event.stopPropagation();
				menus.close();
				if (opener instanceof HTMLElement && opener.isConnected && menu.contains(document.activeElement)) opener.focus({ preventScroll: true });
				openFork();
			};
			async function openFork() {
				try {
					const childId = await fork.create(sourceId);
					if (!lifetime.aborted) fork.open(childId, sourceId);
				} catch (error) {
					if (lifetime.aborted) return;
					if (error?.rpcError?.code === "session/migration-required") menus.notify(fork.translate("toast.forkRequiresOpen"), false, {
						label: fork.translate("toast.openForkSource"),
						run: () => {
							if (lifetime.aborted) return;
							if (fork.isArchived(sourceId)) menus.notify(fork.translate("toast.archivedNotOpenable"));
							else fork.open(sourceId);
						}
					});
					else menus.notify(fork.translate("shortcut.forkFailed"));
				}
			}
			document.addEventListener("click", select, true);
			return () => document.removeEventListener("click", select, true);
		}
		function createTabMenuBridge(options) {
			let host;
			let provider;
			return {
				open(sessionId, displayTitle, point) {
					if (!host) return false;
					host.open({
						kind: "session",
						value: {
							sessionId,
							displayTitle,
							source: SOURCE
						}
					}, point);
					return true;
				},
				provide(next) {
					provider = next;
				},
				attach(service) {
					host = service;
					const lifetime = new AbortController();
					const unregister = service.register({
						id: "dsh-tab-plugin.tabs",
						target: "session",
						order: 1e4,
						observe: (target) => target.source === SOURCE && provider ? [provider.source] : [],
						resolve: (target) => target.source === SOURCE && provider ? provider.resolve(target.sessionId).map((action) => ({
							...action,
							afterContent: true
						})) : []
					});
					let stopWatch = () => {};
					const follow = () => {
						stopWatch();
						stopWatch = () => {};
						const current = service.active?.getSnapshot();
						if (current?.kind !== "session" || current.value.source !== SOURCE) return;
						const stopPin = options?.pinLabels && (options.watchPin ?? watchSessionPin)(options.pinLabels);
						const stopFork = options?.fork && current.value.sessionId ? listenForTabFork(current.value.sessionId, options.fork, service, lifetime.signal) : void 0;
						stopWatch = () => {
							stopPin?.();
							stopFork?.();
						};
					};
					const unsubscribe = service.active?.subscribe(follow) ?? (() => {});
					follow();
					return () => {
						lifetime.abort();
						stopWatch();
						unsubscribe();
						unregister();
						if (host === service) host = void 0;
					};
				}
			};
		}
		// docs/tab-mark-index.png
		var tab_mark_index_default = "data:image/png;base64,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";
		// src/client/timelineInstaller.ts
		const TIMELINE_PACKAGE = "dsh-timeline";
		const npmRegistry = "https://registry.npmjs.org/";
		const publishedVersion = /^\d+\.\d+\.\d+(?:-[\da-z-]+(?:\.[\da-z-]+)*)?(?:\+[\da-z-]+(?:\.[\da-z-]+)*)?$/i;
		function rpcValue(reply) {
			if (!reply.ok) throw new Error(reply.error.message);
			return reply.value;
		}
		function createTimelineInstaller(ctx) {
			const initial = {
				inventory: "unavailable",
				installed: false,
				pending: false,
				error: null
			};
			const listeners = /* @__PURE__ */ new Set();
			let state = initial;
			let connection;
			let revision = 0;
			function update(changes) {
				state = {
					...state,
					...changes
				};
				for (const listener of listeners) listener();
			}
			async function refresh() {
				if (!connection) return;
				const current = ++revision;
				if (state.inventory === "failed") update({ inventory: "loading" });
				try {
					const bundles = rpcValue(await connection.manager.listBundles());
					if (current !== revision) return;
					const installed = bundles.some((bundle) => bundle.name === "dsh-timeline" && (bundle.installed || bundle.availability === "profile" || bundle.availability === "installation"));
					update({
						inventory: "ready",
						installed,
						error: installed ? null : state.error
					});
				} catch {
					if (current === revision) update({ inventory: "failed" });
				}
			}
			ctx.inject(["remote", "remote.pluginManager"], (scope) => {
				scope.effect(() => {
					const remote = scope.get("remote");
					const active = { manager: remote.pluginManager };
					connection = active;
					const recheck = () => {
						if (listeners.size) refresh();
					};
					const unsubscribe = remote.$on("plugin-manager/changed", recheck);
					const reset = scope.on("connection/reset", recheck);
					globalThis.window?.addEventListener("focus", recheck);
					update({
						...initial,
						inventory: "loading"
					});
					recheck();
					return () => {
						unsubscribe();
						reset();
						globalThis.window?.removeEventListener("focus", recheck);
						if (connection === active) {
							connection = void 0;
							revision++;
							update(initial);
						}
					};
				}, "dsh-tab-plugin: recommended plugin inventory");
			});
			async function install() {
				if (!connection || state.inventory !== "ready" || state.pending || state.installed) return;
				const active = connection;
				const { manager } = active;
				update({
					pending: true,
					error: null
				});
				try {
					const info = rpcValue(await manager.inspect(TIMELINE_PACKAGE, { registry: npmRegistry }));
					if (active !== connection) return;
					if (info.status !== "accepted") {
						update({ error: {
							message: info.reason,
							problem: info.problem
						} });
						return;
					}
					if (info.registry !== npmRegistry || info.name !== "dsh-timeline" || info.bundle !== true || typeof info.version !== "string" || !publishedVersion.test(info.version)) throw new Error();
					const requestId = globalThis.crypto?.randomUUID?.();
					const options = {
						registry: npmRegistry,
						enabled: true,
						expected: {
							name: TIMELINE_PACKAGE,
							version: info.version
						},
						...requestId && { requestId }
					};
					let result;
					try {
						result = rpcValue(await manager.installBundle("dsh-timeline@" + info.version, options));
					} catch (error) {
						if (!requestId || active !== connection) throw error;
						result = rpcValue(await manager.waitForInstall(requestId));
						if (!result) throw error;
					}
					if (![
						"applied",
						"restart-required",
						"overridden"
					].includes(result.application)) throw new Error(result.error?.diagnostic || result.error?.code);
				} catch (error) {
					if (active === connection) update({ error: { message: error instanceof Error ? error.message : void 0 } });
				} finally {
					if (active === connection) {
						await refresh();
						if (active === connection) update({ pending: false });
					}
				}
			}
			return {
				getSnapshot: () => state,
				subscribe(listener) {
					listeners.add(listener);
					if (listeners.size === 1) refresh();
					return () => {
						listeners.delete(listener);
					};
				},
				refresh,
				install
			};
		}
		// \0dsh-css:src/client/about.module.css?d2cec62e31.mjs
		const css$3 = ".vF7Uga_dialog{--about-bg:var(--dsw-alias-bg-base,Canvas);--about-text:var(--dsw-alias-label-primary,CanvasText);--about-muted:var(--dsw-alias-label-secondary,CanvasText);--about-edge:var(--dsw-alias-border-l3,ButtonBorder);--about-soft:color-mix(in srgb, var(--about-text) 4%, var(--about-bg));--about-hover:var(--dsw-alias-interactive-bg-hover,color-mix(in srgb, currentColor 8%, transparent));--about-focus:var(--dsw-focus-ring-color,Highlight);--about-gutter:clamp(16px, 4vw, 24px);--about-inset:12px;box-sizing:border-box;border:1px solid var(--about-edge);background:var(--about-bg);max-block-size:calc(100% - 24px);inline-size:480px;max-inline-size:calc(100% - 24px);box-shadow:var(--dsw-shadow-lv3,0 20px 64px #00000038);color:var(--about-text);font:inherit;border-radius:18px;margin:auto;padding:0;overflow:hidden}.vF7Uga_dialog[open]{grid-template-rows:auto minmax(0,1fr);display:grid}.vF7Uga_dialog::backdrop{background:#0d132470}.vF7Uga_header{padding:18px var(--about-gutter) 10px;grid-template-columns:auto minmax(0,1fr) auto;align-items:center;gap:10px;display:grid}.vF7Uga_mark{display:block}.vF7Uga_header h2{overflow-wrap:anywhere;margin:0;font-size:20px;font-weight:650;line-height:1.25}.vF7Uga_close{block-size:36px;inline-size:36px;color:var(--about-muted);cursor:pointer;background:0 0;border:0;border-radius:8px;place-items:center;margin-inline-end:-5px;padding:0;display:grid}.vF7Uga_dialog svg{fill:none;stroke:currentColor;stroke-width:1.5px;stroke-linecap:round;stroke-linejoin:round;display:block}.vF7Uga_close svg{inline-size:16px}.vF7Uga_scrollArea{overscroll-behavior:contain;overflow:auto}.vF7Uga_content{padding:0 var(--about-gutter) 18px}.vF7Uga_intro,.vF7Uga_storage p,.vF7Uga_pluginRow p{overflow-wrap:anywhere;word-break:keep-all}.vF7Uga_intro{max-inline-size:25em;color:var(--about-muted);text-wrap:balance;margin:0 0 15px;font-size:14px;line-height:1.55}.vF7Uga_storage{padding:12px var(--about-inset);background:var(--about-soft);border-radius:10px;grid-template-columns:20px minmax(0,1fr);gap:10px;display:grid}.vF7Uga_storage>svg{inline-size:20px}.vF7Uga_storage h3,.vF7Uga_recommend h3,.vF7Uga_pluginRow strong{margin:0;font-size:14px;font-weight:600;line-height:1.4}.vF7Uga_storage p,.vF7Uga_pluginRow p{color:var(--about-muted);text-wrap:pretty;margin:4px 0 0;font-size:13px;line-height:1.55}.vF7Uga_repository,.vF7Uga_pluginAction{color:var(--about-text);font-size:13px;font-weight:500;line-height:1.4;text-decoration:none}.vF7Uga_repository{box-sizing:border-box;min-block-size:40px;padding:6px var(--about-inset);border-radius:8px;grid-template-columns:20px minmax(0,1fr) auto;align-items:center;gap:10px;margin-block:5px 9px;display:grid}.vF7Uga_repoIcon{inline-size:18px;color:var(--about-muted);justify-self:center}.vF7Uga_repositoryText{flex-wrap:wrap;justify-content:space-between;align-items:baseline;gap:2px 12px;display:flex}.vF7Uga_repositoryTitle{font-weight:600}.vF7Uga_address{overflow-wrap:anywhere;color:var(--about-muted);font-size:12px;font-weight:400}.vF7Uga_arrow{inline-size:13px;color:var(--about-muted);flex:none}.vF7Uga_recommend{border-block-start:1px solid var(--about-edge);padding-block-start:12px;container-type:inline-size}.vF7Uga_pluginList{padding-inline:var(--about-inset);border:1px solid var(--about-edge);border-radius:12px;margin:9px 0 0;list-style:none}.vF7Uga_pluginRow{overflow-wrap:anywhere;grid-template-columns:minmax(0,1fr) auto;align-items:center;gap:8px 10px;padding-block:12px;display:grid}.vF7Uga_pluginRow+.vF7Uga_pluginRow{border-block-start:1px solid var(--about-edge)}.vF7Uga_pluginActions{flex-wrap:wrap;gap:6px;display:flex}.vF7Uga_pluginAction{border:1px solid var(--about-edge);corner-shape:round;background:var(--dsw-static-neutral-bluish-1000,#0f1115);color:#fff;white-space:nowrap;cursor:pointer;border-radius:999px;justify-content:center;align-items:center;gap:3px;min-block-size:32px;padding-inline:9px;font-family:inherit;display:inline-flex}.vF7Uga_pluginAction .vF7Uga_arrow{color:currentColor}.vF7Uga_pluginAction:disabled{background:var(--about-soft);color:var(--about-muted);cursor:default;border-color:#0000}.vF7Uga_pluginRow .vF7Uga_installError{color:var(--dsw-alias-state-warn-label,var(--about-text));grid-column:1/-1}.vF7Uga_installError a{color:inherit}.vF7Uga_close:focus-visible,.vF7Uga_repository:focus-visible,.vF7Uga_pluginAction:focus-visible{outline:2px solid var(--about-focus);outline-offset:2px}@media (hover:hover){.vF7Uga_close:hover,.vF7Uga_repository:hover{background:var(--about-hover)}.vF7Uga_pluginAction:not(:disabled):hover{background:var(--dsw-static-neutral-bluish-850,#2c2c2e)}}@container (width<=370px){.vF7Uga_pluginRow{grid-template-columns:minmax(0,1fr)}}@media (prefers-reduced-motion:no-preference){.vF7Uga_dialog[open]{animation:.15s ease-out vF7Uga_about-in}@keyframes vF7Uga_about-in{0%{opacity:0;transform:translateY(5px)}}}";
		const tagId$3 = "dsh-tab-plugin/about.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$3) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-tab-plugin";
			tag.dataset.pluginCss = tagId$3;
			tag.textContent = css$3;
			document.head.appendChild(tag);
		}
		var about_module_css_d2cec62e31_default = {
			"about-in": "vF7Uga_about-in",
			"address": "vF7Uga_address",
			"arrow": "vF7Uga_arrow",
			"close": "vF7Uga_close",
			"content": "vF7Uga_content",
			"dialog": "vF7Uga_dialog",
			"header": "vF7Uga_header",
			"installError": "vF7Uga_installError",
			"intro": "vF7Uga_intro",
			"mark": "vF7Uga_mark",
			"pluginAction": "vF7Uga_pluginAction",
			"pluginActions": "vF7Uga_pluginActions",
			"pluginList": "vF7Uga_pluginList",
			"pluginRow": "vF7Uga_pluginRow",
			"recommend": "vF7Uga_recommend",
			"repoIcon": "vF7Uga_repoIcon",
			"repository": "vF7Uga_repository",
			"repositoryText": "vF7Uga_repositoryText",
			"repositoryTitle": "vF7Uga_repositoryTitle",
			"scrollArea": "vF7Uga_scrollArea",
			"storage": "vF7Uga_storage"
		};
		// \0dsh-css:src/client/tabs.module.css?7c8ca0bb2e.mjs
		const css$2 = ".-xCQiq_mount{pointer-events:auto;flex:none;width:100%;min-width:0;container-type:inline-size}.-xCQiq_strip{--tabs-page:var(--dsw-alias-bg-base,Canvas);--tabs-text:var(--dsw-alias-label-primary,CanvasText);--tabs-frame:light-dark(#f9fafb,color-mix(in srgb, var(--dsw-specific-sidebar-fill,Canvas), var(--dsw-alias-label-primary,CanvasText) 6%));--tabs-ink:var(--dsw-alias-label-secondary,CanvasText);--tabs-muted:var(--dsw-alias-label-tertiary,GrayText);--tabs-edge:var(--dsw-alias-border-l3,ButtonBorder);--tabs-divider:color-mix(in srgb, var(--tabs-text) 24%, transparent);--tabs-hover:var(--dsw-alias-interactive-bg-hover,color-mix(in srgb, currentColor 8%, transparent));--tabs-pressed:var(--dsw-alias-interactive-bg-active,var(--tabs-hover));--tabs-face-hover:color-mix(in srgb, var(--tabs-text) 11%, transparent);--tabs-face-pressed:color-mix(in srgb, var(--tabs-text) 15%, transparent);--tabs-focus:var(--dsw-focus-ring-color,var(--dsw-alias-state-business-primary,Highlight));--tabs-group-wing:12px;--tabs-leading-clearance:max(0px, var(--dsh-frame-leading-clearance,0px));--tabs-strip-height:42px;--tabs-rail-width:2px;--tabs-gap:1px;isolation:isolate;box-sizing:border-box;min-width:0;height:var(--tabs-strip-height);padding-inline:var(--tabs-leading-clearance) 8px;background:var(--tabs-frame);color:var(--tabs-ink);font:inherit;align-items:flex-end;display:flex;position:relative}.-xCQiq_strip:before{content:\"\";z-index:-1;inset-inline:0;background:var(--tabs-edge);pointer-events:none;height:1px;position:absolute;bottom:0}.-xCQiq_strip:has(>.-xCQiq_list:not([data-overflow-start])>.-xCQiq_groupControls:first-child):after{content:\"\";width:var(--tabs-leading-clearance);height:var(--tabs-rail-width);background:var(--group-rail);pointer-events:none;position:absolute;inset-block-end:0;inset-inline-start:0}.-xCQiq_list{--tabs-list-start:10px;box-sizing:border-box;min-width:0;height:100%;padding-inline:var(--tabs-list-start) var(--tabs-group-wing);overscroll-behavior-x:contain;scrollbar-width:none;-webkit-app-region:no-drag;flex:0 auto;align-items:flex-end;display:flex;overflow:auto hidden}.-xCQiq_list:has(>:last-child:not([data-active])){padding-inline-end:6px}.-xCQiq_list::-webkit-scrollbar,.-xCQiq_list:empty{display:none}.-xCQiq_list[data-overflow-start]{--tabs-fade-left:transparent}.-xCQiq_list[data-overflow-end]{--tabs-fade-right:transparent}.-xCQiq_list:is([data-overflow-start],[data-overflow-end]){mask-image:linear-gradient(to right, var(--tabs-fade-left,black), black 10px, black calc(100% - 10px), var(--tabs-fade-right,black))}.-xCQiq_groupControls,.-xCQiq_item{height:36px}.-xCQiq_groupControls,.-xCQiq_strip .-xCQiq_tab{font-size:var(--dsh-content-font-size-secondary,13px);line-height:1.4}.-xCQiq_item{isolation:isolate;--tabs-ideal-width:176px;flex:0 1 var(--tabs-close-width,var(--tabs-ideal-width));box-sizing:border-box;width:var(--tabs-close-width,var(--tabs-ideal-width));user-select:none;min-width:88px;display:flex;position:relative;container:-xCQiq_dsh-session-tab/inline-size}.-xCQiq_item+.-xCQiq_item{margin-inline-start:var(--tabs-gap)}.-xCQiq_item[data-active]{z-index:1;color:var(--tabs-text)}.-xCQiq_item[data-settling]{z-index:2}.-xCQiq_item[data-dragging]{z-index:3;will-change:transform;pointer-events:none}.-xCQiq_list[data-reordering],.-xCQiq_list[data-reordering] button{cursor:grabbing}[data-dsh-tab-workspace-drop]{outline:2px solid var(--dsw-alias-state-business-primary,Highlight);outline-offset:-2px;border-radius:8px}.-xCQiq_item[data-dragging]:not([data-active]) .-xCQiq_tab{background:var(--tabs-page);color:var(--tabs-text);box-shadow:inset 0 0 0 1px var(--tabs-edge);border-radius:8px 8px 0 0}.-xCQiq_item[data-dragging]:before,.-xCQiq_item[data-dragging]+.-xCQiq_item:before{visibility:hidden}@media (prefers-reduced-motion:no-preference){.-xCQiq_list[data-reordering]>:not([data-dragging]){transition:transform .14s cubic-bezier(.2,.7,.2,1)}}.-xCQiq_strip,.-xCQiq_groupControls,.-xCQiq_item{--group-rail:var(--workspace-line,var(--tabs-muted))}.-xCQiq_surface{--tab-wing:8px;--tab-foot-height:10px;--tab-outline:var(--tabs-edge);--tab-outline-width:1px;inset:0 calc(0px - var(--tab-wing));z-index:-1;pointer-events:none;position:absolute}.-xCQiq_item[data-tab-workspace]:not([data-tab-workspace=\"\"]) .-xCQiq_surface{--tab-wing:var(--tabs-group-wing);--tab-foot-height:12px;--tab-outline:var(--group-rail);--tab-outline-width:var(--tabs-rail-width)}.-xCQiq_surface svg{z-index:1;position:absolute;bottom:0;left:0}.-xCQiq_surface svg:last-child{left:auto;right:0;transform:scaleX(-1)}.-xCQiq_surfaceCenter{inset:0 var(--tab-wing);background:var(--tabs-page);border-radius:9px 9px 0 0;position:absolute}.-xCQiq_surfaceCenter:before{content:\"\";inset:0 0 var(--tab-foot-height);border:var(--tab-outline-width) solid var(--tab-outline);border-radius:inherit;border-bottom:0;position:absolute}.-xCQiq_item:not([data-active])+.-xCQiq_item:not([data-active]):before{content:\"\";inset-inline-start:calc(0px - var(--tabs-gap) / 2 - .5px);background:var(--tabs-divider);pointer-events:none;width:1px;height:14px;position:absolute;top:calc(50% - 7px)}.-xCQiq_strip button{appearance:none;color:inherit;font:inherit;cursor:pointer;-webkit-app-region:no-drag;background:0 0;border:0}.-xCQiq_strip button:focus-visible{outline:2px solid var(--tabs-focus);outline-offset:-2px}.-xCQiq_groupControls{--group-gap:7px;box-sizing:border-box;margin-inline:calc(var(--tabs-group-wing) + 12px) var(--group-gap);color:var(--workspace-ink,var(--tabs-page));user-select:none;flex:none;align-items:center;font-weight:500;display:inline-flex;position:relative}.-xCQiq_groupControls:first-child{margin-inline-start:0}.-xCQiq_strip .-xCQiq_groupHeader{--group-face-inset:2px;isolation:isolate;box-sizing:border-box;min-block-size:28px;max-inline-size:96px;padding:var(--group-face-inset) 7px;border-radius:6px;grid-auto-flow:column;align-content:center;align-items:center;gap:4px;display:grid;position:relative}.-xCQiq_groupHeader:before{content:\"\";z-index:-1;inset:var(--group-face-inset) 0;background:var(--workspace-color,var(--tabs-muted));pointer-events:none;border-radius:6px;position:absolute}.-xCQiq_groupName{min-width:0;text-overflow:ellipsis;white-space:nowrap;max-inline-size:8em;overflow:hidden}.-xCQiq_groupCount{box-sizing:border-box;corner-shape:round;background:color-mix(in srgb, var(--workspace-color,var(--tabs-muted)) 18%, var(--tabs-page));min-block-size:16px;min-inline-size:16px;color:var(--tabs-text);font-variant-numeric:tabular-nums;border-radius:999px;place-items:center;padding-inline:4px;font-size:.85em;font-weight:600;line-height:1;display:inline-grid}.-xCQiq_groupControls:after,.-xCQiq_item[data-tab-workspace]:not([data-tab-workspace=\"\"],[data-active]) .-xCQiq_tab:after{content:\"\";height:var(--tabs-rail-width);background:var(--group-rail);pointer-events:none;position:absolute}.-xCQiq_groupControls:after{border-radius:var(--tabs-rail-width);inset-block-end:0;inset-inline:-4px 2px}.-xCQiq_groupControls:first-child:after{border-start-start-radius:0;border-end-start-radius:0;inset-inline-start:calc(0px - var(--tabs-list-start))}.-xCQiq_groupControls:has(+.-xCQiq_item[data-tab-workspace]:not([data-tab-workspace=\"\"])):after{border-start-end-radius:0;border-end-end-radius:0;inset-inline-end:calc(0px - var(--group-gap))}.-xCQiq_item[data-tab-workspace]:not([data-tab-workspace=\"\"],[data-active]) .-xCQiq_tab:after{inset-block-end:0;inset-inline:0}.-xCQiq_item[data-tab-workspace]:not([data-tab-workspace=\"\"])+.-xCQiq_item[data-tab-workspace]:not([data-tab-workspace=\"\"],[data-active]) .-xCQiq_tab:after{inset-inline-start:calc(0px - var(--tabs-gap))}.-xCQiq_item:not(:has(+.-xCQiq_item[data-tab-workspace]:not([data-tab-workspace=\"\"]))) .-xCQiq_tab:after{border-start-end-radius:var(--tabs-rail-width);border-end-end-radius:var(--tabs-rail-width)}.-xCQiq_item:not([data-active]):has(+.-xCQiq_groupControls) .-xCQiq_tab:after{inset-inline-end:calc(0px - var(--tabs-group-wing))}.-xCQiq_groupControls:has(+.-xCQiq_groupControls):after{inset-inline-end:calc(0px - var(--group-gap) - var(--tabs-group-wing))}.-xCQiq_groupControls:has(+.-xCQiq_item:is([data-tab-workspace=\"\"],[data-tab-panel])),.-xCQiq_item[data-tab-workspace]:not([data-tab-workspace=\"\"]):has(+.-xCQiq_item:is([data-tab-workspace=\"\"],[data-tab-panel])){margin-inline-end:var(--tabs-group-wing)}.-xCQiq_strip .-xCQiq_tab{min-width:0;height:100%;padding-block:0;padding-inline:var(--tab-leading-inset,12px) 31px;text-align:start;border-radius:8px;flex:auto;align-items:center;column-gap:6px;font-weight:400;display:flex}.-xCQiq_item[data-active] .-xCQiq_tab{font-weight:500}.-xCQiq_tabCaption{align-items:center;gap:3px;min-width:0;display:flex}.-xCQiq_title{text-overflow:ellipsis;white-space:nowrap;min-width:0;overflow:hidden}.-xCQiq_strip :is(.-xCQiq_close,.-xCQiq_refresh){position:absolute;top:50%;transform:translateY(-50%)}.-xCQiq_unread{pointer-events:none;animation:-xCQiq_unread-in .2s var(--ds-ease-out,ease-out);flex:none}@keyframes -xCQiq_unread-in{0%{opacity:0;transform:scale(.4)}}.-xCQiq_conversationIcon,.-xCQiq_status,.-xCQiq_navigationIcon{pointer-events:none;flex:none;width:14px;height:14px}.-xCQiq_navigationIcon{place-items:center;display:inline-grid}.-xCQiq_navigationIconSeat{display:contents}.-xCQiq_navigationIcon svg{width:14px;height:14px;display:block}.-xCQiq_navigationIcon:has(.-xCQiq_navigationIconSeat>svg)>svg{display:none}.-xCQiq_conversationIcon{fill:none;stroke:currentColor;stroke-width:1.5px;stroke-linejoin:round}.-xCQiq_status{color:var(--dsw-static-deepseek-450,#4d6bfe);overflow:visible}.-xCQiq_status circle{fill:none;stroke:currentColor;stroke-width:2px}.-xCQiq_statusTrack{opacity:.16}.-xCQiq_statusArc{stroke-linecap:round;stroke-dasharray:6 100;transform-box:fill-box;transform-origin:50%;animation:1.6s linear infinite -xCQiq_status-spin,1.2s ease-in-out infinite -xCQiq_status-sweep}@keyframes -xCQiq_status-spin{to{transform:rotate(360deg)}}@keyframes -xCQiq_status-sweep{0%{stroke-dasharray:6 100;stroke-dashoffset:0}50%{stroke-dasharray:56 100;stroke-dashoffset:-16px}to{stroke-dasharray:6 100;stroke-dashoffset:-94px}}.-xCQiq_strip .-xCQiq_close,.-xCQiq_strip .-xCQiq_refresh,.-xCQiq_strip .-xCQiq_add,.-xCQiq_strip .-xCQiq_about{corner-shape:round;color:var(--tabs-muted);border-radius:50%;flex:none;place-items:center;padding:0;display:inline-grid}.-xCQiq_strip .-xCQiq_close{width:24px;height:24px;inset-inline-end:5px}.-xCQiq_strip .-xCQiq_refresh{width:24px;height:24px;opacity:var(--tab-refresh-opacity,0);pointer-events:var(--tab-refresh-hit,none);inset-inline-start:calc(var(--tab-leading-inset,12px) - 5px)}.-xCQiq_item:has(>.-xCQiq_refresh) .-xCQiq_conversationIcon{opacity:calc(1 - var(--tab-refresh-opacity,0))}.-xCQiq_list:not([data-reordering]) .-xCQiq_item:has(>.-xCQiq_refresh:is(:focus-visible,[data-refreshing])){--tab-refresh-opacity:1;--tab-refresh-hit:auto}.-xCQiq_strip .-xCQiq_refresh[data-refreshing]{cursor:progress}.-xCQiq_refresh[data-refreshing] svg{animation:.9s linear infinite -xCQiq_status-spin}.-xCQiq_strip .-xCQiq_add,.-xCQiq_strip .-xCQiq_about{width:28px;height:28px;color:var(--tabs-ink);border-radius:12px;align-self:flex-end;margin-block-end:4px}.-xCQiq_strip .-xCQiq_about{position:relative;inset-inline-end:4px}.-xCQiq_rightActions{flex:none;align-items:flex-end;gap:6px;margin-inline-start:auto;display:flex}.-xCQiq_rightActions:has(>.-xCQiq_update){padding-inline-start:10px}.-xCQiq_strip .-xCQiq_update{box-sizing:border-box;corner-shape:round;color:light-dark(#2349ae,#bad0ff);height:28px;font:inherit;white-space:nowrap;-webkit-app-region:no-drag;background:light-dark(#eef3ff,#222f4e);border:1px solid light-dark(#c5d4f4,#3d507c);border-radius:999px;flex:none;justify-content:center;align-items:center;gap:4px;margin-block-end:4px;padding-inline:8px 10px;font-size:12px;font-weight:600;line-height:1.15;text-decoration:none;display:inline-flex}.-xCQiq_strip .-xCQiq_update:focus-visible{outline:2px solid var(--tabs-focus);outline-offset:1px}.-xCQiq_strip .-xCQiq_update:active{background:light-dark(#d9e6ff,#344873);border-color:light-dark(#a1b8ea,#637fb8)}.-xCQiq_update svg{fill:none;stroke:currentColor;stroke-width:1.5px;stroke-linecap:round;stroke-linejoin:round;flex:none;width:14px;height:14px;display:block}.-xCQiq_list:empty+.-xCQiq_add{margin-inline-start:12px}.-xCQiq_close svg,.-xCQiq_refresh svg,.-xCQiq_add svg,.-xCQiq_about svg{fill:none;stroke:currentColor;stroke-width:1.5px;stroke-linecap:round;width:14px;height:14px;display:block}.-xCQiq_add svg,.-xCQiq_about svg{width:16px;height:16px}.-xCQiq_error{z-index:1100;box-sizing:border-box;border:1px solid var(--dsw-alias-border-l3,ButtonBorder);background:var(--dsw-alias-bg-layer-2,Canvas);max-width:min(480px,100vw - 16px);box-shadow:var(--dsw-shadow-lv3,0 8px 24px #0000001a);color:var(--dsw-alias-label-primary,CanvasText);pointer-events:none;font-size:var(--dsh-content-font-size-secondary,13px);border-radius:8px;padding:6px 10px;line-height:1.4;position:fixed}.-xCQiq_hint{z-index:1100;background:var(--dsw-alias-tooltip-bg,InfoBackground);width:max-content;max-width:min(50vw,360px);color:var(--dsw-static-neutral-bluish-00,InfoText);overflow-wrap:break-word;pointer-events:none;animation:-xCQiq_hint-in .15s var(--ds-ease-in-out,ease-in-out);border-radius:8px;padding:3px 7px;font-size:13px;line-height:20px;position:fixed}@keyframes -xCQiq_hint-in{0%{opacity:0}}.-xCQiq_menuAnchor{position:fixed;top:0;left:0}@media (hover:hover) and (pointer:fine){.-xCQiq_groupControls,.-xCQiq_strip .-xCQiq_tab{padding-block-end:4px}.-xCQiq_strip :is(.-xCQiq_close,.-xCQiq_refresh){top:calc(50% - 2px)}.-xCQiq_strip :is(.-xCQiq_add,.-xCQiq_about,.-xCQiq_update){margin-block-end:6px}.-xCQiq_item:not([data-active])+.-xCQiq_item:not([data-active]):before{top:calc(50% - 9px)}.-xCQiq_item:not([data-active]):after{content:\"\";z-index:-1;background:var(--tabs-face-hover);opacity:0;pointer-events:none;border-radius:15px;position:absolute;inset:2px 4px 6px}.-xCQiq_list:not([data-reordering]) .-xCQiq_item:not([data-active],[data-settling]):hover:after{opacity:1}.-xCQiq_item:has(>.-xCQiq_tab:active):after{background:var(--tabs-face-pressed)}.-xCQiq_item:hover:before,.-xCQiq_item:hover+.-xCQiq_item:before{opacity:0}.-xCQiq_list:not([data-reordering]) .-xCQiq_item:hover:has(>.-xCQiq_refresh){--tab-refresh-opacity:1;--tab-refresh-hit:auto}.-xCQiq_strip :is(.-xCQiq_close,.-xCQiq_refresh):before{content:\"\";z-index:-1;corner-shape:round;pointer-events:none;border-radius:50%;position:absolute;inset:2px}.-xCQiq_list:not([data-reordering]) :is(.-xCQiq_close,.-xCQiq_refresh):hover:before{background:var(--tabs-pressed)}.-xCQiq_list:not([data-reordering]) :is(.-xCQiq_close,.-xCQiq_refresh):active:before{background:var(--dsw-alias-interactive-bg-hover-accent,var(--tabs-pressed))}.-xCQiq_strip .-xCQiq_add:hover{background:var(--tabs-hover)}.-xCQiq_strip .-xCQiq_groupHeader:hover:before{box-shadow:inset 0 0 0 100px color-mix(in srgb, var(--workspace-ink,currentColor) 14%, transparent)}.-xCQiq_strip :is(.-xCQiq_add,.-xCQiq_about):active{background:var(--tabs-pressed)}.-xCQiq_strip :is(.-xCQiq_close,.-xCQiq_refresh,.-xCQiq_add,.-xCQiq_about):hover{color:var(--tabs-text)}.-xCQiq_strip .-xCQiq_about:hover:not(:active){background:var(--tabs-hover)}.-xCQiq_strip .-xCQiq_update:hover:not(:active){background:light-dark(#e4ecff,#2a3b60);border-color:light-dark(#afc3ef,#576fa4)}@media (prefers-reduced-motion:no-preference){.-xCQiq_item:before,.-xCQiq_item:after{transition:opacity var(--ds-transition-duration-fast,.1s) ease-out}}}@media (hover:none),(pointer:coarse){.-xCQiq_strip{--tabs-strip-height:48px}.-xCQiq_strip .-xCQiq_groupHeader{--group-face-inset:6px;min-block-size:40px}.-xCQiq_groupControls,.-xCQiq_item{height:44px}.-xCQiq_strip .-xCQiq_close{width:32px;height:32px;inset-inline-end:0}.-xCQiq_strip :is(.-xCQiq_add,.-xCQiq_about){width:36px;height:36px}.-xCQiq_strip .-xCQiq_update{height:36px}.-xCQiq_strip .-xCQiq_tab{padding-inline-end:34px}}@media (prefers-reduced-motion:reduce){.-xCQiq_statusArc{stroke-dasharray:70 100;animation:none}.-xCQiq_refresh[data-refreshing] svg,.-xCQiq_unread,.-xCQiq_hint{animation:none}}@container -xCQiq_dsh-session-tab (width<=108px){.-xCQiq_strip :is(.-xCQiq_tab,.-xCQiq_refresh){--tab-leading-inset:7px}.-xCQiq_strip .-xCQiq_tab{column-gap:4px}.-xCQiq_tabCaption{gap:2px}}@container (width<=520px){.-xCQiq_item{--tabs-ideal-width:150px;min-width:84px}.-xCQiq_groupName{max-inline-size:6em}}@container (width<=360px){.-xCQiq_groupName{max-inline-size:4em}.-xCQiq_strip .-xCQiq_update{white-space:normal;max-inline-size:58px;padding-inline:4px;font-size:11px}.-xCQiq_update svg{display:none}.-xCQiq_updateText{text-align:center}}@media (forced-colors:active){.-xCQiq_strip{--tabs-frame:Canvas;--tabs-page:Canvas;--tabs-edge:ButtonText;--tabs-divider:ButtonBorder;--tabs-focus:Highlight}.-xCQiq_surface,.-xCQiq_strip:after,.-xCQiq_groupControls:after,.-xCQiq_tab:after{forced-color-adjust:none}.-xCQiq_strip,.-xCQiq_groupControls,.-xCQiq_item{--group-rail:ButtonText}.-xCQiq_groupHeader:before{border:1px solid buttontext}.-xCQiq_status{color:highlight}}";
		const tagId$2 = "dsh-tab-plugin/tabs.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$2) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-tab-plugin";
			tag.dataset.pluginCss = tagId$2;
			tag.textContent = css$2;
			document.head.appendChild(tag);
		}
		var tabs_module_css_7c8ca0bb2e_default = {
			"about": "-xCQiq_about",
			"add": "-xCQiq_add",
			"close": "-xCQiq_close",
			"conversationIcon": "-xCQiq_conversationIcon",
			"dsh-session-tab": "-xCQiq_dsh-session-tab",
			"error": "-xCQiq_error",
			"groupControls": "-xCQiq_groupControls",
			"groupCount": "-xCQiq_groupCount",
			"groupHeader": "-xCQiq_groupHeader",
			"groupName": "-xCQiq_groupName",
			"hint": "-xCQiq_hint",
			"hint-in": "-xCQiq_hint-in",
			"item": "-xCQiq_item",
			"list": "-xCQiq_list",
			"menuAnchor": "-xCQiq_menuAnchor",
			"mount": "-xCQiq_mount",
			"navigationIcon": "-xCQiq_navigationIcon",
			"navigationIconSeat": "-xCQiq_navigationIconSeat",
			"refresh": "-xCQiq_refresh",
			"rightActions": "-xCQiq_rightActions",
			"status": "-xCQiq_status",
			"status-spin": "-xCQiq_status-spin",
			"status-sweep": "-xCQiq_status-sweep",
			"statusArc": "-xCQiq_statusArc",
			"statusTrack": "-xCQiq_statusTrack",
			"strip": "-xCQiq_strip",
			"surface": "-xCQiq_surface",
			"surfaceCenter": "-xCQiq_surfaceCenter",
			"tab": "-xCQiq_tab",
			"tabCaption": "-xCQiq_tabCaption",
			"title": "-xCQiq_title",
			"unread": "-xCQiq_unread",
			"unread-in": "-xCQiq_unread-in",
			"update": "-xCQiq_update",
			"updateText": "-xCQiq_updateText"
		};
		// src/client/AboutDialog.tsx
		const AUTHOR_URL = "https://github.com/houyanchao/";
		const REPOSITORY_PATH = "houyanchao/dsh-tab-plugin";
		const REPOSITORY = "https://github.com/" + REPOSITORY_PATH;
		const TIMELINE_GUIDE = AUTHOR_URL + TIMELINE_PACKAGE + "#-安装";
		const browserStores = [{
			label: "Chrome",
			href: "https://chromewebstore.google.com/detail/fgebdnlceacaiaeikopldglhffljjlhh"
		}, {
			label: "Edge",
			href: "https://microsoftedge.microsoft.com/addons/detail/ekednjjojnhlajfobalaaihkibbdcbab"
		}];
		function ExternalArrow() {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
				className: about_module_css_d2cec62e31_default.arrow,
				viewBox: "0 0 16 16",
				"aria-hidden": "true",
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M4.5 11.5 11.5 4.5m-6 0h6v6" })
			});
		}
		function isBackdrop({ currentTarget, target, clientX, clientY }) {
			if (target !== currentTarget) return false;
			const { left, right, top, bottom } = currentTarget.getBoundingClientRect();
			return clientX < left || clientX >= right || clientY < top || clientY >= bottom;
		}
		function installLabel({ inventory, installed, pending }) {
			if (pending) return "about.pluginInstalling";
			if (inventory === "loading") return "about.pluginChecking";
			if (inventory === "failed") return "about.pluginRetry";
			return installed ? "about.pluginInstalled" : "about.pluginInstall";
		}
		function TimelineRecommendation({ t, installer }) {
			const state = (0, react.useSyncExternalStore)(installer.subscribe, installer.getSnapshot);
			const { inventory, installed, pending, error } = state;
			const label = inventory === "unavailable" ? t("about.pluginGuide") : t(installLabel(state));
			const actionLabel = t("about.pluginActionLabel", {
				name: TIMELINE_PACKAGE,
				action: label
			});
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
				className: about_module_css_d2cec62e31_default.pluginRow,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: TIMELINE_PACKAGE }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("about.timelineDescription") })] }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
						className: about_module_css_d2cec62e31_default.pluginActions,
						"aria-live": "polite",
						children: inventory === "unavailable" ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
							className: about_module_css_d2cec62e31_default.pluginAction,
							href: TIMELINE_GUIDE,
							target: "_blank",
							rel: "noopener noreferrer",
							"aria-label": actionLabel,
							children: [
								label,
								" ",
								/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ExternalArrow, {})
							]
						}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							type: "button",
							className: about_module_css_d2cec62e31_default.pluginAction,
							"aria-label": actionLabel,
							disabled: inventory === "loading" || pending || inventory === "ready" && installed,
							onClick: () => {
								inventory === "failed" ? installer.refresh() : installer.install();
							},
							children: label
						})
					}),
					inventory === "failed" && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: about_module_css_d2cec62e31_default.installError,
						role: "alert",
						children: t("about.pluginInventoryError")
					}),
					error && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("p", {
						className: about_module_css_d2cec62e31_default.installError,
						role: "alert",
						children: [
							error.problem === "not-found" ? t("about.pluginNotFound") : t("about.pluginInstallError"),
							" ",
							error.problem !== "not-found" && error.message && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [error.message, " "] }),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("a", {
								href: TIMELINE_GUIDE,
								target: "_blank",
								rel: "noopener noreferrer",
								children: t("about.pluginGuide")
							})
						]
					})
				]
			});
		}
		function AboutContent({ t, descriptionId, installer }) {
			const pluginsHeading = (0, react.useId)();
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
				className: about_module_css_d2cec62e31_default.content,
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", {
						className: about_module_css_d2cec62e31_default.intro,
						id: descriptionId,
						children: t("about.description")
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
						className: about_module_css_d2cec62e31_default.storage,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
							viewBox: "0 0 20 20",
							"aria-hidden": "true",
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M10 2.5 16 5v4.25c0 3.5-2.25 6-6 8.25-3.75-2.25-6-4.75-6-8.25V5zM7.5 10l1.75 1.75 3.25-3.5" })
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", { children: t("about.storage") }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("about.storageDescription") })] })]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
						className: about_module_css_d2cec62e31_default.repository,
						href: REPOSITORY,
						target: "_blank",
						rel: "noopener noreferrer",
						children: [
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
								className: about_module_css_d2cec62e31_default.repoIcon,
								viewBox: "0 0 16 16",
								"aria-hidden": "true",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
									fill: "currentColor",
									stroke: "none",
									d: "M6.766 11.328c-2.063-.25-3.516-1.734-3.516-3.656 0-.781.281-1.625.75-2.188-.203-.515-.172-1.609.063-2.062.625-.078 1.468.25 1.968.703.594-.187 1.219-.281 1.985-.281.765 0 1.39.094 1.953.265.484-.437 1.344-.765 1.969-.687.218.422.25 1.515.046 2.047.5.593.766 1.39.766 2.203 0 1.922-1.453 3.375-3.547 3.64.531.344.89 1.094.89 1.954v1.625c0 .468.391.734.86.547C13.781 14.359 16 11.53 16 8.03 16 3.61 12.406 0 7.984 0 3.563 0 0 3.61 0 8.031a7.88 7.88 0 0 0 5.172 7.422c.422.156.828-.125.828-.547v-1.25c-.219.094-.5.156-.75.156-1.031 0-1.64-.562-2.078-1.609-.172-.422-.36-.672-.719-.719-.187-.015-.25-.093-.25-.187 0-.188.313-.328.625-.328.453 0 .844.281 1.25.86.313.452.64.655 1.031.655s.641-.14 1-.5c.266-.265.47-.5.657-.656"
								})
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: about_module_css_d2cec62e31_default.repositoryText,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: about_module_css_d2cec62e31_default.repositoryTitle,
									children: t("about.github")
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: about_module_css_d2cec62e31_default.address,
									children: REPOSITORY_PATH
								})]
							}),
							/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ExternalArrow, {})
						]
					}),
					/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("section", {
						className: about_module_css_d2cec62e31_default.recommend,
						"aria-labelledby": pluginsHeading,
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h3", {
							id: pluginsHeading,
							children: t("about.authorPlugins")
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("ul", {
							className: about_module_css_d2cec62e31_default.pluginList,
							children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)(TimelineRecommendation, {
								t,
								installer
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("li", {
								className: about_module_css_d2cec62e31_default.pluginRow,
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("strong", { children: "timeline" }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("p", { children: t("about.browserTimelineDescription") })] }), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: about_module_css_d2cec62e31_default.pluginActions,
									children: browserStores.map(({ label, href }) => /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
										className: about_module_css_d2cec62e31_default.pluginAction,
										href,
										target: "_blank",
										rel: "noopener noreferrer",
										"aria-label": t("about.pluginActionLabel", {
											name: "timeline",
											action: label
										}),
										children: [
											label,
											" ",
											/* @__PURE__ */ (0, react_jsx_runtime.jsx)(ExternalArrow, {})
										]
									}, label))
								})]
							})]
						})]
					})
				]
			});
		}
		function AboutButton({ t, hint, hideHint, installer }) {
			const trigger = (0, react.useRef)(null);
			const dialog = (0, react.useRef)(null);
			const scrollArea = (0, react.useRef)(null);
			const downOnBackdrop = (0, react.useRef)(false);
			const title = (0, react.useId)();
			const description = (0, react.useId)();
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
				ref: trigger,
				className: tabs_module_css_7c8ca0bb2e_default.about,
				type: "button",
				"data-dsh-tab-plugin": "about",
				"aria-label": t("about.open"),
				"aria-haspopup": "dialog",
				...hint,
				onClick: () => {
					hideHint();
					dialog.current?.showModal();
					if (scrollArea.current) scrollArea.current.scrollTop = 0;
				},
				children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
					viewBox: "0 0 16 16",
					"aria-hidden": "true",
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
							cx: "8",
							cy: "8",
							r: "6"
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 7.5v3" }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
							cx: "8",
							cy: "5.4",
							r: ".15"
						})
					]
				})
			}), (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("dialog", {
				ref: dialog,
				className: about_module_css_d2cec62e31_default.dialog,
				"data-dsh-tab-plugin": "about-dialog",
				"aria-labelledby": title,
				"aria-describedby": description,
				onClose: () => trigger.current?.focus({ preventScroll: true }),
				onPointerDown: (event) => {
					downOnBackdrop.current = isBackdrop(event);
				},
				onPointerCancel: () => {
					downOnBackdrop.current = false;
				},
				onClick: (event) => {
					const dismiss = downOnBackdrop.current && isBackdrop(event);
					downOnBackdrop.current = false;
					if (dismiss) event.currentTarget.close();
				},
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("header", {
					className: about_module_css_d2cec62e31_default.header,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("img", {
							className: about_module_css_d2cec62e31_default.mark,
							src: tab_mark_index_default,
							alt: "",
							width: 40,
							height: 40
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("h2", {
							id: title,
							children: t("about.title")
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							className: about_module_css_d2cec62e31_default.close,
							type: "button",
							"aria-label": t("about.close"),
							title: t("about.close"),
							onClick: () => dialog.current?.close(),
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
								viewBox: "0 0 16 16",
								"aria-hidden": "true",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m4 4 8 8m0-8-8 8" })
							})
						})
					]
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: about_module_css_d2cec62e31_default.scrollArea,
					ref: scrollArea,
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AboutContent, {
						t,
						descriptionId: description,
						installer
					})
				})]
			}), document.body)] });
		}
		// src/client/navigationTabs.tsx
		const panelSlot = "sidebar.panellist";
		const storageKey = "dsh-tab-plugin.navigation.v1";
		function readOpenPanels() {
			try {
				const saved = JSON.parse(sessionStorage.getItem(storageKey) ?? "null");
				if (Array.isArray(saved)) return [...new Set(saved.filter((id) => typeof id === "string" && id !== ""))];
			} catch {}
			return [];
		}
		function createNavigationTabs(ctx) {
			let openPanels = readOpenPanels();
			let observed = null;
			let snapshot = [];
			const listeners = /* @__PURE__ */ new Set();
			function save(ids) {
				openPanels = ids;
				try {
					sessionStorage.setItem(storageKey, JSON.stringify(ids));
				} catch {}
			}
			function sync() {
				const mainKeys = new Set(ctx.slots.entriesOfSlot("main").map((entry) => entry.options.key));
				const sidebarPanels = /* @__PURE__ */ new Map();
				for (const { options } of ctx.slots.entriesOfSlot(panelSlot)) if (options.id && mainKeys.has(options.id)) sidebarPanels.set(options.id, {
					id: options.id,
					title: (0, _deepseek_ai_dsh_client_ui_slots.resolveSlotLabel)(options.label) || options.id
				});
				if (observed && sidebarPanels.has(observed) && !openPanels.includes(observed)) save([...openPanels, observed]);
				const next = openPanels.flatMap((id) => sidebarPanels.get(id) ?? []);
				if (snapshot.length === next.length && snapshot.every((tab, index) => tab.id === next[index].id && tab.title === next[index].title)) return;
				snapshot = next;
				for (const listener of listeners) listener();
			}
			ctx.effect(() => ctx.slots.subscribe(panelSlot, sync), "dsh-tab-plugin: navigation entries");
			ctx.effect(() => ctx.slots.subscribe("main", sync), "dsh-tab-plugin: navigation pages");
			ctx.effect(() => ctx.locale.subscribe(sync), "dsh-tab-plugin: navigation labels");
			sync();
			return {
				getSnapshot: () => snapshot,
				subscribe(listener) {
					listeners.add(listener);
					return () => {
						listeners.delete(listener);
					};
				},
				observe(id) {
					if (observed === id) return;
					observed = id;
					sync();
				},
				select(id) {
					ctx.layout.selectPanel(id);
				},
				move(id, target) {
					const order = snapshot.map((tab) => tab.id);
					const from = order.indexOf(id);
					const to = order.indexOf(target);
					if (from < 0 || to < 0 || from === to) return;
					const visible = new Set(order);
					order.splice(from, 1);
					order.splice(to, 0, id);
					let index = 0;
					save(openPanels.map((open) => visible.has(open) ? order[index++] : open));
					sync();
				},
				remove(id) {
					if (observed === id) observed = null;
					save(openPanels.filter((open) => open !== id));
					sync();
				}
			};
		}
		function NavigationIcon({ title, active }) {
			const icon = (0, react.useRef)(null);
			(0, react.useLayoutEffect)(() => {
				const target = icon.current;
				const sidebar = document.querySelector("[data-slot=\"sidebar\"]");
				if (!target || !sidebar) return;
				target.replaceChildren();
				const copy = () => {
					const glyphs = [...sidebar.querySelectorAll("[data-slot=\"sidebar.panellist\"] svg")].filter((svg) => svg.closest("button")?.getAttribute("aria-label") === title);
					const glyph = active ? glyphs.find((svg) => svg.closest("button")?.getAttribute("aria-current") === "page") ?? glyphs[0] : glyphs[0];
					if (!glyph) return false;
					const clone = glyph.cloneNode(true);
					clone.removeAttribute("id");
					for (const element of clone.querySelectorAll("[id]")) element.removeAttribute("id");
					target.replaceChildren(clone);
					return true;
				};
				if (copy()) return;
				const observer = new MutationObserver(() => {
					if (copy()) observer.disconnect();
				});
				observer.observe(sidebar, {
					childList: true,
					subtree: true,
					attributes: true,
					attributeFilter: ["aria-label"]
				});
				return () => observer.disconnect();
			}, [title, active]);
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: tabs_module_css_7c8ca0bb2e_default.navigationIcon,
				"aria-hidden": "true",
				"data-dsh-tab-plugin": "navigation-icon",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					className: tabs_module_css_7c8ca0bb2e_default.navigationIconSeat,
					ref: icon
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
					viewBox: "0 0 16 16",
					fill: "none",
					stroke: "currentColor",
					strokeWidth: "1.5",
					children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("rect", {
						x: "2.5",
						y: "3.5",
						width: "11",
						height: "9",
						rx: "1.5"
					}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M2.5 6.5h11" })]
				})]
			});
		}
		// src/updateStatus.ts
		const PACKAGE_NAME = "dsh-tab-plugin";
		const UPDATE_ROUTE = "/api/dsh-tab-plugin/update";
		// src/client/updates.ts
		const npmPluginUrl = "https://www.npmjs.com/package/" + PACKAGE_NAME;
		const checkInterval = 3e5;
		const startupRetryDelay = 750;
		async function readPluginUpdate(signal) {
			try {
				const response = await fetch(UPDATE_ROUTE, {
					headers: { accept: "application/json" },
					cache: "no-store",
					signal
				});
				if (!response.ok) return;
				const { status, currentVersion, latestVersion } = await response.json();
				if (typeof currentVersion !== "string") return;
				switch (status) {
					case "update_available":
					case "release_pending":
					case "up_to_date":
					case "latest_unstable":
						if (typeof latestVersion === "string") return {
							status,
							currentVersion,
							latestVersion
						};
						break;
					case "unpublished":
					case "unreachable": return {
						status,
						currentVersion
					};
				}
			} catch {
				signal.throwIfAborted();
			}
		}
		function waitForStartupRetry(signal) {
			signal.throwIfAborted();
			return new Promise((resolve, reject) => {
				const onAbort = () => {
					window.clearTimeout(timer);
					reject(signal.reason);
				};
				const timer = window.setTimeout(() => {
					signal.removeEventListener("abort", onAbort);
					resolve();
				}, startupRetryDelay);
				signal.addEventListener("abort", onAbort, { once: true });
			});
		}
		function monitorPluginUpdates(ctx) {
			let availableVersion = null;
			const listeners = /* @__PURE__ */ new Set();
			ctx.effect(() => {
				const lifetime = new AbortController();
				const { signal } = lifetime;
				let checking = false;
				async function check(retryClientFailure = false) {
					if (checking || signal.aborted) return;
					checking = true;
					try {
						let result = await readPluginUpdate(signal);
						if (!result && retryClientFailure) {
							await waitForStartupRetry(signal);
							result = await readPluginUpdate(signal);
						}
						if (signal.aborted) return;
						const version = result?.status === "update_available" ? result.latestVersion : null;
						if (version === availableVersion) return;
						availableVersion = version;
						for (const listener of listeners) listener();
					} catch (error) {
						if (!signal.aborted) throw error;
					} finally {
						checking = false;
					}
				}
				const refresh = () => {
					check();
				};
				const timer = window.setInterval(refresh, checkInterval);
				window.addEventListener("focus", refresh);
				check(true);
				return () => {
					lifetime.abort();
					window.clearInterval(timer);
					window.removeEventListener("focus", refresh);
				};
			}, "dsh-tab-plugin: update checks");
			return {
				getSnapshot: () => availableVersion,
				subscribe(listener) {
					listeners.add(listener);
					return () => {
						listeners.delete(listener);
					};
				},
				openDetails() {
					try {
						const navigation = ctx.get("pluginNavigation");
						if (typeof navigation?.openBundle !== "function") return false;
						navigation.openBundle(PACKAGE_NAME);
						return true;
					} catch {
						return false;
					}
				}
			};
		}
		// src/client/TabSurface.tsx
		function Shoulder({ grouped }) {
			const width = grouped ? 14 : 10;
			const height = grouped ? 12 : 10;
			const curve = grouped ? "M1 11 H3 A10 10 0 0 0 13 1 V0" : "M0 9.5 A8.5 8.5 0 0 0 8.5 1 V0";
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
				width,
				height,
				viewBox: `0 0 ${width} ${height}`,
				focusable: "false",
				children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					d: `${curve} H${width} V${height} H0 Z`,
					fill: "var(--tabs-page)"
				}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", {
					d: curve,
					fill: "none",
					stroke: "var(--tab-outline)",
					strokeWidth: "var(--tab-outline-width)",
					strokeLinecap: "round"
				})]
			});
		}
		function TabSurface({ grouped }) {
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
				className: tabs_module_css_7c8ca0bb2e_default.surface,
				"aria-hidden": "true",
				children: [
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Shoulder, { grouped }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", { className: tabs_module_css_7c8ca0bb2e_default.surfaceCenter }),
					/* @__PURE__ */ (0, react_jsx_runtime.jsx)(Shoulder, { grouped })
				]
			});
		}
		// src/client/tabDrag.ts
		const clamp = (value, min, max) => Math.max(min, Math.min(value, max));
		const foregroundLandings = /* @__PURE__ */ new WeakMap();
		function sidebarWorkspaceDrop(hit) {
			const browser = hit?.closest("[data-slot=\"sidebar.workspaces\"]");
			if (!browser) return;
			const row = hit?.closest("[data-row-key^=\"workspace:\"]");
			if (row && browser.contains(row)) {
				const id = row.dataset.rowKey?.slice(10);
				return id ? {
					id,
					element: row
				} : void 0;
			}
			const legacyRow = hit?.closest("[role=\"treeitem\"][aria-expanded][draggable=\"true\"]");
			const section = legacyRow?.parentElement?.closest("[role=\"tree\"] > div");
			if (!legacyRow || !section || !browser.contains(section)) return;
			const property = Object.keys(section).find((key) => key.startsWith("__reactFiber$"));
			if (!property) return;
			const fiber = section[property];
			if (fiber?.stateNode === section && typeof fiber.key === "string" && fiber.key) return {
				id: fiber.key,
				element: legacyRow
			};
		}
		function animateTabLanding(node, distance, foreground = false, duration = 145) {
			if (Math.abs(distance) < .5) return;
			const animation = node.animate([{ transform: `translateX(${distance}px)` }, { transform: "translateX(0)" }], {
				duration,
				easing: "cubic-bezier(.2,.75,.25,1)"
			});
			if (foreground) {
				foregroundLandings.set(node, animation);
				node.dataset.settling = "";
				animation.onfinish = animation.oncancel = () => {
					if (foregroundLandings.get(node) !== animation) return;
					foregroundLandings.delete(node);
					delete node.dataset.settling;
				};
			}
			return animation;
		}
		/** Start tracking one tab press. A tap or a touch gesture keeps its browser behavior. */
		function startTabPointerDrag(event, list, item, options) {
			const { tabWorkspace, tabPanel } = item.dataset;
			if (!event.isPrimary || event.button !== 0 || !["mouse", "pen"].includes(event.pointerType) || event.ctrlKey || item.parentElement !== list || tabWorkspace === void 0 && tabPanel === void 0) return () => {};
			const siblings = Array.from(list.children, (child, index) => ({
				index,
				node: child,
				workspace: child.dataset.tabWorkspace,
				panel: child.dataset.tabPanel,
				sessionId: child.querySelector("[role=\"tab\"]")?.dataset.sessionId,
				left: 0,
				width: 0
			}));
			const isPeer = (sibling) => tabPanel === void 0 ? sibling.workspace === tabWorkspace : sibling.panel !== void 0;
			const sourceIndex = siblings.findIndex((sibling) => sibling.node === item);
			const group = siblings.filter(isPeer);
			if (group.length < 2 && !options.workspaceAt) return () => {};
			const preceding = siblings[group[0].index - 1];
			const groupHeading = tabWorkspace !== void 0 && preceding?.node.dataset.workspaceId === tabWorkspace ? preceding : void 0;
			const from = group.indexOf(siblings[sourceIndex]);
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
			let holding = false;
			let previewCleared = false;
			let frame = 0;
			let previousTime = 0;
			let viewportWidth = 0;
			let maxScroll = 0;
			let tabStep = 0;
			const workspaceHeaders = /* @__PURE__ */ new Map();
			let slots = [];
			let destination = from;
			let insertion = -1;
			let beforeId;
			let canSortWithinGroup = false;
			let workspaceTarget;
			const sameList = () => list.isConnected && list.children.length === siblings.length && siblings.every(({ node, workspace, panel }, index) => list.children[index] === node && node.dataset.tabWorkspace === workspace && node.dataset.tabPanel === panel);
			const overRail = (clientY, rail = list.getBoundingClientRect()) => clientY >= rail.top - 24 && clientY <= rail.bottom + 24;
			function schedule() {
				if (!frame && grabbing && !finished) frame = requestAnimationFrame(update);
			}
			function update(time, phase = "frame") {
				frame = 0;
				if (!sameList() || list.clientWidth !== viewportWidth) {
					finish(false);
					return;
				}
				const rail = list.getBoundingClientRect();
				const first = slots[0];
				const last = slots[slots.length - 1];
				if (phase === "frame" && maxScroll && overRail(y, rail)) {
					const edge = Math.min(44, rail.width / 4);
					const strength = clamp((x - (rail.right - edge)) / edge, 0, 1) - clamp((rail.left + edge - x) / edge, 0, 1);
					const elapsed = clamp(time - previousTime, 1, 32);
					if (strength) {
						const distance = Math.sign(strength) * Math.max(1, strength ** 2 * elapsed * .85);
						const min = options.workspaceAt ? 0 : Math.min(list.scrollLeft, first.left);
						const max = options.workspaceAt ? maxScroll : Math.min(maxScroll, Math.max(list.scrollLeft, last.left + last.width - viewportWidth));
						const next = clamp(list.scrollLeft + distance, min, max);
						if (Math.abs(next - list.scrollLeft) >= .5) {
							list.scrollLeft = next;
							schedule();
						}
					}
				}
				previousTime = time;
				const contentX = x - rail.left + list.scrollLeft;
				const onRail = x >= rail.left && x <= rail.right && y >= rail.top && y <= rail.bottom;
				const railHit = onRail ? siblings.find((s, i) => {
					const next = siblings[i + 1];
					return contentX >= s.left && contentX < (next?.left ?? s.left + s.width);
				}) : void 0;
				const nextWorkspace = options.workspaceAt?.(x, y, onRail ? railHit?.node ?? list : void 0);
				const sameWorkspace = nextWorkspace && workspaceTarget?.id === nextWorkspace.id;
				if (onRail && nextWorkspace) nextWorkspace.element = workspaceHeaders.get(nextWorkspace.id) ?? nextWorkspace.element;
				if (workspaceTarget?.element !== nextWorkspace?.element) {
					workspaceTarget?.element.removeAttribute("data-dsh-tab-workspace-drop");
					nextWorkspace?.element.setAttribute("data-dsh-tab-workspace-drop", "");
				}
				workspaceTarget = nextWorkspace;
				const source = slots[from];
				const pointerInGroup = x >= rail.left && x <= rail.right && contentX >= (groupHeading?.left ?? first.left) && contentX < last.left + last.width;
				const overSourceGroup = railHit?.workspace === tabWorkspace || railHit?.node.dataset.workspaceId === tabWorkspace;
				canSortWithinGroup = overRail(y, rail) && (tabPanel !== void 0 || !workspaceTarget && (pointerInGroup || options.workspaceAt !== void 0 && overSourceGroup));
				if (phase === "release" && canSortWithinGroup && destination !== from) return;
				const pointerLeft = contentX - grabFraction * source.width;
				let left = source.left;
				if (options.workspaceAt) left = clamp(pointerLeft, list.scrollLeft, list.scrollLeft + Math.max(0, viewportWidth - source.width));
				else if (canSortWithinGroup) left = clamp(pointerLeft, first.landing, last.landing);
				item.style.transform = `translateX(${left - source.left}px)`;
				let next = from;
				if (canSortWithinGroup) {
					next = 0;
					const margin = Math.min(8, source.width / 8);
					while (next + 1 < slots.length) {
						let midpoint = (slots[next].landing + slots[next + 1].landing) / 2;
						if (destination <= next && next < from) midpoint += margin;
						if (from <= next && next < destination) midpoint -= margin;
						if (left <= midpoint) break;
						next++;
					}
				}
				let targetSlot = -1;
				beforeId = void 0;
				if (nextWorkspace) {
					const hovered = railHit?.workspace === nextWorkspace.id && railHit.sessionId ? railHit : void 0;
					const anchor = hovered ?? siblings.find((s) => s.workspace === nextWorkspace.id && s.sessionId);
					if (anchor) {
						targetSlot = anchor.index;
						if (hovered) {
							const margin = Math.min(8, hovered.width / 8);
							let midpoint = hovered.left + hovered.width / 2;
							if (sameWorkspace && insertion === targetSlot) midpoint += margin;
							if (sameWorkspace && insertion === targetSlot + 1) midpoint -= margin;
							if (contentX > midpoint) targetSlot++;
						}
						const following = siblings[targetSlot];
						beforeId = following?.workspace === nextWorkspace.id ? following.sessionId ?? null : null;
					}
				}
				if (next === destination && targetSlot === insertion) return;
				destination = next;
				insertion = targetSlot;
				if (targetSlot >= 0) {
					for (const [i, { node }] of siblings.entries()) {
						if (node === item) continue;
						const shift = i > sourceIndex && i < targetSlot ? -tabStep : i >= targetSlot && i < sourceIndex ? tabStep : 0;
						node.style.transform = shift ? `translateX(${shift}px)` : "";
					}
					return;
				}
				for (const sibling of siblings) if (!isPeer(sibling)) sibling.node.style.removeProperty("transform");
				for (let i = 0; i < group.length; i++) {
					if (i === from) continue;
					let shift = 0;
					if (i > from && i <= next) shift = source.left - slots[from + 1].left;
					if (i < from && i >= next) shift = source.left + source.width - slots[from - 1].left - slots[from - 1].width;
					group[i].node.style.transform = shift ? `translateX(${shift}px)` : "";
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
				for (const sibling of siblings) {
					const rect = sibling.node.getBoundingClientRect();
					sibling.left = rect.left - rail.left + list.scrollLeft;
					sibling.width = rect.width;
					const workspaceId = sibling.node.dataset.workspaceId;
					if (workspaceId) workspaceHeaders.set(workspaceId, sibling.node);
				}
				const sourceWidth = siblings[sourceIndex].width;
				tabStep = sourceWidth + (parseFloat(getComputedStyle(list).getPropertyValue("--tabs-gap")) || 0);
				slots = group.map(({ left, width }, index) => ({
					left,
					width,
					landing: index > from ? left + width - sourceWidth : left
				}));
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
				for (const { node } of siblings) resize.observe(node);
				return true;
			}
			function clearPreview() {
				if (previewCleared) return;
				previewCleared = true;
				delete list.dataset.reordering;
				for (const { node } of siblings) if (node !== item) node.style.removeProperty("transform");
			}
			function releaseHold() {
				if (!holding) return;
				holding = false;
				clearPreview();
				delete item.dataset.dragging;
				item.style.removeProperty("transform");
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
				const before = settle ? siblings.map(({ node }) => node.getBoundingClientRect().left) : [];
				try {
					if (commit && sameList()) {
						if (workspaceTarget && options.onWorkspaceCommit) {
							const transfer = options.onWorkspaceCommit(workspaceTarget.id, item.getBoundingClientRect().left, beforeId, clearPreview);
							holding = true;
							transfer.then(releaseHold, releaseHold);
						} else if (canSortWithinGroup && group.length > 1) options.onCommit(destination);
					}
				} finally {
					workspaceTarget?.element.removeAttribute("data-dsh-tab-workspace-drop");
					if (!holding) {
						clearPreview();
						delete item.dataset.dragging;
						item.style.removeProperty("transform");
					}
					const after = settle && !holding ? siblings.map(({ node }) => node.getBoundingClientRect().left) : [];
					for (let i = 0; i < after.length; i++) {
						const delta = before[i] - after[i];
						const node = siblings[i].node;
						if (!node.isConnected || node.parentElement !== list) continue;
						const animation = animateTabLanding(node, delta, node === item);
						if (animation) animations.push(animation);
					}
				}
			}
			const structure = new MutationObserver(() => {
				if (!sameList()) finish(false, false);
			});
			const resize = new ResizeObserver(() => {
				if (list.clientWidth !== viewportWidth || siblings.some(({ node, width }) => node.getBoundingClientRect().width !== width)) finish(false, false);
			});
			for (const { node } of siblings) structure.observe(node, {
				attributes: true,
				attributeFilter: ["data-tab-workspace", "data-tab-panel"]
			});
			for (let ancestor = list; ancestor; ancestor = ancestor.parentElement) structure.observe(ancestor, { childList: true });
			window.addEventListener("pointermove", (move) => {
				if (move.pointerId !== pointer) return;
				if (!(move.buttons & 1)) return finish(false);
				x = move.clientX;
				y = move.clientY;
				if (!grabbing) {
					const horizontal = Math.abs(x - startX);
					const vertical = Math.abs(y - startY);
					if (!(options.workspaceAt ? Math.max(horizontal, vertical) >= 5 : horizontal >= 5 && horizontal >= vertical && overRail(y)) || !begin()) return;
				}
				move.preventDefault();
				schedule();
			}, capture);
			window.addEventListener("pointerup", (up) => {
				if (up.pointerId !== pointer || up.button !== 0) return;
				if (grabbing) {
					if (!options.workspaceAt && !overRail(up.clientY)) return finish(false);
					const now = performance.now();
					if (frame) {
						cancelAnimationFrame(frame);
						update(now, "lastMove");
						if (finished) return;
					}
					x = up.clientX;
					y = up.clientY;
					update(now, "release");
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
				releaseHold();
				clickGuard.abort();
				for (const animation of animations) animation.cancel();
			};
		}
		// src/client/workspaceColor.ts
		const tabGroupColors = [
			["#436bd7", "#a8bcff"],
			["#9d39f3", "#cb93ff"],
			["#c809a8", "#ff96de"],
			["#db1b2b", "#ff928b"],
			["#ff9436", "#ffb379"],
			["#ffd036", "#ffdd7a"],
			["#188129", "#87eb84"],
			["#007b83", "#88e3eb"],
			["#5f6369", "#dfe2e9"],
			["#4f46c8", "#b3adff"],
			["#4f7a00", "#c0e36a"],
			["#8e2443", "#f0a3b8"],
			["#0872ae", "#8fd0ff"],
			["#8a5a2e", "#e3b68c"],
			["#087a54", "#7fe3b8"],
			["#c4482c", "#ffa08a"],
			["#4f6b8a", "#b5c6db"],
			["#7e3a8f", "#dba6ec"],
			["#7c7a12", "#dcd77f"],
			["#b8860b", "#f5cf6b"]
		];
		const yellowOutline = "#eaab00";
		const paleInk = "#fff";
		const deepInk = "#202124";
		function pair(index) {
			const count = tabGroupColors.length;
			return tabGroupColors[(index % count + count) % count];
		}
		/** Chromium's GetColorWithMaxContrast: white on a color whose luma is under half, the dark ink otherwise. */
		function inkOn(hex) {
			const [red, green, blue] = [
				1,
				3,
				5
			].map((at) => parseInt(hex.slice(at, at + 2), 16));
			return .299 * red + .587 * green + .114 * blue < 128 ? paleInk : deepInk;
		}
		/** A group's fill color; past the last one, the palette starts over. */
		function workspaceColor(index) {
			const [light, dark] = pair(index);
			return `light-dark(${light}, ${dark})`;
		}
		/** The color of a group's line and of the outline of its selected tab. */
		function workspaceLine(index) {
			const [light, dark] = pair(index);
			return `light-dark(${light === "#ffd036" ? yellowOutline : light}, ${dark})`;
		}
		/** The text color for a label filled with `workspaceColor(index)`. */
		function workspaceInk(index) {
			const [light, dark] = pair(index);
			return `light-dark(${inkOn(light)}, ${inkOn(dark)})`;
		}
		// \0dsh-css:src/client/compactHeader.module.css?4ee28cd005.mjs
		const css$1 = ".TDrhrG_anchor:has([role=tab][aria-selected=true])~:is([data-slot=\"conversation.session.header\"],[data-slot=conversation\\.header])>header:not([aria-hidden=true]):has([data-conversation-header-corner]):is(:has(>[role=tablist]),:has(>[data-slot=\"conversation.session.header\"]>div>[data-conversation-tabs])){min-height:38px;padding:1px 12px 0 max(9px, var(--dsh-frame-leading-clearance,0px));flex-wrap:wrap;align-items:center;column-gap:8px;display:flex;&>[data-conversation-header-leading]{order:0}&>[data-conversation-header-leading]:empty,&>[data-conversation-header-leading]:has(>[data-slot=\"conversation.header.leading\"]:only-child:empty){display:none}&>[role=tablist],&>[data-slot=\"conversation.session.header\"]>div:has(>[data-conversation-tabs]){flex-wrap:nowrap;flex:10rem;order:1;align-self:stretch;align-items:center;gap:12px;width:auto;min-width:0;min-height:35px;margin:0;padding:0;&>[data-conversation-tabs]~*{-webkit-app-region:no-drag}&>[data-conversation-tabs]~*>button{margin-block:0}&>[data-conversation-tabs]{scrollbar-width:none;flex-wrap:nowrap;align-self:stretch;align-items:stretch;gap:0;max-width:100%;overflow-x:auto}&[role=tablist]{scrollbar-width:none;gap:0;overflow-x:auto}&>button[role=tab],&>[data-conversation-tabs]>button[role=tab]{--dsh-tab-hit-inline:8px;min-height:34px;padding:0 var(--dsh-tab-hit-inline);white-space:nowrap;transition:color var(--ds-transition-duration-fast,.1s) ease-out;-webkit-app-region:no-drag;flex:none;align-self:stretch;margin:0;@media (hover:hover){&:not([aria-selected=true]):hover{color:var(--dsw-alias-label-secondary,CanvasText)}}}}&>div:has(>[data-conversation-header-corner]),&>[data-slot=\"conversation.session.header\"]>div:has(>[data-conversation-header-corner]){flex-wrap:wrap;flex:0 auto;order:2;justify-content:flex-end;align-items:center;gap:2px 6px;min-width:0;max-width:100%;min-height:34px;margin-inline-start:auto;padding:0;container-type:normal;&>div:has(>nav+div>[data-slot=\"conversation.session.header.actions\"]){flex-wrap:wrap;flex:0 auto;align-items:center;gap:4px;max-width:100%;margin:0;padding:0;overflow:visible;mask-image:none}&>div>div:has(>[data-slot=\"conversation.session.header.actions\"]),&>div:has(>[data-slot=\"conversation.session.header.utilities\"]){flex-wrap:wrap;gap:4px;max-width:100%;margin:0}&>[data-conversation-header-corner]{margin:0}&>div>nav{-webkit-app-region:no-drag}&>div>nav>span:only-child>:is(button:disabled,span):first-child:has(+[data-slot=\"conversation.session.header.lineage\"]),&>div>nav:has(>span:only-child>:is(button:disabled,span):first-child+[data-slot=\"conversation.session.header.lineage\"]:empty){display:none}}}";
		const tagId$1 = "dsh-tab-plugin/compactHeader.module.css";
		if (typeof document !== "undefined" && document.querySelector("style[data-plugin-css=" + JSON.stringify(tagId$1) + "]") === null) {
			const tag = document.createElement("style");
			tag.dataset.plugin = "dsh-tab-plugin";
			tag.dataset.pluginCss = tagId$1;
			tag.textContent = css$1;
			document.head.appendChild(tag);
		}
		var compactHeader_module_css_4ee28cd005_default = { "anchor": "TDrhrG_anchor" };
		// src/client/TabStrip.tsx
		const conversationSelector = "[data-slot=\"main.conversation\"] > [data-phase], [data-dsh-tab-plugin-empty]";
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
		function useTabMount(navigationPage) {
			const [seat] = (0, react.useState)(() => {
				const seat = document.createElement("div");
				seat.dataset.dshTabPlugin = "mount";
				seat.classList.add(tabs_module_css_7c8ca0bb2e_default.mount, compactHeader_module_css_4ee28cd005_default.anchor);
				return seat;
			});
			const [attachment, setAttachment] = (0, react.useState)(null);
			(0, react.useLayoutEffect)(() => () => seat.remove(), [seat]);
			(0, react.useLayoutEffect)(() => {
				const locate = () => {
					if (seat.isConnected && observerTarget === seat.parentElement) return;
					observer.disconnect();
					const panel = navigationPage ? document.querySelector("[data-slot=\"main\"]")?.parentElement : document.querySelector(conversationSelector);
					if (panel) {
						if (seat.parentElement !== panel) panel.prepend(seat);
						observerTarget = panel;
						for (let node = panel; node; node = node.parentElement) observer.observe(node, { childList: true });
						setAttachment({ seat });
					} else {
						seat.remove();
						setAttachment(null);
						observer.observe(document.body, {
							childList: true,
							subtree: true
						});
					}
				};
				let observerTarget;
				const observer = new MutationObserver(() => {
					if (!seat.isConnected) (0, react_dom.flushSync)(locate);
				});
				locate();
				return () => observer.disconnect();
			}, [navigationPage, seat]);
			return attachment;
		}
		function TabStrip({ controller, menu, installer, updates, navigation, t, usePanelInfo }) {
			const panelId = usePanelInfo((panel) => panel.activePanelId);
			(0, react.useLayoutEffect)(() => {
				controller.observePanel(panelId);
				navigation.observe(panelId);
			}, [
				controller,
				navigation,
				panelId
			]);
			const snapshot = (0, react.useSyncExternalStore)(controller.subscribe, controller.getSnapshot);
			const panelTabs = (0, react.useSyncExternalStore)(navigation.subscribe, navigation.getSnapshot);
			const navigationPage = panelId !== null && panelId !== "dsh-tab-plugin-empty";
			const activePanel = panelTabs.find((tab) => tab.id === panelId);
			if (!snapshot.tabs.length && !panelTabs.length || navigationPage && !activePanel) return null;
			return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(OpenTabStrip, {
				controller,
				menu,
				installer,
				updates,
				navigation,
				t,
				snapshot,
				panelTabs,
				activePanel
			});
		}
		function OpenTabStrip({ controller, menu: menuBridge, installer, updates, navigation, t, snapshot, panelTabs, activePanel }) {
			const attachment = useTabMount(activePanel !== void 0);
			const mount = attachment?.seat ?? null;
			const availableVersion = (0, react.useSyncExternalStore)(updates.subscribe, updates.getSnapshot);
			const updateLabel = availableVersion ? t("update.details", { version: availableVersion }) : null;
			const { tabs, activeId: sessionId, workspaces, collapsedWorkspaceIds, workspaceColorSlots } = snapshot;
			const panelId = (panel) => "panel:" + panel.id;
			const activeId = activePanel ? panelId(activePanel) : sessionId;
			const displayedPanels = panelTabs.map((panel) => ({
				id: panelId(panel),
				title: panel.title,
				running: false,
				workspaceId: "",
				panel
			}));
			const collapsed = new Set(collapsedWorkspaceIds);
			const visibleTabs = [...tabs.filter((tab) => tab.id === sessionId || !collapsed.has(tab.workspaceId)), ...displayedPanels];
			const scroller = (0, react.useRef)(null);
			const createButton = (0, react.useRef)(null);
			const rightActions = (0, react.useRef)(null);
			const tabButtons = (0, react.useRef)(/* @__PURE__ */ new Map());
			const pendingFocus = (0, react.useRef)(null);
			const widthAtClose = (0, react.useRef)(null);
			const stopDrag = (0, react.useRef)(void 0);
			const workspaceLanding = (0, react.useRef)(null);
			const workspaceAnimations = (0, react.useRef)([]);
			const strip = (0, react.useRef)(null);
			const errorNode = (0, react.useRef)(null);
			const [error, setError] = (0, react.useState)(null);
			const [refreshing, setRefreshing] = (0, react.useState)(() => /* @__PURE__ */ new Set());
			const activeTab = (0, react.useRef)(activeId);
			const refreshToastSequence = (0, react.useRef)(0);
			const [refreshFeedback, setRefreshFeedback] = (0, react.useState)(null);
			const currentRefreshFeedback = refreshFeedback?.id === activeId ? refreshFeedback : null;
			const refreshToast = currentRefreshFeedback?.ok ? currentRefreshFeedback : null;
			const visibleError = currentRefreshFeedback?.ok === false ? "error.refresh" : error;
			const dismissRefreshToast = (0, react.useCallback)(() => {
				setRefreshFeedback((current) => current === refreshToast ? null : current);
			}, [refreshToast]);
			const [focusedId, setFocusedId] = (0, react.useState)(null);
			const hintNode = (0, react.useRef)(null);
			const hintTimer = (0, react.useRef)(void 0);
			const [hint, setHint] = (0, react.useState)(null);
			const [menu, setMenu] = (0, react.useState)(null);
			const menuAnchor = menu?.anchor;
			const getMenuAnchor = (0, react.useCallback)(() => menuAnchor ?? null, [menuAnchor]);
			(0, react.useLayoutEffect)(() => {
				activeTab.current = activeId;
				setRefreshFeedback((current) => current?.id === activeId ? current : null);
			}, [activeId]);
			(0, react.useLayoutEffect)(() => () => {
				stopDrag.current?.();
			}, [mount]);
			(0, react.useLayoutEffect)(() => () => {
				for (const animation of workspaceAnimations.current) animation.cancel();
			}, []);
			const showHint = (anchor, text, delay) => {
				window.clearTimeout(hintTimer.current);
				hintTimer.current = window.setTimeout(() => setHint({
					text,
					anchor
				}), delay);
			};
			const hideHint = () => {
				window.clearTimeout(hintTimer.current);
				setHint(null);
			};
			(0, react.useEffect)(() => () => window.clearTimeout(hintTimer.current), []);
			function hintProps(text) {
				return {
					onPointerEnter(event) {
						if (event.pointerType === "mouse") showHint(event.currentTarget, text, 500);
					},
					onFocus(event) {
						if (event.currentTarget.matches(":focus-visible")) showHint(event.currentTarget, text, 0);
					},
					onPointerLeave: hideHint,
					onPointerDown: hideHint,
					onBlur: hideHint
				};
			}
			(0, react.useLayoutEffect)(() => {
				const node = hintNode.current;
				if (!node || !hint) return;
				if (!hint.anchor.isConnected) {
					setHint(null);
					return;
				}
				const anchor = hint.anchor.getBoundingClientRect();
				const margin = 12;
				const width = node.offsetWidth;
				const left = Math.max(margin, Math.min(anchor.left + (anchor.width - width) / 2, window.innerWidth - margin - width));
				node.style.left = `${Math.round(left)}px`;
				node.style.top = `${Math.round(anchor.bottom + 8)}px`;
			}, [hint]);
			const releaseWidth = () => {
				widthAtClose.current = null;
				scroller.current?.style.removeProperty("--tabs-close-width");
			};
			(0, react.useEffect)(() => {
				if (!error) return;
				const timer = window.setTimeout(() => setError(null), 5e3);
				return () => window.clearTimeout(timer);
			}, [error]);
			(0, react.useEffect)(() => {
				if (refreshFeedback?.ok !== false) return;
				const timer = window.setTimeout(() => {
					setRefreshFeedback((current) => current === refreshFeedback ? null : current);
				}, 5e3);
				return () => window.clearTimeout(timer);
			}, [refreshFeedback]);
			(0, react.useLayoutEffect)(() => {
				const node = errorNode.current;
				const anchor = strip.current?.getBoundingClientRect();
				if (!node || !anchor) return;
				node.style.top = `${Math.round(anchor.bottom + 4)}px`;
				node.style.right = `${Math.round(document.documentElement.clientWidth - anchor.right + 8)}px`;
			}, [visibleError]);
			(0, react.useLayoutEffect)(() => {
				const list = scroller.current;
				const actions = rightActions.current;
				if (!mount || !list || !actions) return;
				let frame = 0;
				const reveal = () => {
					const width = widthAtClose.current;
					if (width && (width.mount !== mount.clientWidth || width.actions !== actions.offsetWidth)) releaseWidth();
					if (list.hasAttribute("data-reordering")) {
						cancelAnimationFrame(frame);
						frame = requestAnimationFrame(() => {
							if (!list.hasAttribute("data-reordering")) reveal();
						});
						return;
					}
					const item = list.querySelector("[data-tab-workspace]:has(:focus-visible), [data-tab-panel]:has(:focus-visible)") ?? (activeId ? tabButtons.current.get(activeId)?.parentElement : null);
					if (item) revealTab(list, item);
					markOverflow(list);
				};
				reveal();
				const observer = new ResizeObserver(reveal);
				observer.observe(list);
				observer.observe(mount);
				observer.observe(actions);
				return () => {
					cancelAnimationFrame(frame);
					observer.disconnect();
				};
			}, [
				activeId,
				mount,
				attachment
			]);
			(0, react.useEffect)(() => {
				const list = scroller.current;
				if (!list) return;
				const measure = () => {
					markOverflow(list);
					window.clearTimeout(hintTimer.current);
					setHint(null);
				};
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
			}, [
				tabs,
				panelTabs,
				activeId,
				collapsedWorkspaceIds,
				mount,
				attachment
			]);
			(0, react.useLayoutEffect)(() => {
				const pending = workspaceLanding.current;
				const list = scroller.current;
				if (!pending || !mount || !list?.isConnected || !tabs.some((tab) => pending.moved.has(tab.id))) return;
				workspaceLanding.current = null;
				for (const animation of workspaceAnimations.current) animation.cancel();
				workspaceAnimations.current = [];
				if (list.hasAttribute("data-reordering") || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
				const arrivals = /* @__PURE__ */ new Map();
				for (const [id, left] of pending.moved) {
					const item = tabButtons.current.get(id)?.parentElement;
					if (item) arrivals.set(item, left);
				}
				for (const item of Array.from(list.children)) {
					if (!(item instanceof HTMLElement)) continue;
					const arrival = arrivals.get(item);
					const before = arrival ?? pending.previous.get(item);
					if (before === void 0) continue;
					const animation = animateTabLanding(item, before - item.getBoundingClientRect().left, arrival !== void 0, 240);
					if (animation) workspaceAnimations.current.push(animation);
				}
			}, [
				tabs,
				mount,
				attachment
			]);
			const open = (id) => {
				setError(null);
				if (activeId === id) return;
				const panel = displayedPanels.find((tab) => tab.id === id)?.panel;
				if ((panel || activePanel) && tabButtons.current.get(id)?.matches(":focus-visible")) pendingFocus.current = id;
				try {
					if (panel) navigation.select(panel.id);
					else if (activePanel && sessionId === id) navigation.select(null);
					else controller.open(id);
				} catch {
					pendingFocus.current = null;
					setError("error.open");
				}
			};
			const refresh = async (id) => {
				if (refreshing.has(id) || !controller.canRefresh(id)) return;
				hideHint();
				setError(null);
				setRefreshFeedback(null);
				setRefreshing((ids) => new Set(ids).add(id));
				let ok = false;
				try {
					await controller.refresh(id);
					ok = true;
				} catch {} finally {
					if (activeTab.current === id && controller.getSnapshot().activeId === id) setRefreshFeedback({
						id,
						ok,
						sequence: ++refreshToastSequence.current
					});
					setRefreshing((ids) => {
						const remaining = new Set(ids);
						remaining.delete(id);
						return remaining;
					});
				}
			};
			const close = (id, index, mouse = false) => {
				setError(null);
				const item = tabButtons.current.get(id)?.parentElement;
				const tab = visibleTabs[index];
				if (!tab || tab.id !== id) return;
				const next = visibleTabs[index + 1];
				if (mouse && next && next.workspaceId === tab.workspaceId && Boolean(next.panel) === Boolean(tab.panel) && item && mount && scroller.current) {
					scroller.current.style.setProperty("--tabs-close-width", item.getBoundingClientRect().width + "px");
					widthAtClose.current = {
						mount: mount.clientWidth,
						actions: rightActions.current?.offsetWidth ?? 0
					};
				} else releaseWidth();
				const restoreFocus = item?.contains(document.activeElement) || visibleTabs.length === 1;
				try {
					if (tab.panel) {
						let nextId = activeId;
						if (id === activeId) {
							const previous = visibleTabs[index - 1];
							const neighbor = next?.panel ? next : previous?.panel ? previous : null;
							if (neighbor?.panel) navigation.select(neighbor.panel.id);
							else navigation.select(null);
							nextId = neighbor?.id ?? sessionId;
						}
						navigation.remove(tab.panel.id);
						if (restoreFocus) pendingFocus.current = nextId ?? "";
					} else {
						controller.close(id);
						if (restoreFocus) pendingFocus.current = activePanel ? activeId : controller.getSnapshot().activeId ?? "";
					}
				} catch {
					releaseWidth();
					pendingFocus.current = null;
					setError("error.close");
				}
			};
			(0, react.useEffect)(() => {
				if (menu && !tabs.some((tab) => tab.id === menu.tabId)) setMenu(null);
			}, [menu, tabs]);
			const openMenu = (event, id, title) => {
				event.preventDefault();
				hideHint();
				const native = event.nativeEvent;
				const anchor = "pointerType" in native && native.pointerType === "" ? event.currentTarget.getBoundingClientRect() : new DOMRect(event.clientX, event.clientY, 0, 0);
				if (menuBridge.open(id, title, {
					x: anchor.left,
					y: anchor.bottom
				})) return;
				setMenu({
					tabId: id,
					anchor,
					returnFocus: document.activeElement
				});
			};
			const dismissMenu = () => {
				if (!menu) return;
				setMenu(null);
				const focused = document.activeElement;
				if (focused && focused !== document.body && !focused.closest("[role=\"menu\"]")) return;
				const { returnFocus } = menu;
				(returnFocus instanceof HTMLElement && returnFocus.isConnected && !strip.current?.contains(returnFocus) ? returnFocus : tabButtons.current.get(menu.tabId))?.focus({ preventScroll: true });
			};
			const closeToRight = (id, sameGroup) => {
				releaseWidth();
				setError(null);
				try {
					controller.closeToRight(id, sameGroup);
				} catch {
					setError("error.close");
				}
			};
			const tabMenuActions = (id) => {
				const current = controller.getSnapshot().tabs;
				const index = current.findIndex((tab) => tab.id === id);
				const tab = current[index];
				if (!tab) return [];
				const right = current.slice(index + 1);
				return [{
					id: "close-right",
					label: t("menu.closeRight"),
					disabled: !right.length,
					separatorBefore: true,
					run: () => closeToRight(id, false)
				}, {
					id: "close-right-in-group",
					label: t("menu.closeRightInGroup"),
					disabled: !tab.workspaceId || !right.some((other) => other.workspaceId === tab.workspaceId),
					run: () => closeToRight(id, true)
				}];
			};
			(0, react.useLayoutEffect)(() => {
				menuBridge.provide({
					source: controller,
					resolve: tabMenuActions
				});
				return () => menuBridge.provide(void 0);
			});
			const create = async () => {
				hideHint();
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
					const tab = visibleTabs[index];
					const previous = event.shiftKey ? "PageUp" : "ArrowLeft";
					const next = event.shiftKey ? "PageDown" : "ArrowRight";
					if (event.key !== previous && event.key !== next) return;
					event.preventDefault();
					event.stopPropagation();
					const to = index + (event.key === previous ? -1 : 1);
					const neighbor = visibleTabs[to];
					if (!neighbor || neighbor.workspaceId !== tab.workspaceId || Boolean(neighbor.panel) !== Boolean(tab.panel)) return;
					pendingFocus.current = tab.id;
					if (tab.panel && neighbor.panel) navigation.move(tab.panel.id, neighbor.panel.id);
					else controller.move(tab.id, tabs.indexOf(neighbor));
					return;
				}
				if (event.shiftKey) return;
				let target;
				switch (event.key) {
					case "ArrowLeft":
						target = (index + visibleTabs.length - 1) % visibleTabs.length;
						break;
					case "ArrowRight":
						target = (index + 1) % visibleTabs.length;
						break;
					case "Home":
						target = 0;
						break;
					case "End":
						target = visibleTabs.length - 1;
						break;
					case "Delete":
						event.preventDefault();
						event.stopPropagation();
						close(visibleTabs[index].id, index);
						return;
					default: return;
				}
				event.preventDefault();
				event.stopPropagation();
				const button = tabButtons.current.get(visibleTabs[target].id);
				button?.focus({ preventScroll: true });
				if (button?.parentElement && scroller.current) revealTab(scroller.current, button.parentElement);
			};
			const startDrag = (event, tab) => {
				const list = scroller.current;
				const item = event.currentTarget.parentElement;
				if (!list || !item || !event.isPrimary || event.button !== 0 || event.pointerType === "touch") return;
				stopDrag.current?.();
				for (const animation of workspaceAnimations.current) animation.cancel();
				workspaceAnimations.current = [];
				const panel = tab.panel;
				stopDrag.current = startTabPointerDrag(event.nativeEvent, list, item, {
					onStart: releaseWidth,
					workspaceAt: !panel && controller.canMoveBlank(tab.id) ? (x, y, railItem) => {
						const hit = railItem ?? document.elementFromPoint(x, y);
						const group = hit?.closest("[data-workspace-id], [data-tab-workspace]");
						const target = group && list.contains(group) ? {
							id: group.dataset.workspaceId ?? group.dataset.tabWorkspace,
							element: group
						} : sidebarWorkspaceDrop(hit);
						if (target?.id && controller.canMoveBlank(tab.id, target.id)) return {
							id: target.id,
							element: target.element
						};
					} : void 0,
					onWorkspaceCommit(workspace, releaseLeft, beforeId, clearPreview) {
						setError(null);
						let arrivalId;
						return controller.moveBlank(tab.id, workspace, (targetId) => {
							const rail = scroller.current;
							if (rail && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
								workspaceLanding.current ??= {
									previous: new Map(Array.from(rail.isConnected ? rail.children : [], (node) => [node, node.getBoundingClientRect().left])),
									moved: /* @__PURE__ */ new Map()
								};
								workspaceLanding.current.moved.set(targetId, releaseLeft);
								arrivalId = targetId;
							}
							clearPreview();
						}, beforeId).catch(() => {
							if (arrivalId) {
								workspaceLanding.current?.moved.delete(arrivalId);
								if (!workspaceLanding.current?.moved.size) workspaceLanding.current = null;
							}
							setError("error.moveWorkspace");
						});
					},
					onCommit(toIndex) {
						if (panel) {
							const target = navigation.getSnapshot()[toIndex];
							if (target) (0, react_dom.flushSync)(() => navigation.move(panel.id, target.id));
							return;
						}
						const current = controller.getSnapshot().tabs;
						const target = current.filter((candidate) => candidate.workspaceId === tab.workspaceId)[toIndex];
						if (!target) return;
						(0, react_dom.flushSync)(() => {
							controller.move(tab.id, current.indexOf(target));
							open(tab.id);
						});
					}
				});
			};
			if (!mount) return null;
			const visibleIndices = new Map(visibleTabs.map((tab, index) => [tab.id, index]));
			const focusable = (focusedId !== null && visibleIndices.has(focusedId) ? focusedId : null) ?? activeId ?? visibleTabs[0]?.id;
			const workspacesById = new Map(workspaces.map((workspace) => [workspace.id, workspace]));
			const menuActions = menu ? tabMenuActions(menu.tabId) : [];
			const menuItems = menuActions.length ? menuActions.map(({ id, label, disabled }) => ({
				id,
				label,
				...disabled && { disabled }
			})) : null;
			const groups = /* @__PURE__ */ new Map();
			for (const tab of tabs) {
				const group = groups.get(tab.workspaceId);
				if (group) group.push(tab);
				else groups.set(tab.workspaceId, [tab]);
			}
			function workspaceStyle(id) {
				const slot = workspaceColorSlots.get(id);
				if (slot === void 0) return {
					"--workspace-color": "var(--tabs-muted)",
					"--workspace-line": "var(--tabs-muted)",
					"--workspace-ink": "var(--tabs-page)"
				};
				return {
					"--workspace-color": workspaceColor(slot),
					"--workspace-line": workspaceLine(slot),
					"--workspace-ink": workspaceInk(slot)
				};
			}
			function renderTab(tab, name, groupStyle) {
				const index = visibleIndices.get(tab.id);
				if (index === void 0) return null;
				const active = activeId === tab.id;
				const title = tab.title.trim() || t("tab.untitled");
				const accessibleTitle = tab.panel ? title : `${title} · ${name}`;
				const closeLabel = `${t("tab.close")} · ${accessibleTitle}`;
				const reloading = refreshing.has(tab.id);
				const showRefresh = active && !tab.panel && !tab.running && (reloading || snapshot.refreshableId === tab.id);
				const refreshLabel = t(reloading ? "tab.refreshing" : "tab.refresh");
				const state = tab.running ? t("tab.running") : tab.unread && t(tab.unread === "failed" ? "tab.failed" : "tab.unread");
				const label = state ? `${accessibleTitle} · ${state}` : accessibleTitle;
				return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					className: tabs_module_css_7c8ca0bb2e_default.item,
					role: "presentation",
					style: groupStyle,
					"data-tab-workspace": tab.panel ? void 0 : tab.workspaceId,
					"data-tab-panel": tab.panel?.id,
					"data-active": active || void 0,
					"data-running": tab.running || void 0,
					"data-unread": tab.unread,
					onMouseDown: (event) => {
						if (event.button === 1) event.preventDefault();
					},
					onContextMenu: tab.panel ? void 0 : (event) => openMenu(event, tab.id, title),
					onAuxClick: (event) => {
						if (event.button !== 1) return;
						event.preventDefault();
						event.stopPropagation();
						close(tab.id, index, isMouseClick(event));
					},
					children: [
						active && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(TabSurface, { grouped: Boolean(tab.workspaceId) }),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
							ref: (node) => {
								if (node) tabButtons.current.set(tab.id, node);
								else tabButtons.current.delete(tab.id);
							},
							className: tabs_module_css_7c8ca0bb2e_default.tab,
							type: "button",
							role: "tab",
							"aria-selected": active,
							"data-dsh-tab-plugin": "tab",
							"data-session-id": tab.panel ? void 0 : tab.id,
							"data-panel-id": tab.panel?.id,
							tabIndex: tab.id === focusable ? 0 : -1,
							title: label,
							"aria-label": label,
							"aria-posinset": index + 1,
							"aria-setsize": visibleTabs.length,
							"aria-keyshortcuts": "Delete Control+ArrowLeft Control+ArrowRight Control+Shift+PageUp Control+Shift+PageDown",
							onPointerDown: (event) => startDrag(event, tab),
							onFocus: () => setFocusedId(tab.id),
							onClick: () => open(tab.id),
							onKeyDown: (e) => navigate(e, index),
							children: [tab.panel ? /* @__PURE__ */ (0, react_jsx_runtime.jsx)(NavigationIcon, {
								title,
								active
							}) : tab.running ? /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
								className: tabs_module_css_7c8ca0bb2e_default.status,
								viewBox: "0 0 16 16",
								"aria-hidden": "true",
								"data-dsh-tab-plugin": "running",
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
									className: tabs_module_css_7c8ca0bb2e_default.statusTrack,
									cx: "8",
									cy: "8",
									r: "6"
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
									className: tabs_module_css_7c8ca0bb2e_default.statusArc,
									cx: "8",
									cy: "8",
									r: "6",
									pathLength: "100"
								})]
							}) : /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
								className: tabs_module_css_7c8ca0bb2e_default.conversationIcon,
								viewBox: "0 0 16 16",
								"aria-hidden": "true",
								"data-dsh-tab-plugin": "conversation-icon",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M4 3h8a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6.5L3 13.5v-2.8a2 2 0 0 1-1-1.7V5a2 2 0 0 1 2-2Z" })
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("span", {
								className: tabs_module_css_7c8ca0bb2e_default.tabCaption,
								children: [tab.unread && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.StateDot, {
									className: tabs_module_css_7c8ca0bb2e_default.unread,
									state: tab.unread === "failed" ? "error" : "done",
									size: 8
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: tabs_module_css_7c8ca0bb2e_default.title,
									children: title
								})]
							})]
						}),
						showRefresh && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							className: tabs_module_css_7c8ca0bb2e_default.refresh,
							type: "button",
							"aria-label": `${refreshLabel} · ${accessibleTitle}`,
							"aria-disabled": reloading || void 0,
							"data-dsh-tab-plugin": "refresh",
							"data-session-id": tab.id,
							"data-refreshing": reloading || void 0,
							tabIndex: tab.id === focusable ? 0 : -1,
							...hintProps(refreshLabel),
							onMouseDown: (event) => {
								if (event.button === 0) event.preventDefault();
							},
							onClick: () => {
								refresh(tab.id);
							},
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
								"aria-hidden": "true",
								viewBox: "0 0 16 16",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M13 7a5.1 5.1 0 1 0-.65 4M13 3.5V7H9.5" })
							})
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							className: tabs_module_css_7c8ca0bb2e_default.close,
							type: "button",
							title: closeLabel,
							"aria-label": closeLabel,
							"data-dsh-tab-plugin": "close",
							"data-session-id": tab.panel ? void 0 : tab.id,
							"data-panel-id": tab.panel?.id,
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
			}
			return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react_jsx_runtime.Fragment, { children: [
				(0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
					ref: strip,
					className: tabs_module_css_7c8ca0bb2e_default.strip,
					"data-dsh-tab-plugin": "strip",
					"data-window-drag": "",
					style: tabs[0]?.workspaceId ? workspaceStyle(tabs[0].workspaceId) : void 0,
					onPointerLeave: (event) => {
						if (event.pointerType === "mouse" && !scroller.current?.hasAttribute("data-reordering")) releaseWidth();
					},
					onKeyDownCapture: releaseWidth,
					children: [
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							ref: scroller,
							className: tabs_module_css_7c8ca0bb2e_default.list,
							role: "tablist",
							"aria-label": t("tabs.label"),
							onBlur: (event) => {
								if (!(event.relatedTarget instanceof Node && event.currentTarget.contains(event.relatedTarget))) setFocusedId(null);
							},
							children: [Array.from(groups, ([workspaceId, members]) => {
								if (!workspaceId) return /* @__PURE__ */ (0, react_jsx_runtime.jsx)(react.Fragment, { children: members.map((tab) => renderTab(tab, t("workspace.ungrouped"))) }, workspaceId);
								const name = workspacesById.get(workspaceId)?.name ?? workspaceId;
								const groupStyle = workspaceStyle(workspaceId);
								const isCollapsed = collapsed.has(workspaceId);
								const action = isCollapsed ? t("group.expand", {
									name,
									count: String(members.length)
								}) : t("group.collapse", { name });
								return /* @__PURE__ */ (0, react_jsx_runtime.jsxs)(react.Fragment, { children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
									className: tabs_module_css_7c8ca0bb2e_default.groupControls,
									style: groupStyle,
									role: "presentation",
									"data-workspace-id": workspaceId,
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("button", {
										className: tabs_module_css_7c8ca0bb2e_default.groupHeader,
										type: "button",
										"data-dsh-tab-plugin": "group",
										"aria-expanded": !isCollapsed,
										"aria-label": action,
										...hintProps(t("group.tooltip", { name })),
										onClick: () => {
											releaseWidth();
											controller.toggleGroup(workspaceId);
										},
										children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: tabs_module_css_7c8ca0bb2e_default.groupName,
											children: name
										}), isCollapsed && /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
											className: tabs_module_css_7c8ca0bb2e_default.groupCount,
											"data-group-count": "",
											children: members.length
										})]
									})
								}), members.map((tab) => renderTab(tab, name, groupStyle))] }, workspaceId);
							}), displayedPanels.map((tab) => renderTab(tab, ""))]
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsx)("button", {
							ref: createButton,
							className: tabs_module_css_7c8ca0bb2e_default.add,
							type: "button",
							"aria-label": t("tab.create"),
							"data-dsh-tab-plugin": "new",
							onClick: create,
							...hintProps(t("tab.untitled")),
							children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
								"aria-hidden": "true",
								viewBox: "0 0 16 16",
								children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 2.5v11M2.5 8h11" })
							})
						}),
						/* @__PURE__ */ (0, react_jsx_runtime.jsxs)("div", {
							ref: rightActions,
							className: tabs_module_css_7c8ca0bb2e_default.rightActions,
							children: [updateLabel && /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("a", {
								className: tabs_module_css_7c8ca0bb2e_default.update,
								"data-dsh-tab-plugin": "update",
								href: npmPluginUrl,
								target: "_blank",
								rel: "noopener noreferrer",
								"aria-label": updateLabel,
								title: updateLabel,
								onClick: (event) => {
									if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
									if (updates.openDetails()) event.preventDefault();
								},
								children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("svg", {
									"aria-hidden": "true",
									viewBox: "0 0 16 16",
									children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "M8 12.5v-9m-3.5 3.5L8 3.5 11.5 7" })
								}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
									className: tabs_module_css_7c8ca0bb2e_default.updateText,
									children: t("update.available")
								})]
							}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)(AboutButton, {
								t,
								hint: hintProps(t("about.open")),
								hideHint,
								installer
							})]
						})
					]
				}), mount),
				visibleError && (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					ref: errorNode,
					className: tabs_module_css_7c8ca0bb2e_default.error,
					role: "alert",
					"data-dsh-tab-plugin": "error",
					children: t(visibleError)
				}), document.body),
				refreshToast !== null && /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Toast, {
					anchor: strip.current,
					text: t("toast.refreshDone"),
					holdMs: 1800,
					onDone: dismissRefreshToast,
					icon: /* @__PURE__ */ (0, react_jsx_runtime.jsxs)("svg", {
						width: "16",
						height: "16",
						viewBox: "0 0 16 16",
						fill: "none",
						stroke: "currentColor",
						strokeWidth: "1.5",
						strokeLinecap: "round",
						strokeLinejoin: "round",
						style: { color: "var(--dsw-alias-state-success-primary, #238751)" },
						"aria-hidden": "true",
						children: [/* @__PURE__ */ (0, react_jsx_runtime.jsx)("circle", {
							cx: "8",
							cy: "8",
							r: "6"
						}), /* @__PURE__ */ (0, react_jsx_runtime.jsx)("path", { d: "m5.3 8 1.8 1.8 3.6-3.6" })]
					})
				}, refreshToast.sequence),
				hint && (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("span", {
					ref: hintNode,
					className: tabs_module_css_7c8ca0bb2e_default.hint,
					"aria-hidden": "true",
					"data-dsh-tab-plugin": "tooltip",
					children: hint.text
				}), document.body),
				menuItems && (0, react_dom.createPortal)(/* @__PURE__ */ (0, react_jsx_runtime.jsx)("div", {
					className: tabs_module_css_7c8ca0bb2e_default.menuAnchor,
					"data-dsh-tab-plugin": "menu",
					children: /* @__PURE__ */ (0, react_jsx_runtime.jsx)(_deepseek_ai_dsh_client_ui_primitives.Menu, {
						open: true,
						portal: true,
						autoFocus: true,
						dense: true,
						anchor: null,
						items: menuItems,
						getAnchorRect: getMenuAnchor,
						onClose: dismissMenu,
						onSelect: (id) => {
							const action = menuActions.find((candidate) => candidate.id === id);
							dismissMenu();
							action?.run();
						}
					})
				}), document.body)
			] });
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
			const name = workspace?.name ?? t("workspace.ungrouped");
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
			"tabs.label": "标签页",
			"empty.title": "没有打开的会话",
			"empty.hint": "从左侧栏打开已有会话或新建会话。",
			"error.moveWorkspace": "无法移动空白会话，原标签已保留。",
			"workspace.ungrouped": "未分组",
			"group.collapse": "收起「{name}」",
			"group.expand": "展开「{name}」（{count} 个标签页）",
			"group.tooltip": "工作区：{name}",
			"menu.closeRight": "关闭右侧所有标签",
			"menu.closeRightInGroup": "关闭右侧同组标签",
			"tab.untitled": "新会话页",
			"tab.running": "进行中",
			"tab.unread": "已完成，未查看",
			"tab.failed": "运行出错，未查看",
			"tab.refresh": "刷新会话",
			"tab.refreshing": "正在刷新会话",
			"toast.refreshDone": "会话已刷新",
			"tab.close": "关闭标签页",
			"tab.create": "新建会话",
			"update.available": "有新版本",
			"update.details": "有新版本 v{version}，查看更新",
			"about.open": "关于插件",
			"about.title": "会话标签栏",
			"about.description": "给 DSH 加上会话标签栏，像浏览器一样，每个会话一个标签，高效切换。",
			"about.close": "关闭介绍",
			"about.storage": "数据安全",
			"about.storageDescription": "标签栏数据保存在本地。刷新当前窗口后，打开的标签、排列顺序和分组折叠状态都会自动恢复。",
			"about.github": "GitHub 开源",
			"about.authorPlugins": "作者的其他插件",
			"about.pluginGuide": "安装说明",
			"about.pluginActionLabel": "{name} · {action}",
			"about.pluginInstall": "安装",
			"about.pluginInstalled": "已安装",
			"about.pluginInstalling": "安装中…",
			"about.pluginChecking": "检测中…",
			"about.pluginRetry": "重新检测",
			"about.pluginInventoryError": "无法读取已安装插件，请重新检测。",
			"about.pluginInstallError": "安装失败，请重试。",
			"about.pluginNotFound": "npm 官方源暂未找到 dsh-timeline。",
			"about.timelineDescription": "为 DSH 对话添加提问时间轴、收藏夹、提示词库和多格式导出。",
			"about.browserTimelineDescription": "为 ChatGPT、Gemini、DeepSeek 等网页添加对话时间轴、收藏夹和提示词库。",
			"error.create": "未能新建会话，请重试。",
			"error.open": "未能打开会话，请重试。",
			"error.refresh": "未能刷新会话，请重试。",
			"error.close": "未能关闭标签页，请重试。"
		};
		const en = {
			"tabs.label": "Tabs",
			"empty.title": "No open conversations",
			"empty.hint": "Open a conversation or start a new one from the sidebar.",
			"error.moveWorkspace": "Could not move the blank conversation. The original tab is still open.",
			"workspace.ungrouped": "Ungrouped",
			"group.collapse": "Collapse {name}",
			"group.expand": "Expand {name} (tabs: {count})",
			"group.tooltip": "Workspace: {name}",
			"menu.closeRight": "Close all tabs to the right",
			"menu.closeRightInGroup": "Close tabs to the right in this group",
			"tab.untitled": "New conversation",
			"tab.running": "In progress",
			"tab.unread": "Finished, not viewed",
			"tab.failed": "Run failed, not viewed",
			"tab.refresh": "Refresh conversation",
			"tab.refreshing": "Refreshing conversation",
			"toast.refreshDone": "Conversation refreshed",
			"tab.close": "Close tab",
			"tab.create": "New conversation",
			"update.available": "Update available",
			"update.details": "Update available v{version}, view details",
			"about.open": "About this plugin",
			"about.title": "Conversation Tab Bar",
			"about.description": "Add a browser-style tab bar to DSH. Give each conversation its own tab and switch between them quickly.",
			"about.close": "Close about dialog",
			"about.storage": "Data security",
			"about.storageDescription": "Tab bar settings are stored locally. Reloading this window restores your open tabs, their order, and which groups are collapsed.",
			"about.github": "Source on GitHub",
			"about.authorPlugins": "More plugins by this author",
			"about.pluginGuide": "Install guide",
			"about.pluginActionLabel": "{name} · {action}",
			"about.pluginInstall": "Install",
			"about.pluginInstalled": "Installed",
			"about.pluginInstalling": "Installing…",
			"about.pluginChecking": "Checking…",
			"about.pluginRetry": "Check again",
			"about.pluginInventoryError": "Could not load installed plugins. Check again.",
			"about.pluginInstallError": "Installation failed. Try again.",
			"about.pluginNotFound": "The npm registry could not find dsh-timeline.",
			"about.timelineDescription": "Add a question timeline, bookmark folders, a prompt library, and chat exports to DSH.",
			"about.browserTimelineDescription": "Add a chat timeline, bookmarks, and a prompt library to ChatGPT, Gemini, DeepSeek, and other AI chat sites.",
			"error.create": "Could not start the conversation. Try again.",
			"error.open": "Could not open the conversation. Try again.",
			"error.refresh": "Could not refresh the conversation. Try again.",
			"error.close": "Could not close the tab. Try again."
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
			const installer = createTimelineInstaller(ctx);
			const navigation = createNavigationTabs(ctx);
			const updates = monitorPluginUpdates(ctx);
			ctx.slots.inject("main", () => {
				const removeEmptyPanel = ctx.slots.register({
					name: "main",
					key: EMPTY_PANEL_ID,
					locale: NS
				}, EmptyPanel);
				const controller = createTabController(ctx);
				const status = ctx.inject(["uiSession"], (inner) => {
					const follow = (owner, source) => {
						owner.effect(() => controller.followStatus(source), "dsh-tab-plugin: read state");
					};
					if ("sessionStatus" in inner.uiSession) follow(inner, inner.uiSession.sessionStatus);
					else inner.inject(["uiSession.sessionStatus"], (scoped) => {
						follow(scoped, scoped.get("uiSession.sessionStatus"));
					});
				});
				const workspaceText = ctx.locale.bind("workspace");
				const menu = createTabMenuBridge({
					pinLabels: () => workspacePinLabels(workspaceText),
					fork: {
						translate: workspaceText,
						allowed: (id) => ctx.get("remoteAccess")?.source("session", id, "session/fork").getSnapshot() === true,
						create: (id) => {
							return ctx.get("uiWorkspace").forkSession(id, (childId) => {
								ctx.get("productAnalytics")?.track("branch_session_click", {
									session_id: childId,
									parent_session_id: id,
									click_position: "sidebar"
								});
							}, { allowMigration: false });
						},
						open: controller.open,
						isArchived: (id) => ctx.workspaces.list.getSnapshot().archivedSessionIds.some((archived) => archived === id)
					}
				});
				const sharedMenu = ctx.inject(["contextMenus"], (inner) => {
					const { contextMenus } = inner;
					inner.effect(() => menu.attach(contextMenus), "dsh-tab-plugin: tab menu");
				});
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
					inject: () => ({
						controller,
						menu,
						installer,
						updates,
						navigation
					})
				}, TabStrip));
				return () => {
					removeTabStrip();
					removeWorkspaceLabel();
					sharedMenu.dispose();
					status.dispose();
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
