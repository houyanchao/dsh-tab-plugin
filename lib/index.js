import manifest from "../package.json" with { type: "json" };
// src/updateCheck.ts
const packageUrl = "https://registry.npmjs.org/" + manifest.name;
const minimumReleaseAge = 864e5;
const queryTimeout = 5e3;
const maxMetadataBytes = 262144;
const maxPackageHistoryBytes = 8388608;
const versionPattern = /^(0|[1-9]\d*)\.(0|[1-9]\d*)\.(0|[1-9]\d*)(?:-([0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*))?(?:\+[0-9A-Za-z-]+(?:\.[0-9A-Za-z-]+)*)?$/;
const numericIdentifier = /^\d+$/;
const cacheTime = {
	update_available: 216e5,
	release_pending: 216e5,
	up_to_date: 216e5,
	latest_unstable: 216e5,
	unpublished: 18e5,
	unreachable: 3e5
};
function parseVersion(value) {
	if (typeof value !== "string") return void 0;
	const match = versionPattern.exec(value);
	if (match?.[0] !== value) return void 0;
	const prerelease = match[4]?.split(".") ?? [];
	if (prerelease.some((part) => /^0\d+$/.test(part))) return void 0;
	return {
		core: match.slice(1, 4),
		prerelease
	};
}
function compareIdentifiers(left, right) {
	if (left === right) return 0;
	const leftNumeric = numericIdentifier.test(left);
	if (leftNumeric !== numericIdentifier.test(right)) return leftNumeric ? -1 : 1;
	if (leftNumeric && left.length !== right.length) return left.length - right.length;
	return left < right ? -1 : 1;
}
function isNewer(latest, current) {
	for (let index = 0; index < latest.core.length; index += 1) {
		const precedence = compareIdentifiers(latest.core[index], current.core[index]);
		if (precedence) return precedence > 0;
	}
	if (!latest.prerelease.length) return current.prerelease.length > 0;
	if (!current.prerelease.length) return false;
	const sharedLength = Math.min(latest.prerelease.length, current.prerelease.length);
	for (let index = 0; index < sharedLength; index += 1) {
		const precedence = compareIdentifiers(latest.prerelease[index], current.prerelease[index]);
		if (precedence) return precedence > 0;
	}
	return latest.prerelease.length > current.prerelease.length;
}
async function readMetadata(response, maxBytes) {
	const reader = response.body?.getReader();
	if (!reader) throw new Error("Registry metadata has no response body.");
	let bytes = 0;
	let json = "";
	const decoder = new TextDecoder();
	try {
		for (;;) {
			const { value, done } = await reader.read();
			if (done) break;
			bytes += value.byteLength;
			if (bytes > maxBytes) throw new Error("Registry metadata exceeded the request limit.");
			json += decoder.decode(value, { stream: true });
		}
		return JSON.parse(json + decoder.decode());
	} finally {
		await reader.cancel().catch(() => void 0);
		reader.releaseLock();
	}
}
/** Match dsh-use-chatgpt's registry, SemVer, release delay and shared cache. */
function createUpdateChecker({ currentVersion = manifest.version, fetch: fetchRegistry = globalThis.fetch, now = Date.now, signal } = {}) {
	const current = parseVersion(currentVersion);
	let cached;
	let expiresAt = 0;
	let pending;
	async function query() {
		const unreachable = {
			status: "unreachable",
			currentVersion
		};
		if (!current) return unreachable;
		const timeout = AbortSignal.timeout(queryTimeout);
		try {
			const options = {
				headers: { accept: "application/json" },
				credentials: "omit",
				redirect: "error",
				signal: signal ? AbortSignal.any([signal, timeout]) : timeout
			};
			const response = await fetchRegistry(packageUrl + "/latest", options);
			if (!response.ok) {
				await response.body?.cancel().catch(() => void 0);
				return response.status === 404 ? {
					status: "unpublished",
					currentVersion
				} : unreachable;
			}
			const { name, version: latestVersion } = await readMetadata(response, maxMetadataBytes);
			const latest = parseVersion(latestVersion);
			if (name !== manifest.name || typeof latestVersion !== "string" || !latest) return unreachable;
			if (!isNewer(latest, current)) return {
				status: "up_to_date",
				currentVersion,
				latestVersion
			};
			const history = await fetchRegistry(packageUrl, options);
			if (!history.ok) {
				await history.body?.cancel().catch(() => void 0);
				return unreachable;
			}
			const metadata = await readMetadata(history, maxPackageHistoryBytes);
			const latestTag = metadata?.["dist-tags"]?.latest;
			if (metadata?.name !== name || latestTag !== void 0 && latestTag !== latestVersion) return unreachable;
			const timestamp = metadata.time?.[latestVersion];
			const publishedAt = typeof timestamp === "string" ? Date.parse(timestamp) : NaN;
			if (!Number.isFinite(publishedAt)) return unreachable;
			const eligibleAt = publishedAt + minimumReleaseAge;
			if (now() < eligibleAt) return {
				status: "release_pending",
				currentVersion,
				latestVersion,
				eligibleAt
			};
			return {
				status: "update_available",
				currentVersion,
				latestVersion
			};
		} catch {
			return unreachable;
		}
	}
	return async function checkUpdate() {
		if (cached && now() < expiresAt) return cached;
		if (pending) return pending;
		pending = query().then(({ eligibleAt, ...result }) => {
			cached = Object.freeze(result);
			expiresAt = Math.min(now() + cacheTime[result.status], eligibleAt ?? Infinity);
			return cached;
		}).finally(() => {
			pending = void 0;
		});
		return pending;
	};
}
// src/updateStatus.ts
const PACKAGE_NAME = "dsh-tab-plugin";
const UPDATE_ROUTE = "/api/dsh-tab-plugin/update";
// src/index.ts
const name = PACKAGE_NAME;
function apply(ctx) {
	ctx.inject(["connection"], (scope) => {
		const routeRegistry = scope.get("connection")?.fetch;
		if (typeof routeRegistry?.register !== "function") return;
		scope.effect(() => {
			const lifetime = new AbortController();
			const check = createUpdateChecker({ signal: lifetime.signal });
			const removeRoute = routeRegistry.register({
				path: UPDATE_ROUTE,
				methods: ["GET"],
				requestBody: "buffered",
				async fetch() {
					return Response.json(await check(), { headers: { "cache-control": "no-store" } });
				}
			});
			return () => {
				lifetime.abort();
				return removeRoute();
			};
		}, "dsh-tab-plugin: update route");
	});
}
export { apply, name };
